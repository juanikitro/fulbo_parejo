import { expect, it } from 'vitest'
import { parseStartupIntent, resolveStartupIntent, stripStartupParams } from './startupIntent'

const players = [{ id: 'a', name: 'Ana' }, { id: 'b', name: 'Beto' }]
const manager = { canManage: true, hasRecordableMatch: false, players }

it('parses tab, action and share params and ignores unknown ones', () => {
  expect(parseStartupIntent('?tab=squad&foo=1')).toEqual({ tab: 'squad' })
  expect(parseStartupIntent('?tab=match&action=result')).toEqual({ tab: 'match', action: 'result' })
  expect(parseStartupIntent('?tab=nope&action=nope&invite=abc')).toEqual({})
  expect(parseStartupIntent('?share_title=T&share_text=Ana%0ABeto&share_url=http%3A%2F%2Fx')).toEqual({ share: { title: 'T', text: 'Ana\nBeto', url: 'http://x' } })
  expect(parseStartupIntent('')).toEqual({})
})

it('strips only startup params and keeps the others', () => {
  expect(stripStartupParams('?tab=match&invite=abc&action=result')).toBe('?invite=abc')
  expect(stripStartupParams('?tab=squad')).toBe('')
  expect(stripStartupParams('?share_text=x&share_title=y&share_url=z&code=1')).toBe('?code=1')
  expect(stripStartupParams('?invite=abc')).toBe('?invite=abc')
})

it('selects a tab only when the role can see it', () => {
  expect(resolveStartupIntent({ tab: 'squad' }, manager)).toEqual({ tab: 'squad' })
  expect(resolveStartupIntent({ tab: 'squad' }, { ...manager, canManage: false })).toEqual({})
  expect(resolveStartupIntent({ tab: 'match' }, { ...manager, canManage: false })).toEqual({ tab: 'match' })
})

it('opens the result sheet only with a recordable match, else explains with a toast', () => {
  expect(resolveStartupIntent({ tab: 'match', action: 'result' }, { ...manager, hasRecordableMatch: true })).toEqual({ tab: 'match', openResult: true })
  expect(resolveStartupIntent({ tab: 'match', action: 'result' }, manager)).toEqual({ tab: 'match', toast: 'Todavía no hay un partido armado para cargar el resultado.' })
  expect(resolveStartupIntent({ action: 'result' }, { ...manager, canManage: false })).toEqual({})
})

it('opens the shared text in the WhatsApp list review instead of guessing matches', () => {
  expect(resolveStartupIntent({ share: { text: '1. Ana ✅\n2. Beto\n3. Zeta' } }, manager)).toEqual({ tab: 'match', importText: '1. Ana ✅\n2. Beto\n3. Zeta' })
  expect(resolveStartupIntent({ share: { title: 'Lista jueves' } }, manager)).toEqual({ tab: 'match', importText: 'Lista jueves' })
})

it('ignores shared lists when the role cannot manage and explains a blank share', () => {
  expect(resolveStartupIntent({ share: { text: 'Ana' } }, { ...manager, canManage: false })).toEqual({})
  expect(resolveStartupIntent({ share: { text: '   ' } }, manager)).toEqual({ tab: 'match', toast: 'No encontré texto en lo que compartiste.' })
})
