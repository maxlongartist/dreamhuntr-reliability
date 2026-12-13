// Pure policy shared by the Playwright runner and Node tests. Keeping the
// irreversible boundary here makes it easy to prove that navigation controls
// can never be mistaken for a final submission control.

// "proceed"/"continue" only count as page navigation when they name a
// DESTINATION ("Proceed to review"). A bare "Proceed" is the FINAL button on
// several smaller ATSs (JazzHR, Breezy): it must never be auto-clicked as
// "next", but it IS a legitimate submit boundary for the explicit,
// user-confirmed submission path.
const NEXT_RX = /^(next|continue|save\s*(?:and|&)\s*continue|next\s+step|next\s+page|continue\s+to|review(?:\s+application)?|proceed\s+\S+)\b/i;
const ACCOUNT_RX = /^(?:(?:complete|finish)\s+)?(?:sign[ -]?in|log[ -]?in|create (?:an? )?account|sign[ -]?up|register|verify (?:email|account|code))$/i;
const SUBMIT_RX = /^(submit(?:\s+(?:application|my\s+application|resume|cv|candidacy|profile|form))?|send(?:\s+(?:application|my\s+application|resume|cv))?|finish(?:\s+(?:application|submission))?|complete(?:\s+(?:application|submission))?|confirm\s*(?:and|&)\s*submit|apply(?:\s+now|\s+and\s+submit)?|proceed\s*$)/i;

export function normalizeControlText(value) {
  return String(value || "").replace(/\s+/g, " ").trim();
}

/**
 * Identify a control that would cross the irreversible submission boundary.
 * This is deliberately separate from `classifyActionControl`: the embedded
 * human viewer must also block unlabeled/default-submit buttons, while the
 * agentic driver may need to distinguish a safe Next button that uses
 * type="submit".
 */
export function isFinalSubmitControl(control) {
  if (!control || control.disabled) return false;
  const text = normalizeControlText(control.text || control.label);
  const tag = String(control.tag || "").toLowerCase();
  const type = String(control.type || "").toLowerCase();
  const isSubmitType = type === "submit"
    || type === "image"
    || (tag === "button" && type !== "button" && type !== "reset");
  // A job-board Apply link is navigation into the application, not the final
  // submission. Keep it clickable in the embedded viewer; an Apply button or
  // submit-type control is handled below as a boundary.
  if (control.link && /^apply(?:\s+now)?$/i.test(text)) return false;
  // Exact account actions are available to the human viewer, but are not
  // classified as automatic next-page actions. Mixed sign-in/submit labels
  // remain guarded by the submission policy.
  if (ACCOUNT_RX.test(text)) return false;
  if (SUBMIT_RX.test(text)) return true;
  if (/^apply(?:\s+now)?$/i.test(text)) return !control.link && isSubmitType;
  return isSubmitType && !NEXT_RX.test(text);
}

export function classifyActionControl(control) {
  if (!control || control.disabled) return "none";
  const text = normalizeControlText(control.text);
  if (isFinalSubmitControl({ ...control, text })) return "submit";
  if (NEXT_RX.test(text)) return "next";
  return "none";
}

export function reviewFieldId(pageIndex, localId) {
  const page = Math.max(1, Number(pageIndex) || 1);
  const field = String(localId || "field").replace(/[^a-zA-Z0-9_-]+/g, "-");
  return `page-${page}:${field}`;
}
