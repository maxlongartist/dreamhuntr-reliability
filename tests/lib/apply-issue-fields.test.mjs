import assert from 'node:assert/strict';
import test from 'node:test';
import { issueFieldTargets } from '../../src/lib/apply/issue-fields.mjs';
import { verifyFill } from '../../src/lib/apply/diagnose.mjs';

test('field issues resolve exact ids or unambiguous labels without parsing prose', () => {
  const fields = [{ id: 'page-1:country', label: 'Country*' }, { id: 'email', label: 'Email' }];
  assert.deepEqual(issueFieldTargets({ fields: ['country', 'Email', 'country'], field: 'email' }, fields).map(f => f.id), ['page-1:country', 'email']);
  assert.deepEqual(issueFieldTargets({ message: 'Email did not land' }, fields), []);
  assert.deepEqual(issueFieldTargets({ fields: ['Unknown'] }, fields), []);
});

test('repeated ATS page labels require a precise reference', () => {
  const fields = [{ id: 'page-1:country', label: 'Country' }, { id: 'page-2:country', label: 'Country' }];
  assert.deepEqual(issueFieldTargets({ fields: ['Country'] }, fields), []);
  assert.deepEqual(issueFieldTargets({ field: 'page-2:country' }, fields), [fields[1]]);
});

test('fill verification preserves all failed-field references, beyond the short summary', async () => {
  const mismatches = ['Country', 'School', 'Degree', 'City', 'State'];
  const issues = await verifyFill({ evaluate: async () => ({ mismatches, requiredEmpty: ['Email'], valErrors: [], inspectionFailed: false }) }, [], {});
  assert.deepEqual(issues.find(i => i.code === 'fill-mismatch').fields, mismatches);
  assert.deepEqual(issues.find(i => i.code === 'required-empty').fields, ['Email']);
});
