import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initialTaskSession, readTaskSession, removeTaskAt, writeTaskSession} from '../src/lib/task-session';
import {evaluateCalendarTask} from '../src/components/Calendar/evaluation';
import {kb} from '../src/lib/data';
import {cases} from '../src/lib/data';

const demoToday = new Date(2026, 11, 2, 12);

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {return data.size;},
    clear: () => data.clear(),
    getItem: key => data.get(key) ?? null,
    key: index => [...data.keys()][index] ?? null,
    removeItem: key => data.delete(key),
    setItem: (key, value) => {data.set(key, value);},
  };
}

test('la sesión inicia con los tres casos en la semana actual y conserva sus resultados', () => {
  const session = initialTaskSession(demoToday);
  assert.equal(session.referenceDate, '2026-12-02');
  assert.deepEqual(session.dates, {0: '2026-12-03', 1: '2026-12-02', 2: '2026-12-03'});
  assert.equal(session.tasks[1].hechos.fecha_entrega.valor, 'sin_fecha');
  const outcomes = session.tasks.map(task => evaluateCalendarTask(kb, task, session.referenceDate!));
  const results = outcomes.map(outcome => outcome.status === 'evaluated' ? outcome.evaluation.result : null);
  assert.equal(results[0]?.recommendation?.cf, 0.72);
  assert.equal('prioridad_tarea' in results[0]!.initial, false);
  assert.equal(results[1]?.recommendation, null);
  assert.equal(results[2]?.inferred.length, 2);
  assert.deepEqual(results[2]?.steps.map(step => [step.regla, step.prioridad]), [['r7', 100], ['r2', 20]]);
});

test('la fecha y los cambios de hechos se conservan al volver a Prioridades', () => {
  const storage = memoryStorage();
  const session = initialTaskSession(demoToday);
  session.tasks[0].hechos.importancia = {...session.tasks[0].hechos.importancia, cf: 0.5};
  session.referenceDate = '2026-11-07';
  writeTaskSession(storage, session);
  const saved = readTaskSession(storage)!;
  assert.equal(saved.referenceDate, '2026-11-07');
  assert.equal(saved.tasks[0].hechos.importancia.cf, 0.5);
  const outcome = evaluateCalendarTask(kb, saved.tasks[0], saved.referenceDate!);
  assert.equal(outcome.status, 'evaluated');
});

test('una sesión corrupta se ignora y deja disponibles los casos originales', () => {
  const storage = memoryStorage();
  storage.setItem('task-priority-demo-session-v1', '{');
  assert.equal(readTaskSession(storage), null);
  assert.equal(initialTaskSession().tasks.length, 3);
});

test('una sesión antigua con solo una tarea recupera los casos sin perderla', () => {
  const storage = memoryStorage();
  const task = {...initialTaskSession(demoToday).tasks[0], caso: 'Tarea propia de diciembre'};
  storage.setItem('task-priority-demo-session-v1', JSON.stringify({tasks: [task], order: [0], dates: {0: '2026-12-02'}, focusDate: '2026-12-02'}));
  const session = readTaskSession(storage, demoToday)!;
  assert.equal(session.tasks.length, 4);
  assert.equal(session.tasks[3].caso, task.caso);
  assert.equal(session.dates[3], '2026-12-02');
  assert.equal(session.dates[0], '2026-12-03');
  assert.equal(session.dates[1], '2026-12-02');
  assert.equal(session.dates[2], '2026-12-03');
  assert.equal(session.referenceDate, '2026-12-02');
});

test('la sesión anterior reubica solo los ejemplos y conserva la tarea agregada', () => {
  const storage = memoryStorage();
  const tasks = [...cases.map(item => ({caso: item.caso, hechos: structuredClone(item.hechos)})),
    {...initialTaskSession(demoToday).tasks[0], caso: 'Mi tarea'}];
  storage.setItem('task-priority-demo-session-v1', JSON.stringify({schemaVersion: 2, tasks, order: [0, 1, 2, 3],
    dates: {0: '2026-11-09', 2: '2026-11-09', 3: '2026-12-02'}, focusDate: '2026-11-09', referenceDate: '2026-11-08'}));
  const session = readTaskSession(storage, demoToday)!;
  assert.equal(session.schemaVersion, 3);
  assert.deepEqual(session.dates, {0: '2026-12-03', 1: '2026-12-02', 2: '2026-12-03', 3: '2026-12-02'});
  assert.equal(session.tasks[3].caso, 'Mi tarea');
  assert.equal(session.referenceDate, '2026-12-02');
  assert.equal(session.focusDate, '2026-12-02');
  assert.equal(session.tasks[0].hechos.fecha_entrega.valor, '2026-12-03');
  assert.equal(session.tasks[1].hechos.fecha_entrega.valor, 'sin_fecha');
});

test('eliminar una tarea reindexa fechas y orden sin perder las demás', () => {
  const initial = initialTaskSession(demoToday);
  const task = {...initial.tasks[0], caso: 'Tarea extra'};
  const session = {...initial, tasks: [...initial.tasks, task], order: [3, 1, 0, 2], dates: {...initial.dates, 3: '2026-12-02'}};
  const next = removeTaskAt(session, 1);
  assert.deepEqual(next.tasks.map(item => item.caso), [initial.tasks[0].caso, initial.tasks[2].caso, task.caso]);
  assert.deepEqual(next.order, [2, 0, 1]);
  assert.deepEqual(next.dates, {0: '2026-12-03', 1: '2026-12-03', 2: '2026-12-02'});
});
