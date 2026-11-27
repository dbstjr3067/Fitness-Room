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

/**
 * Compact summary of an exercise's sets for the collapsed log row, e.g. "60kg · 4×8".
 * Reps: when every set (or, from 4 sets on, all but one) has the same reps → "(sets)×(reps)",
 * otherwise "4세트 (10/8/6/4회)".
 * Weight: one weight → "60kg", different weights → "60~70kg", none entered → nothing.
 * `list`: [{ weight, reps }] with numbers (NaN / null for empty cells).
 */
export function setsSummary(list, unit = 'kg') {
  const n = list.length;
  if (!n) return '세트 없음';
  const reps = list.map((s) => (Number.isFinite(s.reps) ? s.reps : null)).filter((r) => r !== null);
  const counts = new Map();
  for (const r of reps) counts.set(r, (counts.get(r) || 0) + 1);
  let mode = null;
  for (const [r, c] of counts) if (mode === null || c > counts.get(mode)) mode = r;
  const repsText =
    // all sets the same, or from 4 sets on, all but one
    mode !== null && (counts.get(mode) === n || (n >= 4 && counts.get(mode) >= n - 1))
      ? `${n}×${mode}`
      : reps.length
        ? `${n}세트 (${reps.join('/')}회)`
        : `${n}세트`;
  const weights = list.map((s) => s.weight).filter((w) => Number.isFinite(w) && w > 0);
  if (!weights.length) return repsText;
  const lo = Math.min(...weights);
  const hi = Math.max(...weights);
  const w = lo === hi ? `${fmt(lo)}${unit}` : `${fmt(lo)}~${fmt(hi)}${unit}`;
  return `${w} · ${repsText}`;
}
