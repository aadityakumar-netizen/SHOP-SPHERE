export function legacyTestOrigin() {
  const port = process.env.LEGACY_TEST_PORT;
  if (!port) return 'http://localhost:5000';
  if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
    throw new Error('Invalid legacy fixture port');
  }
  return 'http://127.0.0.1:' + Number(port);
}
