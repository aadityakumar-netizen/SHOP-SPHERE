import test from 'node:test';
import assert from 'node:assert/strict';
import { validateRegisterInput, validateLoginInput } from '../src/validators/auth.validator.js';

function verify(validator, body) {
  let status, next = false;
  const req = { body };
  validator(req, { status(code) { status = code; return this; }, json() {} }, () => { next = true; });
  return { status, next, body: req.body };
}
const valid = { name: 'Test User', email: 'Test@example.test', password: 'example-password' };
test('registration normalizes valid input and rejects oversized bcrypt passwords', () => {
  assert.equal(verify(validateRegisterInput, {...valid}).body.email, 'test@example.test');
  assert.equal(verify(validateRegisterInput, {...valid, password: 'é'.repeat(36)}).next, true);
  assert.equal(verify(validateRegisterInput, {...valid, password: 'é'.repeat(37)}).status, 400);
  assert.equal(verify(validateRegisterInput, {...valid, name: 'x'.repeat(61)}).status, 400);
  assert.equal(verify(validateRegisterInput, undefined).status, 400);
});
test('login accepts existing passwords and bounds excessive input without changing legacy accounts', () => {
  assert.equal(verify(validateLoginInput, {...valid}).next, true);
  assert.equal(verify(validateLoginInput, {...valid, password: 'x'.repeat(1025)}).status, 400);
  assert.equal(verify(validateLoginInput, {...valid, email: 'x'.repeat(255)+'@example.test'}).status, 400);
  assert.equal(verify(validateLoginInput, null).status, 400);
});
