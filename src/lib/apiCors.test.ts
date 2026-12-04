import { describe, expect, it } from 'vitest'
import caddyfile from '../../infra/railway/Caddyfile.api?raw'

const allowedHeaders = () => {
  const line = caddyfile.split('\n').find((entry) => entry.trim().startsWith('Access-Control-Allow-Headers'))
  return new Set((line?.match(/"([^"]*)"/)?.[1] ?? '').split(',').map((header) => header.trim().toLowerCase()))
}

describe('API gateway CORS', () => {
  // postgrest-js retries 503 responses (PostgREST waking up) with an X-Retry-Count header.
  // If the browser preflight rejects it, the retry never reaches the API and the roster fails to load.
  it.each(['authorization', 'apikey', 'x-client-info', 'content-type', 'prefer', 'accept-profile', 'content-profile', 'x-supabase-api-version', 'x-retry-count'])('allows the %s header sent by the Supabase client', (header) => {
    expect(allowedHeaders()).toContain(header)
  })
})
