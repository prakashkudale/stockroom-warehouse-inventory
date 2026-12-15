import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newPasswordProblem, passwordChecks, passwordStrength } from '../src/shared/password.ts';
import { password } from '../src/server/http.ts';

test('password rules accept long phrases and reject obvious choices on client and server', () => {
  for (const value of ['correct horse battery staple','example-only long password','a memorable phrase about morning rain']) {
    assert.equal(newPasswordProblem(value),'');
    assert.equal(password.safeParse(value).success,true);
    assert.ok(passwordStrength(value)>=2);
  }
  for (const value of ['short','               ','password123456789','123456789012345','aaaaaaaaaaaaaaaa','qwertyuiop123456']) {
    assert.notEqual(newPasswordProblem(value),'');
    assert.equal(password.safeParse(value).success,false);
  }
  assert.equal(passwordChecks('a'.repeat(129)).maximum,false);
  assert.equal(password.safeParse('a'.repeat(129)).success,false);
});
