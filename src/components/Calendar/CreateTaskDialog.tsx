import Tooltip from '@mui/material/Tooltip';
import {useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent} from 'react';
import {validDateKey} from '../../lib/calendar';
import {kb} from '../../lib/data';
import type {Condition, Fact} from '../../priority-core';
import {evaluateCalendarTask, type CalendarEvaluation} from './evaluation';
import type {CalendarTask} from './types';
import {ScheduleDialog} from './slots/styled';
import EngineTrace from './EngineTrace';

const fields = [
  {name: 'importancia', label: 'Importancia', help: 'Indica cuánto afecta esta tarea a tus objetivos o compromisos. No es la prioridad recomendada por el motor.', options: [['alta', 'Alta'], ['media', 'Media'], ['baja', 'Baja']]},
  {name: 'esfuerzo', label: 'Esfuerzo', help: 'Valora el trabajo que requiere: alto, medio o bajo. No se convierte en horas ni duración.', options: [['alto', 'Alto'], ['medio', 'Medio'], ['bajo', 'Bajo']]},
] as const;

type Props = {
  date: string;
  referenceDate: string;
  taskIndex: number;
  task?: CalendarTask;
  onCreate: (task: CalendarTask, date: string, alignToDelivery?: boolean) => void;
  onDelete?: () => void;
  onClose: () => void;
};

type Draft = {title: string; description: string; date: string; importancia: string; esfuerzo: string};
type Preview = CalendarEvaluation | {status: 'waiting'; message: string};
const formatCF = (value: number) => value.toFixed(4).replace('.', ',');
const stageLabels = ['Datos', 'Reglas', 'Resultado'] as const;

