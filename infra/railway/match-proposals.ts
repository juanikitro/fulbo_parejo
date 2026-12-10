import postgres from 'npm:postgres@3.4.9'
import { chemistryFromHistory, type ChemistryMatch } from '../../src/domain/chemistry.ts'
import { createMatchProposal } from '../../src/domain/matchmaking.ts'
import { projectPrivateProposal } from '../../src/domain/matchProposalContract.ts'
import type { Player } from '../../src/domain/types.ts'

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const isId = (value: unknown): value is string => typeof value === 'string' && uuid.test(value)
const path = '/functions/v1/match-proposals'
const bodyLimit = 4096
type Input = { rosterId: string; playerIds: string[] }
type MatcherInputs = { players: Player[]; history: ChemistryMatch[] }

function required(name: string) {
  const value = Deno.env.get(name)
  if (!value) throw new Error(`Missing ${name}`)
  return value
}

async function readInput(request: Request): Promise<Input | null> {
  if (!request.body || request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') return null
  const reader = request.body.getReader()
  const bytes = new Uint8Array(bodyLimit)
  let length = 0
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      if (length + value.length > bodyLimit) {
        void reader.cancel().catch(() => undefined)
        return null
      }
      bytes.set(value, length)
      length += value.length
    }
    const value: unknown = JSON.parse(new TextDecoder().decode(bytes.subarray(0, length)))
    if (!value || typeof value !== 'object' || Object.keys(value).length !== 2) return null
    const { rosterId, playerIds } = value as Record<string, unknown>
    if (!isId(rosterId) || !Array.isArray(playerIds) || playerIds.length < 2 || playerIds.length > 32 ||
        !playerIds.every(isId) || new Set(playerIds).size !== playerIds.length) return null
    return { rosterId, playerIds }
  } catch {
    return null
  } finally {
    reader.releaseLock()
  }
}

const json = (body: unknown, status = 200) => Response.json(body, {
  status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
})

const authUserUrl = required('AUTH_USER_URL')
const databaseUrl = required('MATCH_PROPOSAL_DATABASE_URL')
if (new URL(databaseUrl).username !== 'fulbo_match_proposal') {
  throw new Error('The dedicated proposal database identity is required')
}
const sql = postgres(databaseUrl, {
  max: 4, connect_timeout: 5, idle_timeout: 20,
  connection: { statement_timeout: 5000, default_transaction_read_only: true },
  onnotice: () => undefined,
})

Deno.serve({ port: Number(Deno.env.get('PORT') ?? 8000) }, async (request) => {
  const pathname = new URL(request.url).pathname
  if (pathname === '/healthz' && request.method === 'GET') return new Response('ok')
  if (pathname !== path) return json({ error: 'not_found' }, 404)
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)
  const authorization = request.headers.get('Authorization')
  if (!authorization || !/^Bearer \S+$/i.test(authorization)) return json({ error: 'unauthorized' }, 401)

  try {
    const auth = await fetch(authUserUrl, {
      headers: { Authorization: authorization }, signal: AbortSignal.timeout(5000), redirect: 'error',
    })
    if (auth.status >= 500) return json({ error: 'unavailable' }, 503)
    if (!auth.ok) return json({ error: 'unauthorized' }, 401)
    const account = await auth.json()
    if (!isId(account?.id)) return json({ error: 'unauthorized' }, 401)
    const input = await readInput(request)
    if (!input) return json({ error: 'invalid_lineup' }, 400)

    const [row] = await sql<{ inputs: MatcherInputs | null }[]>`
      select match_proposal_private.proposal_inputs(
        ${account.id}::uuid, ${input.rosterId}::uuid,
        array(select jsonb_array_elements_text(${JSON.stringify(input.playerIds)}::text::jsonb)::uuid)
      ) as inputs
    `
    if (!row?.inputs) return json({ error: 'not_allowed' }, 403)
    const { players, history } = row.inputs
    const proposal = createMatchProposal(players, chemistryFromHistory(history))
    return json(projectPrivateProposal(proposal))
  } catch {
    // Do not log bearer credentials, player inputs, or database error details.
    return json({ error: 'unavailable' }, 503)
  }
})
