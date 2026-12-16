import assert from 'node:assert/strict';
import test from 'node:test';
import { reviewReadiness } from '../../src/lib/apply/review-readiness.mjs';

const resume = { id: 'resume', label: 'Resume/CV', type: 'file', required: true };
const captcha = { level: 'warn', code: 'captcha-present', message: 'Complete the CAPTCHA yourself.' };
test('verification failure and unknown hard blocks never report readiness', () => {
  for (const code of ['verification-unavailable', 'login-wall', 'future-block']) {
    for (const issues of [[{ level: 'block', code, message: 'Unable to verify.' }], [captcha, { level: 'block', code, message: 'Unable to verify.' }]]) {
      assert.equal(reviewReadiness({ issues }).reviewBlocked, true);
    }
  }
  assert.equal(reviewReadiness({ issues: [{ level: 'warn', code: 'fill-mismatch', message: 'Country did not land.' }] }).reviewBlocked, true);
});
test('required documents are not ready until attached', () => {
  assert.equal(reviewReadiness({ fields: [resume] }).reviewBlocked, true);
  assert.equal(reviewReadiness({ fields: [resume], steps: [{ ok: true, label: 'CV attached' }] }).reviewBlocked, true, 'label text is not upload evidence');
  const ready = reviewReadiness({ fields: [resume], steps: [{ ok: true, label: 'Currículum', attachmentKind: 'resume' }] });
  assert.equal(ready.reviewBlocked, false);
  assert.equal(reviewReadiness({ fields: [resume], steps: [{ ok: false, label: 'CV attached', attachmentKind: 'resume' }] }).reviewBlocked, true);
});
test('required answers block but per-application consent stays a deliberate user choice', () => {
  const field = { id: 'country', label: 'Country', type: 'select', required: true };
  assert.equal(reviewReadiness({ fields: [field], answers: { country: '   ' } }).reviewBlocked, true);
  assert.equal(reviewReadiness({ fields: [field], answers: { country: 'United States' } }).reviewBlocked, false);
  assert.equal(reviewReadiness({ fields: [{ id: 'consent', label: 'I agree to the privacy terms', type: 'checkbox', required: true }] }).reviewBlocked, false);
});
test('required answers handle non-string values, zero and missing answer maps safely', () => {
  const years = { id: 'years', label: 'Years of experience', type: 'number', required: true };
  const authorized = { id: 'auth', label: 'Authorized to work', type: 'checkbox', required: true };
  assert.equal(reviewReadiness({ fields: [years], answers: { years: 0 } }).reviewBlocked, false);
  assert.equal(reviewReadiness({ fields: [authorized], answers: { auth: true } }).reviewBlocked, false);
  assert.equal(reviewReadiness({ fields: [years], answers: { years: null } }).reviewBlocked, true);
  assert.equal(reviewReadiness({ fields: [years, authorized], answers: null }).reviewBlocked, true);
});
test('CAPTCHA manual attachment remains prepared, not a bypass for hard blocks', () => {
  const issues = [captcha, { level: 'warn', code: 'missing-application-packet', message: 'Resume must be attached manually.' }];
  const state = reviewReadiness({ fields: [resume], issues });
  assert.equal(state.captchaPresent, true);
  assert.equal(state.reviewBlocked, false);
  assert.deepEqual(state.missingRequiredFiles, ['Resume/CV']);
  assert.equal(reviewReadiness({ fields: [resume], issues: [...issues, { level: 'block', code: 'verification-unavailable', message: 'Verification unavailable' }] }).reviewBlocked, true);
});

test('a manual document handoff cannot waive unrelated or unidentified empty fields', () => {
  for (const references of [['Country'], ['Resume/CV', 'Country'], undefined]) {
    assert.equal(reviewReadiness({ fields: [resume], issues: [captcha, { level: 'warn', code: 'required-empty', message: 'Required fields remain empty.', fields: references }] }).reviewBlocked, true);
  }
  assert.equal(reviewReadiness({ fields: [resume], issues: [captcha, { level: 'warn', code: 'required-empty', message: 'Resume remains empty.', fields: ['Resume/CV'] }] }).reviewBlocked, false);
});
