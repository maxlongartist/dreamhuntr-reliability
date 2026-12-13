import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyActionControl, isFinalSubmitControl, normalizeControlText, reviewFieldId } from "../../src/lib/apply/automation-policy.mjs";

test("multi-page policy recognizes navigation without treating it as submission", () => {
  for (const text of ["Next", "Continue", "Save & Continue", "Next step", "Next page", "Continue to questions", "Review application", "Proceed to review"]) {
    assert.equal(classifyActionControl({ text }), "next", text);
  }
});

test("a bare Proceed is a submit boundary, never auto-clicked as navigation", () => {
  // On JazzHR/Breezy the FINAL button can read just "Proceed". It must not be
  // classified "next" (that would let advanceToNextPage submit without user
  // confirmation), but it IS the verified final-submit step for the explicit,
  // user-confirmed submission path.
  assert.equal(classifyActionControl({ text: "Proceed" }), "submit");
});

test("multi-page policy recognizes only explicit final-submit language", () => {
  for (const text of [
    "Submit application",
    "Submit my application",
    "Submit Resume",
    "Submit CV",
    "Submit Candidacy",
    "Send application",
    "Send Resume",
    "Finish application",
    "Complete application",
    "Confirm & Submit",
    "Confirm and Submit",
    "Apply now",
  ]) {
    assert.equal(classifyActionControl({ text }), "submit", text);
  }
  assert.equal(classifyActionControl({ text: "Save" }), "none");
  assert.equal(classifyActionControl({ text: "Continue", disabled: true }), "none");
});

test("final submit detection blocks viewer clicks without blocking navigation submits", () => {
  assert.equal(isFinalSubmitControl({ tag: "button", type: "submit", text: "Save & Continue" }), false);
  assert.equal(isFinalSubmitControl({ tag: "button", type: "button", text: "Submit application" }), true);
  assert.equal(isFinalSubmitControl({ tag: "button", type: "submit", text: "" }), true);
  assert.equal(isFinalSubmitControl({ tag: "a", type: "", text: "Apply", link: true }), false);
  assert.equal(isFinalSubmitControl({ tag: "button", type: "button", text: "Submit application", disabled: true }), false);
});

test("review ids remain unique across pages even when local extractor ids repeat", () => {
  assert.equal(reviewFieldId(1, "co0"), "page-1:co0");
  assert.equal(reviewFieldId(2, "co0"), "page-2:co0");
  assert.notEqual(reviewFieldId(1, "co0"), reviewFieldId(2, "co0"));
});

test("control text normalization handles ATS whitespace", () => {
  assert.equal(normalizeControlText("  Save\n  &   Continue  "), "Save & Continue");
});


test("account actions stay available to the viewer without becoming automatic navigation", () => {
  for (const text of ["Sign in", "Complete sign-in", "Log in", "Create Account", "Verify email"]) {
    const control = { tag: "button", type: "submit", text };
    assert.equal(isFinalSubmitControl(control), false, text);
    assert.equal(classifyActionControl(control), "none", text);
  }
  for (const text of ["Complete application", "Sign in and submit application", "Submit application"]) {
    assert.equal(isFinalSubmitControl({ tag: "button", type: "submit", text }), true, text);
  }
});
