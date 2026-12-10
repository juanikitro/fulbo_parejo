import { expect, it } from 'vitest'
import { playerIcons } from './catalog'

it('keeps current and historical icons while broadening the unique selection with a bare foot', () => {
  expect(playerIcons).toHaveLength(new Set(playerIcons).size)
  expect(playerIcons.length).toBeGreaterThanOrEqual(75)
  expect(playerIcons).toEqual(expect.arrayContaining([
    '⚽', '🥅', '🧤', '👟', '🏆', '🛡️', '🎯', '⚡', '🦁', '🐇', '🍺', '🧸', '🔪', '🧠', '👑', '⭐', '🐒', '💪',
    '🚬', '🏹', '🐙', '🏏', '🏳️‍🌈', '♿', '🐂', '🪄', '🚀', '🔥', '🚕', '💎', '🦿', '🪓', '🎩', '🎻', '🌪️', '☠️', '🦶',
  ]))
})
