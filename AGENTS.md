## Base branch for changes

For every implementation or code-change request in this repository, start from the `main` branch. Before editing, verify the working tree is clean enough to preserve unrelated user changes, update local knowledge of `main` without rewriting history, and create or switch to a task branch based on `main` (using the `codex/` prefix unless the user requests another name). Do not make requested code changes from another feature branch unless the user explicitly asks to continue work on that branch.

## Mobile first

Fulbo Parejo is mobile first: the installed PWA and the Android TWA are the main targets. Every UI change must follow the rules in `docs/mobile-first.md` (390 px first, 44 px touch targets, thumb-reach primary action, safe areas, back gesture closes overlays, correct mobile keyboards, feature-detected mobile APIs) and be verified at 390, 320 and 1280 px. Mobile UX ideas go to the backlog in that document.
