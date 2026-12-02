import {classifyDeadline, conditionMatches, evaluate, round4, THRESHOLD} from '../../priority-core';
import type {EvaluationResult, Fact, Knowledge, Rule, Condition} from '../../priority-core';
import type {CalendarTask} from './types';

export type AskedFact = 'importancia' | 'esfuerzo';
export type ConsultationAnswers = Partial<Record<AskedFact, Fact | null>>;
export type ConsultationQuestion = {name: AskedFact; rule: Rule; condition: Condition};
export type ConsultationSnapshot =
  | {status: 'error'; message: string}
  | {status: 'overdue'; daysRemaining: number | null}
  | {status: 'question'; question: ConsultationQuestion; facts: Record<string, Fact>}
  | {status: 'done'; facts: Record<string, Fact>; result: EvaluationResult};

const isAskedFact = (name: string): name is AskedFact => name === 'importancia' || name === 'esfuerzo';

/** Aplica únicamente respuestas concretas; los hechos que el motor no pidió conservan su valor. */
export function applyConsultationAnswers(task: CalendarTask, answers: ConsultationAnswers): CalendarTask | null {
  if (answers.importancia === null || answers.esfuerzo === null) return null;
  const answered = (['importancia', 'esfuerzo'] as const).filter(name => answers[name]);
  if (!answered.length) return null;
  const hechos = {...task.hechos};
  for (const name of answered) hechos[name] = {...answers[name]!};
  return {
    ...task,
    hechos,
  };
}

/** Consulta temporal: no lee las respuestas guardadas de la tarea ni altera su evaluación normal. */
export function consultTask(knowledge: Knowledge, task: CalendarTask, referenceDate: string, answers: ConsultationAnswers): ConsultationSnapshot {
  try {return resolveConsultation(knowledge, task, referenceDate, answers);}
  catch (cause) {return {status: 'error', message: cause instanceof Error ? cause.message : 'No se pudo consultar esta tarea.'};}
}

function resolveConsultation(knowledge: Knowledge, task: CalendarTask, referenceDate: string, answers: ConsultationAnswers): ConsultationSnapshot {
  const declaredDelivery = task.hechos.fecha_entrega ?? {
    valor: task.deliveryDate || 'sin_fecha', cf: 1,
    origen: 'Fecha declarada en la tarea, o ausencia de fecha declarada en el formulario.',
    clase: 'inicial' as const,
  };
  const delivery = {...declaredDelivery, cf: round4(declaredDelivery.cf)};
  const deadline = classifyDeadline(String(delivery.valor), referenceDate);
  if (deadline.plazo === 'vencida') return {status: 'overdue', daysRemaining: deadline.daysRemaining};

  const facts: Record<string, Fact> = {
    fecha_entrega: delivery,
    plazo: {
      valor: deadline.plazo, cf: delivery.cf, clase: 'inicial',
      origen: `Preparación desde fecha_entrega=${delivery.valor}, referencia=${referenceDate}; CF conservado del dato de fecha. Fuente: ${delivery.origen}`,
    },
  };
  for (const name of ['importancia', 'esfuerzo'] as const) {
    if (answers[name]) facts[name] = {...answers[name], cf: round4(answers[name].cf)};
  }

  // La misma precedencia del motor: prioridad, especificidad y orden en bc.json.
  const ordered = knowledge.reglas.map((rule, index) => ({rule, index}))
    .sort((a, b) => b.rule.prioridad - a.rule.prioridad || b.rule.si.length - a.rule.si.length || a.index - b.index);
  for (const {rule} of ordered) {
    let blocked = false;
    let missing: ConsultationQuestion | null = null;
    for (const condition of rule.si) {
      const [name, operator, expected] = condition;
      const fact = facts[name];
      if (!fact) {
        if (!isAskedFact(name) || answers[name] === null) blocked = true;
        else if (!missing) missing = {name, rule, condition};
      } else if (!conditionMatches(fact.valor, operator, expected) || fact.cf <= THRESHOLD) blocked = true;
    }
    if (!blocked && missing) return {status: 'question', question: missing, facts};
  }
  // evaluate admite hechos ausentes: «No sé» queda ausente y ninguna respuesta se supone.
  const result = evaluate(knowledge, {caso: task.caso, rol: 'no_concluye', hechos: facts});
  return {status: 'done', facts, result};
}
