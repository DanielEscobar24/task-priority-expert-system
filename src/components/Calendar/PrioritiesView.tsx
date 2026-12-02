'use client';
import {useId, useState} from 'react';
import {cases, kb} from '../../lib/data';
import {PriorityCard} from './slots/styled';
import type {CalendarTask} from './types';
import type {CalendarEvaluation} from './evaluation';
import EngineTrace from './EngineTrace';
import GuidedConsultation from './GuidedConsultation';
import {priorityQueue} from './priority-queue';
import type {ConsultationAnswers} from './consultation';

type Props = {
  tasks: CalendarTask[];
  outcomes: CalendarEvaluation[];
  referenceDate: string;
  onReferenceChange: (date: string) => void;
  onRestore: () => void;
  onEdit: (index: number) => void;
  onApplyConsultation: (index: number, answers: ConsultationAnswers) => void;
};

const formatCF = (value: number) => value.toFixed(4).replace('.', ',');
const factLabel = (name: string) => ({fecha_entrega: 'Fecha de entrega', importancia: 'Importancia', esfuerzo: 'Esfuerzo', plazo: 'Plazo'}[name] ?? name.replaceAll('_', ' '));

function presentation(task: CalendarTask, outcome: CalendarEvaluation | undefined) {
  const evaluation = outcome?.status === 'evaluated' ? outcome.evaluation : null;
  const result = evaluation?.status === 'evaluated' ? evaluation.result : null;
  const recommendation = result?.recommendation;
  const title = !outcome ? 'Pendiente de referencia' : outcome.status === 'error' ? 'No se pudo evaluar' : evaluation?.status === 'overdue' ? 'Vencida' : recommendation ? `Prioridad ${recommendation.valor}` : 'Sin recomendación';
  const declaredDelivery = task.hechos.fecha_entrega?.valor ?? task.deliveryDate;
  const delivery = evaluation ? evaluation.deliveryDate ?? 'Sin fecha' : declaredDelivery && declaredDelivery !== 'sin_fecha' ? String(declaredDelivery) : 'Sin fecha';
  return {evaluation, result, recommendation, title, delivery, error: outcome?.status === 'error' ? outcome.message : null};
}

