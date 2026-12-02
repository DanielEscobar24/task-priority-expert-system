'use client';
import {useEffect, useRef, useState, type FormEvent} from 'react';
import {conditionMatches} from '../../priority-core';
import type {EvaluationResult, Fact, Knowledge, Step} from '../../priority-core';
import type {CalendarTask} from './types';
import {consultTask, type AskedFact, type ConsultationAnswers, type ConsultationQuestion} from './consultation';

const options = {
  importancia: [['alta', 'Alta'], ['media', 'Media'], ['baja', 'Baja']],
  esfuerzo: [['alto', 'Alto'], ['medio', 'Medio'], ['bajo', 'Bajo']],
} as const;
const labels = {importancia: 'importancia', esfuerzo: 'esfuerzo'};
const phrases = {importancia: 'la importancia', esfuerzo: 'el esfuerzo'};
const formatCF = (value: number) => value.toFixed(4).replace('.', ',');
const readable = (value: string | number | boolean) => String(value).replaceAll('_', ' ');

function conditionText([name, operator, expected]: ConsultationQuestion['condition']) {
  const label = name === 'plazo' ? 'el plazo' : name === 'esfuerzo' ? 'el esfuerzo' : 'la importancia';
  return `${label} ${operator === '==' ? 'sea' : operator === '!=' ? 'sea diferente de' : `cumpla ${operator}`} ${readable(expected)}`;
}

export default function GuidedConsultation({task, knowledge, referenceDate, savedResult, onApply}: {
  task: CalendarTask; knowledge: Knowledge; referenceDate: string; savedResult: string;
  onApply: (answers: ConsultationAnswers) => void;
}) {
  const [answers, setAnswers] = useState<ConsultationAnswers>({});
  const [lastAnswers, setLastAnswers] = useState<Partial<Record<AskedFact, Fact>>>({});
  const [showWhy, setShowWhy] = useState(false);
  const snapshot = consultTask(knowledge, task, referenceDate, answers);
  const answered = (['importancia', 'esfuerzo'] as const).filter(name => answers[name] !== undefined);
  const canApply = Boolean(answers.importancia !== null && answers.esfuerzo !== null && (['importancia', 'esfuerzo'] as const).some(name =>
    answers[name] && (answers[name].valor !== task.hechos[name]?.valor || answers[name].cf !== task.hechos[name]?.cf)));

  function answer(name: AskedFact, fact: Fact | null) {
    if (fact) setLastAnswers(previous => ({...previous, [name]: fact}));
    setAnswers(previous => ({...previous, [name]: fact}));
    setShowWhy(false);
  }

  return <section className="guided-consultation" aria-label="Consulta guiada del motor">
    <div className="guided-heading">
      <strong>Consulta en vivo <span>· respuestas temporales</span></strong>
      <small>Tarea guardada: {savedResult}</small>
    </div>
    {(snapshot.status === 'question' || snapshot.status === 'done') && <div className="guided-date-context">
      <span>Entrega: <strong>{readable(snapshot.facts.fecha_entrega.valor)}</strong></span>
      <span>Referencia: <strong>{referenceDate}</strong></span>
      <span>Plazo: <strong>{readable(snapshot.facts.plazo.valor)}</strong></span>
    </div>}
    {answered.length > 0 && <div className="guided-answers" aria-label="Respuestas de esta consulta">
      {answered.map(name => <button key={name} type="button" onClick={() => setAnswers(previous => ({...previous, [name]: undefined}))}>
        <span>{labels[name]}: {answers[name] === null ? 'No sé' : readable(answers[name]!.valor)}</span><small>Cambiar</small>
      </button>)}
    </div>}
    {snapshot.status === 'question' && <QuestionCard key={snapshot.question.name} question={snapshot.question}
      suggested={lastAnswers[snapshot.question.name] ?? task.hechos[snapshot.question.name]}
      suggestionLabel={lastAnswers[snapshot.question.name] ? 'Última respuesta' : 'Sugerencia de la tarea'} number={answered.length + 1}
      showWhy={showWhy} onToggleWhy={() => setShowWhy(value => !value)}
      onAnswer={fact => answer(snapshot.question.name, fact)} />}
    {snapshot.status === 'overdue' && <div className="guided-finish" role="status">
      <span className="guided-kicker">Consulta detenida</span><h4>Entrega vencida</h4>
      <p>La entrega es anterior a {referenceDate}. El gestor no recomienda una prioridad para tareas vencidas.</p>
    </div>}
    {snapshot.status === 'error' && <div className="guided-finish" role="alert">
      <span className="guided-kicker">Consulta detenida</span><h4>Revisa los datos de la tarea</h4><p>{snapshot.message}</p>
    </div>}
    {snapshot.status === 'done' && <HowSummary result={snapshot.result} knowledge={knowledge} answers={answers}
      canApply={canApply} onApply={() => onApply(answers)}
      onRestart={() => {setAnswers({});setLastAnswers({});setShowWhy(false);}} />}
  </section>;
}

