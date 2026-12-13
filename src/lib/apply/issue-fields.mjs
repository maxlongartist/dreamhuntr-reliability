const normalized = value => String(value || '').replace(/\s*\*+\s*$/, '').replace(/\s+/g, ' ').trim().toLowerCase();

/** Resolve structured field references only; never guess from warning prose. */
export function issueFieldTargets(issue, fields) {
  const references = [...(Array.isArray(issue.fields) ? issue.fields : []), issue.field].filter(value => typeof value === 'string' && value.trim());
  const resolved = new Map();
  for (const reference of references) {
    const exactIds = fields.filter(field => field.id === reference);
    const matches = exactIds.length ? exactIds : fields.filter(field => normalized(field.label) === normalized(reference));
    // Repeated labels on different ATS pages are ambiguous without an ID.
    if (matches.length === 1) resolved.set(matches[0].id, matches[0]);
  }
  return [...resolved.values()];
}