export default function PrioritiesView({tasks, outcomes, referenceDate, onReferenceChange, onRestore, onEdit, onApplyConsultation}: Props) {
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [activeStage, setActiveStage] = useState(0);
  const [consultation, setConsultation] = useState<{index: number; task: CalendarTask; referenceDate: string} | null>(null);
  const panelId = useId();
  const queue = priorityQueue(tasks.length, outcomes);
  const recommendedCount = queue.groups.reduce((total, group) => total + group.indexes.length, 0);
  const activeIndex = selectedIndex !== null && tasks[selectedIndex] ? selectedIndex : queue.ordered[0];
  const task = activeIndex === undefined ? undefined : tasks[activeIndex];
  const consulting = Boolean(task && consultation?.index === activeIndex && consultation.task === task && consultation.referenceDate === referenceDate);
  const active = task ? presentation(task, outcomes[activeIndex]) : null;
  const blockerRelevance = (id: string) => {
    const rule = kb.reglas.find(item => item.id === id);
    const importance = rule?.si.find(([name]) => name === 'importancia');
    return {matchesImportance: Number(importance?.[1] === '==' && importance[2] === task?.hechos.importancia?.valor), conditions: rule?.si.length ?? 0};
  };
  const blockers = active?.result ? [...active.result.excluded].sort((a, b) => {
    const left = blockerRelevance(a.regla), right = blockerRelevance(b.regla);
    return a.fallos.length - b.fallos.length || right.matchesImportance - left.matchesImportance || right.conditions - left.conditions;
  }) : [];
  const competingSteps = active?.result?.steps.filter((step, index, steps) => steps.findIndex(item => item.conclusion[1] === step.conclusion[1]) === index) ?? [];
  const conflict = competingSteps.length > 1;
  const originalCasesPresent = cases.every((item, index) => tasks[index]?.caso === item.caso);
  const caseLabels = cases.map((_, index) => {
    const result = tasks[index] ? presentation(tasks[index], outcomes[index]) : null;
    const candidates = result?.result?.steps.filter((step, position, steps) => steps.findIndex(item => item.conclusion[1] === step.conclusion[1]) === position) ?? [];
    const state = candidates.length > 1 ? 'Conflicto' : result?.recommendation ? 'Concluye'
      : result?.title === 'Vencida' ? 'Vencida' : result?.error ? 'Revisar' : 'No concluye';
    return `${index + 1} · ${state}`;
  });
  const queueCard = (index: number, place: {position: number; shared: boolean} | null) => {
    const item = presentation(tasks[index], outcomes[index]);
    return <PriorityCard taskIndex={index} key={index} data-selected={index === activeIndex} data-pending={place === null ? 'true' : undefined}>
      <button type="button" className="priority-settings" aria-label={`Configurar ${tasks[index].caso}`} title="Configurar tarea" onClick={() => onEdit(index)}>⚙</button>
      <button type="button" className="priority-select" aria-pressed={index === activeIndex} aria-controls={panelId} onClick={() => {setSelectedIndex(index);setActiveStage(0);setConsultation(null);}}>
        <span className="priority-queue-position">{place === null ? 'Sin puesto' : `Puesto ${place.position}${place.shared ? ' · compartido' : ''}`}</span>
        <span className="priority-topline">
          <strong className="priority-result">{item.title}</strong>
          {item.recommendation && <span className="priority-certainty" title="Certeza de la recomendación; desempata si coinciden prioridad y fecha"><small>CF</small> {formatCF(item.recommendation.cf)}</span>}
        </span>
        <strong className="priority-task-title">{tasks[index].caso}</strong>
        <span className="priority-date">Entrega <strong>{item.delivery}</strong></span>
      </button>
    </PriorityCard>;
  };

  return (
    <section className="priorities-view" aria-label="Recomendaciones de prioridad">
      <div className="priorities-toolbar">
        <span><strong>{tasks.length}</strong> {tasks.length === 1 ? 'tarea' : 'tareas'}</span>
        <label className="reference-control">Fecha de referencia <input aria-label="Fecha de referencia" type="date" value={referenceDate} onInput={event => onReferenceChange(event.currentTarget.value)} onChange={event => onReferenceChange(event.target.value)} /></label>
      </div>
      <p className="priorities-context">Cambia la referencia o edita un dato: el motor reevalúa y actualiza el orden. Si cambias la entrega, la tarea se ubica en ese día; los demás cambios conservan su ubicación manual.</p>
      <div className="demo-cases" aria-label="Casos de demostración">
        <span>Casos del ejercicio</span>
        {originalCasesPresent && caseLabels.map((label, index) => <button key={index} type="button" aria-pressed={activeIndex === index} onClick={() => {setSelectedIndex(index);setActiveStage(0);setConsultation(null);}}>{label}</button>)}
        <button type="button" className="restore-cases" onClick={() => {onRestore(); setSelectedIndex(null);setActiveStage(0);setConsultation(null);}}>Restaurar casos</button>
      </div>
      {!tasks.length && <p>No hay tareas para evaluar.</p>}
      <div className="priorities-layout" data-consulting={consulting ? 'true' : undefined}>
        <div className="priority-queue">
          <div className="priority-queue-heading"><h2>Orden de atención</h2><p>Primero va la prioridad recomendada, luego la entrega más próxima. Si coinciden, va antes el CF más alto. Solo se comparte puesto cuando también coincide el CF.</p></div>
          {recommendedCount === 0 && tasks.length > 0 && <p className="priority-queue-empty">El motor no recomendó una prioridad para las tareas actuales.</p>}
          {queue.groups.filter(group => group.indexes.length > 0).map((group, groupIndex) => <section className="priority-queue-group" key={group.level} aria-label={`Prioridad ${group.level}`}>
            <div className="priority-group-heading"><strong>Prioridad {group.level}</strong><span>{groupIndex === 0 ? 'Atender primero' : 'Después'} · {group.indexes.length} {group.indexes.length === 1 ? 'tarea' : 'tareas'}</span></div>
            <ul className="priorities-list" aria-label={`Tareas de prioridad ${group.level}`}>
              {group.indexes.map(index => queueCard(index, queue.places[index]))}
            </ul>
          </section>)}
          {queue.pending.length > 0 && <section className="priority-queue-group priority-queue-pending" aria-label="Tareas sin orden recomendado">
            <div className="priority-group-heading"><strong>Sin orden recomendado</strong><span>{queue.pending.length} {queue.pending.length === 1 ? 'tarea' : 'tareas'}</span></div>
            <p>Abstenciones, vencidas o datos por revisar. No se presentan como prioridad baja.</p>
            <ul className="priorities-list" aria-label="Tareas sin recomendación">{queue.pending.map(index => queueCard(index, null))}</ul>
          </section>}
        </div>
        {task && active && <section id={panelId} className="priority-panel" data-consulting={consulting ? 'true' : undefined} aria-labelledby={`${panelId}-title`}>
          <div className="priority-panel-heading">
            <div><p className="priority-panel-eyebrow">{active.recommendation ? `Orden de atención · puesto ${queue.places[activeIndex]?.position}${queue.places[activeIndex]?.shared ? ' compartido' : ''}` : 'Sin orden recomendado · caso seleccionado'}</p><h2 id={`${panelId}-title`}>{task.caso}</h2></div>
            <div className="priority-panel-actions">
              <button type="button" className="consultation-launch" aria-pressed={consulting} onClick={() => consulting ? setConsultation(null) : setConsultation({index: activeIndex, task, referenceDate})}>{consulting ? 'Cerrar consulta' : 'Iniciar consulta en vivo'}</button>
              <button type="button" onClick={() => onEdit(activeIndex)} aria-label={`Editar ${task.caso}`}>Editar datos</button>
            </div>
          </div>
          {!consulting && <div className="priority-summary" role="status">
            <div><small>Resultado de la evaluación</small><strong>{active.title}</strong></div>
            {active.recommendation && <span title="Factor de certeza: apoyo, no probabilidad">CF {formatCF(active.recommendation.cf)}</span>}
          </div>}
          {consulting ? <GuidedConsultation key={activeIndex} task={task} knowledge={kb} referenceDate={referenceDate}
            savedResult={`${active.title}${active.recommendation ? ` · CF ${formatCF(active.recommendation.cf)}` : ''}`}
            onApply={answers => onApplyConsultation(activeIndex, answers)} /> : <>
          {active.error && <div className="priority-spotlight" role="alert"><strong>Revisa los datos de la tarea</strong><p>{active.error}</p></div>}
          {conflict && <div className="priority-spotlight">
            <strong>Conflicto entre reglas</strong>
            <p>{competingSteps.slice(0, 2).map((step, index) => <span key={step.regla}>{index > 0 && ' · '}{step.regla.toUpperCase()} propone prioridad {String(step.conclusion[1])} con CF {formatCF(active.result?.inferred.find(item => item.valor === step.conclusion[1])?.cf ?? step.aporte)}</span>)}</p>
            <p>{competingSteps[0].regla.toUpperCase()} va antes que {competingSteps[1].regla.toUpperCase()} por prioridad de regla {competingSteps[0].prioridad} frente a {competingSteps[1].prioridad}. La recomendación final se elige por el mayor CF.</p>
          </div>}
          {!active.recommendation && active.result && <div className="priority-spotlight">
            <strong>Por qué no concluye</strong>
            {active.result.inferred.length ? <p>Hay candidatas, pero ninguna supera el umbral estricto de CF 0,20.</p>
              : blockers.slice(0, 2).map(item => <p key={item.regla}><b>{item.regla.toUpperCase()}</b>: {item.motivo}</p>)}
          </div>}
          <div className="priority-stage-nav" aria-label="Etapas del recorrido">
            {['1 · Datos', '2 · Reglas', '3 · Resultado'].map((label, index) => <button key={label} type="button" aria-current={activeStage === index ? 'step' : undefined} onClick={() => setActiveStage(index)}>{label}</button>)}
          </div>
          <div className="priority-stage">
            {activeStage === 0 && <>
              <h3>Datos recibidos por el motor</h3>
              <p>La fecha de referencia es <strong>{referenceDate}</strong>. El plazo se prepara desde la entrega y no es una prioridad precargada.</p>
              <dl className="priority-fact-grid">{Object.entries(active.result?.initial ?? task.hechos).map(([name, fact]) => <div key={name}>
                <dt>{factLabel(name)}</dt><dd>{String(fact.valor).replaceAll('_', ' ')}</dd><small>CF {formatCF(fact.cf)}</small>
              </div>)}</dl>
              {task.description && <p className="priority-description">{task.description}</p>}
            </>}
            {activeStage === 1 && <>
              <h3>Decisiones del motor, evento a evento</h3>
              {active.result ? <EngineTrace key={activeIndex} result={active.result} />
                : <p>{active.error ?? (active.evaluation?.status === 'overdue' ? 'La tarea está vencida; no se ejecutan reglas de prioridad.' : 'Todavía no hay evaluación.')}</p>}
            </>}
            {activeStage === 2 && <>
              <h3>Conclusión y alternativas</h3>
              {active.recommendation ? <p>El motor escribió <strong>prioridad_tarea = {String(active.recommendation.valor)}</strong> con CF {formatCF(active.recommendation.cf)} (&gt; 0,20). Ese hecho no estaba en la entrada.</p>
                : <p>{active.error ?? (active.evaluation?.status === 'overdue' ? 'No se prioriza una tarea vencida.' : 'No se escribió prioridad_tarea: el motor se abstiene.')}</p>}
              {active.result && <div className="priority-candidates">{active.result.inferred.map(fact => <div key={`${fact.nombre}:${fact.valor}`} data-winner={active.recommendation?.valor === fact.valor ? 'true' : undefined}>
                <span>Prioridad {String(fact.valor)} <small>{fact.origen.join(' + ')}</small></span><strong>CF {formatCF(fact.cf)}</strong>
              </div>)}</div>}
              {conflict && <p>El orden de disparo lo decide la prioridad de las reglas. La recomendación final se elige por el mayor CF; valores diferentes no se combinan.</p>}
              <p className="priority-panel-note">CF expresa apoyo, no probabilidad. Esta evaluación no mueve la tarea en el calendario.</p>
            </>}
          </div>
          </>}
        </section>}
      </div>
    </section>
  );
}
