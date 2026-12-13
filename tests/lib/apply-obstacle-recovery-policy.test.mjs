import test from "node:test";
import assert from "node:assert/strict";
import {
  canAttemptApplicationTrigger,
  canOfferAgentDrive,
} from "../../src/lib/apply/obstacle-recovery-policy.mjs";

test("job-description shells can reach an explicit application trigger", () => {
  for (const code of ["no-form", "workday"]) {
    assert.equal(canAttemptApplicationTrigger(code), true, code);
    assert.equal(canOfferAgentDrive(code), true, code);
  }
});

test("terminal ATS obstacles never trigger navigation or agent drive", () => {
  for (const code of ["bot-challenge", "login-wall", "expired", "listing-page", "opaque-form", undefined]) {
    assert.equal(canAttemptApplicationTrigger(code), false, String(code));
    assert.equal(canOfferAgentDrive(code), false, String(code));
  }
});