function QuestionCard({question, suggested, suggestionLabel, number, showWhy, onToggleWhy, onAnswer}: {
  question: ConsultationQuestion; suggested?: Fact; suggestionLabel: string; number: number; showWhy: boolean;
  onToggleWhy: () => void; onAnswer: (fact: Fact | null) => void;
}) {
  const [value, setValue] = useState(String(suggested?.valor ?? ''));
  const [certainty, setCertainty] = useState(String(suggested?.cf ?? 1));
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {heading.current?.focus();}, []);
  const parsedCF = Number(certainty);
  const valid = options[question.name].some(([item]) => item === value) && certainty.trim() !== '' && Number.isFinite(parsedCF) && parsedCF >= -1 && parsedCF <= 1;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!valid) return;
    onAnswer({valor: value, cf: parsedCF, clase: 'inicial', origen: 'Respuesta declarada por el usuario en la consulta en vivo.'});
  }

  return <div className="guided-question" aria-live="polite">
    <span className="guided-kicker">Pregunta {number} · la necesita {question.rule.id.toUpperCase()}</span>
    <h4 ref={heading} tabIndex={-1}>¿Cuál es {phrases[question.name]} de esta tarea?</h4>
    <button type="button" className="guided-why-trigger" aria-expanded={showWhy} onClick={onToggleWhy}>¿Por qué esta pregunta? {showWhy ? '−' : '+'}</button>
    {showWhy && <div className="guided-why"><strong>{question.rule.id.toUpperCase()} necesita comprobar que {conditionText(question.condition)}.</strong><p>{question.rule.porque}</p><small>Orden de regla {question.rule.prioridad}. Esta es una condición por comprobar, no una conclusión.</small></div>}
    <form onSubmit={submit}>
      <div className="guided-inputs">
        <label>Valor
          <select value={value} onChange={event => setValue(event.target.value)} required>
            <option value="" disabled>Seleccionar</option>
            {options[question.name].map(([item, label]) => <option key={item} value={item}>{label}</option>)}
          </select>
        </label>
        <label>Factor de certeza
          <input type="number" min="-1" max="1" step="0.0001" value={certainty} onChange={event => setCertainty(event.target.value)} aria-label={`CF de ${question.name}`} />
        </label>
      </div>
      <input className="guided-slider" type="range" min="-1" max="1" step="0.0001" value={valid ? parsedCF : 0}
        onChange={event => setCertainty(event.target.value)} aria-label={`Deslizar CF de ${question.name}`} />
      <div className="guided-actions"><button type="button" onClick={() => onAnswer(null)}>No sé</button><button type="submit" className="guided-primary" disabled={!valid}>Responder y continuar</button></div>
    </form>
    {suggested && <p className="guided-suggestion">{suggestionLabel}: {readable(suggested.valor)}, CF {formatCF(suggested.cf)}. Puedes cambiarla antes de responder.</p>}
  </div>;
}

function stepFacts(step: Step, knowledge: Knowledge, facts: Record<string, Fact>) {
  const rule = knowledge.reglas.find(item => item.id === step.regla);
  return rule?.si.map(([name]) => `${name.replaceAll('_', ' ')} ${readable(facts[name]?.valor ?? '?')} (CF ${formatCF(facts[name]?.cf ?? 0)})`).join(' · ') ?? '';
}

