import type { Player } from '../domain/types'

export const demoPlayers: Player[] = [
  { id: '1', name: 'Juani', baseRating: 90, learnedRating: 87.4, eloSeed: 90, priorSd: 10, ratingSd: 3.5, preferredPosition: 'MC', icon: '⚽', color: '#ff6b35' },
  { id: '2', name: 'Tomi', baseRating: 80, learnedRating: 82.1, eloSeed: 80, priorSd: 10, ratingSd: 4.2, preferredPosition: 'DC', secondaryPosition: 'MC', icon: '🚀', color: '#2884ff' },
  { id: '3', name: 'Fede', baseRating: 80, learnedRating: 76.8, eloSeed: 80, priorSd: 10, ratingSd: 4.8, preferredPosition: 'DFC', secondaryPosition: 'DC', icon: '👟', color: '#e0b400' },
  { id: '4', name: 'Nico', baseRating: 70, learnedRating: 73.5, eloSeed: 70, priorSd: 10, ratingSd: 5.5, preferredPosition: 'PO', icon: '🧤', color: '#a855f7' },
  { id: '5', name: 'Santi', baseRating: 70, learnedRating: 69.2, eloSeed: 70, priorSd: 10, ratingSd: 6, preferredPosition: 'MC', secondaryPosition: 'PO', icon: '🎽', color: '#ec4899' },
  { id: '6', name: 'Fran', baseRating: 70, learnedRating: 70.9, eloSeed: 70, priorSd: 10, ratingSd: 5.2, preferredPosition: 'DFC', secondaryPosition: 'MC', icon: '🏟️', color: '#14b8a6' },
  { id: '7', name: 'Mati', baseRating: 60, learnedRating: 64.8, eloSeed: 60, priorSd: 10, ratingSd: 7, preferredPosition: 'DC', icon: '🏆', color: '#ef4444' },
  { id: '8', name: 'Lucho', baseRating: 60, learnedRating: 58.6, eloSeed: 60, priorSd: 10, ratingSd: 6.6, preferredPosition: 'DFI', secondaryPosition: 'MD', icon: '⚽', color: '#84cc16' },
  { id: '9', name: 'Pato', baseRating: 60, learnedRating: 61.4, eloSeed: 60, priorSd: 10, ratingSd: 5.8, preferredPosition: 'PO', icon: '🥅', color: '#ff6b35' },
  { id: '10', name: 'Nacho', baseRating: 50, learnedRating: 54.4, eloSeed: 50, priorSd: 10, ratingSd: 8.5, preferredPosition: 'MD', icon: '👟', color: '#2884ff' },
  { id: '11', name: 'Lean', baseRating: 50, learnedRating: 51.8, eloSeed: 50, priorSd: 10, ratingSd: 9.5, preferredPosition: 'ED', secondaryPosition: 'MC', icon: '🚀', color: '#e0b400' },
  { id: '12', name: 'Guille', baseRating: 50, learnedRating: 49.1, eloSeed: 50, priorSd: 10, ratingSd: 9, preferredPosition: 'DFD', secondaryPosition: 'DFC', icon: '🎽', color: '#a855f7' },
]
