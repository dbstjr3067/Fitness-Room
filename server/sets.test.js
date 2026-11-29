// @vitest-environment node
// Hevy-style logs: every set has its own weight and reps; 5x5 / GVT / HST fix sets × reps.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import request from 'supertest';
import { createApp } from './app.js';
import { openDb } from './db.js';

// Save a day and mark it 작성 완료 (only finished days count as workout days).
const finish = async (agent, date, body) => {
  const r = await agent.put(`/api/workouts/${date}`).send(body);
  if (r.status !== 200) return r;
  return agent.post(`/api/workouts/${date}/complete`);
};

let db;
let app;
const uploadDir = mkdtempSync(join(tmpdir(), 'fr-sets-'));
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  db = openDb(':memory:');
  app = createApp({ db, env: {}, ai: null, uploadDir });
});

let n = 0;
async function newUser() {
  const agent = request.agent(app);
  await agent.post('/api/auth/register').send({ username: `sets_${++n}`, password: 'password123' });
  return agent;
}
const sets = (...pairs) => pairs.map(([weight, reps]) => ({ weight, reps }));
const put = (agent, date, entries) => agent.put(`/api/workouts/${date}`).send({ entries });

describe('sets with their own weight and reps', () => {
  test('stored as a list with the top set as summary', async () => {
    const agent = await newUser();
    const r = await put(agent, '2026-11-20', [
      { exercise: 'bench_press', unit: 'kg', setList: sets([60, 8], [70, 4], [70, 5], [50, 12]), rating: 3, program: null },
    ]);
    expect(r.status).toBe(200);
    expect(r.body.workout.entries[0]).toMatchObject({
      setList: sets([60, 8], [70, 4], [70, 5], [50, 12]),
      weight: 70,
      reps: 5,
      sets: 4,
    });
  });

  test('older clients sending weight × sets × reps still work', async () => {
    const agent = await newUser();
    const r = await put(agent, '2026-11-20', [{ exercise: 'squat', weight: 100, unit: 'kg', sets: 3, reps: 5, rating: 3, program: null }]);
    expect(r.body.workout.entries[0].setList).toEqual(sets([100, 5], [100, 5], [100, 5]));
  });

  test('limits and types', async () => {
    const agent = await newUser();
    const one = (setList) => put(agent, '2026-11-20', [{ exercise: 'squat', unit: 'kg', setList, program: null }]);
    expect((await one(Array(31).fill({ weight: 60, reps: 5 }))).status).toBe(400);
    expect((await one(sets([1001, 5]))).status).toBe(400);
    expect((await one(sets([60, 5.5]))).status).toBe(400);
    expect((await one(sets([60, 201]))).status).toBe(400);
    expect((await one([{ weight: '60', reps: 5 }])).status).toBe(400);
    expect((await one([null])).status).toBe(400);
    expect((await one('5x5')).status).toBe(400);
    expect((await one([])).status).toBe(200);
  });

  test('5x5 / GVT / HST keep their sets × reps; only weights change', async () => {
    const agent = await newUser();
    const prog = (exercise, program, setList) => put(agent, '2026-11-20', [{ exercise, unit: 'kg', setList, rating: 3, program }]);
    const five = (w) => Array(5).fill({ weight: w, reps: 5 });
    expect((await prog('squat', 'stronglifts5x5', [...five(100).slice(0, 4), { weight: 95, reps: 5 }])).status).toBe(200);
    expect((await prog('squat', 'stronglifts5x5', five(100).slice(0, 4))).status).toBe(400);
    expect((await prog('squat', 'stronglifts5x5', [...five(100).slice(0, 4), { weight: 100, reps: 3 }])).body.error).toMatch(/세트 수와 횟수/);
    // deadlift: 5 sets, each 1–5 reps
    expect((await prog('deadlift', 'stronglifts5x5', five(140))).status).toBe(200);
    expect((await prog('deadlift', 'stronglifts5x5', [...five(140).slice(0, 3), { weight: 140, reps: 4 }, { weight: 140, reps: 1 }])).status).toBe(200);
    expect((await prog('deadlift', 'stronglifts5x5', sets([140, 5]))).status).toBe(400);
    expect((await prog('deadlift', 'stronglifts5x5', [...five(140).slice(0, 4), { weight: 140, reps: 6 }])).status).toBe(400);
    expect((await prog('deadlift', 'stronglifts5x5', [...five(140).slice(0, 4), { weight: 140, reps: 0 }])).status).toBe(400);
    expect((await prog('bench_press', 'gvt', Array(10).fill({ weight: 60, reps: 10 }))).status).toBe(200);
    expect((await prog('bench_press', 'gvt', Array(10).fill({ weight: 60, reps: 8 }))).status).toBe(400);
    expect((await prog('leg_press', 'hst', sets([150, 10], [160, 10]))).status).toBe(200);
    expect((await prog('leg_press', 'hst', sets([150, 10], [160, 8]))).status).toBe(400);
  });

  test('a program entry saved before the rule can still be saved with new weights', async () => {
    const agent = await newUser();
    // stored the old way: 3 × 8 in the 5x5 group
    const wid = Number(db.prepare("INSERT INTO workouts (user_id, date) VALUES (1, '2026-11-01')").run().lastInsertRowid);
    db.prepare(
      "INSERT INTO workout_entries (workout_id, exercise, weight, unit, sets, reps, program, set_list) VALUES (?, 'squat', 100, 'kg', 3, 8, 'stronglifts5x5', ?)",
    ).run(wid, JSON.stringify(Array(3).fill({ weight: 100, reps: 8 })));
    const r = await put(agent, '2026-11-01', [{ exercise: 'squat', unit: 'kg', setList: sets([105, 8], [105, 8], [105, 8]), program: 'stronglifts5x5' }]);
    expect(r.status).toBe(200);
    // but not into another shape
    expect((await put(agent, '2026-11-01', [{ exercise: 'squat', unit: 'kg', setList: sets([105, 8]), program: 'stronglifts5x5' }])).status).toBe(400);
  });

  test('volume and achievements use every set', async () => {
    const agent = await newUser();
    await finish(agent, '2026-11-18', { entries: [{ exercise: 'squat', unit: 'kg', setList: sets([100, 5]), rating: 3, program: null }] });
    const r = await finish(agent, '2026-11-20', {
      entries: [{ exercise: 'squat', unit: 'kg', setList: sets([80, 10], [110, 3]), rating: 3, program: null }],
    });
    expect(r.body.achievements.map((a) => a.key)).toContain('pr:squat:110');
  });
});

