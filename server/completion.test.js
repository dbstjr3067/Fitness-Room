// @vitest-environment node
// 작성 완료: only finished days count as workout days.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import request from 'supertest';
import { createApp } from './app.js';
import { openDb } from './db.js';
import { addDays, todayStr } from '../src/shared/date.js';

let db;
let app;
const uploadDir = mkdtempSync(join(tmpdir(), 'fr-done-'));
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  db = openDb(':memory:');
  app = createApp({ db, env: {}, ai: null, uploadDir });
});

let n = 0;
async function newUser() {
  const agent = request.agent(app);
  const r = await agent.post('/api/auth/register').send({ username: `done_${++n}`, password: 'password123' });
  return { agent, user: r.body.user };
}
const squat = (w) => ({ exercise: 'squat', unit: 'kg', setList: [{ weight: w, reps: 5 }], rating: 3, program: null });
const day = (agent, date, body) => agent.put(`/api/workouts/${date}`).send(body);
const complete = (agent, date) => agent.post(`/api/workouts/${date}/complete`);

describe('작성 완료', () => {
  test('saving alone is a draft; finishing makes it count and brings achievements', async () => {
    const { agent } = await newUser();
    const saved = await day(agent, '2026-11-20', { entries: [squat(100)] });
    expect(saved.body.workout.completed).toBe(false);
    expect(saved.body.achievements).toEqual([]);
    const done = await complete(agent, '2026-11-20');
    expect(done.body.workout.completed).toBe(true);
    expect(done.body.achievements.map((a) => a.key)).toEqual(['first_workout']);
    // finishing again is harmless
    expect((await complete(agent, '2026-11-20')).body.achievements).toEqual([]);
  });

  test('되돌리기 takes it back out; an edit of a finished day keeps it finished', async () => {
    const { agent } = await newUser();
    await day(agent, '2026-11-20', { entries: [squat(100)] });
    await complete(agent, '2026-11-20');
    const edit = await day(agent, '2026-11-20', { entries: [squat(105)], memo: '수정' });
    expect(edit.body.workout.completed).toBe(true);
    const undo = await agent.delete('/api/workouts/2026-11-20/complete');
    expect(undo.body.workout.completed).toBe(false);
    expect((await agent.delete('/api/workouts/2026-11-01/complete')).status).toBe(404);
  });

  test('exceptions: nothing logged, no log, days still to come; removing every exercise un-finishes', async () => {
    const { agent } = await newUser();
    await day(agent, '2026-11-20', { entries: [], memo: '휴식' });
    expect((await complete(agent, '2026-11-20')).body.error).toMatch(/하나 이상/);
    expect((await complete(agent, '2026-11-21')).status).toBe(404);
    const future = addDays(todayStr(), 3);
    await day(agent, future, { entries: [squat(100)] });
    expect((await complete(agent, future)).body.error).toMatch(/아직 오지 않은 날/);
    expect((await complete(agent, 'tomorrow')).status).toBe(400);

    await day(agent, '2026-11-18', { entries: [squat(100)] });
    await complete(agent, '2026-11-18');
    const emptied = await day(agent, '2026-11-18', { entries: [], memo: '다 지웠음' });
    expect(emptied.body.workout.completed).toBe(false);
  });

  test('peeks and tier updates see finished days only', async () => {
    const { agent, user } = await newUser();
    const other = request.agent(app);
    await other.post('/api/auth/register').send({ username: `peek_${n}`, password: 'password123' });
    await day(agent, '2026-11-18', { entries: [squat(100)] });
    await day(agent, '2026-11-19', { entries: [squat(110)] });
    await complete(agent, '2026-11-19');
    const peek = await other.get(`/api/users/${user.id}`);
    expect(peek.body.workouts.map((w) => w.date)).toEqual(['2026-11-19']);

    await agent.put('/api/me/extensions/tier').send({ enabled: true });
    await agent.put('/api/tiers/profile').send({ sex: 'male', bodyweight: 80 });
    const tiers = await agent.get(`/api/tiers?today=${todayStr()}`);
    const sq = tiers.body.records.find((r) => r.lift === 'squat');
    expect(sq.value).toBeCloseTo(110 * (1 + 5 / 30), 0); // from the finished 110, not the draft
  });

  test('migration 7 marks existing logs with exercises as finished', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'fr-v6-')), 'app.db');
    const v6 = openDb(file);
    v6.exec(`
      INSERT INTO users (display_name) VALUES ('옛사용자');
      INSERT INTO workouts (user_id, date, memo) VALUES (1, '2026-10-01', ''), (1, '2026-10-02', '메모만');
      INSERT INTO workout_entries (workout_id, exercise, weight, sets, reps) VALUES (1, 'squat', 100, 3, 5);
      UPDATE workouts SET completed_at = NULL;
      PRAGMA user_version = 6;
    `);
    v6.close();
    const db7 = openDb(file);
    expect(db7.prepare('PRAGMA user_version').get().user_version).toBe(8);
    expect(db7.prepare('SELECT date, completed_at FROM workouts ORDER BY date').all()).toEqual([
      { date: '2026-10-01', completed_at: '2026-10-01' },
      { date: '2026-10-02', completed_at: null },
    ]);
  });
});
