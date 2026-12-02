import type {Value, Operator, Step, Inferred, AgendaCandidate, TraceEvent} from './types';
import {parseKnowledge, parseCase} from './validation';
import {round4, combineCF} from './certainty';

export const THRESHOLD = 0.20;

export function conditionMatches(actual: Value, op: Operator, expected: Value): boolean {
 // Sin coerción: 4 no es "4", true no es 1.
 if (typeof actual !== typeof expected) return false;
 if (op === '==') return actual === expected;
 if (op === '!=') return actual !== expected;
 if (typeof actual !== 'number' || typeof expected !== 'number') return false;
 return op === '>' ? actual > expected : op === '>=' ? actual >= expected : op === '<' ? actual < expected : actual <= expected;
}
export function evaluate(knowledgeInput: unknown, caseInput: unknown, goal = 'prioridad_tarea') {
 const kb = parseKnowledge(knowledgeInput), parsed = parseCase(caseInput);
 const input = {...parsed, hechos: Object.fromEntries(Object.entries(parsed.hechos).map(([name,f])=>[name,{...f,cf:round4(f.cf)}]))};
 // La BF de entrada no debe incluir las conclusiones ni hechos intermedios.
 const outputs = new Set(kb.reglas.map(r=>r.entonces[0]));
 for (const n of Object.keys(input.hechos)) if (outputs.has(n)) throw Error(`La conclusión ${n} no puede venir precargada.`);
 const steps: Step[] = [], inferred: Inferred[] = [], excluded: {regla: string; motivo: string; fallos: string[]}[] = [];
 const trace: TraceEvent[] = [{kind:'load',factCount:Object.keys(input.hechos).length}];
 const agenda = kb.reglas.map((r,index)=>({r,index})).sort((a,b)=>b.r.prioridad-a.r.prioridad || b.r.si.length-a.r.si.length || a.index-b.index);
 const eligible: {rule: (typeof kb.reglas)[number]; candidate: AgendaCandidate}[] = [];
 for (const {r} of agenda) {
  const failures: string[] = [];
  const cf = r.si.map(([n,op,expected])=>{
   const f=input.hechos[n];
   if (!f) {failures.push(`Falta el dato ${n.replaceAll('_',' ')}.`);return 0;}
   if (!conditionMatches(f.valor,op,expected)) {
    const condition = op === '==' ? `debe ser ${String(expected).replaceAll('_',' ')}`
     : op === '!=' ? `debe ser distinto de ${String(expected).replaceAll('_',' ')}`
     : `debe cumplir ${op} ${String(expected)}`;
    failures.push(`${n.replaceAll('_',' ')} ${condition}; se observó ${String(f.valor).replaceAll('_',' ')}.`);
    return 0;
   }
   if (f.cf <= THRESHOLD) failures.push(`${n.replaceAll('_',' ')} tiene CF ${f.cf.toFixed(4).replace('.',',')} y no supera 0,20.`);
   return f.cf;
  });
  const cfSi = Math.min(...cf);
  if (cfSi <= THRESHOLD) { excluded.push({regla:r.id,motivo:failures.join(' '),fallos:failures}); continue; }
  eligible.push({rule:r,candidate:{regla:r.id,prioridad:r.prioridad,condiciones:r.si.length,cfSi,conclusion:r.entonces}});
 }
 for (let index=0; index<eligible.length; index++) {
  const {rule:r,candidate} = eligible[index];
  const cycle=index+1;
  const candidates=eligible.slice(index).map(item=>item.candidate);
  trace.push({kind:'agenda',cycle,candidates});
  const next=candidates[1];
  const reason=!next ? `${r.id.toUpperCase()} es la única regla candidata.`
    : candidate.prioridad!==next.prioridad ? `${r.id.toUpperCase()} va antes que ${next.regla.toUpperCase()}: orden ${candidate.prioridad} frente a ${next.prioridad}.`
    : candidate.condiciones!==next.condiciones ? `${r.id.toUpperCase()} va antes que ${next.regla.toUpperCase()}: ${candidate.condiciones} condiciones frente a ${next.condiciones}.`
    : `${r.id.toUpperCase()} va antes que ${next.regla.toUpperCase()} por su posición en la base de conocimiento.`;
  trace.push({kind:'select',cycle,selected:candidate,reason});
  const cfSi=candidate.cfSi;
  const aporte=round4(r.cf*cfSi), [nombre,valor]=r.entonces;
  const previous=inferred.find(f=>f.nombre===nombre && f.valor===valor); const antes=previous?.cf??null;
  const despues=previous ? combineCF(previous.cf,aporte) : aporte;
  if (previous) {previous.cf=despues;previous.origen.push(r.id);} else inferred.push({nombre,valor,cf:despues,origen:[r.id],clase:'inferido'});
  const step={regla:r.id,prioridad:r.prioridad,cfSi,cfRegla:r.cf,aporte,antes,despues,conclusion:r.entonces,porque:r.porque};
  steps.push(step);
  trace.push({kind:'fire',cycle,step});
 }
 trace.push({kind:'agenda',cycle:eligible.length+1,candidates:[]},{kind:'stop',cycle:eligible.length+1});
 const candidates=inferred.filter(f=>f.nombre===goal);
 // Empates: primera fila inferida, igual que max() de la plantilla Python.
 const best=candidates.reduce<Inferred|null>((a,b)=>!a || b.cf>a.cf ? b:a,null);
 trace.push({kind:'result'});
 return {initial:input.hechos,inferred,steps,excluded,trace,recommendation:best && best.cf>THRESHOLD ? best:null};
}


export type EvaluationResult = ReturnType<typeof evaluate>;
