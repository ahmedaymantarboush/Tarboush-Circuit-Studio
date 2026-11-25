// Validation for docs/ledgers/known-gaps.json: every known gap has an owner, severity, status and evidence.
export const SEVERITY = ['low', 'medium', 'high'];
export const GAP_STATUS = ['open', 'mitigated', 'closed'];

export function validateKnownGaps(data, { exists }) {
  const errors = [];
  if (!data || !Array.isArray(data.entries)) return ['known-gaps.json: "entries" must be an array'];
  const ids = new Set();
  for (const e of data.entries) {
    const where = `known-gaps.json ${e.id ?? '(no id)'}`;
    for (const k of ['id', 'area', 'summary', 'severity', 'status', 'owner', 'evidence', 'nextStep', 'added']) {
      if (e[k] === undefined || e[k] === null || String(e[k]).trim() === '') errors.push(`${where}: missing "${k}"${k === 'owner' ? ' (every gap needs an owner)' : ''}`);
    }
    if (e.severity && !SEVERITY.includes(e.severity)) errors.push(`${where}: severity must be one of ${SEVERITY.join(', ')}`);
    if (e.status && !GAP_STATUS.includes(e.status)) errors.push(`${where}: status must be one of ${GAP_STATUS.join(', ')}`);
    if (e.status === 'closed' && !e.closedReason) errors.push(`${where}: closed gaps need "closedReason"`);
    if (e.added && !/^\d{4}-\d{2}-\d{2}$/.test(e.added)) errors.push(`${where}: added must be YYYY-MM-DD`);
    if (e.id) { if (ids.has(e.id)) errors.push(`${where}: duplicate id`); ids.add(e.id); }
    if (e.evidence && !/^https?:\/\//.test(e.evidence) && !exists(e.evidence)) errors.push(`${where}: evidence path "${e.evidence}" does not exist`);
  }
  return errors;
}
