import type { Player } from '../domain/types'

export const demoPlayers: Player[] = [
  { id: '1', name: 'Juani', baseRating: 9, learnedRating: 8.74, eloSeed: 9, priorSd: 1, ratingSd: 0.35, preferredPosition: 'MC', icon: '⚽', color: '#ff6b35' },
  { id: '2', name: 'Tomi', baseRating: 8, learnedRating: 8.21, eloSeed: 8, priorSd: 1, ratingSd: 0.42, preferredPosition: 'DC', secondaryPosition: 'MC', icon: '🚀', color: '#2884ff' },
  { id: '3', name: 'Fede', baseRating: 8, learnedRating: 7.68, eloSeed: 8, priorSd: 1, ratingSd: 0.48, preferredPosition: 'DFC', secondaryPosition: 'DC', icon: '👟', color: '#e0b400' },
  { id: '4', name: 'Nico', baseRating: 7, learnedRating: 7.35, eloSeed: 7, priorSd: 1, ratingSd: 0.55, preferredPosition: 'PO', icon: '🧤', color: '#a855f7' },
  { id: '5', name: 'Santi', baseRating: 7, learnedRating: 6.92, eloSeed: 7, priorSd: 1, ratingSd: 0.6, preferredPosition: 'MC', secondaryPosition: 'PO', icon: '🎽', color: '#ec4899' },
  { id: '6', name: 'Fran', baseRating: 7, learnedRating: 7.09, eloSeed: 7, priorSd: 1, ratingSd: 0.52, preferredPosition: 'DFC', secondaryPosition: 'MC', icon: '🏟️', color: '#14b8a6' },
  { id: '7', name: 'Mati', baseRating: 6, learnedRating: 6.48, eloSeed: 6, priorSd: 1, ratingSd: 0.7, preferredPosition: 'DC', icon: '🏆', color: '#ef4444' },
  { id: '8', name: 'Lucho', baseRating: 6, learnedRating: 5.86, eloSeed: 6, priorSd: 1, ratingSd: 0.66, preferredPosition: 'DFI', secondaryPosition: 'MD', icon: '⚽', color: '#84cc16' },
  { id: '9', name: 'Pato', baseRating: 6, learnedRating: 6.14, eloSeed: 6, priorSd: 1, ratingSd: 0.58, preferredPosition: 'PO', icon: '🥅', color: '#ff6b35' },
  { id: '10', name: 'Nacho', baseRating: 5, learnedRating: 5.44, eloSeed: 5, priorSd: 1, ratingSd: 0.85, preferredPosition: 'MD', icon: '👟', color: '#2884ff' },
  { id: '11', name: 'Lean', baseRating: 5, learnedRating: 5.18, eloSeed: 5, priorSd: 1, ratingSd: 0.95, preferredPosition: 'ED', secondaryPosition: 'MC', icon: '🚀', color: '#e0b400' },
  { id: '12', name: 'Guille', baseRating: 5, learnedRating: 4.91, eloSeed: 5, priorSd: 1, ratingSd: 0.9, preferredPosition: 'DFD', secondaryPosition: 'DFC', icon: '🎽', color: '#a855f7' },
]
