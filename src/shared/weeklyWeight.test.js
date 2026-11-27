import { describe, expect, test } from 'vitest';
import { judgeChange, weeklyAverages, weeklyWeightSummary } from './weeklyWeight.js';
import { dependents, getExtension } from './extensions.js';

const LB = 0.45359237;
// The article's example: a week of a 500 kcal deficit (Mon 2026-11-16 … Sun 11-22), weights in lbs.
const thisWeekLbs = [165.0, 164.4, 165.8, 165.2, 164.0, 164.6, 166.2];
const week = (mondayDay, lbs) => lbs.map((w, i) => ({ date: `2026-11-${String(mondayDay + i).padStart(2, '0')}`, kg: w * LB }));
// last week averaged 165.8 lbs, its Sunday was 165.4
const lastWeekLbs = [166.0, 165.6, 166.4, 165.8, 165.4, 166.0, 165.4];

describe('주간 평균 체중', () => {
  // (The article prints 164.9 for this week's average; the seven numbers actually average 165.03.)
  test('the article example: a +0.8 lb Sunday is really a −0.8 lb week', () => {
    const data = [...week(9, lastWeekLbs), ...week(16, thisWeekLbs)];
    const s = weeklyWeightSummary(data, { today: '2026-11-22' });
    expect(s.thisWeek.avg / LB).toBeCloseTo(165.03, 2);
    expect(s.lastWeek.avg / LB).toBeCloseTo(165.8, 2);
    expect(s.compare.diff / LB).toBeCloseTo(-0.77, 2);
    expect(s.compare.pct).toBeCloseTo(-0.47, 2);
    expect(s.compare.rate).toBe('slow'); // just under the 0.5%/week band
    // Sunday alone went up (165.4 → 166.2 vs Saturday 164.6): that's noise against the falling trend
    expect(s.noise.dayDiff / LB).toBeCloseTo(1.6, 1);
  });

  test('weeks start on Monday and count only days with weigh-ins', () => {
    const rows = weeklyAverages(
      [
        { date: '2026-11-15', kg: 80 }, // Sunday → previous week
        { date: '2026-11-16', kg: 79 },
        { date: '2026-11-18', kg: 78 },
        { date: '2026-11-30', kg: 70 }, // after today: ignored
      ],
      { today: '2026-11-20' },
    );
    expect(rows.map((r) => [r.weekStart, r.avg, r.count])).toEqual([
      ['2026-11-09', 80, 1],
      ['2026-11-16', 78.5, 2],
    ]);
  });

  test('a week with fewer than 3 weigh-ins compares the two weeks before it instead', () => {
    const data = [
      ...[0, 1, 2].map((i) => ({ date: `2026-11-0${2 + i}`, kg: 81 })),
      ...[0, 1, 2].map((i) => ({ date: `2026-11-${String(9 + i).padStart(2, '0')}`, kg: 80.4 })),
      { date: '2026-11-16', kg: 83 }, // a salty Monday, alone this week
    ];
    const s = weeklyWeightSummary(data, { today: '2026-11-16' });
    expect(s.compare.from.weekStart).toBe('2026-11-02');
    expect(s.compare.to.weekStart).toBe('2026-11-09');
    expect(s.compare.rate).toBe('healthy'); // −0.6 kg of 81 = −0.74%
  });

  test('rate bands: 0.5–1% healthy, >1% too fast, <0.5% slow, ±0.1% flat; gaining goals just say up/down', () => {
    expect(judgeChange(80, 79).rate).toBe('fast'); // −1.25%
    expect(judgeChange(80, 79.5).rate).toBe('healthy'); // −0.625%
    expect(judgeChange(80, 79.8).rate).toBe('slow'); // −0.25%
    expect(judgeChange(80, 79.95).rate).toBe('flat');
    expect(judgeChange(80, 80.5).rate).toBe('up');
    expect(judgeChange(60, 60.5, 'gain').rate).toBe('up');
    expect(judgeChange(60, 59.5, 'gain').rate).toBe('down');
    // the goal weight decides the direction
    const data = [...week(9, [130, 130, 130].map((x) => x)), ...week(16, [131, 131, 131])].map((b) => ({ ...b, kg: b.kg / LB / 2.2 }));
    expect(weeklyWeightSummary(data, { today: '2026-11-18', goalKg: 70 }).goal).toBe('gain');
  });

  test('healthy range in kg, the first two weeks flagged, empty data', () => {
    const s = weeklyWeightSummary([{ date: '2026-11-20', kg: 80 }], { today: '2026-11-20' });
    expect(s.healthy.minKg).toBeCloseTo(0.4);
    expect(s.healthy.maxKg).toBeCloseTo(0.8);
    expect(s.early).toBe(true);
    expect(s.compare).toBeNull();
    expect(weeklyWeightSummary([], { today: '2026-11-20' })).toBeNull();
    expect(weeklyWeightSummary([{ date: '2026-10-01', kg: 80 }, { date: '2026-11-20', kg: 79 }], { today: '2026-11-20' }).early).toBe(false);
  });

  test('extension needs WeightTrack and goes off with it', () => {
    expect(getExtension('weeklyavg').requires).toEqual(['weighttrack']);
    expect(dependents('weighttrack')).toContain('weeklyavg');
  });
});