export default function CreateTaskDialog({date, referenceDate, taskIndex, task, onCreate, onDelete, onClose}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [alignToDelivery, setAlignToDelivery] = useState(false);
  const [panelView, setPanelView] = useState<'recorrido' | 'reglas'>('recorrido');
  const [activeStage, setActiveStage] = useState(0);
  const [certainty, setCertainty] = useState<Record<string, string>>(() => Object.fromEntries(
    ['importancia', 'esfuerzo', 'fecha_entrega'].map(name => [name, String(task?.hechos[name]?.cf ?? 1)]),
  ));
  const storedDelivery = task?.hechos.fecha_entrega?.valor ?? task?.deliveryDate ?? '';
  const initialDelivery = task ? storedDelivery === 'sin_fecha' ? '' : String(storedDelivery) : date;
  const [draft, setDraft] = useState<Draft>(() => ({
    title: task?.caso ?? '', description: task?.description ?? '', date: initialDelivery,
    importancia: String(task?.hechos.importancia?.valor ?? ''), esfuerzo: String(task?.hechos.esfuerzo?.valor ?? ''),
  }));
  const cfValues = Object.fromEntries(Object.entries(certainty).map(([name, raw]) => [name, raw.trim() === '' ? NaN : Number(raw)]));
  const validCertainty = Object.values(cfValues).every(value => Number.isFinite(value) && value >= -1 && value <= 1);
  const preview: Preview = useMemo(() => {
    if (!draft.importancia || !draft.esfuerzo) return {status: 'waiting', message: 'Selecciona importancia y esfuerzo para iniciar el recorrido.'};
    if (draft.date && !validDateKey(draft.date)) return {status: 'waiting', message: 'Revisa la fecha de entrega para evaluar el plazo.'};
    if (!validCertainty) return {status: 'waiting', message: 'Cada certeza debe estar entre −1 y 1.'};
    if (!referenceDate) return {status: 'waiting', message: 'La fecha de referencia aún no está disponible.'};
    return evaluateCalendarTask(kb, buildTask(draft, cfValues, task), referenceDate);
  }, [draft, certainty, referenceDate, task, validCertainty]);
  const evaluation = preview.status === 'evaluated' ? preview.evaluation : null;
  const result = evaluation?.status === 'evaluated' ? evaluation.result : null;
  const recommendation = result?.recommendation;
  useEffect(() => {dialog.current?.showModal();}, []);

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.title.trim() || (draft.date && !validDateKey(draft.date))) {
      setError('Indica un título y, si corresponde, una fecha válida.');
      return;
    }
    if (!validCertainty) {
      setError('Cada factor de certeza debe estar entre −1 y 1.');
      return;
    }
    if (fields.some(field => !field.options.some(option => option[0] === draft[field.name]))) {
      setError('Selecciona la importancia y el esfuerzo de la tarea.');
      return;
    }
    onCreate(buildTask(draft, cfValues, task), draft.date, alignToDelivery);
    onClose();
  }

  return (
    <ScheduleDialog taskIndex={taskIndex} ref={dialog} aria-labelledby="create-task-title" onCancel={onClose}>
      <div className="dialog-heading">
        <div><span className="dialog-kicker">Tarea</span><h2 id="create-task-title">{task ? 'Editar tarea' : 'Nueva tarea'}</h2></div>
        <button type="button" aria-label="Cerrar" onClick={onClose}>×</button>
      </div>
      <div className="dialog-layout">
      <form id="task-editor-form" onSubmit={save}>
        <div className="task-form-fields">
          <div className="form-full-width">
            <FieldLabel id="new-task-title" label="Título" required help="Escribe un nombre que identifique la actividad que quieres organizar." />
            <input id="new-task-title" name="title" autoFocus required aria-required="true" maxLength={160} value={draft.title} onChange={event => setDraft(previous => ({...previous, title: event.target.value}))} />
          </div>
          <div className="form-full-width">
            <FieldLabel id="new-task-description" label="Descripción" help="Añade detalles útiles para recordar la tarea. Puedes dejarla vacía; no se interpreta como origen de los hechos ni se envía al motor." />
            <textarea id="new-task-description" name="description" rows={3} maxLength={2000} value={draft.description} onChange={event => setDraft(previous => ({...previous, description: event.target.value}))} placeholder="Detalles, contexto o notas de la tarea" />
          </div>
          <div>
            <FieldLabel id="new-task-date" label="Fecha de entrega" help="Puedes dejarla vacía si no tienes un vencimiento. El motor usa esta fecha y la referencia para calcular el plazo. Al cambiarla, la tarjeta se ubica en ese día; al quitarla, queda sin día asignado. Arrastrar la tarjeta no cambia su entrega." />
            <input id="new-task-date" name="date" type="date" value={draft.date} onChange={event => setDraft(previous => ({...previous, date: event.target.value}))} />
            {task && draft.date && draft.date === initialDelivery && date !== draft.date && <label className="align-delivery"><input type="checkbox" checked={alignToDelivery} onChange={event => setAlignToDelivery(event.target.checked)} /> Ubicar en esta fecha al guardar</label>}
          </div>
          {fields.map(field => (
            <div key={field.name}>
              <FieldLabel id={`new-task-${field.name}`} label={field.label} required help={field.help} />
              <select id={`new-task-${field.name}`} name={field.name} required aria-required="true" value={draft[field.name]} onChange={event => setDraft(previous => ({...previous, [field.name]: event.target.value}))}>
                <option value="" disabled>Seleccionar</option>
                {field.options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </div>
          ))}
        </div>
        <details className="advanced-settings">
          <summary><span className="advanced-icon" aria-hidden="true">⚙</span><span><strong>Configuración avanzada</strong><small>Certezas de entrada y reglas del motor</small></span><span className="advanced-chevron" aria-hidden="true">⌄</span></summary>
          <p className="advanced-intro">Define cuánto apoyas cada dato. El motor recalcula la prioridad al guardar; CF 1 significa certeza completa.</p>
          <div className="certainty-fields">
            {[['importancia', 'Importancia'], ['esfuerzo', 'Esfuerzo'], ['fecha_entrega', 'Fecha de entrega']].map(([name, label]) => <CertaintyControl
              key={name} name={name} label={label} value={certainty[name]}
              onChange={value => setCertainty(previous => ({...previous, [name]: value}))}
            />)}
          </div>
          <button type="button" className="rules-trigger" aria-pressed={panelView === 'reglas'} aria-controls="engine-panel" onClick={() => setPanelView(panelView === 'reglas' ? 'recorrido' : 'reglas')}>
            {panelView === 'reglas' ? 'Volver al recorrido' : `Consultar las ${kb.reglas.length} reglas`} <span aria-hidden="true">›</span>
          </button>
        </details>
        {error && <p role="alert">{error}</p>}
      </form>
      <EnginePreviewPanel preview={preview} draft={draft} certainty={cfValues} referenceDate={referenceDate}
        panelView={panelView} onPanelViewChange={setPanelView} activeStage={activeStage} onStageChange={setActiveStage} />
      </div>
      {confirmDelete && <p className="delete-warning" role="alert">Esta tarea se quitará del calendario y del listado en esta sesión.</p>}
      <div className="dialog-actions">
        {onDelete && (confirmDelete
          ? <button type="button" className="delete-task confirm" onClick={onDelete}>Sí, eliminar tarea</button>
          : <button type="button" className="delete-task" onClick={() => setConfirmDelete(true)}>Eliminar tarea</button>)}
        <button type="button" onClick={onClose}>Cancelar</button>
        <button className="add-task" type="submit" form="task-editor-form">{task ? 'Guardar y reevaluar' : 'Crear tarea'}</button>
      </div>
    </ScheduleDialog>
  );
}