describe('migration to version 6', () => {
  test('old entries become identical sets; cardio has none', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'fr-v5-')), 'app.db');
    const v5 = openDb(file);
    v5.exec(`
      INSERT INTO users (display_name) VALUES ('옛사용자');
      INSERT INTO workouts (user_id, date) VALUES (1, '2026-10-01');
      INSERT INTO workout_entries (workout_id, exercise, weight, sets, reps) VALUES (1, 'squat', 100, 3, 5), (1, 'bench_press', 60, 0, 10);
      INSERT INTO workout_entries (workout_id, exercise, weight, sets, reps, metrics) VALUES (1, 'outdoor_run', 0, 0, 0, '{"time":30}');
      UPDATE workout_entries SET set_list = NULL;
      PRAGMA user_version = 5;
    `);
    v5.close();
    const db6 = openDb(file);
    expect(db6.prepare('PRAGMA user_version').get().user_version).toBe(8);
    const rows = db6.prepare('SELECT exercise, set_list FROM workout_entries ORDER BY id').all();
    expect(JSON.parse(rows[0].set_list)).toEqual(sets([100, 5], [100, 5], [100, 5]));
    expect(JSON.parse(rows[1].set_list)).toEqual([]);
    expect(rows[2].set_list).toBeNull();
  });
});
