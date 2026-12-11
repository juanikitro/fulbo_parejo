# Future improvements

Ideas parked for later. None of them is planned or scheduled. The current priority is **growing the user base first** and monetizing afterwards, so every idea below is written with that order in mind: what it does for growth, and how it could make money later.

Prices, fees and conversion rates are not researched. Treat any figure as a hypothesis to validate with real users.

## Summary

| Idea | Growth value | Later revenue | Main prerequisite |
|------|--------------|---------------|-------------------|
| [Season Wrapped](#season-wrapped) | High: shareable, brings new rosters | Paid full version per roster | Enough match history per roster |
| ["Falta uno" with verified level](#falta-uno-with-verified-level) | High: network effect between rosters | Fee per filled spot | Many active rosters in the same area |
| [Venue panel](#venue-panel) | Medium: one venue brings many rosters | Venue subscription | Venues willing to pilot |
| [Corporate tournaments](#corporate-tournaments) | Low to medium: new audience | Price per event | Event flow outside regular rosters |

## Season Wrapped

**What:** a yearly, shareable summary per player and per roster, for example rating evolution, longest streak, best partner, most balanced match, and light-hearted awards.

**Why it helps growth:** every shared story shows the app to people outside the roster. It works best near the end of the year.

**Possible revenue later:** a free basic version and a paid full version, charged per roster instead of per person so one member can pay for the group.

**Builds on:** match history, Bayesian ratings ([bayesian-ratings.md](bayesian-ratings.md)), team chemistry and statistics already in the app.

**Open questions:**
- Rosters with few matches produce weak summaries. A minimum number of matches may be needed.
- Awards must stay friendly. Avoid anything that publicly shames a player.

## "Falta uno" with verified level

**What:** when a roster is missing a player, it can find a substitute whose level, learned from real matches, fits the match.

**Why it helps growth:** it connects rosters with each other. The more people play, the more valuable their rating becomes, which is a network effect.

**Possible revenue later:** a small fee to the player who joins or to the organizer.

**Builds on:** the posterior mean and uncertainty of each player, which already measure level from results rather than from self-assessment.

**Open questions:**
- Ratings are relative to each roster's scale and group. They need normalization before comparing players across rosters.
- Showing exact numbers to strangers can offend. Prefer level bands over raw ratings.
- Requires public profiles, which changes the current roster privacy model (see `CONTEXT.md`). Players must opt in explicitly.

## Venue panel

**What:** a panel for football venues to run internal leagues with balanced teams, rank their regular customers and fill empty slots (possibly through "Falta uno").

**Why it helps growth:** a single venue can bring many rosters at once.

**Possible revenue later:** a monthly subscription paid by the venue, which already handles money and loses income on empty slots.

**Builds on:** multiple rosters, roster sharing roles and the admin metrics dashboard.

**Open questions:**
- Needs a new account type (venue) above rosters, with its own permissions.
- Validate with one or two venues before building anything.

## Corporate tournaments

**What:** one-off internal tournaments for companies, where balanced teams avoid predictable matchups such as one department against another.

**Why it helps growth:** reaches people who do not play in a regular roster today.

**Possible revenue later:** a price per event, possibly high per sale with little development.

**Builds on:** balanced team generation and custom teams.

**Open questions:**
- Most participants start with no history, so initial ratings depend on manual input (comparisons or votes).
- Requires a tournament or bracket flow that the app does not have yet.

## Cross-cutting risks

- `CONTEXT.md` defines the app as a private tool for friends. Monetizing turns it into a product with support, terms of use and data privacy obligations.
- Any public use of ratings needs explicit consent from each player.
