import { expect, it } from 'vitest'
import { advanceContactQueue, contactQueueProgress, contactsSupported, createContactQueue, currentContact } from './contactQueue'

it('builds a queue from picked contact names, trimmed and deduped', () => {
  const queue = createContactQueue([' Ana ', '', 'Beto', 'ana', '  '])
  expect(queue && [currentContact(queue), contactQueueProgress(queue)]).toEqual(['Ana', { position: 1, total: 2 }])
  expect(createContactQueue(['', '  '])).toBeNull()
})

it('advances through the queue and ends with null', () => {
  let queue = createContactQueue(['Ana', 'Beto', 'Cata'])!
  queue = advanceContactQueue(queue)!
  expect(currentContact(queue)).toBe('Beto')
  expect(contactQueueProgress(queue)).toEqual({ position: 2, total: 3 })
  queue = advanceContactQueue(queue)!
  expect(advanceContactQueue(queue)).toBeNull()
})

it('detects the Contact Picker only when both navigator.contacts and ContactsManager exist', () => {
  expect(contactsSupported({ navigator: { contacts: {} }, window: { ContactsManager: class {} } })).toBe(true)
  expect(contactsSupported({ navigator: {}, window: { ContactsManager: class {} } })).toBe(false)
  expect(contactsSupported({ navigator: { contacts: {} }, window: {} })).toBe(false)
  expect(contactsSupported({})).toBe(false)
})
