import { describe, expect, it, vi } from 'vitest'
import { isTransientError, retry } from './retry'

describe('retry', () => {
  it('waits between attempts and resolves once the operation succeeds', async () => {
    const operation = vi.fn()
      .mockRejectedValueOnce(new Error('network'))
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValue('loaded')
    const wait = vi.fn().mockResolvedValue(undefined)

    await expect(retry(operation, { delaysMs: [1000, 2000, 3000], wait })).resolves.toBe('loaded')

    expect(operation).toHaveBeenCalledTimes(3)
    expect(wait.mock.calls).toEqual([[1000], [2000]])
  })

  it('throws the last error after every delay is used', async () => {
    const operation = vi.fn()
      .mockRejectedValueOnce(new Error('first'))
      .mockRejectedValueOnce(new Error('second'))
      .mockRejectedValue(new Error('last'))
    const wait = vi.fn().mockResolvedValue(undefined)

    await expect(retry(operation, { delaysMs: [1, 1], wait })).rejects.toThrow('last')

    expect(operation).toHaveBeenCalledTimes(3)
  })

  it('does not retry errors rejected by shouldRetry', async () => {
    const denied = { code: '42501', message: 'permission denied' }
    const operation = vi.fn().mockRejectedValue(denied)
    const wait = vi.fn().mockResolvedValue(undefined)

    await expect(retry(operation, { delaysMs: [1, 1], wait, shouldRetry: isTransientError })).rejects.toBe(denied)

    expect(operation).toHaveBeenCalledTimes(1)
    expect(wait).not.toHaveBeenCalled()
  })
})

describe('isTransientError', () => {
  it('treats a cold-starting PostgREST schema cache as transient', () => {
    expect(isTransientError({ code: 'PGRST002', message: 'Could not query the database for the schema cache. Retrying.' })).toBe(true)
  })

  it('treats gateway failures and network errors without a code as transient', () => {
    expect(isTransientError({ code: '', message: 'Bad Gateway' })).toBe(true)
    expect(isTransientError(new TypeError('Failed to fetch'))).toBe(true)
  })

  it('treats retryable auth fetch errors as transient', () => {
    expect(isTransientError(Object.assign(new Error('Bad Gateway'), { name: 'AuthRetryableFetchError', status: 502 }))).toBe(true)
  })

  it('does not retry permission or validation errors', () => {
    expect(isTransientError({ code: '42501', message: 'permission denied' })).toBe(false)
    expect(isTransientError({ code: 'PGRST116', message: 'multiple rows' })).toBe(false)
    expect(isTransientError(Object.assign(new Error('expired'), { name: 'AuthApiError', status: 401 }))).toBe(false)
  })
})
