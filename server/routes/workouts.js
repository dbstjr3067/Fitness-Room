// 운동일지, 루틴, 몸무게, 현황 data.
import express from 'express';
import { addDays } from '../../src/shared/date.js';
import { transaction } from '../db.js';
import { PROGRAM_IDS } from '../../src/shared/extensions.js';
import { EXERCISES, canUseInProgram, cardioMetricsOf, isCardio } from '../../src/shared/exercises.js';
import { CARDIO_METRICS, metricError } from '../../src/shared/cardio.js';
import { MAX_SETS, entrySets, summarizeSets } from '../../src/shared/sets.js';
import { followsProgram } from '../../src/shared/programs.js';
import {
  activeRoutine,
  checkWeightAchievement,
  checkWorkoutAchievements,
  isDate,
  loadBodyWeights,
  loadRoutines,
  loadWorkouts,
  localToday,
  saveRoutineDays,
} from '../data.js';

const EXERCISE_RE = /^[a-z0-9_]{1,60}$/;
const CATALOG_IDS = new Set(EXERCISES.map((e) => e.id));

const bad = (res, msg) => res.status(400).json({ error: msg });
const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const isOptText = (v) => v === undefined || v === null || typeof v === 'string';

function validProgram(p) {
  return p === null || p === undefined || PROGRAM_IDS.includes(p);
}

/**
 * Which exercise ids may be saved: 'known' = catalog or the user's own custom exercise;
 * 'legacy' = anything else that is already stored in the same day/routine (e.g. a custom exercise
 * deleted since), kept as it was. Other ids are refused (null).
 */
export function exerciseKinds(db, userId, storedIds = []) {
  const own = new Set(db.prepare('SELECT id FROM custom_exercises WHERE user_id = ?').all(userId).map((r) => `c${r.id}`));
  const stored = new Set(storedIds);
  return (id) => (CATALOG_IDS.has(id) || own.has(id) ? 'known' : stored.has(id) ? 'legacy' : null);
}

const anyKnown = () => 'known';

// Legacy entries keep their stored shape: measured values make them a 유산소 entry.
const storedAsCardio = (e, kind) => (kind === 'legacy' ? e.metrics !== undefined && e.metrics !== null : isCardio(e.exercise));

/** A sent set list: up to 30 sets of { weight 0–1000, reps 0–200 (whole) }. */
function validateSetList(list) {
  if (!Array.isArray(list) || list.length > MAX_SETS) return `세트는 ${MAX_SETS}개까지 기록할 수 있습니다`;
  for (const s of list) {
    if (!isObject(s)) return '세트 형식이 올바르지 않습니다';
    if (typeof s.weight !== 'number' || !(s.weight >= 0 && s.weight <= 1000)) return '무게는 0~1000 사이여야 합니다';
    if (!Number.isInteger(s.reps) || s.reps < 0 || s.reps > 200) return '반복 횟수는 0~200 사이여야 합니다';
  }
  return null;
}

// the shape (reps of each set) of a stored program entry; its weights may change freely
const setsKey = (list) => JSON.stringify(list.map((s) => s.reps));

/**
 * storedPrograms: "exercise|program" → set shapes already saved for that day; an old entry that doesn't
 * follow today's fixed sets × reps (saved before the rule) can still be saved with new weights.
 */
