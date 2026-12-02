import test from 'node:test';
import assert from 'node:assert/strict';
import {cases, kb} from '../src/lib/data';
import {evaluateTask, type Fact} from '../src/priority-core';
import {applyConsultationAnswers, consultTask, type ConsultationAnswers} from '../src/components/Calendar/consultation';

const referenceDate = cases[0].fecha_referencia!;
const reply = (valor: string, cf = 1): Fact => ({valor, cf, origen: 'Respuesta de la consulta', clase: 'inicial'});

test('la consulta pide un hecho a la vez y reproduce los tres resultados del gestor', () => {
  for (const [index, task] of cases.entries()) {
    const answers: ConsultationAnswers = {};
    let state = consultTask(kb, task, referenceDate, answers);
    assert.equal(state.status, 'question');
    if (state.status !== 'question') continue;
    assert.equal(state.question.name, 'importancia');
    assert.equal(state.question.rule.id, ['r7', 'r1', 'r7'][index]);
    assert.equal(state.facts.importancia, undefined);
    answers.importancia = task.hechos.importancia;

    state = consultTask(kb, task, referenceDate, answers);
    assert.equal(state.status, 'question');
    if (state.status !== 'question') continue;
    assert.equal(state.question.name, 'esfuerzo');
    assert.equal(state.question.rule.id, ['r7', 'r5', 'r7'][index]);
    assert.equal(state.facts.esfuerzo, undefined);
    answers.esfuerzo = task.hechos.esfuerzo;

    state = consultTask(kb, task, referenceDate, answers);
    assert.equal(state.status, 'done');
    if (state.status !== 'done') continue;
    const normal = evaluateTask(kb, task, referenceDate);
    assert.equal(normal.status, 'evaluated');
    if (normal.status !== 'evaluated') continue;
    assert.deepEqual(state.result.recommendation, normal.result.recommendation);
    assert.deepEqual(state.result.steps, normal.result.steps);
  }
});

test('No sé y CF bajo dejan ausente o bloqueado el hecho sin inventar conclusión', () => {
  const task = cases[2];
  const unknown = consultTask(kb, task, referenceDate, {importancia: null});
  assert.equal(unknown.status, 'done');
  if (unknown.status === 'done') {
    assert.equal(unknown.result.initial.importancia, undefined);
    assert.equal(unknown.result.recommendation, null);
  }
  const weak = consultTask(kb, task, referenceDate, {importancia: reply('alta', 0.20004)});
  assert.equal(weak.status, 'done');
  if (weak.status === 'done') assert.equal(weak.result.recommendation, null);
});

test('un cambio temporal resuelve de otro modo el conflicto sin modificar la tarea', () => {
  const task = cases[2];
  const originalEffort = task.hechos.esfuerzo.valor;
  const changed = consultTask(kb, task, referenceDate, {importancia: reply('alta'), esfuerzo: reply('alto')});
  assert.equal(changed.status, 'done');
  if (changed.status === 'done') {
    assert.equal(changed.result.recommendation?.valor, 'alta');
    assert.deepEqual(changed.result.steps.map(step => step.regla), ['r1']);
  }
  assert.equal(task.hechos.esfuerzo.valor, originalEffort);
});

test('aplicar respuestas actualiza solo hechos declarados y reevalúa sin alterar la ubicación', () => {
  const task = cases[2];
  const changed = applyConsultationAnswers(task, {importancia: reply('baja', 0.8), esfuerzo: reply('bajo', 0.7)});
  assert.ok(changed);
  assert.equal(changed.hechos.importancia.valor, 'baja');
  assert.equal(changed.hechos.esfuerzo.cf, 0.7);
  assert.deepEqual(changed.hechos.fecha_entrega, task.hechos.fecha_entrega);
  assert.equal(task.hechos.importancia.valor, 'alta');
  const evaluation = evaluateTask(kb, changed, referenceDate);
  assert.equal(evaluation.status, 'evaluated');
  if (evaluation.status === 'evaluated') assert.equal(evaluation.result.recommendation?.valor, 'baja');
  assert.equal(applyConsultationAnswers(task, {importancia: null, esfuerzo: reply('bajo')}), null);
  const weakAnswer = {importancia: reply('alta', 0.1)};
  const weakConsultation = consultTask(kb, task, referenceDate, weakAnswer);
  assert.equal(weakConsultation.status, 'done');
  const partiallyUpdated = applyConsultationAnswers(task, weakAnswer);
  assert.ok(partiallyUpdated);
  assert.deepEqual(partiallyUpdated.hechos.esfuerzo, task.hechos.esfuerzo);
  const reevaluated = evaluateTask(kb, partiallyUpdated, referenceDate);
  assert.equal(reevaluated.status, 'evaluated');
  if (weakConsultation.status === 'done' && reevaluated.status === 'evaluated') {
    assert.deepEqual(reevaluated.result.recommendation, weakConsultation.result.recommendation);
  }
});

test('una entrega vencida detiene la consulta antes de recomendar', () => {
  const state = consultTask(kb, cases[0], '2026-11-10', {});
  assert.equal(state.status, 'overdue');
});

test('un dato de fecha inválido muestra error sin romper Prioridades', () => {
  const task = {...cases[0], hechos: {...cases[0].hechos, fecha_entrega: reply('2026-02-30')}};
  const state = consultTask(kb, task, referenceDate, {});
  assert.equal(state.status, 'error');
  if (state.status === 'error') assert.match(state.message, /Fecha no válida/);
});
