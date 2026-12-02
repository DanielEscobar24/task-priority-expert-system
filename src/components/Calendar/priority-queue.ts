import type {CalendarEvaluation} from './evaluation';

export const priorityLevels = ['alta', 'media', 'baja'] as const;
export type PriorityLevel = (typeof priorityLevels)[number];

export function recommendedLevel(outcome: CalendarEvaluation | undefined): PriorityLevel | null {
  if (!outcome || outcome.status === 'error' || outcome.evaluation.status !== 'evaluated') return null;
  const value = outcome.evaluation.result?.recommendation?.valor;
  return priorityLevels.find(level => level === value) ?? null;
}

/** El motor decide el nivel; la lista desempata por fecha y luego por CF. */
export function priorityQueue(taskCount: number, outcomes: readonly CalendarEvaluation[]) {
  const groups = priorityLevels.map(level => ({level, indexes: [] as number[]}));
  const pending: number[] = [];
  for (let index = 0; index < taskCount; index++) {
    const level = recommendedLevel(outcomes[index]);
    if (level) groups.find(group => group.level === level)?.indexes.push(index);
    else pending.push(index);
  }
  for (const group of groups) group.indexes.sort((a, b) => {
    const first = outcomes[a]?.status === 'evaluated' ? outcomes[a].evaluation.deliveryDate : null;
    const second = outcomes[b]?.status === 'evaluated' ? outcomes[b].evaluation.deliveryDate : null;
    const dateOrder = first && second ? first.localeCompare(second) : first ? -1 : second ? 1 : 0;
    if (dateOrder !== 0) return dateOrder;
    const firstCF = outcomes[a]?.status === 'evaluated' ? outcomes[a].evaluation.result?.recommendation?.cf ?? -Infinity : -Infinity;
    const secondCF = outcomes[b]?.status === 'evaluated' ? outcomes[b].evaluation.result?.recommendation?.cf ?? -Infinity : -Infinity;
    return secondCF - firstCF || a - b;
  });
  const recommended = groups.flatMap(group => group.indexes);
  const places: Record<number, {position: number; shared: boolean}> = {};
  let previousKey = '';
  let previousIndex = -1;
  recommended.forEach((index, offset) => {
    const outcome = outcomes[index];
    const delivery = outcome?.status === 'evaluated' ? outcome.evaluation.deliveryDate : null;
    const cf = outcome?.status === 'evaluated' ? outcome.evaluation.result?.recommendation?.cf : null;
    const key = `${recommendedLevel(outcome)}:${delivery ?? 'sin_fecha'}:${cf}`;
    const shared = key === previousKey;
    if (shared) places[previousIndex].shared = true;
    places[index] = {position: shared ? places[previousIndex].position : offset + 1, shared};
    previousKey = key;
    previousIndex = index;
  });
  return {groups, pending, places, ordered: [...recommended, ...pending]};
}