function buildTask(draft: Draft, certainty: Record<string, number>, previousTask?: CalendarTask): CalendarTask {
  const hechos: Record<string, Fact> = {};
  for (const field of fields) {
    const valor = draft[field.name];
    const previous = previousTask?.hechos[field.name];
    hechos[field.name] = previous?.valor === valor && previous.cf === certainty[field.name] ? {...previous} : {
      valor, cf: certainty[field.name], clase: 'inicial',
      origen: 'Valor y certeza declarados por el usuario en la configuración de la tarea.',
    };
  }
  const deliveryValue = draft.date || 'sin_fecha';
  const previousDelivery = previousTask?.hechos.fecha_entrega;
  hechos.fecha_entrega = previousDelivery?.valor === deliveryValue && previousDelivery.cf === certainty.fecha_entrega ? {...previousDelivery} : {
    valor: deliveryValue, cf: certainty.fecha_entrega, clase: 'inicial',
    origen: 'Fecha y certeza declaradas por el usuario en la configuración de la tarea.',
  };
  return {caso: draft.title.trim() || 'Vista previa', hechos, ...(draft.description.trim() ? {description: draft.description.trim()} : {})};
}

function EnginePreviewPanel({preview, draft, certainty, referenceDate, panelView, onPanelViewChange, activeStage, onStageChange}: {
  preview: Preview; draft: Draft; certainty: Record<string, number>; referenceDate: string;
  panelView: 'recorrido' | 'reglas'; onPanelViewChange: (view: 'recorrido' | 'reglas') => void;
  activeStage: number; onStageChange: (stage: number) => void;
}) {
  const evaluation = preview.status === 'evaluated' ? preview.evaluation : null;
  const result = evaluation?.status === 'evaluated' ? evaluation.result : null;
  const recommendation = result?.recommendation;
  const pending = preview.status === 'waiting' || preview.status === 'error';
  const title = preview.status === 'waiting' ? 'Esperando datos'
    : preview.status === 'error' ? 'No se pudo evaluar'
    : evaluation?.status === 'overdue' ? 'Entrega vencida'
    : recommendation ? `Prioridad ${String(recommendation.valor)}` : 'Sin recomendación';
  const detail = preview.status === 'waiting' ? preview.message
    : preview.status === 'error' ? preview.message
    : evaluation?.status === 'overdue' ? 'La entrega es anterior a la referencia; el motor la deja fuera de priorización.'
    : recommendation ? 'Conclusión calculada con los valores actuales del formulario.'
    : 'El motor se abstiene: no hay conclusión con CF superior a 0,20.';

  return <aside id="engine-panel" className="rules-panel engine-panel" aria-label={panelView === 'reglas' ? 'Reglas del motor' : 'Vista previa del motor'}>
    <div className="rules-panel-heading">
      <div><small>{panelView === 'reglas' ? 'Base de conocimiento' : 'Evaluación en vivo'}</small><h3>{panelView === 'reglas' ? 'Reglas del motor' : 'Recorrido del motor'}</h3></div>
      <span className="rules-count">{panelView === 'reglas' ? `${kb.reglas.length} reglas` : 'Vista previa'}</span>
    </div>
    <div className="engine-tabs" aria-label="Contenido del panel">
      <button type="button" aria-pressed={panelView === 'recorrido'} onClick={() => onPanelViewChange('recorrido')}>Recorrido</button>
      <button type="button" aria-pressed={panelView === 'reglas'} onClick={() => onPanelViewChange('reglas')}>Reglas</button>
    </div>
    {panelView === 'reglas' ? <div className="rules-content">
      <p>Se evalúan por orden de prioridad. La certeza de cada regla se combina con la de los datos que cumplen sus condiciones.</p>
      <ol>{kb.reglas.map(rule => <li key={rule.id}>
        <div className="rule-heading"><strong>{rule.id.toUpperCase()}</strong><span>Orden {rule.prioridad}</span><span>CF {rule.cf}</span></div>
        <p><span className="rule-label">Si</span> {rule.si.map(describeCondition).join(' · ')}</p>
        <p><span className="rule-label">Entonces</span> <strong>prioridad {String(rule.entonces[1])}</strong></p>
      </li>)}</ol>
    </div> : <div className="engine-content">
      <div className={`engine-result${recommendation ? ' has-result' : ''}`} role="status" aria-live="polite">
        <span className="engine-result-label">Resultado provisional</span>
        <div className="engine-result-value"><strong>{title}</strong>{recommendation && <span>CF {formatCF(recommendation.cf)}</span>}</div>
        <p>{detail}</p>
      </div>
      {pending ? <div className="engine-empty"><span aria-hidden="true">◎</span><p>El recorrido aparecerá aquí al completar los datos necesarios. Puedes ajustar las certezas y ver cómo cambia antes de guardar.</p></div> : <>
        <div className="engine-stage-nav" aria-label="Etapas del recorrido">
          {stageLabels.map((label, index) => <button key={label} type="button" aria-current={activeStage === index ? 'step' : undefined} onClick={() => onStageChange(index)}><span>{index + 1}</span>{label}</button>)}
        </div>
        <section className="engine-stage" aria-live="polite">
          <span className="engine-stage-kicker">Paso {activeStage + 1} de 3</span>
          {activeStage === 0 && <>
            <h4>Datos que recibe el motor</h4>
            <p>La fecha de referencia prepara el plazo sin modificar la tarea.</p>
            <dl className="engine-facts">
              <div><dt>Importancia</dt><dd>{draft.importancia} <small>CF {formatCF(certainty.importancia)}</small></dd></div>
              <div><dt>Esfuerzo</dt><dd>{draft.esfuerzo} <small>CF {formatCF(certainty.esfuerzo)}</small></dd></div>
              <div><dt>Entrega</dt><dd>{draft.date || 'Sin fecha'} <small>CF {formatCF(certainty.fecha_entrega)}</small></dd></div>
              <div><dt>Plazo preparado</dt><dd>{evaluation?.plazo.replaceAll('_', ' ')} <small>Referencia {referenceDate}</small></dd></div>
            </dl>
          </>}
          {activeStage === 1 && <>
            <h4>Decisiones del motor, evento a evento</h4>
            {evaluation?.status === 'overdue' ? <p>La entrega está vencida. No se ejecutan las reglas de prioridad.</p>
              : result ? <EngineTrace result={result} /> : <p>Completa los datos para ver el recorrido.</p>}
          </>}
          {activeStage === 2 && <>
            <h4>Conclusión del recorrido</h4>
            {recommendation ? <p>El motor infiere <strong>prioridad {String(recommendation.valor)}</strong> con CF {formatCF(recommendation.cf)}. Este hecho no estaba en los datos de entrada.</p>
              : <p>{evaluation?.status === 'overdue' ? 'No se calcula prioridad para una tarea vencida.' : 'El motor se abstiene porque ninguna candidata supera CF 0,20.'}</p>}
            {!!result?.inferred.length && <div className="engine-candidates"><strong>{result.inferred.length > 1 ? 'Candidatas en conflicto' : 'Candidata inferida'}</strong>
              {result.inferred.map(fact => <div key={`${fact.nombre}:${fact.valor}`} data-winner={recommendation?.valor === fact.valor ? 'true' : undefined}>
                <span>Prioridad {String(fact.valor)}{recommendation?.valor === fact.valor && <em> · elegida</em>}<small>{fact.origen.join(' + ')}</small></span><b>CF {formatCF(fact.cf)}</b>
              </div>)}
            </div>}
            <small>El CF expresa apoyo a la conclusión, no probabilidad.</small>
          </>}
        </section>
        <div className="engine-stage-actions">
          <button type="button" disabled={activeStage === 0} onClick={() => onStageChange(activeStage - 1)}>Etapa anterior</button>
          <button type="button" disabled={activeStage === 2} onClick={() => onStageChange(activeStage + 1)}>Siguiente etapa <span aria-hidden="true">→</span></button>
        </div>
      </>}
    </div>}
  </aside>;
}

