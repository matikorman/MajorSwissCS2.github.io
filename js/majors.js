// Majors → stages. Shared by the public page and the admin portal.
export const STAGES = [1, 2, 3];
export const TEAMS_PER_MAJOR = 32;
export const DEFAULT_MAJOR = { id: 'singapore-2026', name: 'PGL Singapore 2026', teams: [], activeStage: 1 };

export const stageDocId = (majorId, n) => `${majorId}:stage-${n}`;

// Automatic page titles from the tab names: "PGL Singapore 2026" + Stage 2 →
// "PGL MAJOR 2026" / "SINGAPORE" / "STAGE 2". Any header text typed in the admin overrides these.
export function autoHeader(major, n) {
  const words = String(major?.name || '').trim().split(/\s+/).filter(Boolean);
  const year = words.find(w => /^\d{4}$/.test(w));
  const org = words[0] && words[0] !== year ? words[0] : '';
  const place = words.filter(w => w !== year && w !== org && !/^major$/i.test(w)).join(' ');
  const line1 = org && year ? `${org} MAJOR ${year}` : (org || year || '');
  return { line1: line1.toUpperCase(), line2: place.toUpperCase(), stage: `STAGE ${n}` };
}
export function headerFor(state, major, n) {
  const a = autoHeader(major, n), h = state?.header || {};
  return { line1: h.line1 || a.line1, line2: h.line2 || a.line2, stage: h.stage || a.stage };
}

/**
 * Load the majors list. Before the first admin visit it doesn't exist yet: the old single bracket
 * (document 'stage-1') becomes PGL Singapore 2026, filed under the stage its header names ("STAGE 2" → stage 2).
 * With migrate = true (admin, signed in) that is saved; the public page only reads it.
 */
export async function loadIndex(store, { migrate = false } = {}) {
  const idx = await store.loadDoc('majors');
  if (idx?.majors?.length) return idx;
  const legacy = await store.loadDoc('stage-1');
  const n = Math.min(3, Math.max(1, Number(String(legacy?.header?.stage || '').match(/\d/)?.[0]) || 1));
  const fresh = { majors: [{ ...DEFAULT_MAJOR, teams: (legacy?.teams || []).map(t => t.id), activeStage: n }] };
  if (migrate) {
    if (legacy && !(await store.loadDoc(stageDocId(DEFAULT_MAJOR.id, n)))) await store.saveDoc(stageDocId(DEFAULT_MAJOR.id, n), legacy);
    await store.saveDoc('majors', fresh);
    return fresh;
  }
  return { ...fresh, legacy: legacy ? { stage: n, state: legacy } : null };
}

export const newMajorId = () => `major-${Date.now().toString(36)}`;
