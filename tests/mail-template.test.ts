import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderAccountMail, type AccountMail } from '../src/server/modules/accounts/mail-template.ts';

test('account emails have clear HTML and plain text for every flow', () => {
  for (const [kind, action, expiry] of [
    ['verify','Set up account','1 hour'],
    ['invite','Accept invitation','7 days'],
    ['reset','Reset password','30 minutes'],
  ] as const) {
    const mail:AccountMail={to:'person@example.test',subject:'Stockroom account',url:`https://example.test/#${kind}=token`,kind};
    const {html,text}=renderAccountMail(mail);
    assert.match(html,new RegExp(action));
    assert.match(text,new RegExp(action));
    assert.match(html,new RegExp(expiry));
    assert.match(text,new RegExp(expiry));
    assert.match(html,/href="https:\/\/example\.test\//);
    assert.ok(text.includes(mail.url));
    assert.match(html,/viewport/);
  }
});

test('invitation details are escaped in HTML and preserved in plain text', () => {
  const mail:AccountMail={to:'person@example.test',subject:'Invitation',url:'https://example.test/#invite=token',kind:'invite',name:'Pat <script>',organization:'North & South',role:'MANAGER'};
  const {html,text}=renderAccountMail(mail);
  assert.ok(html.includes('Pat &lt;script&gt;'));
  assert.ok(!html.includes('Pat <script>'));
  assert.ok(html.includes('North &amp; South'));
  assert.ok(html.includes('Your role: Manager.'));
  assert.ok(text.includes('North & South'));
});
