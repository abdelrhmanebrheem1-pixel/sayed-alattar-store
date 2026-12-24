import test from 'node:test';
import assert from 'node:assert/strict';
import { hashPw, checkPw, round } from '../src/worker.js';

test('password hash verifies the correct password only', async () => {
  const hash = await hashPw('secret123');
  assert.equal(await checkPw('secret123', hash), true);
  assert.equal(await checkPw('wrong-password', hash), false);
});

test('round keeps two decimal places', () => {
  assert.equal(round(1.005 * 3), 3.02);
  assert.equal(round(12.345), 12.35);
});
