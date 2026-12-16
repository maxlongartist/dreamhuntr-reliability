const BLOCKING_CODES = new Set(['required-empty', 'validation', 'missing-control', 'fill-mismatch', 'fill-incomplete', 'missing-application-packet', 'verification-unavailable']);
const CONSENT = /\b(i (?:have )?read|i agree|i consent|i accept|consent to|privacy|terms|gdpr|data protection)\b/i;

/** Client readiness is a UX gate; live server verification remains authoritative. */
export function reviewReadiness({ fields = [], answers = {}, steps = [], issues = [], submitMessage = '' } = {}) {
  const captchaPresent = issues.some(i => i.code === 'captcha-present' || /captcha/i.test(i.message)) || /captcha/i.test(submitMessage);
  const cvAttached = steps.some(s => s.ok && s.attachmentKind === 'resume') || issues.some(i => i.code === 'cv-attached');
  const coverAttached = steps.some(s => s.ok && s.attachmentKind === 'cover') || issues.some(i => i.code === 'cover-attached');
  const missingRequiredFiles = [...new Set(fields.filter(f => f.required && f.type === 'file')
    .filter(f => (/resume|résumé|\bcv\b|curriculum|currículum|lebenslauf/i.test(f.label || '') && !cvAttached)
      || (/cover\s*letter|letter\s*of\s*interest|motivation\s*letter/i.test(f.label || '') && !coverAttached))
    .map(f => f.label || 'required file'))];
  const provided = answers && typeof answers === 'object' ? answers : {};
  const hasAnswer = value => value !== undefined && value !== null && String(value).trim() !== '';
  const missingRequiredAnswers = [...new Set(fields.filter(f => f.required && f.type !== 'file')
    .filter(f => !(f.type === 'checkbox' && CONSENT.test(f.label || '')))
    .filter(f => !hasAnswer(provided[f.id])).map(f => f.label || 'required answer'))];
  const reviewHasBlockingIssue = issues.some(i => {
    // A hard block must never be waived merely because a CAPTCHA also exists.
    if (i.level === 'block') return true;
    if (!BLOCKING_CODES.has(i.code)) return false;
    // Preserve the explicit manual-attachment CAPTCHA handoff workflow.
    if (captchaPresent && missingRequiredFiles.length) {
      if (i.code === 'missing-application-packet') return false;
      if (i.code === 'required-empty') {
        const references = [...new Set([...(Array.isArray(i.fields) ? i.fields : []), i.field].filter(value => typeof value === 'string' && value.trim()))];
        const targets = issueFieldTargets(i, fields);
        if (references.length && targets.length === references.length && targets.every(field => field.type === 'file' && missingRequiredFiles.includes(field.label || 'required file'))) return false;
      }
    }
    return true;
  });
  return { captchaPresent, cvAttached, coverAttached, missingRequiredFiles, missingRequiredAnswers,
    reviewBlocked: missingRequiredAnswers.length > 0 || reviewHasBlockingIssue || (!captchaPresent && missingRequiredFiles.length > 0) };
}
import { issueFieldTargets } from './issue-fields.mjs';