function describeCondition([name, operator, value]: Condition): string {
  if (name === 'plazo' && value === 'sin_fecha') return operator === '!=' ? 'Plazo definido' : 'Sin fecha de entrega';
  const label = name === 'importancia' ? 'Importancia' : name === 'esfuerzo' ? 'Esfuerzo' : name.replaceAll('_', ' ');
  return `${label} ${operator === '==' ? 'es' : 'no es'} ${String(value).replaceAll('_', ' ')}`;
}

function CertaintyControl({name, label, value, onChange}: {name: string; label: string; value: string; onChange: (value: string) => void}) {
  const parsed = Number(value);
  const sliderValue = Number.isFinite(parsed) ? Math.max(-1, Math.min(1, parsed)) : 0;
  return <div className="certainty-field">
    <label htmlFor={`cf-${name}`}>{label}</label>
    <small>Factor de certeza · −1 a 1</small>
    <input id={`cf-${name}`} aria-label={`CF de ${label}`} type="number" min="-1" max="1" step="any"
      value={value} onChange={event => onChange(event.target.value)} />
    <input className="certainty-slider" aria-label={`Deslizar CF de ${label}`} type="range" min="-1" max="1" step="0.0001"
      value={sliderValue} style={{'--cf-position': `${(sliderValue + 1) * 50}%`} as CSSProperties}
      onInput={event => onChange(event.currentTarget.value)} onChange={event => onChange(event.target.value)} />
    <div className="certainty-scale" aria-hidden="true"><span>−1</span><span>0</span><span>+1</span></div>
  </div>;
}

function FieldLabel({id, label, help, required = false}: {id: string; label: string; help: string; required?: boolean}) {
  return (
    <div className="field-label-row">
      <label htmlFor={id}>{label}{required && <span aria-hidden="true"> *</span>}</label>
      <Tooltip title={help} describeChild arrow slotProps={{popper: {disablePortal: true}}}>
        <button className="field-help" type="button" aria-label={`Ayuda: ${label}`}>?</button>
      </Tooltip>
    </div>
  );
}
