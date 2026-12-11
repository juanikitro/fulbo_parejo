import { expect, it, vi } from 'vitest'
import type { DemoStorage } from './demoRepository'

vi.mock('./supabase', () => ({ supabase: null }))

import { DEMO_ROSTER_ID } from './demoRepository'
import { createGuestRepository } from './guestMode'
import { loadPlayers, setGuestRepository, usingGuestRepository } from './repository'

const memoryStorage = (): DemoStorage => {
  const values = new Map<string, string>()
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => { values.set(key, value) } }
}

it('keeps the dev demo roster when Supabase is not configured, even if guest mode is requested', async () => {
  setGuestRepository(createGuestRepository(memoryStorage()))
  expect(usingGuestRepository()).toBe(false)
  expect((await loadPlayers(DEMO_ROSTER_ID)).length).toBeGreaterThanOrEqual(10)
})