export function validateEntries(entries, kindOf = anyKnown, storedPrograms = new Map()) {
  if (!Array.isArray(entries) || entries.length > 30) return '종목은 30개까지 기록할 수 있습니다';
  for (const e of entries) {
    if (!isObject(e) || typeof e.exercise !== 'string' || !EXERCISE_RE.test(e.exercise)) return '종목이 올바르지 않습니다';
    const kind = kindOf(e.exercise);
    if (!kind) return '없는 종목입니다';
    if (!(e.rating === null || e.rating === undefined || [1, 2, 3, 4].includes(e.rating))) return '수행만족도는 1~4입니다';
    if (e.program && kind === 'known' && !canUseInProgram(e.exercise)) return '유산소와 맨몸운동은 프로그램 묶음에 넣을 수 없습니다';
    if (storedAsCardio(e, kind)) {
      const err = validateMetrics(kind === 'legacy' ? null : e.exercise, e.metrics);
      if (err) return err;
      continue;
    }
    if (e.metrics !== undefined && e.metrics !== null) return '측정 항목은 유산소 종목에만 기록할 수 있습니다';
    if (!['kg', 'lbs'].includes(e.unit)) return '단위가 올바르지 않습니다';
    if (e.setList !== undefined) {
      const err = validateSetList(e.setList);
      if (err) return err;
    } else {
      // older clients: one weight × sets × reps
      if (typeof e.weight !== 'number' || !(e.weight >= 0 && e.weight <= 1000)) return '무게는 0~1000 사이여야 합니다';
      if (!Number.isInteger(e.sets) || e.sets < 0 || e.sets > MAX_SETS) return `세트는 0~${MAX_SETS} 사이여야 합니다`;
      if (!Number.isInteger(e.reps) || e.reps < 0 || e.reps > 200) return '반복 횟수는 0~200 사이여야 합니다';
    }
    if (!validProgram(e.program)) return '프로그램이 올바르지 않습니다';
    // 5x5 / GVT / HST fix the sets and reps; only the weights are the user's
    if (e.program && kind === 'known' && !followsProgram(e.program, e.exercise, entrySets(e))) {
      const unchanged = storedPrograms.get(`${e.exercise}|${e.program}`)?.has(setsKey(entrySets(e)));
      if (!unchanged) return '프로그램 종목은 세트 수와 횟수를 바꿀 수 없습니다';
    }
  }
  return null;
}

/** exercise null = any known metric (legacy entries). */
function validateMetrics(exercise, metrics) {
  if (metrics === undefined || metrics === null) return null;
  if (!isObject(metrics)) return '측정 항목 형식이 올바르지 않습니다';
  const allowed = exercise === null ? null : cardioMetricsOf(exercise);
  for (const [k, v] of Object.entries(metrics)) {
    if (!Object.hasOwn(CARDIO_METRICS, k) || (allowed && !allowed.includes(k))) return '이 종목에서 기록하지 않는 측정 항목입니다';
    const err = metricError(k, v);
    if (err) return err;
  }
  return null;
}

/**
 * Row values to store: cardio keeps only its measured values; weights keep the set list
 * plus its summary (top set weight/reps and the number of sets) for quick reads.
 */
export function entryRow(e, kind = 'known') {
  if (storedAsCardio(e, kind)) {
    const allowed = kind === 'legacy' ? Object.keys(e.metrics).filter((k) => Object.hasOwn(CARDIO_METRICS, k)) : cardioMetricsOf(e.exercise);
    const metrics = Object.fromEntries(allowed.filter((k) => typeof e.metrics?.[k] === 'number').map((k) => [k, e.metrics[k]]));
    return { weight: 0, unit: 'kg', sets: 0, reps: 0, metrics: JSON.stringify(metrics), program: null, setList: null };
  }
  const list = entrySets(e).map((s) => ({ weight: s.weight, reps: s.reps }));
  const top = summarizeSets(list);
  return { ...top, unit: e.unit, metrics: null, program: e.program || null, setList: JSON.stringify(list) };
}

export function validateRoutineDays(days, kindOf = anyKnown) {
  if (!isObject(days)) return '루틴 형식이 올바르지 않습니다';
  for (const [wd, day] of Object.entries(days)) {
    if (!/^[0-6]$/.test(wd)) return '요일이 올바르지 않습니다';
    if (!isObject(day)) return '루틴 형식이 올바르지 않습니다';
    if (day.splitName !== undefined && day.splitName !== null && (typeof day.splitName !== 'string' || day.splitName.length > 40)) {
      return '분할명은 40자 이하여야 합니다';
    }
    if (!Array.isArray(day.exercises) || day.exercises.length > 20) return '하루 종목은 20개까지입니다';
    for (const e of day.exercises) {
      if (!isObject(e) || typeof e.exercise !== 'string' || !EXERCISE_RE.test(e.exercise) || !validProgram(e.program)) {
        return '루틴 종목이 올바르지 않습니다';
      }
      const kind = kindOf(e.exercise);
      if (!kind) return '없는 종목입니다';
      if (e.program && kind === 'known' && !canUseInProgram(e.exercise)) return '유산소와 맨몸운동은 프로그램 묶음에 넣을 수 없습니다';
    }
  }
  return null;
}

