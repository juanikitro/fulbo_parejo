type RetryOptions = {
  /** Pause before each additional attempt; its length is the number of retries. */
  delaysMs: readonly number[]
  shouldRetry?: (error: unknown) => boolean
  wait?: (delayMs: number) => Promise<void>
}

const waitFor = (delayMs: number) => new Promise<void>((resolve) => setTimeout(resolve, delayMs))

export async function retry<T>(operation: () => Promise<T>, { delaysMs, shouldRetry = () => true, wait = waitFor }: RetryOptions): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await operation()
    } catch (error) {
      if (attempt >= delaysMs.length || !shouldRetry(error)) throw error
      await wait(delaysMs[attempt])
    }
  }
}

// PGRST000-PGRST003: PostgREST cannot reach the database or its schema cache is still loading (cold start).
const transientPostgrestCodes = new Set(['PGRST000', 'PGRST001', 'PGRST002', 'PGRST003'])

/**
 * True for failures caused by a backend that is waking up or unreachable
 * (gateway errors, network errors, PostgREST cold start), not by the request itself.
 */
export function isTransientError(error: unknown) {
  if (error instanceof TypeError) return true
  if (!error || typeof error !== 'object') return false
  const { name, status, code } = error as { name?: unknown; status?: unknown; code?: unknown }
  if (name === 'AuthRetryableFetchError') return true
  if (typeof status === 'number') return status >= 500 || status === 0
  if (typeof code === 'string') return code === '' || transientPostgrestCodes.has(code)
  return code === undefined || code === null
}
