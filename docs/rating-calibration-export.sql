-- Read-only export of one roster's rating timeline for the offline calibration
-- harness (`npm run calibrate -- <file.json>`). See docs/bayesian-ratings.md,
-- "Calibration". Run with psql against a database you are allowed to read:
--   psql "$DATABASE_URL" -At -v roster=<roster uuid> -f docs/rating-calibration-export.sql > roster.json
-- It writes nothing. Names are not exported; ids stay opaque uuids.
with timeline as (
  select m.rating_order, m.created_at, m.id, 'match' as kind, null::uuid as player_id,
    null::numeric as base_before, null::numeric as base_after, null::numeric as assessed_rating
  from fulbo_parejo.matches m join fulbo_parejo.match_results r on r.match_id = m.id
  where m.roster_id = :'roster' and m.status = 'completed'
  union all
  select e.rating_order, null, null,
    case when e.assessed_rating is not null then 'assessment' when e.base_after is null then 'reset' else 'base' end,
    e.player_id, e.base_before, e.base_after, e.assessed_rating
  from fulbo_parejo.player_rating_events e where e.roster_id = :'roster'
), ordered as (
  select t.*, row_number() over (order by t.rating_order nulls first, t.created_at, t.id) as seq from timeline t
)
select jsonb_pretty(jsonb_build_object(
  'scale', fulbo_parejo.roster_rating_scale(:'roster'),
  'players', (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', p.id, 'seed', p.elo_seed, 'priorSd', p.prior_sd,
      'base', coalesce((select e.base_before from fulbo_parejo.player_rating_events e
                        where e.roster_id = :'roster' and e.player_id = p.id and e.base_before is not null
                        order by e.rating_order limit 1), p.base_rating)) order by p.id), '[]')
    from fulbo_parejo.players p where p.roster_id = :'roster'),
  'timeline', (
    select coalesce(jsonb_agg(case o.kind
      when 'match' then jsonb_build_object(
        'kind', 'match', 'order', o.seq,
        'teamOne', (select coalesce(jsonb_agg(jsonb_build_object('id', mp.player_id, 'performance', mp.performance_rating) order by mp.ordinal), '[]')
                    from fulbo_parejo.match_participants mp where mp.match_id = o.id and mp.team = 1),
        'teamTwo', (select coalesce(jsonb_agg(jsonb_build_object('id', mp.player_id, 'performance', mp.performance_rating) order by mp.ordinal), '[]')
                    from fulbo_parejo.match_participants mp where mp.match_id = o.id and mp.team = 2),
        'guestsTeamOne', (select count(*) from fulbo_parejo.match_guests g where g.match_id = o.id and g.team = 1),
        'guestsTeamTwo', (select count(*) from fulbo_parejo.match_guests g where g.match_id = o.id and g.team = 2),
        'outcome', (select r.outcome from fulbo_parejo.match_results r where r.match_id = o.id),
        'goalDifference', (select r.goal_difference from fulbo_parejo.match_results r where r.match_id = o.id))
      when 'assessment' then jsonb_build_object('kind', 'assessment', 'order', o.seq, 'playerId', o.player_id, 'rating', o.assessed_rating)
      when 'base' then jsonb_build_object('kind', 'base', 'order', o.seq, 'playerId', o.player_id, 'before', o.base_before, 'after', o.base_after)
      else jsonb_build_object('kind', 'reset', 'order', o.seq, 'playerId', o.player_id) end order by o.seq), '[]')
    from ordered o),
  'expected', jsonb_build_object('players', (
    select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'mean', p.learned_rating, 'sd', p.rating_sd) order by p.id), '[]')
    from fulbo_parejo.players p where p.roster_id = :'roster'))
));