function cleanDays(days) {
  const out = {};
  for (const [wd, day] of Object.entries(days)) {
    out[wd] = {
      splitName: (day.splitName || '').trim(),
      exercises: day.exercises.map((e) => ({ exercise: e.exercise, program: e.program || null })),
    };
  }
  return out;
}

function storedProgramSets(db, userId, date) {
  const out = new Map();
  const rows = db
    .prepare(
      `SELECT e.exercise, e.program, e.set_list, e.weight, e.sets, e.reps FROM workout_entries e JOIN workouts w ON w.id = e.workout_id
       WHERE w.user_id = ? AND w.date = ? AND e.program IS NOT NULL`,
    )
    .all(userId, date);
  for (const r of rows) {
    const list = r.set_list ? JSON.parse(r.set_list) : entrySets(r);
    const k = `${r.exercise}|${r.program}`;
    if (!out.has(k)) out.set(k, new Set());
    out.get(k).add(setsKey(list));
  }
  return out;
}

function storedDayExercises(db, userId, date) {
  return db
    .prepare('SELECT DISTINCT e.exercise FROM workout_entries e JOIN workouts w ON w.id = e.workout_id WHERE w.user_id = ? AND w.date = ?')
    .all(userId, date)
    .map((r) => r.exercise);
}

function storedRoutineExercises(db, routineId) {
  return db
    .prepare('SELECT exercises FROM routine_days WHERE routine_id = ?')
    .all(routineId)
    .flatMap((d) => JSON.parse(d.exercises).map((e) => e.exercise));
}

