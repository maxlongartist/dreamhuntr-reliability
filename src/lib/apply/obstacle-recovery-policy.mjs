/**
 * Obstacles that describe a job-description shell rather than a terminal stop.
 * These are safe to recover with scrolling and an explicit Apply trigger; bot
 * checks, login walls, expired postings, and listing pages remain hard stops.
 */
export function canAttemptApplicationTrigger(code) {
  return code === "no-form" || code === "workday";
}

/** The streamed agent may drive the same recoverable shells when configured. */
export function canOfferAgentDrive(code) {
  return canAttemptApplicationTrigger(code);
}
