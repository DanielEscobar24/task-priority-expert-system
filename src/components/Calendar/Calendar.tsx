'use client';
import {useDragFeedback} from './DragFeedback';
import {useEffect, useMemo, useState} from 'react';
import {dateKey, moveDays, weekDays} from '../../lib/calendar';
import {cases as initialTasks, kb} from '../../lib/data';
import type {CalendarTask} from './types';
import CreateTaskDialog from './CreateTaskDialog';
import PrioritiesView from './PrioritiesView';
import {evaluateCalendarTask, taskForCalendarDisplay} from './evaluation';
import {applyConsultationAnswers, type ConsultationAnswers} from './consultation';
import {initialTaskDates, initialCalendarAnchor, placementAfterTaskEdit} from './placement';
import {initialTaskSession, readTaskSession, removeTaskAt, writeTaskSession} from '../../lib/task-session';
import {CalendarRoot, CalendarSidebar, CalendarMain} from './slots/styled';
import CalendarIcon from './CalendarIcon';
import TaskList from './TaskList';
import TaskDropZone from './TaskDropZone';
import WeekCalendar from './WeekCalendar';

export default function Calendar() {
  const [tasks, setTasks] = useState<CalendarTask[]>(initialTasks);
  const [creation, setCreation] = useState<{date: string; index?: number} | null>(null);
  const [view, setView] = useState<'calendar' | 'priorities'>('calendar');
  const {dragging} = useDragFeedback();
  const [anchor, setAnchor] = useState<Date | null>(null);
  const [today, setToday] = useState('');
  const [referenceDate, setReferenceDate] = useState(initialTasks[0].fecha_referencia ?? '');
  // UI-only dates: never injected into the engine or derived from categorical facts.
  const [order, setOrder] = useState(() => tasks.map((_, index) => index));
  const [dates, setDates] = useState<Record<number, string>>(() => initialTaskDates(initialTasks));
  const [unscheduledOpen, setUnscheduledOpen] = useState(true);
  const [notice, setNotice] = useState('');
  const [sessionReady, setSessionReady] = useState(false);

  function showToday() {
    const now = new Date();
    setAnchor(now);
    setToday(dateKey(now));
  }
  useEffect(() => {
    const now = new Date();
    setToday(dateKey(now));
    const saved = readTaskSession(window.sessionStorage, now);
    if (saved) {
      setTasks(saved.tasks);
      setOrder(saved.order);
      setDates(saved.dates);
      setReferenceDate(saved.referenceDate ?? initialTasks[0].fecha_referencia ?? dateKey(now));
      const focused = saved.focusDate;
      if (focused) {
        const [year, month, day] = focused.split('-').map(Number);
        setAnchor(new Date(year, month - 1, day, 12));
      } else setAnchor(initialCalendarAnchor(saved.dates, now));
    } else {
      const initial = initialTaskSession(now);
      setTasks(initial.tasks);
      setOrder(initial.order);
      setDates(initial.dates);
      setReferenceDate(initial.referenceDate ?? dateKey(now));
      setAnchor(now);
    }
    setSessionReady(true);
    const refreshReference = () => setToday(dateKey(new Date()));
    const timer = window.setInterval(refreshReference, 60_000);
    window.addEventListener('focus', refreshReference);
    return () => {window.clearInterval(timer); window.removeEventListener('focus', refreshReference);};
  }, []);

  useEffect(() => {
    if (!sessionReady) return;
    try {writeTaskSession(window.sessionStorage, {tasks, order, dates, focusDate: anchor ? dateKey(anchor) : undefined, referenceDate});}
    catch {setNotice('No se pudo guardar la sesión en este navegador.');}
  }, [sessionReady, tasks, order, dates, anchor, referenceDate]);

  const outcomes = useMemo(() => referenceDate ? tasks.map(task => evaluateCalendarTask(kb, task, referenceDate)) : [], [tasks, referenceDate]);

  const displayTasks = useMemo(() => tasks.map((task, index) => taskForCalendarDisplay(task, outcomes[index])), [tasks, outcomes]);

  const unassigned = order.filter(index => !dates[index]).map(index => ({task: tasks[index], index}));
  const visibleDates = new Set(anchor ? weekDays(anchor).map(dateKey) : []);
  const otherWeeks = order.filter(index => dates[index] && !visibleDates.has(dates[index]));

  function open(date = '') {
    setCreation({date});
  }
  function openEditor(index: number) {
    setCreation({index, date: dates[index] ?? ''});
  }
  function createTask(task: CalendarTask, date: string, alignToDelivery = false) {
    if (creation?.index !== undefined) {
      const index = creation.index;
      const previousTask = tasks[index];
      if (!previousTask) return;
      const currentPlacement = dates[index];
      const nextPlacement = placementAfterTaskEdit(previousTask, task, currentPlacement, alignToDelivery);
      setTasks(previous => previous.map((item, position) => position === index ? task : item));
      if (nextPlacement !== currentPlacement) {
        setDates(previous => {
          const next = {...previous};
          if (nextPlacement) next[index] = nextPlacement;
          else delete next[index];
          return next;
        });
        if (nextPlacement) {
          const [year, month, day] = nextPlacement.split('-').map(Number);
          setAnchor(new Date(year, month - 1, day, 12));
        } else setUnscheduledOpen(true);
      }
      setNotice(nextPlacement !== currentPlacement
        ? nextPlacement ? 'Tarea actualizada y reevaluada. Ubicada en su fecha de entrega.' : 'Tarea actualizada y reevaluada. Sin día asignado en el calendario.'
        : 'Tarea actualizada y reevaluada. Ubicación conservada.');
      return;
    }
    const index = tasks.length;
    setTasks(previous => [...previous, task]);
    setOrder(previous => [...previous, index]);
    if (date) {
      setDates(previous => ({...previous, [index]: date}));
      const [year, month, day] = date.split('-').map(Number);
      setAnchor(new Date(year, month - 1, day, 12));
    } else {
      setUnscheduledOpen(true);
    }
    setView('calendar');
    setNotice('Tarea creada. Guardada solo en esta sesión.');
  }

  function applyConsultation(index: number, answers: ConsultationAnswers) {
    const current = tasks[index];
    const updated = current && applyConsultationAnswers(current, answers);
    if (!updated) return;
    setTasks(previous => previous.map((item, position) => position === index ? updated : item));
    setNotice('Respuestas aplicadas a la tarea. El motor actualizó su recomendación y el orden de atención.');
  }

  function restoreCases() {
    const now = new Date();
    const initial = initialTaskSession(now);
    setTasks(initial.tasks);
    setOrder(initial.order);
    setDates(initial.dates);
    setReferenceDate(initial.referenceDate ?? dateKey(new Date()));
    setAnchor(now);
    setNotice('Casos originales restaurados para la demostración.');
  }

  function deleteTask(index: number) {
    const next = removeTaskAt({tasks, order, dates, referenceDate, focusDate: anchor ? dateKey(anchor) : undefined}, index);
    setTasks(next.tasks);
    setOrder(next.order);
    setDates(next.dates);
    setCreation(null);
    setNotice('Tarea eliminada de esta sesión.');
  }

  // Manual display order is independent of facts and engine recommendations.
  function place(index: number, date: string | undefined, target?: number, after = false) {
    if (index === target) return;
    setDates(previous => {
      const next = {...previous};
      if (date) next[index] = date;
      else delete next[index];
      return next;
    });
    setOrder(previous => {
      const next = previous.filter(value => value !== index);
      const position = target === undefined ? -1 : next.indexOf(target);
      next.splice(position < 0 ? next.length : position + Number(after), 0, index);
      return next;
    });
    setNotice('Calendario actualizado.');
  }

  return (
    <CalendarRoot data-dragging={dragging ? 'true' : undefined}>
      <CalendarSidebar>
        <div className="sidebar-content">
        <nav className="calendar-nav" aria-label="Navegación principal">
          <button className={view === 'calendar' ? 'nav-current' : undefined} aria-current={view === 'calendar' ? 'page' : undefined} onClick={() => setView('calendar')}><CalendarIcon /> Calendario</button>
          <button className={view === 'priorities' ? 'nav-current' : undefined} aria-current={view === 'priorities' ? 'page' : undefined} onClick={() => setView('priorities')}><span aria-hidden="true">≡</span> Listado</button>
        </nav>
        </div>
      </CalendarSidebar>
      <CalendarMain>
        <header className="calendar-heading">
          <h1>{view === 'calendar' ? 'Calendario' : 'Listado'}</h1>
          <button className="add-task" onClick={() => open()} disabled={!anchor}><span aria-hidden="true">＋</span> Agregar</button>
        </header>
        {view === 'calendar' ? <>
        {otherWeeks.length > 0 && <section className="other-weeks" aria-label="Tareas en otras semanas">
          <strong>En otras semanas <span className="count">{otherWeeks.length}</span></strong>
          <div className="other-weeks-list">{otherWeeks.map(index => <button key={index} type="button" title={`${tasks[index].caso} · ${dates[index]}`} onClick={() => {
            const [year, month, day] = dates[index].split('-').map(Number);
            setAnchor(new Date(year, month - 1, day, 12));
          }}><span>{tasks[index].caso}</span><time dateTime={dates[index]}>{dates[index]}</time></button>)}</div>
        </section>}
        <TaskDropZone taskCount={tasks.length} zone="unscheduled" className="unscheduled" label="Tareas sin día asignado. Suelta aquí para quitar la ubicación del calendario" onTaskDrop={(index, before) => place(index, undefined, before)}>
          <button className="unscheduled-toggle" aria-expanded={unscheduledOpen} aria-controls="unscheduled-content" onClick={() => setUnscheduledOpen(value => !value)}>
            <span>Sin día asignado <span className="count">{unassigned.length}</span></span>
            <svg className="accordion-chevron" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="m4 6 4 4 4-4" /></svg>
          </button>
          <div id="unscheduled-content" hidden={!unscheduledOpen}>
          <TaskList tasks={displayTasks} indexes={unassigned.map(({index}) => index)} zone="unscheduled" className="unscheduled-grid" grid
            onMove={(index, target, after) => place(index, undefined, target, after)} onConfigure={openEditor} />
          {!unassigned.length && <p>Todas las tareas tienen un día asignado. Suelta una tarjeta aquí para quitarla del calendario sin cambiar su entrega.</p>}
          </div>
        </TaskDropZone>
        <WeekCalendar tasks={displayTasks} anchor={anchor} today={today} dates={dates} order={order} onMove={amount => setAnchor(value => value ? moveDays(value, amount) : value)} onToday={showToday} onAdd={open} onSchedule={place} onConfigure={openEditor} />
        </> : <PrioritiesView tasks={tasks} outcomes={outcomes} referenceDate={referenceDate} onReferenceChange={setReferenceDate} onRestore={restoreCases} onEdit={openEditor} onApplyConsultation={applyConsultation} />}
        <p className="calendar-status" role="status">{notice}</p>
        {creation && <CreateTaskDialog task={creation.index === undefined ? undefined : tasks[creation.index]} date={creation.date} referenceDate={referenceDate} taskIndex={creation.index ?? tasks.length} onCreate={createTask} onDelete={creation.index === undefined ? undefined : () => deleteTask(creation.index!)} onClose={() => setCreation(null)} />}
      </CalendarMain>
    </CalendarRoot>
  );
}
