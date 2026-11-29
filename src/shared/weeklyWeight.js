// 주간 평균 체중: daily weigh-ins swing by 1–3 kg (water, glycogen, food in the gut, sodium, menstrual cycle,
// post-workout inflammation) while real fat loss is ~50–150 g a day. Averaging a week (Mon–Sun) smooths that
// noise; comparing week to week shows the trend. Healthy fat loss is 0.5–1% of body weight per week; faster
// than 1% is linked to muscle loss (Garrow & Summerbell 1995). Most of the first week's loss is water/glycogen.
import { addDays, startOfWeek } from './date.js';

export const HEALTHY_MIN_PCT = 0.5; // % of body weight per week
export const HEALTHY_MAX_PCT = 1;
const FLAT_PCT = 0.1; // smaller changes than this read as "유지"
export const MIN_DAYS_FOR_TREND = 3; // a week with fewer weigh-ins is too noisy to judge on its own

const round2 = (n) => Math.round(n * 100) / 100;

/**
 * One row per Monday-started week that has weigh-ins, oldest first, through `today`'s week.
 * Rows: { weekStart, avg (kg, unrounded), count, entries: [{ date, kg }] }.
 */
export function weeklyAverages(bodyWeights, { today, weeks = 12 } = {}) {
  const first = addDays(startOfWeek(today), -7 * (weeks - 1));
  const byWeek = new Map();
  for (const b of bodyWeights || []) {
    if (!b || typeof b.kg !== 'number' || !Number.isFinite(b.kg) || b.date > today || b.date < first) continue;
    const ws = startOfWeek(b.date);
    if (!byWeek.has(ws)) byWeek.set(ws, []);
    byWeek.get(ws).push({ date: b.date, kg: b.kg });
  }
  return [...byWeek.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([weekStart, entries]) => {
      entries.sort((a, b) => (a.date < b.date ? -1 : 1));
      return { weekStart, avg: entries.reduce((s, e) => s + e.kg, 0) / entries.length, count: entries.length, entries };
    });
}

/**
 * Rate of change between two weekly averages, judged against the healthy 0.5–1%/week range.
 * goal: 'lose' | 'gain' | null (from the goal weight). Returns
 * { diff (kg), pct (% of last week's average, signed), rate: 'fast' | 'healthy' | 'slow' | 'flat' | 'up' | 'down' }.
 */
export function judgeChange(prevAvg, curAvg, goal = 'lose') {
  const diff = curAvg - prevAvg;
  const pct = prevAvg > 0 ? (diff / prevAvg) * 100 : 0;
  let rate;
  if (Math.abs(pct) < FLAT_PCT) rate = 'flat';
  else if (goal === 'gain') rate = pct > 0 ? 'up' : 'down';
  else if (pct > 0) rate = 'up';
  else if (-pct > HEALTHY_MAX_PCT) rate = 'fast';
  else if (-pct >= HEALTHY_MIN_PCT) rate = 'healthy';
  else rate = 'slow';
  return { diff: round2(diff) === 0 ? 0 : diff, pct: Math.round(pct * 100) / 100, rate };
}

/**
 * Everything the card shows.
 * - thisWeek / lastWeek: averages of the current (maybe partial) week and the one before.
 * - compare: which two weeks are compared — this week vs last when this week has ≥ 3 weigh-ins,
 *   otherwise last week vs the week before (a 1–2 day "average" is just as noisy as a single weigh-in).
 * - healthy: the 0.5–1%/week loss range in kg for the current body weight.
 * - early: within the first 2 weeks of weighing (that loss is mostly water and glycogen).
 * - noise: today's weigh-in moved opposite to the weekly trend (show "오늘 숫자는 흔들려요").
 */
export function weeklyWeightSummary(bodyWeights, { today, goalKg = null, weeks = 12 } = {}) {
  const rows = weeklyAverages(bodyWeights, { today, weeks });
  if (!rows.length) return null;
  const thisStart = startOfWeek(today);
  const lastStart = addDays(thisStart, -7);
  const thisWeek = rows.find((r) => r.weekStart === thisStart) || null;
  const lastWeek = rows.find((r) => r.weekStart === lastStart) || null;
  const latest = rows.at(-1);
  const current = thisWeek || latest;
  const goal = goalKg === null || goalKg === undefined ? 'lose' : goalKg > current.avg ? 'gain' : 'lose';

  let compare = null;
  if (thisWeek && lastWeek && thisWeek.count >= MIN_DAYS_FOR_TREND) {
    compare = { from: lastWeek, to: thisWeek, ...judgeChange(lastWeek.avg, thisWeek.avg, goal) };
  } else if (lastWeek) {
    const before = rows.find((r) => r.weekStart === addDays(lastStart, -7));
    if (before) compare = { from: before, to: lastWeek, ...judgeChange(before.avg, lastWeek.avg, goal) };
  }

  const sorted = [...(bodyWeights || [])].filter((b) => b.date <= today).sort((a, b) => (a.date < b.date ? -1 : 1));
  const early = sorted.length > 0 && sorted[0].date > addDays(today, -14);

  // today's number vs the previous weigh-in, against the weekly direction
  let noise = null;
  const t = sorted.at(-1);
  const prev = sorted.at(-2);
  if (compare && t?.date === today && prev && compare.rate !== 'flat') {
    const dayDiff = t.kg - prev.kg;
    if (Math.abs(dayDiff) >= 0.2 && Math.sign(dayDiff) !== Math.sign(compare.diff)) noise = { dayDiff };
  }

  return {
    rows,
    thisWeek,
    lastWeek,
    compare,
    goal,
    healthy: { minKg: (current.avg * HEALTHY_MIN_PCT) / 100, maxKg: (current.avg * HEALTHY_MAX_PCT) / 100 },
    early,
    noise,
  };
}

export const RATE_TEXT = {
  fast: '주당 1%보다 빨라요 · 근육 손실 위험',
  healthy: '건강한 감량 속도 (주당 0.5~1%)',
  slow: '느리지만 줄고 있어요',
  flat: '거의 그대로예요',
  up: '늘었어요',
  down: '줄었어요',
};
