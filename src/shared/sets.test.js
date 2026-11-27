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
    expect(followsProgram('stronglifts5x5', 'deadlift', s([140, 5]))).toBe(true);
    expect(followsProgram('hst', 'squat', s([100, 5], [100, 10]))).toBe(false);
    expect(followsProgram(null, 'squat', s([1, 1]))).toBe(true);
    const workouts = [{ date: '2026-11-20', entries: [{ exercise: 'squat', unit: 'kg', weight: 100, sets: 5, reps: 5, rating: 3, program: 'stronglifts5x5' }] }];
    expect(programPlan(workouts, 'squat', 'stronglifts5x5', { date: '2026-11-22' })).toMatchObject({ sets: 5, reps: 5, kg: 102.5, kind: 'increase' });
    expect(programPlan([], 'deadlift', 'stronglifts5x5', { date: '2026-11-22' })).toMatchObject({ sets: 1, reps: 5, kg: null });
  });
});
