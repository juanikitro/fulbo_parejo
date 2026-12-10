# Player chemistry detail design

## Goal

Expose each player's chemistry data from their existing detail modal without changing how a match is generated.

## Experience

The modal opens on **Historial**, preserving the current view of match history and performance. A two-option toggle lets the user switch to **Química**.

The chemistry view presents two ranked lists:

- **Mejor química**: teammates with the highest shared-team chemistry.
- **Menor química**: teammates with the lowest shared-team chemistry.

Each row contains the teammate identity, the chemistry value, and the number of matches played together. Pairs with fewer than four shared matches remain visible and are labeled **Poca evidencia**. If the player has no shared-team history, the view states that clearly.

The two rankings are mutually exclusive: a teammate shown in **Mejor química** is excluded from **Menor química**, and vice versa.

## Data and behavior

The feature derives its information from the chemistry match history already loaded by the app. It must add no database schema, persistence, or matchmaking changes. The calculation will expose the pair score plus the shared-match count, then the UI will filter it to the selected player and sort it in both directions.

## Validation

The recovery keeps the production scoring formula and its `0.08` matchmaking weight.
`chemistryPairsFromHistory` aggregates counts and scores once; `chemistryScores`
reuses those pairs for both scoring and evidence. The standalone
`PlayerChemistryPanel` accepts the selected player's ID, roster identities, and
the pair aggregates. T5 mounts it only for users authorized to see chemistry,
in the roster detail flow.

Focused Vitest checks cover aggregation, disjoint lists, low evidence and empty
states. The isolated panel test uses a temporary config because the original
Vitest glob only discovers `.test.ts`; integration needs to include
`.test.tsx` or convert the fixture. Browser coverage remains part of T5.
