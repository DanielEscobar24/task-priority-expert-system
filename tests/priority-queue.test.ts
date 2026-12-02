import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cases, kb} from '../src/lib/data';
import {evaluateCalendarTask} from '../src/components/Calendar/evaluation';
import {priorityQueue} from '../src/components/Calendar/priority-queue';

const outcomesFor = (tasks: typeof cases) => tasks.map(task => evaluateCalendarTask(kb, task, '2026-11-08'));

test('la lista separa abstenciones y desempata misma prioridad y fecha por mayor CF', () => {
  const queue = priorityQueue(cases.length, outcomesFor(cases));
  assert.deepEqual(queue.groups.map(group => group.indexes), [[2, 0], [], []]);
  assert.deepEqual(queue.pending, [1]);
  assert.deepEqual(queue.ordered, [2, 0, 1]);
  assert.deepEqual(queue.places[2], {position: 1, shared: false});
  assert.deepEqual(queue.places[0], {position: 2, shared: false});
});

test('un cambio de nivel o fecha reordena la lista sin modificar las tareas', () => {
  const tasks = structuredClone(cases);
  const original = JSON.stringify(tasks);
  tasks[0].hechos.fecha_entrega.valor = '2026-11-10';
  tasks[0].hechos.importancia.cf = 1;
  tasks[0].hechos.esfuerzo.cf = 1;
  const byDate = priorityQueue(tasks.length, outcomesFor(tasks));
  assert.deepEqual(byDate.ordered, [2, 0, 1]);
  assert.deepEqual(byDate.places[2], {position: 1, shared: false});
  assert.deepEqual(byDate.places[0], {position: 2, shared: false});
  tasks[0].hechos.importancia.valor = 'baja';
  const beforeQueue = JSON.stringify(tasks);
  const queue = priorityQueue(tasks.length, outcomesFor(tasks));
  assert.deepEqual(queue.groups.map(group => group.indexes), [[2], [], [0]]);
  assert.deepEqual(queue.ordered, [2, 0, 1]);
  assert.equal(JSON.stringify(tasks), beforeQueue);
  assert.notEqual(JSON.stringify(tasks), original);
  assert.deepEqual(cases.map(task => task.hechos.fecha_entrega.valor), ['2026-11-09', 'sin_fecha', '2026-11-09']);
});

test('igual prioridad, fecha y CF mantienen puesto compartido', () => {
  const tasks = structuredClone(cases);
  tasks[0].hechos.esfuerzo.cf = 0.9;
  const queue = priorityQueue(tasks.length, outcomesFor(tasks));
  assert.deepEqual(queue.groups[0].indexes, [0, 2]);
  assert.deepEqual(queue.places[0], {position: 1, shared: true});
  assert.deepEqual(queue.places[2], {position: 1, shared: true});
});