function HowSummary({result, knowledge, answers, canApply, onApply, onRestart}: {
  result: EvaluationResult; knowledge: Knowledge; answers: ConsultationAnswers;
  canApply: boolean; onApply: () => void; onRestart: () => void;
}) {
  const recommendation = result.recommendation;
  const alternatives = result.inferred.filter(item => item.nombre === 'prioridad_tarea');
  const distinctSteps = result.steps.filter((step, index, steps) => steps.findIndex(item => item.conclusion[1] === step.conclusion[1]) === index);
  const conflict = distinctSteps.length > 1;
  const unknown = (['importancia', 'esfuerzo'] as const).filter(name => answers[name] === null);
  const unasked = (['importancia', 'esfuerzo'] as const).filter(name => answers[name] === undefined);
  const blockerRelevance = (id: string) => {
    const rule = knowledge.reglas.find(item => item.id === id);
    const importance = rule?.si.find(([name]) => name === 'importancia');
    const fact = result.initial.importancia;
    return {matches: Number(Boolean(importance && fact && conditionMatches(fact.valor, importance[1], importance[2]))), conditions: rule?.si.length ?? 0};
  };
  const blockers = [...result.excluded].map(item => ({...item,
    visibleFailures: item.fallos.filter(failure => !unasked.some(name => failure.includes(`Falta el dato ${name}`))),
  })).filter(item => item.visibleFailures.length > 0).sort((a, b) => {
    const left = blockerRelevance(a.regla), right = blockerRelevance(b.regla);
    return a.visibleFailures.length - b.visibleFailures.length || right.matches - left.matches || right.conditions - left.conditions;
  }).slice(0, 2);
  const heading = useRef<HTMLHeadingElement>(null);
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => {
    heading.current?.focus({preventScroll: true});
    container.current?.scrollIntoView({block: 'start'});
  }, []);

  return <div ref={container} className="guided-finish" role="status">
    <span className="guided-kicker">Consulta terminada · Cómo se obtuvo</span>
    <div className="guided-result"><h4 ref={heading} tabIndex={-1}>{recommendation ? `Prioridad ${readable(recommendation.valor)}` : 'Sin recomendación'}</h4>
      {recommendation && <strong>CF {formatCF(recommendation.cf)} &gt; 0,20</strong>}</div>
    <p>{recommendation ? 'Hecho nuevo: prioridad_tarea. El motor lo calculó; no estaba en los datos iniciales.'
      : alternatives.length ? 'Las candidatas no superaron el umbral estricto de CF 0,20. El motor se abstiene.'
        : 'Ninguna regla pudo escribir prioridad_tarea. El motor se abstiene.'}</p>
    {unknown.length > 0 && <p className="guided-unknown">«No sé» en {unknown.join(' y ')}: {knowledge.reglas.every(rule => unknown.some(name => rule.si.some(([fact]) => fact === name)))
      ? 'todas las reglas que escriben la prioridad requieren ese dato.'
      : 'las reglas que requieren ese dato quedaron bloqueadas.'} No se inventó una respuesta{unasked.length ? ` ni se preguntó ${unasked.join(' y ')} porque ya no cambiaba el resultado` : ''}.</p>}
    {conflict && <div className="guided-conflict"><h5>Conflicto resuelto</h5>
      <div>{alternatives.map(item => <span key={String(item.valor)} data-winner={recommendation?.valor === item.valor}>Prioridad {readable(item.valor)} · CF {formatCF(item.cf)}</span>)}</div>
      <p>{distinctSteps[0].regla.toUpperCase()} (orden {distinctSteps[0].prioridad}) se disparó antes que {distinctSteps[1].regla.toUpperCase()} (orden {distinctSteps[1].prioridad}). Ganó el CF mayor.</p>
    </div>}
    {!recommendation && blockers.length > 0 && <div className="guided-blockers"><h5>Condiciones que impidieron concluir</h5>
      {blockers.map(item => <p key={item.regla}><strong>{item.regla.toUpperCase()}</strong>: {item.visibleFailures.join('; ').replace(/[.;\s]+$/, '')}.</p>)}</div>}
    {!recommendation && alternatives.length > 0 && <div className="guided-blockers"><h5>Candidatas bajo el umbral</h5>
      {alternatives.map(item => <p key={String(item.valor)}>Prioridad {readable(item.valor)} con CF {formatCF(item.cf)}; no supera 0,20.</p>)}</div>}
    {result.steps.length > 0 && <div className="guided-how"><h5>Reglas y cuenta del CF</h5>
      <ol>{result.steps.map((step, index) => <li key={`${step.regla}-${index}`}>
        <div className="guided-step-title"><strong>{index + 1}. {step.regla.toUpperCase()} → prioridad {readable(step.conclusion[1])}</strong><span>Orden {step.prioridad}</span></div>
        <p><strong>Porque:</strong> {knowledge.reglas.find(item => item.id === step.regla)?.porque}</p>
        <p><strong>Datos usados:</strong> {stepFacts(step, knowledge, result.initial)}</p>
        <div className="guided-formula">CF de premisas {formatCF(step.cfSi)} × CF de regla {formatCF(step.cfRegla)} = aporte {formatCF(step.aporte)}
          {step.antes !== null && <> · combinado con {formatCF(step.antes)} → {formatCF(step.despues)}</>}</div>
      </li>)}</ol>
    </div>}
    <div className="guided-finish-actions">
      <button type="button" className="guided-restart" onClick={onRestart}>Reiniciar consulta</button>
      {canApply && <button type="button" className="guided-apply" onClick={onApply}>Aplicar a la tarea y reordenar</button>}
      {!canApply && <small className="guided-apply-note">{unknown.length ? '«No sé» solo afecta esta consulta. Para guardar cambios, responde el dato o usa «Editar datos».'
        : unasked.length ? `No se pidió ${unasked.join(' y ')} porque no cambiaba el resultado. No hay respuestas nuevas que aplicar.`
          : 'Sin cambios para guardar'}</small>}
    </div>
  </div>;
}