export function workoutRoutes(ctx) {
  const { db } = ctx;
  const r = express.Router();
  r.use(['/status', '/workouts', '/bodyweights', '/routines'], ctx.requireUser);

  // ---- status (현황) ----
  r.get('/status', (req, res) => {
    const routine = activeRoutine(db, req.user.id);
    res.json({
      workouts: loadWorkouts(db, req.user.id),
      routine: routine ? routine.days : {},
      routineName: routine?.name || null,
      routineSince: routine?.activatedAt || null,
      bodyWeights: loadBodyWeights(db, req.user.id),
    });
  });

  // ---- workouts ----
  r.get('/workouts', (req, res) => {
    const { from, to } = req.query;
    if ((from && !isDate(from)) || (to && !isDate(to))) return bad(res, '날짜 형식이 올바르지 않습니다');
    res.json({ workouts: loadWorkouts(db, req.user.id, { from, to }).reverse() });
  });

  r.get('/workouts/:date', (req, res) => {
    if (!isDate(req.params.date)) return bad(res, '날짜 형식이 올바르지 않습니다');
    const [w] = loadWorkouts(db, req.user.id, { from: req.params.date, to: req.params.date });
    res.json({ workout: w || null });
  });

  r.put('/workouts/:date', (req, res) => {
    const { date } = req.params;
    if (!isDate(date)) return bad(res, '날짜 형식이 올바르지 않습니다');
    const b = req.body || {};
    if (!isOptText(b.splitName) || !isOptText(b.memo)) return bad(res, '형식이 올바르지 않습니다');
    const splitName = (b.splitName || '').trim();
    const memo = b.memo || '';
    const entries = b.entries ?? [];
    if (splitName.length > 40) return bad(res, '운동명은 40자 이하여야 합니다');
    if (memo.length > 2000) return bad(res, '메모는 2000자 이하여야 합니다');
    const uid = req.user.id;
    const kindOf = exerciseKinds(db, uid, storedDayExercises(db, uid, date));
    const err = validateEntries(entries, kindOf, storedProgramSets(db, uid, date));
    if (err) return bad(res, err);

    transaction(db, () => {
      const existing = db.prepare('SELECT id FROM workouts WHERE user_id = ? AND date = ?').get(uid, date);
      if (!entries.length && !memo.trim() && !splitName) {
        if (existing) db.prepare('DELETE FROM workouts WHERE id = ?').run(existing.id);
        return;
      }
      let id = existing?.id;
      if (id) {
        db.prepare('UPDATE workouts SET split_name = ?, memo = ? WHERE id = ?').run(splitName, memo, id);
        db.prepare('DELETE FROM workout_entries WHERE workout_id = ?').run(id);
      } else {
        id = db.prepare('INSERT INTO workouts (user_id, date, split_name, memo) VALUES (?, ?, ?, ?)').run(uid, date, splitName, memo)
          .lastInsertRowid;
      }
      const ins = db.prepare(
        'INSERT INTO workout_entries (workout_id, exercise, weight, unit, sets, reps, rating, program, position, metrics, set_list) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      );
      entries.forEach((e, i) => {
        const row = entryRow(e, kindOf(e.exercise));
        ins.run(id, e.exercise, row.weight, row.unit, row.sets, row.reps, e.rating ?? null, row.program, i, row.metrics, row.setList);
      });
      // a finished day with every exercise removed is no longer a workout day
      if (!entries.length) db.prepare('UPDATE workouts SET completed_at = NULL WHERE id = ?').run(id);
    });
    const [w] = loadWorkouts(db, uid, { from: date, to: date });
    // achievements come with 작성 완료; edits of a finished day can still set a new record
    const achievements = w?.completed ? checkWorkoutAchievements(db, uid, date) : [];
    res.json({ workout: w || null, achievements });
  });

  // ---- 작성 완료 / 되돌리기: only finished days count as workout days ----
  r.post('/workouts/:date/complete', (req, res) => {
    const { date } = req.params;
    if (!isDate(date)) return bad(res, '날짜 형식이 올바르지 않습니다');
    // a day that hasn't come yet can't be done (one day of slack for time zones)
    if (date > addDays(localToday(null), 1)) return bad(res, '아직 오지 않은 날은 완료할 수 없습니다');
    const uid = req.user.id;
    const [w] = loadWorkouts(db, uid, { from: date, to: date });
    if (!w) return res.status(404).json({ error: '운동일지를 찾을 수 없습니다' });
    if (!w.entries.length) return bad(res, '운동을 하나 이상 기록해야 완료할 수 있습니다');
    if (!w.completed) db.prepare("UPDATE workouts SET completed_at = datetime('now') WHERE id = ?").run(w.id);
    const achievements = checkWorkoutAchievements(db, uid, date);
    const [done] = loadWorkouts(db, uid, { from: date, to: date });
    res.json({ workout: done, achievements });
  });

  r.delete('/workouts/:date/complete', (req, res) => {
    const { date } = req.params;
    if (!isDate(date)) return bad(res, '날짜 형식이 올바르지 않습니다');
    const changes = db.prepare('UPDATE workouts SET completed_at = NULL WHERE user_id = ? AND date = ?').run(req.user.id, date).changes;
    if (!changes) return res.status(404).json({ error: '운동일지를 찾을 수 없습니다' });
    const [w] = loadWorkouts(db, req.user.id, { from: date, to: date });
    res.json({ workout: w });
  });

  r.delete('/workouts/:date', (req, res) => {
    if (!isDate(req.params.date)) return bad(res, '날짜 형식이 올바르지 않습니다');
    db.prepare('DELETE FROM workouts WHERE user_id = ? AND date = ?').run(req.user.id, req.params.date);
    res.json({ ok: true });
  });

  // ---- body weight (WeightTrack) ----
  r.put('/bodyweights/:date', (req, res) => {
    if (!isDate(req.params.date)) return bad(res, '날짜 형식이 올바르지 않습니다');
    const kg = req.body?.kg;
    if (typeof kg !== 'number' || !(kg >= 20 && kg <= 300)) return bad(res, '몸무게는 20~300kg 사이여야 합니다');
    db.prepare('INSERT OR REPLACE INTO body_weights (user_id, date, kg) VALUES (?, ?, ?)').run(
      req.user.id,
      req.params.date,
      Math.round(kg * 10) / 10,
    );
    const achievements = checkWeightAchievement(db, req.user.id);
    res.json({ bodyWeights: loadBodyWeights(db, req.user.id), achievements });
  });

  r.delete('/bodyweights/:date', (req, res) => {
    if (!isDate(req.params.date)) return bad(res, '날짜 형식이 올바르지 않습니다');
    db.prepare('DELETE FROM body_weights WHERE user_id = ? AND date = ?').run(req.user.id, req.params.date);
    res.json({ bodyWeights: loadBodyWeights(db, req.user.id) });
  });

  // ---- routines ----
  const ownRoutine = (req, res) => {
    const row = db.prepare('SELECT * FROM routines WHERE id = ? AND user_id = ?').get(Number(req.params.id), req.user.id);
    if (!row) res.status(404).json({ error: '루틴을 찾을 수 없습니다' });
    return row;
  };

  // routineId: the routine being edited (its stored exercises stay allowed).
  const readRoutineBody = (req, res, routineId = null) => {
    const raw = req.body?.name;
    const name = typeof raw === 'string' ? raw.trim() : '';
    if (!name || name.length > 30) return bad(res, '루틴 이름은 1~30자여야 합니다') && null;
    const stored = routineId ? storedRoutineExercises(db, routineId) : [];
    const err = validateRoutineDays(req.body?.days, exerciseKinds(db, req.user.id, stored));
    if (err) return bad(res, err) && null;
    return { name, days: cleanDays(req.body.days) };
  };

  r.get('/routines', (req, res) => res.json({ routines: loadRoutines(db, req.user.id) }));

  r.post('/routines', (req, res) => {
    const body = readRoutineBody(req, res);
    if (!body) return;
    const count = db.prepare('SELECT COUNT(*) AS n FROM routines WHERE user_id = ?').get(req.user.id).n;
    if (count >= 20) return bad(res, '루틴은 20개까지 저장할 수 있습니다');
    transaction(db, () => {
      const hasActive = db.prepare('SELECT 1 FROM routines WHERE user_id = ? AND is_active = 1').get(req.user.id);
      const id = db
        .prepare('INSERT INTO routines (user_id, name, is_active, activated_at) VALUES (?, ?, ?, ?)')
        .run(req.user.id, body.name, hasActive ? 0 : 1, hasActive ? null : localToday(req.body?.today)).lastInsertRowid;
      saveRoutineDays(db, id, body.days);
    });
    res.status(201).json({ routines: loadRoutines(db, req.user.id) });
  });

  r.put('/routines/:id', (req, res) => {
    const row = ownRoutine(req, res);
    if (!row) return;
    const body = readRoutineBody(req, res, row.id);
    if (!body) return;
    transaction(db, () => {
      db.prepare('UPDATE routines SET name = ? WHERE id = ?').run(body.name, row.id);
      saveRoutineDays(db, row.id, body.days);
    });
    res.json({ routines: loadRoutines(db, req.user.id) });
  });

  r.post('/routines/:id/activate', (req, res) => {
    const row = ownRoutine(req, res);
    if (!row) return;
    if (!row.is_active) {
      transaction(db, () => {
        db.prepare('UPDATE routines SET is_active = 0 WHERE user_id = ?').run(req.user.id);
        db.prepare('UPDATE routines SET is_active = 1, activated_at = ? WHERE id = ?').run(localToday(req.body?.today), row.id);
      });
    }
    res.json({ routines: loadRoutines(db, req.user.id) });
  });

  r.delete('/routines/:id', (req, res) => {
    const row = ownRoutine(req, res);
    if (!row) return;
    db.prepare('DELETE FROM routines WHERE id = ?').run(row.id);
    res.json({ routines: loadRoutines(db, req.user.id) });
  });

  return r;
}
