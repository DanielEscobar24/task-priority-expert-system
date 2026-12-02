import {cases} from './data';
import {dateKey, moveDays, validDateKey} from './calendar';
import type {CalendarTask} from '../components/Calendar/types';

const key = 'task-priority-demo-session-v1';

export type TaskSession = {
  schemaVersion?: 2 | 3;
  tasks: CalendarTask[];
  order: number[];
  dates: Record<number, string>;
  focusDate?: string;
  referenceDate?: string;
};

function demoDates(today: Date) {
  const referenceDate = dateKey(today);
  const dueDate = dateKey(today.getDay() === 0 ? today : moveDays(today, 1));
  return {referenceDate, dueDate};
}

function datedExample(task: CalendarTask, dueDate: string): CalendarTask {
  const {plazo: _outdatedDeadline, ...hechos} = task.hechos;
  return {...task, hechos: {...hechos, fecha_entrega: {
    ...task.hechos.fecha_entrega,
    valor: dueDate,
    origen: `Caso de demostración situado en la semana actual; fecha de entrega ${dueDate}.`,
  }}};
}

export function initialTaskSession(today = new Date()): TaskSession {
  const {referenceDate, dueDate} = demoDates(today);
  const tasks: CalendarTask[] = cases.map((item, index) => {
    const task: CalendarTask = {caso: item.caso, hechos: structuredClone(item.hechos)};
    if (index !== 1) return datedExample(task, dueDate);
    const {plazo: _outdatedDeadline, ...hechos} = task.hechos;
    return {...task, hechos};
  });
  return {schemaVersion: 3, tasks, order: [0, 1, 2], dates: {0: dueDate, 1: referenceDate, 2: dueDate}, focusDate: referenceDate, referenceDate};
}

function alignOldExamples(session: TaskSession, today: Date): TaskSession {
  const {referenceDate, dueDate} = demoDates(today);
  const tasks = session.tasks.map(task => {
    const caseIndex = cases.findIndex(item => item.caso === task.caso);
    if (caseIndex < 0 || task.hechos.fecha_entrega?.valor !== cases[caseIndex].hechos.fecha_entrega?.valor) return task;
    if (caseIndex !== 1) return datedExample(task, dueDate);
    const {plazo: _outdatedDeadline, ...hechos} = task.hechos;
    return {...task, hechos};
  });
  const dates = {...session.dates};
  tasks.forEach((task, index) => {
    const caseIndex = cases.findIndex(item => item.caso === task.caso);
    if (caseIndex < 0 || task === session.tasks[index]) return;
    dates[index] = caseIndex === 1 ? referenceDate : dueDate;
  });
  return {...session, schemaVersion: 3, tasks, dates, focusDate: referenceDate,
    referenceDate: !session.referenceDate || session.referenceDate === cases[0].fecha_referencia ? referenceDate : session.referenceDate};
}

export function readTaskSession(storage: Storage, today = new Date()): TaskSession | null {
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object') return null;
    const session = value as TaskSession;
    if (!Array.isArray(session.tasks) || !Array.isArray(session.order) || !session.dates || typeof session.dates !== 'object') return null;
    if (!session.tasks.every(item => item && typeof item.caso === 'string' && item.hechos && typeof item.hechos === 'object')) return null;
    if (session.order.length !== session.tasks.length || new Set(session.order).size !== session.tasks.length ||
      !session.order.every(index => Number.isInteger(index) && index >= 0 && index < session.tasks.length)) return null;
    if (!Object.entries(session.dates).every(([index, date]) => Number.isInteger(Number(index)) && Number(index) >= 0 &&
      Number(index) < session.tasks.length && typeof date === 'string' && validDateKey(date))) return null;
    if (session.focusDate && !validDateKey(session.focusDate)) return null;
    if (session.referenceDate && !validDateKey(session.referenceDate)) return null;
    if (session.schemaVersion === 3) return session;
    if (session.schemaVersion === 2) return alignOldExamples(session, today);
    // Las sesiones anteriores podían contener solo la tarea recién creada.
    // Recuperar los tres casos oficiales sin descartar tareas personales.
    const seeds = initialTaskSession(today);
    const missing = seeds.tasks.map((task, index) => ({task, index})).filter(({task}) => !session.tasks.some(item => item.caso === task.caso));
    const offset = missing.length;
    const dates: Record<number, string> = {};
    missing.forEach(({index}, position) => {if (seeds.dates[index]) dates[position] = seeds.dates[index];});
    for (const [index, date] of Object.entries(session.dates)) dates[Number(index) + offset] = date;
    return alignOldExamples({
      ...session,
      schemaVersion: 2,
      tasks: [...missing.map(({task}) => task), ...session.tasks],
      order: [...missing.map((_, index) => index), ...session.order.map(index => index + offset)],
      dates,
      referenceDate: session.referenceDate ?? seeds.referenceDate,
    }, today);
  } catch {return null;}
}

export function writeTaskSession(storage: Storage, session: TaskSession): void {
  storage.setItem(key, JSON.stringify({...session, schemaVersion: 3}));
}

/** Conserva el orden y las fechas de las demás tareas al eliminar un índice. */
export function removeTaskAt(session: TaskSession, removed: number): TaskSession {
  if (!Number.isInteger(removed) || removed < 0 || removed >= session.tasks.length) return session;
  const dates: Record<number, string> = {};
  for (const [rawIndex, date] of Object.entries(session.dates)) {
    const index = Number(rawIndex);
    if (index !== removed) dates[index > removed ? index - 1 : index] = date;
  }
  return {
    ...session,
    tasks: session.tasks.filter((_, index) => index !== removed),
    order: session.order.filter(index => index !== removed).map(index => index > removed ? index - 1 : index),
    dates,
  };
}

