# DreamHuntr · Application reliability

How can a browser agent tell whether a form is ready for human review? A successful click says little about the state the form retained. These modules check the resulting fields and keep ambiguous actions under human control.

## Decision flow

1. [Classify the control](src/lib/apply/automation-policy.mjs). A bare “Proceed” may submit the application. Treat ambiguous final actions conservatively.
2. [Read the form back](src/lib/apply/diagnose.mjs). Compare observed values with intended answers and preserve references to fields that failed verification.
3. [Resolve field issues](src/lib/apply/issue-fields.mjs). Repeated labels need an exact reference. A message mentioning a field is insufficient.
4. [Decide readiness](src/lib/apply/review-readiness.mjs). Missing documents and unresolved verification failures affect readiness. Consent stays with the applicant.

The [recovery policy](src/lib/apply/obstacle-recovery-policy.mjs) distinguishes a job description with an application link from a terminal obstacle.

## Local application security

- [Request policy](src/lib/local-origin.ts) checks loopback host syntax, browser origins and paired extension requests. [Fixtures](tests/lib/local-origin.test.mjs) include malformed ports, conflicting browser headers and a synthetic extension ID. Local processes are trusted by design. Keep the service restricted to loopback.
- [File persistence](src/lib/core/safe-write.ts) uses temporary files, restrictive permissions and replacement writes. [Tests](tests/lib/safe-write.test.mjs) use temporary directories and check text, binary data and backup behavior.

## Run the regression suite

Run `npm test` with Node.js 22.22 on macOS or Linux. The [tests](tests/lib) use fixtures and require no installation, browser login or network service. They check decision logic and simulated field reads. They cannot confirm that an employer received an application.

## Scope and provenance

This is a standalone selection from DreamHuntr, developed in a workspace based on [career-ops](https://github.com/santifer/career-ops). The upstream [MIT notice](LICENSE) is retained. The verifier was extracted from TypeScript into JavaScript. The full application, session storage, applicant data, model configuration and submission runtime are excluded.
