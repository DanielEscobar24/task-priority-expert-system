import type {CalendarEvaluation} from './evaluation';

export const priorityLevels = ['alta', 'media', 'baja'] as const;
export type PriorityLevel = (typeof priorityLevels)[number];

export function recommendedLevel(outcome: CalendarEvaluation | undefined): PriorityLevel | null {
  if (!outcome || outcome.status === 'error' || outcome.evaluation.status !== 'evaluated') return null;
  const value = outcome.evaluation.result?.recommendation?.valor;
  return priorityLevels.find(level => level === value) ?? null;
}

/** El motor decide el nivel de cada tarea; la fecha solo ordena empates en esta lista. */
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
    if (first && second) return first.localeCompare(second) || a - b;
    return first ? -1 : second ? 1 : a - b;
  });
  const recommended = groups.flatMap(group => group.indexes);
  const places: Record<number, {position: number; shared: boolean}> = {};
  let previousKey = '';
  let previousIndex = -1;
  recommended.forEach((index, offset) => {
    const outcome = outcomes[index];
    const delivery = outcome?.status === 'evaluated' ? outcome.evaluation.deliveryDate : null;
    const key = `${recommendedLevel(outcome)}:${delivery ?? 'sin_fecha'}`;
    const shared = key === previousKey;
    if (shared) places[previousIndex].shared = true;
    places[index] = {position: shared ? places[previousIndex].position : offset + 1, shared};
    previousKey = key;
    previousIndex = index;
  });
  return {groups, pending, places, ordered: [...recommended, ...pending]};
}
