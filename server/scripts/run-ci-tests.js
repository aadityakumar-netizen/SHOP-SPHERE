import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { MongoMemoryReplSet } from 'mongodb-memory-server-core';

const cwd = fileURLToPath(new URL('../', import.meta.url));
const legacy = [
  'securityRemediation.test.js',
  'fullSuite.test.js',
  'payment.test.js',
  'oneRupeePricing.test.js',
];

// These older tests call dotenv and the seed script deletes fixture records.
// Refuse a configured checkout instead of allowing dotenv to import credentials.
assert.ok(!existsSync(new URL('../.env', import.meta.url)),
  'Use a clean checkout without server/.env for test:ci. Your .env was not read.');

// No inherited application credentials, Vercel settings, or cloud tokens.
// Preserve only OS necessities and the optional local mongod binary/cache path.
const allowed = ['PATH', 'Path', 'HOME', 'USERPROFILE', 'SystemRoot', 'WINDIR',
  'TEMP', 'TMP', 'TMPDIR', 'LANG', 'LC_ALL', 'MONGOMS_SYSTEM_BINARY', 'MONGOMS_DOWNLOAD_DIR'];
const childEnv = Object.fromEntries(allowed.filter(key => process.env[key] !== undefined)
  .map(key => [key, process.env[key]]));
Object.assign(childEnv, {
  NODE_ENV: 'test',
  MONGODB_URI: 'mongodb://127.0.0.1:1/shopsphere_ci_guard',
  JWT_SECRET: randomUUID() + randomUUID(),
  CLIENT_URL: 'http://localhost:5173',
  RAZORPAY_KEY_ID: '',
  RAZORPAY_KEY_SECRET: 'placeholder_key_secret',
  RAZORPAY_WEBHOOK_SECRET: 'placeholder_webhook_secret',
  RESEND_API_KEY: '',
  EMAIL_FROM: '',
  ENFORCE_SHIPPING_FEE: 'false',
  MONGOMS_VERSION: '7.0.24',
  MONGOMS_MD5_CHECK: 'true',
  NO_PROXY: 'localhost,127.0.0.1,::1',
  no_proxy: 'localhost,127.0.0.1,::1',
});

// Restrict the runner itself, including the mongodb-memory-server configuration.
for (const key of Object.keys(process.env)) {
  if (!Object.hasOwn(childEnv, key)) delete process.env[key];
}
Object.assign(process.env, childEnv);

let active;
function start(args, env, ipc = false) {
  const child = spawn(process.execPath, args, {
    cwd, env, stdio: ipc ? ['ignore', 'inherit', 'inherit', 'ipc'] : 'inherit',
  });
  const done = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code, signal) => resolve({ code, signal }));
  });
  // Avoid an unhandled rejection if the IPC startup race rejects first.
  done.catch(() => {});
  return { child, done };
}
async function run(args, env = childEnv) {
  const process = start(args, env);
  active = process;
  try {
    const { code, signal } = await process.done;
    assert.equal(code, 0, `${args.join(' ')} failed (${signal || code})`);
  } finally { active = undefined; }
}
async function stop(process) {
  if (process.child.exitCode === null && process.child.signalCode === null) {
    process.child.kill('SIGTERM');
    const timer = setTimeout(() => process.child.kill('SIGKILL'), 5000);
    try { await process.done; } finally { clearTimeout(timer); }
  }
}
async function ready(process) {
  let timer;
  try {
    const message = await Promise.race([
      once(process.child, 'message').then(([message]) => message),
      process.done.then(() => { throw new Error('Fixture API exited before listening'); }),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Fixture API startup timed out')), 30000); }),
    ]);
    assert.ok(Number.isInteger(message?.port) && message.port > 0 && message.port <= 65535);
    return message.port;
  } finally { clearTimeout(timer); }
}

// Discover all modern tests so future suites are included automatically.
// Legacy tests must execute individually against fresh seeded databases.
const files = readdirSync(new URL('../tests/', import.meta.url)).filter(name => name.endsWith('.test.js')).sort();
for (const name of legacy) assert.ok(files.includes(name), `Missing legacy suite: ${name}`);
const modern = files.filter(name => !legacy.includes(name)).map(name => 'tests/' + name);
assert.ok(modern.length > 0, 'No modern tests found');

let db, fixture;
try {
  // Sequential execution avoids concurrent first-time MongoDB binary downloads.
  await run(['--test', '--test-concurrency=1', ...modern]);
  db = await MongoMemoryReplSet.create({
    binary: { version: '7.0.24', checkMD5: true },
    replSet: {
      count: 1, ip: '127.0.0.1',
      args: process.platform === 'win32' ? [] : ['--nounixsocket', '--setParameter', 'diagnosticDataCollectionEnabled=false'],
    },
  });
  for (const [index, name] of legacy.entries()) {
    const database = 'shopsphere_ci_' + index + '_' + randomUUID().replaceAll('-', '');
    const uri = db.getUri(database);
    assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:\d+\/shopsphere_ci_[0-9]+_[a-f0-9]+(?:\?|$)/);
    const env = { ...childEnv, MONGODB_URI: uri };
    console.log('\nIsolated legacy regression:', name);
    await run(['scripts/seed.js'], env);
    // The child reports its own ephemeral loopback port over IPC. Never
    // assume an existing server on a fixed port is the disposable fixture.
    fixture = start(['--input-type=module', '-e', `
      import app from './src/app.js';
      import connectDB from './src/config/db.js';
      import mongoose from 'mongoose';
      await connectDB();
      const server = app.listen(0, '127.0.0.1', () => process.send({port: server.address().port}));
      process.on('SIGTERM', () => server.close(async () => {
        await mongoose.disconnect();
        process.exit(0);
      }));
    `], env, true);
    try {
      const port = await ready(fixture);
      const fixtureEnv = { ...env, PORT: String(port), LEGACY_TEST_PORT: String(port) };
      await run(['--input-type=module', '-e', `
        import assert from 'node:assert/strict';
        const response = await fetch('http://127.0.0.1:' + process.env.LEGACY_TEST_PORT + '/api/v1/health',
          {signal: AbortSignal.timeout(5000)});
        assert.ok(response.ok && (await response.json()).database?.status === 'connected', 'Fixture API unhealthy');
      `], fixtureEnv);
      await run(['tests/' + name], fixtureEnv);
    } finally { await stop(fixture); fixture = undefined; }
  }
  console.log('PASS: all modern backend tests and four isolated legacy suites');
} finally {
  if (active) await stop(active);
  if (fixture) await stop(fixture);
  await db?.stop();
}
