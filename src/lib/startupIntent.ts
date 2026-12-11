import { matchSharedNames, parseSharedList } from './sharedList'

/** Launch intents: app shortcuts (`?tab=…&action=…`) and the Web Share Target (`?share_text=…`). */

export type StartupTab = 'squad' | 'match' | 'history'
export type StartupIntent = {
  tab?: StartupTab
  action?: 'result'
  share?: { title?: string; text?: string; url?: string }
}

const tabs: readonly string[] = ['squad', 'match', 'history']
const startupKeys = ['tab', 'action', 'share_title', 'share_text', 'share_url']

export function parseStartupIntent(search: string): StartupIntent {
  const params = new URLSearchParams(search)
  const intent: StartupIntent = {}
  const tab = params.get('tab')
  if (tab && tabs.includes(tab)) intent.tab = tab as StartupTab
  if (params.get('action') === 'result') intent.action = 'result'
  const share = { title: params.get('share_title') ?? undefined, text: params.get('share_text') ?? undefined, url: params.get('share_url') ?? undefined }
  if (share.title || share.text || share.url) intent.share = Object.fromEntries(Object.entries(share).filter(([, value]) => value)) as NonNullable<StartupIntent['share']>
  return intent
}

/** Search string without the startup params; other params (invite, auth) stay. */
export function stripStartupParams(search: string): string {
  const params = new URLSearchParams(search)
  for (const key of startupKeys) params.delete(key)
  const rest = params.toString()
  return rest ? `?${rest}` : ''
}

export type StartupContext = {
  canManage: boolean
  hasRecordableMatch: boolean
  players: readonly { id: string; name: string }[]
}

export type StartupPlan = { tab?: StartupTab; openResult?: boolean; selectIds?: string[]; toast?: string }

const plural = (count: number) => `${count} jugador${count === 1 ? '' : 'es'}`

export function resolveStartupIntent(intent: StartupIntent, context: StartupContext): StartupPlan {
  const plan: StartupPlan = {}
  if (intent.tab && (intent.tab === 'match' || context.canManage)) plan.tab = intent.tab
  if (intent.action === 'result' && context.canManage) {
    plan.tab = 'match'
    if (context.hasRecordableMatch) plan.openResult = true
    else plan.toast = 'Todavía no hay un partido armado para cargar el resultado.'
  }
  const sharedText = intent.share?.text || intent.share?.title
  if (sharedText && context.canManage) {
    plan.tab = 'match'
    const names = parseSharedList(sharedText)
    if (names.length === 0) plan.toast = 'No encontré nombres en lo que compartiste.'
    else {
      const { matchedIds, unmatched } = matchSharedNames(names, context.players)
      if (matchedIds.length) plan.selectIds = matchedIds
      plan.toast = `${matchedIds.length ? `Seleccioné ${plural(matchedIds.length)}.` : 'No pude emparejar ningún jugador.'}${unmatched.length ? ` Sin coincidencia: ${unmatched.join(', ')}` : ''}`
    }
  }
  return plan
}
