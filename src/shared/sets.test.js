import { describe, expect, test } from 'vitest';
import { entrySets, setsText, setsVolumeKg, summarizeSets } from './sets.js';
import { followsProgram, programPlan } from './programs.js';
import { liftValueFromEntries } from './tiers.js';
import { volume } from './stats.js';

const s = (...pairs) => pairs.map(([weight, reps]) => ({ weight, reps }));

describe('sets', () => {
  test('old entries read as identical sets; the summary is the top set', () => {
    expect(entrySets({ weight: 60, sets: 3, reps: 8 })).toEqual(s([60, 8], [60, 8], [60, 8]));
    expect(summarizeSets(s([60, 8], [70, 4], [70, 6]))).toEqual({ weight: 70, reps: 6, sets: 3 });
    expect(summarizeSets([])).toEqual({ weight: 0, reps: 0, sets: 0 });
  });

  test('volume adds every set; lbs and assisted weights handled', () => {
    expect(setsVolumeKg({ unit: 'kg', setList: s([60, 8], [70, 4]) })).toBe(760);
    expect(volume({ unit: 'kg', setList: s([-20, 10], [100, 5]) })).toBe(500);
    expect(setsVolumeKg({ unit: 'lbs', setList: s([100, 10]) })).toBeCloseTo(453.6, 1);
  });

  test('summary text', () => {
    expect(setsText({ unit: 'kg', setList: s([100, 5], [100, 5], [100, 5], [100, 5], [100, 5]) })).toBe('100kg · 5×5');
    expect(setsText({ unit: 'kg', setList: s([60, 8], [70, 4], [65, 6]) })).toBe('3세트 · 최고 70kg×4');
  });

  test('tier 1RM looks at every set (a heavy triple beats the volume sets)', () => {
    const e = { exercise: 'bench_press', unit: 'kg', rating: 3, setList: s([60, 10], [100, 3]) };
    expect(liftValueFromEntries('bench_press', [e], 80)).toBe(110);
  });

  test('program shapes and the plan worked out ahead', () => {
    expect(followsProgram('stronglifts5x5', 'squat', s([100, 5], [100, 5], [100, 5], [100, 5], [95, 5]))).toBe(true);
    // 5x5 deadlift: 5 sets fixed, each set 1–5 reps
    expect(followsProgram('stronglifts5x5', 'deadlift', s([140, 5], [140, 5], [140, 4], [140, 3], [140, 1]))).toBe(true);
    expect(followsProgram('stronglifts5x5', 'deadlift', s([140, 5]))).toBe(false);
    expect(followsProgram('stronglifts5x5', 'deadlift', s([140, 5], [140, 5], [140, 5], [140, 5], [140, 6]))).toBe(false);
    expect(followsProgram('stronglifts5x5', 'deadlift', s([140, 5], [140, 5], [140, 5], [140, 5], [140, 0]))).toBe(false);
    // other 5x5 lifts keep exactly 5 reps
    expect(followsProgram('stronglifts5x5', 'squat', s([100, 5], [100, 5], [100, 5], [100, 5], [100, 4]))).toBe(false);
    expect(followsProgram('hst', 'squat', s([100, 5], [100, 10]))).toBe(false);
    expect(followsProgram(null, 'squat', s([1, 1]))).toBe(true);
    const workouts = [{ date: '2026-11-20', entries: [{ exercise: 'squat', unit: 'kg', weight: 100, sets: 5, reps: 5, rating: 3, program: 'stronglifts5x5' }] }];
    expect(programPlan(workouts, 'squat', 'stronglifts5x5', { date: '2026-11-22' })).toMatchObject({ sets: 5, reps: 5, kg: 102.5, kind: 'increase' });
    expect(programPlan([], 'deadlift', 'stronglifts5x5', { date: '2026-11-22' })).toMatchObject({ sets: 5, reps: 5, kg: null });
    // a deadlift set short of 5: the same weight next time, even when it felt fine
    const dl = (reps) => [
      { date: '2026-11-20', entries: [{ exercise: 'deadlift', unit: 'kg', weight: 140, setList: reps.map((r) => ({ weight: 140, reps: r })), rating: 3, program: 'stronglifts5x5' }] },
    ];
    expect(programPlan(dl([5, 5, 5, 4, 3]), 'deadlift', 'stronglifts5x5', { date: '2026-11-22' })).toMatchObject({ kg: 140, kind: 'keep' });
    expect(programPlan(dl([5, 5, 5, 5, 5]), 'deadlift', 'stronglifts5x5', { date: '2026-11-22' })).toMatchObject({ kg: 145, kind: 'increase' });
  });
});

describe('collapsed summary', () => {
  test('consistent reps read as sets × reps; one odd set is fine', async () => {
    const { setsSummary } = await import('./sets.js');
    const s = (...p) => p.map(([weight, reps]) => ({ weight, reps }));
    expect(setsSummary(s([60, 8], [60, 8], [60, 8], [60, 8]))).toBe('60kg · 4×8');
    expect(setsSummary(s([60, 8], [65, 8], [70, 8], [70, 6]))).toBe('60~70kg · 4×8');
    expect(setsSummary(s([60, 10], [65, 8], [70, 6], [75, 4]))).toBe('60~75kg · 4세트 (10/8/6/4회)');
    expect(setsSummary(s([NaN, 10], [NaN, 10], [NaN, 10]))).toBe('3×10');
    expect(setsSummary(s([100, 5]), 'lbs')).toBe('100lbs · 1×5');
    expect(setsSummary(s([60, 8], [60, 6]))).toBe('60kg · 2세트 (8/6회)');
    expect(setsSummary([])).toBe('세트 없음');
  });
});
