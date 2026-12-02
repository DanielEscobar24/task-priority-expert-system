'use client';

import {useState} from 'react';
import type {EvaluationResult, TraceEvent} from '../../priority-core';

const formatCF = (value: number) => value.toFixed(4).replace('.', ',');
const readable = (value: string | number | boolean) => String(value).replaceAll('_', ' ');
const eventNames: Record<TraceEvent['kind'], string> = {
  load: 'Carga', agenda: 'Agenda', select: 'Elección', fire: 'Disparo', stop: 'Parada', result: 'Resultado',
};

/** Presenta únicamente eventos que produjo evaluate; nunca reconstruye el orden desde la UI. */
export default function EngineTrace({result}: {result: EvaluationResult}) {
  const [requestedIndex, setRequestedIndex] = useState(0);
  const activeIndex = Math.min(requestedIndex, result.trace.length - 1);
  const event = result.trace[activeIndex];
  const cycle = 'cycle' in event ? ` · Ciclo ${event.cycle}` : '';

  return <section className="motor-trace" aria-label="Secuencia de evaluación del motor">
    <div className="motor-trace-heading">
      <div><span>Traza de esta evaluación</span><strong>{result.trace.length} eventos</strong></div>
      <p>Selecciona un evento para ver qué hizo el motor con los datos actuales.</p>
    </div>
    <div className="motor-trace-rail" role="group" aria-label="Eventos del recorrido">
      {result.trace.map((item, index) => <button key={index} type="button" data-kind={item.kind}
        aria-current={activeIndex === index ? 'step' : undefined}
        aria-label={`Evento ${index + 1} de ${result.trace.length}: ${eventNames[item.kind]}`}
        title={`${index + 1}. ${eventNames[item.kind]}`}
        onClick={() => setRequestedIndex(index)}>{index + 1}</button>)}
    </div>
    <div className="motor-trace-card" aria-live="polite">
      <div className="motor-trace-card-head">
        <span>Evento {activeIndex + 1} de {result.trace.length}{cycle}</span>
        <strong>{eventNames[event.kind]}</strong>
      </div>
      {event.kind === 'load' && <div className="motor-trace-body">
        <p>El motor recibe <strong>{event.factCount} {event.factCount === 1 ? 'hecho' : 'hechos'}</strong> con sus certezas. La prioridad aún no existe en la entrada.</p>
        <p className="motor-trace-note">Esta vista evalúa datos ya declarados en la tarea; no simula preguntas.</p>
      </div>}
      {event.kind === 'agenda' && <div className="motor-trace-body">
        <p>{event.candidates.length ? `${event.candidates.length} ${event.candidates.length === 1 ? 'regla candidata cumple las condiciones y supera' : 'reglas candidatas cumplen las condiciones y superan'} el umbral de CF 0,20 en sus premisas.` : 'La agenda quedó vacía: ninguna regla pendiente puede dispararse.'}</p>
        {!!event.candidates.length && <div className="motor-trace-candidates">{event.candidates.map((candidate, index) => <div key={candidate.regla}>
          <span className="motor-trace-rank">{index + 1}</span>
          <strong>{candidate.regla.toUpperCase()}</strong>
          <span>Orden {candidate.prioridad} · {candidate.condiciones} {candidate.condiciones === 1 ? 'condición' : 'condiciones'}</span>
          <b>CF datos {formatCF(candidate.cfSi)}</b>
        </div>)}</div>}
      </div>}
      {event.kind === 'select' && <div className="motor-trace-body">
        <p className="motor-trace-emphasis">{event.reason}</p>
        <p>Se elige <strong>{event.selected.regla.toUpperCase()}</strong> para este ciclo. El orden de la regla decide el turno de disparo; el CF final decide la recomendación.</p>
      </div>}
      {event.kind === 'fire' && <div className="motor-trace-body">
        <p><strong>{event.step.regla.toUpperCase()}</strong> escribe <strong>{readable(event.step.conclusion[0])} = {readable(event.step.conclusion[1])}</strong>.</p>
        <div className="motor-trace-formula">CF premisas {formatCF(event.step.cfSi)} × CF regla {formatCF(event.step.cfRegla)} = <strong>aporte {formatCF(event.step.aporte)}</strong></div>
        {event.step.antes !== null && <p>Se combina con CF {formatCF(event.step.antes)} de la misma conclusión: acumulado {formatCF(event.step.despues)}.</p>}
        <p className="motor-trace-note">{event.step.porque}</p>
      </div>}
      {event.kind === 'stop' && <div className="motor-trace-body">
        <p className="motor-trace-emphasis">No quedan reglas candidatas sin disparar. El motor detiene la evaluación.</p>
        <p>{result.steps.length} {result.steps.length === 1 ? 'regla disparada' : 'reglas disparadas'} · {result.excluded.length} {result.excluded.length === 1 ? 'regla descartada' : 'reglas descartadas'}.</p>
      </div>}
      {event.kind === 'result' && <div className="motor-trace-body">
        {result.recommendation ? <>
          <p className="motor-trace-emphasis">Prioridad {readable(result.recommendation.valor)} <strong>· CF {formatCF(result.recommendation.cf)}</strong></p>
          <p>Es un hecho inferido por el motor y supera el umbral estricto de 0,20.</p>
        </> : <>
          <p className="motor-trace-emphasis">Sin recomendación</p>
          <p>{result.inferred.length ? 'Hay conclusiones candidatas, pero ninguna supera el umbral estricto de CF 0,20.' : 'Ninguna regla pudo escribir una conclusión. El motor se abstiene sin inventar una prioridad.'}</p>
        </>}
        {!!result.inferred.length && <div className="motor-trace-results">{result.inferred.map(fact => <div key={`${fact.nombre}:${fact.valor}`} data-winner={result.recommendation?.valor === fact.valor ? 'true' : undefined}>
          <span>Prioridad {readable(fact.valor)} <small>{fact.origen.map(id => id.toUpperCase()).join(' + ')}</small></span>
          <strong>CF {formatCF(fact.cf)}</strong>
        </div>)}</div>}
        {!result.inferred.length && !!result.excluded.length && <p className="motor-trace-note">Por ejemplo, {result.excluded[0].regla.toUpperCase()} no se disparó: {result.excluded[0].motivo}</p>}
      </div>}
    </div>
    <div className="motor-trace-actions">
      <button type="button" disabled={activeIndex === 0} onClick={() => setRequestedIndex(activeIndex - 1)}>← Evento anterior</button>
      <span>{eventNames[event.kind]} · {activeIndex + 1}/{result.trace.length}</span>
      <button type="button" disabled={activeIndex === result.trace.length - 1} onClick={() => setRequestedIndex(activeIndex + 1)}>Evento siguiente →</button>
    </div>
  </section>;
}
