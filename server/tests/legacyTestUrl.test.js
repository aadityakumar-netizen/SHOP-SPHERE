import { test } from 'node:test';
import assert from 'node:assert/strict';
import { legacyTestOrigin } from './legacyTestUrl.js';

test('legacy regression requests remain on loopback and use only a valid fixture port', () => {
  const previous = process.env.LEGACY_TEST_PORT;
  try {
    delete process.env.LEGACY_TEST_PORT;
    assert.equal(legacyTestOrigin(), 'http://localhost:5000');
    process.env.LEGACY_TEST_PORT = '43210';
    assert.equal(legacyTestOrigin(), 'http://127.0.0.1:43210');
    for (const value of ['65536', '0', 'http://example.com', '5000/path', '1e3']) {
      process.env.LEGACY_TEST_PORT = value;
      assert.throws(legacyTestOrigin, /Invalid legacy fixture port/);
    }
  } finally {
    if (previous === undefined) delete process.env.LEGACY_TEST_PORT;
    else process.env.LEGACY_TEST_PORT = previous;
  }
});
