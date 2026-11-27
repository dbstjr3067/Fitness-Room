// Sets of one log entry (Hevy-style: every set has its own weight and reps).
// An entry stores `setList: [{ weight, reps }]` (weights in the entry's `unit`) and, for older code and quick
// summaries, the top set as `weight` / `reps` plus the number of sets as `sets`.
// Old entries without a list mean `sets` identical sets of `weight` × `reps`.

export const MAX_SETS = 30;
const LB_TO_KG = 0.45359237;

/** The entry's sets as [{ weight, reps }] (built from weight × sets × reps for old entries). */
export function entrySets(e) {
  if (Array.isArray(e?.setList)) return e.setList;
  const n = Math.max(0, Math.min(MAX_SETS, Math.floor(Number(e?.sets) || 0)));
  const weight = Number(e?.weight) || 0;
  const reps = Number(e?.reps) || 0;
  return Array.from({ length: n }, () => ({ weight, reps }));
}

/** Top set (heaviest; more reps wins a tie) and the set count, as stored next to the list. */
export function summarizeSets(list) {
  if (!list?.length) return { weight: 0, reps: 0, sets: 0 };
  let top = list[0];
  for (const s of list) if (s.weight > top.weight || (s.weight === top.weight && s.reps > top.reps)) top = s;
  return { weight: top.weight, reps: top.reps, sets: list.length };
}

/** Σ weight × reps in kg (assisted / negative weights count as 0). */
export function setsVolumeKg(e) {
  const k = e?.unit === 'lbs' ? LB_TO_KG : 1;
  return entrySets(e).reduce((sum, s) => sum + Math.max(0, Number(s.weight) || 0) * k * (Number(s.reps) || 0), 0);
}

const fmt = (n) => String(Math.round(n * 10) / 10);

/**
 * Short text for lists: "60kg · 5×5" when every set is the same, otherwise "3세트 · 최고 70kg×4".
 * `toUnit(weight, fromUnit)` converts a weight for display (defaults to the entry's own unit).
 */
export function setsText(e, { unit, toUnit } = {}) {
  const list = entrySets(e);
  if (!list.length) return '0세트';
  const show = (w) => (toUnit ? toUnit(w, e.unit) : w);
  const u = unit || e.unit || 'kg';
  const same = list.every((s) => s.weight === list[0].weight && s.reps === list[0].reps);
  if (same) return `${fmt(show(list[0].weight))}${u} · ${list.length}×${list[0].reps}`;
  const top = summarizeSets(list);
  return `${list.length}세트 · 최고 ${fmt(show(top.weight))}${u}×${top.reps}`;
}
