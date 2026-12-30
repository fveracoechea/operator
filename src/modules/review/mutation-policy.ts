import type {Mutation, MutationStatus, RoundMarker} from './schemas.ts'

interface SurvivorPolicy {
  readonly survivors: number
  readonly advisory?: boolean
}

export function blockingSurvivors(input: SurvivorPolicy) {
  const {survivors, advisory} = input
  return advisory === true ? 0 : survivors
}

function statusOf(mutation: Mutation): MutationStatus {
  if (mutation.incomplete.length > 0) return 'failed'
  return mutation.survivors.length > 0 ? 'survivors' : 'passed'
}

function markerOf(
  mutation: Mutation
): Pick<RoundMarker, 'mutation' | 'mutationSelection'> {
  const {selection} = mutation
  return {
    mutation: statusOf(mutation),
    ...(selection === undefined ? {} : {mutationSelection: selection}),
  }
}

export function mutationFacts(mutation: Mutation | undefined) {
  const survivors = mutation?.survivors.length ?? 0
  const advisory = mutation?.advisory === true
  return {
    survivors,
    advisory,
    blockingSurvivors: blockingSurvivors({survivors, advisory}),
    incompleteShards: mutation?.incomplete.length ?? 0,
    marker: mutation === undefined ? {} : markerOf(mutation),
  }
}
