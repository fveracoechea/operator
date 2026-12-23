/** The Stryker workers a run starts at once unless a project raises it. */
const DEFAULT_WORKERS = 4

export interface WorkersInput {
  readonly cores: number | undefined
  readonly available: number
}

/**
 * The workers of a run: the project's `cores`, or four when it sets none, and
 * never more than the machine has.
 */
export const Workers = {
  count(input: WorkersInput) {
    return Math.min(input.cores ?? DEFAULT_WORKERS, input.available)
  },
}
