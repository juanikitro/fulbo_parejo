"""Test archive planning and validation without connecting to a service."""
import unittest
from unittest.mock import Mock

import restore

TABLES = ("admin_users", "match_participants", "match_results", "matches", "players",
          "roster_access", "roster_invitations", "roster_preferences", "rosters")
BASE = tuple(f"{kind} fulbo_parejo {name} postgres"
             for kind in ("TABLE", "TABLE DATA", "ROW SECURITY") for name in TABLES) + (
    "TABLE DATA auth users postgres",
    "TABLE DATA other ignored postgres",
)
MIGRATED = (
    "TABLE fulbo_parejo player_rating_events postgres",
    "TABLE DATA fulbo_parejo player_rating_events postgres",
    "SEQUENCE fulbo_parejo rating_timeline_order postgres",
    "SEQUENCE SET fulbo_parejo rating_timeline_order postgres",
    "FUNCTION fulbo_parejo update_roster_player(uuid, text, numeric, text, text, text, text, boolean) postgres",
    "FUNCTION fulbo_parejo reset_player_learning(uuid) postgres",
    "FUNCTION fulbo_parejo get_roster_role(uuid) postgres",
    "FUNCTION fulbo_parejo proposal_roster_catalog(uuid) postgres",
    "SCHEMA - match_proposal_private postgres",
    "ACL - SCHEMA match_proposal_private postgres",
    "FUNCTION match_proposal_private roster_role(uuid, uuid) postgres",
    "FUNCTION match_proposal_private proposal_inputs(uuid, uuid, uuid[]) postgres",
    "ACL match_proposal_private FUNCTION roster_role(p_actor_id uuid, p_roster_id uuid) postgres",
    "ACL match_proposal_private FUNCTION proposal_inputs(p_actor_id uuid, p_roster_id uuid, p_selected uuid[]) postgres",
)
MIGRATED_RLS = ("ROW SECURITY fulbo_parejo player_rating_events postgres",)
# The Bayesian ratings migration keeps the last Elo values in two private snapshot tables.
ELO_SNAPSHOT = tuple(f"{kind} fulbo_parejo {name} postgres"
                     for kind in ("TABLE", "TABLE DATA", "ROW SECURITY")
                     for name in ("match_participant_elo_backup", "player_elo_backup"))
# The guest results migration stores per-match guests.
GUEST_RESULTS = tuple(f"{kind} fulbo_parejo match_guests postgres" for kind in ("TABLE", "TABLE DATA", "ROW SECURITY"))
# The incremental replay stores one posterior snapshot per roster.
RATING_STATE = tuple(f"{kind} fulbo_parejo roster_rating_state postgres" for kind in ("TABLE", "TABLE DATA", "ROW SECURITY"))
# The public match page stores shared match links.
PUBLIC_MATCHES = tuple(f"{kind} fulbo_parejo public_matches postgres" for kind in ("TABLE", "TABLE DATA", "ROW SECURITY"))
PLAYER_ACCOUNTS = tuple(f"{kind} fulbo_parejo player_accounts postgres" for kind in ("TABLE", "TABLE DATA", "ROW SECURITY"))
# Web Push stores devices, preferences and a delivery outbox.
PUSH = tuple(f"{kind} fulbo_parejo {name} postgres"
             for kind in ("TABLE", "TABLE DATA", "ROW SECURITY")
             for name in ("notification_outbox", "notification_preferences", "push_subscriptions"))


def toc(entries):
    return ("; Archive created\n" + "\n".join(
        f"{number}; 0 {number} {value}" for number, value in enumerate(entries, 1)
    )).encode()


class RestoreTests(unittest.TestCase):
    def test_legacy_archive_keeps_scope_and_nine_table_inventory(self):
        plan = restore.archive_plan(toc(BASE))
        self.assertEqual(plan.selection, ("--schema=auth", "--schema=fulbo_parejo"))
        self.assertEqual(plan.tables, tuple(sorted(TABLES)))
        self.assertFalse(plan.migrated)

    def test_migrated_archive_includes_private_schema_and_exact_rls_inventory(self):
        plan = restore.archive_plan(toc(BASE + MIGRATED + MIGRATED_RLS))
        self.assertEqual(plan.selection[-1], "--schema=match_proposal_private")
        self.assertEqual(plan.tables, tuple(sorted((*TABLES, "player_rating_events"))))
        self.assertTrue(plan.migrated)

    def test_bayesian_archive_includes_both_elo_snapshot_tables(self):
        plan = restore.archive_plan(toc(BASE + MIGRATED + MIGRATED_RLS + ELO_SNAPSHOT))
        self.assertTrue(plan.migrated)
        self.assertEqual(plan.tables, tuple(sorted((*TABLES, "player_rating_events",
                                                    "player_elo_backup", "match_participant_elo_backup"))))

    def test_guest_results_archive_includes_match_guests(self):
        plan = restore.archive_plan(toc(BASE + MIGRATED + MIGRATED_RLS + ELO_SNAPSHOT + GUEST_RESULTS))
        self.assertEqual(plan.tables, tuple(sorted((*TABLES, "player_rating_events", "player_elo_backup",
                                                    "match_participant_elo_backup", "match_guests"))))

    def test_rejects_match_guests_without_data_rls_or_timeline(self):
        full = BASE + MIGRATED + MIGRATED_RLS + ELO_SNAPSHOT
        for missing in GUEST_RESULTS[1:]:
            with self.subTest(missing=missing), self.assertRaisesRegex(RuntimeError, "inventory"):
                restore.archive_plan(toc(full + tuple(entry for entry in GUEST_RESULTS if entry != missing)))
        with self.assertRaisesRegex(RuntimeError, "inventory"):
            restore.archive_plan(toc(BASE + GUEST_RESULTS))

    def test_rating_state_archive_includes_roster_rating_state(self):
        plan = restore.archive_plan(toc(BASE + MIGRATED + MIGRATED_RLS + ELO_SNAPSHOT + GUEST_RESULTS + RATING_STATE))
        self.assertEqual(plan.tables, tuple(sorted((*TABLES, "player_rating_events", "player_elo_backup",
                                                    "match_participant_elo_backup", "match_guests",
                                                    "roster_rating_state"))))

    def test_rejects_roster_rating_state_without_data_rls_or_timeline(self):
        full = BASE + MIGRATED + MIGRATED_RLS + ELO_SNAPSHOT + GUEST_RESULTS
        for missing in RATING_STATE[1:]:
            with self.subTest(missing=missing), self.assertRaisesRegex(RuntimeError, "inventory"):
                restore.archive_plan(toc(full + tuple(entry for entry in RATING_STATE if entry != missing)))
        with self.assertRaisesRegex(RuntimeError, "inventory"):
            restore.archive_plan(toc(BASE + RATING_STATE))

    def test_public_matches_archive_includes_public_matches(self):
        plan = restore.archive_plan(toc(BASE + MIGRATED + MIGRATED_RLS + ELO_SNAPSHOT + GUEST_RESULTS + RATING_STATE + PUBLIC_MATCHES))
        self.assertIn("public_matches", plan.tables)
        self.assertEqual(len(plan.tables), len(TABLES) + 6)

    def test_rejects_public_matches_without_data_rls_or_timeline(self):
        full = BASE + MIGRATED + MIGRATED_RLS + ELO_SNAPSHOT + GUEST_RESULTS + RATING_STATE
        for missing in PUBLIC_MATCHES[1:]:
            with self.subTest(missing=missing), self.assertRaisesRegex(RuntimeError, "inventory"):
                restore.archive_plan(toc(full + tuple(entry for entry in PUBLIC_MATCHES if entry != missing)))
        with self.assertRaisesRegex(RuntimeError, "inventory"):
            restore.archive_plan(toc(BASE + PUBLIC_MATCHES))

    def test_player_accounts_archive_includes_player_accounts(self):
        plan = restore.archive_plan(toc(BASE + MIGRATED + MIGRATED_RLS + ELO_SNAPSHOT + GUEST_RESULTS + RATING_STATE + PLAYER_ACCOUNTS))
        self.assertIn("player_accounts", plan.tables)

    def test_rejects_player_accounts_without_data_rls_or_timeline(self):
        full = BASE + MIGRATED + MIGRATED_RLS + ELO_SNAPSHOT + GUEST_RESULTS + RATING_STATE
        for missing in PLAYER_ACCOUNTS[1:]:
            with self.subTest(missing=missing), self.assertRaisesRegex(RuntimeError, "inventory"):
                restore.archive_plan(toc(full + tuple(entry for entry in PLAYER_ACCOUNTS if entry != missing)))
        with self.assertRaisesRegex(RuntimeError, "inventory"):
            restore.archive_plan(toc(BASE + PLAYER_ACCOUNTS))

    def test_push_archive_includes_push_tables(self):
        plan = restore.archive_plan(toc(BASE + MIGRATED + MIGRATED_RLS + ELO_SNAPSHOT + GUEST_RESULTS + RATING_STATE
                                        + PUBLIC_MATCHES + PLAYER_ACCOUNTS + PUSH))
        for table in ("notification_outbox", "notification_preferences", "push_subscriptions"):
            self.assertIn(table, plan.tables)
        self.assertEqual(len(plan.tables), len(TABLES) + 10)

    def test_rejects_partial_push_set_or_push_without_timeline(self):
        full = BASE + MIGRATED + MIGRATED_RLS + ELO_SNAPSHOT + GUEST_RESULTS + RATING_STATE + PUBLIC_MATCHES + PLAYER_ACCOUNTS
        for missing in PUSH:
            with self.subTest(missing=missing), self.assertRaisesRegex(RuntimeError, "inventory"):
                restore.archive_plan(toc(full + tuple(entry for entry in PUSH if entry != missing)))
        with self.assertRaisesRegex(RuntimeError, "inventory"):
            restore.archive_plan(toc(BASE + PUSH))

    def test_rejects_partial_elo_snapshot_or_snapshot_without_timeline(self):
        full = BASE + MIGRATED + MIGRATED_RLS
        for missing in ELO_SNAPSHOT:
            with self.subTest(missing=missing), self.assertRaisesRegex(RuntimeError, "inventory"):
                restore.archive_plan(toc(full + tuple(entry for entry in ELO_SNAPSHOT if entry != missing)))
        with self.assertRaisesRegex(RuntimeError, "inventory"):
            restore.archive_plan(toc(BASE + ELO_SNAPSHOT))
        without_rls = tuple(entry for entry in ELO_SNAPSHOT if not entry.startswith("ROW SECURITY "))
        with self.assertRaisesRegex(RuntimeError, "inventory"):
            restore.archive_plan(toc(full + without_rls))

    def test_rejects_partial_archive_and_unrecognized_app_tables(self):
        for missing in MIGRATED:
            with self.subTest(missing=missing), self.assertRaisesRegex(RuntimeError, "incomplete"):
                restore.archive_plan(toc(BASE + tuple(entry for entry in MIGRATED if entry != missing) + MIGRATED_RLS))
        with self.assertRaisesRegex(RuntimeError, "inventory"):
            restore.archive_plan(toc(BASE + ("TABLE fulbo_parejo unexpected postgres",)))
        with self.assertRaisesRegex(RuntimeError, "inventory"):
            restore.archive_plan(toc(tuple(entry for entry in BASE if not entry.startswith("TABLE DATA fulbo_parejo matches "))))
        with self.assertRaisesRegex(RuntimeError, "inventory"):
            restore.archive_plan(toc(BASE + MIGRATED))

    def test_sequence_state_requires_one_exact_setval_and_compares_last_value_and_is_called(self):
        sql = b"SELECT pg_catalog.setval('fulbo_parejo.rating_timeline_order', 73, false);\n"
        self.assertEqual(restore.timeline_state(sql), (73, False))
        for missing_or_ambiguous in (b"", sql + sql):
            with self.assertRaisesRegex(RuntimeError, "sequence state"):
                restore.timeline_state(missing_or_ambiguous)

    def test_missing_required_role_denies_restore_before_preparation(self):
        runner = Mock(side_effect=[toc(BASE + MIGRATED + MIGRATED_RLS), b"0|0|0\n", b"f\n"])
        with self.assertRaisesRegex(RuntimeError, "dedicated proposal role"):
            restore.prepare_archive("fixture.dump", ["psql"], runner=runner)
        self.assertEqual(runner.call_count, 3)
        self.assertTrue(all("--single-transaction" not in call.args[0] for call in runner.call_args_list))

    def test_restore_preflight_requests_a_nologin_role_before_rendering_sql(self):
        listing = toc(BASE + MIGRATED + MIGRATED_RLS)

        def runner(args):
            if "--list" in args:
                return listing
            if args[-1] == restore.EMPTY_DESTINATION:
                return b"0|0|0\n"
            self.assertEqual(args[:2], ["psql", "-c"])
            self.assertIn("AND NOT r.rolcanlogin", args[-1])
            return b"f\n"

        with self.assertRaisesRegex(RuntimeError, "dedicated proposal role"):
            restore.prepare_archive("fixture.dump", ["psql"], runner=runner)

    def test_private_schema_in_destination_blocks_even_legacy_restore(self):
        runner = Mock(side_effect=[toc(BASE), b"0|0|1\n"])
        with self.assertRaisesRegex(RuntimeError, "not empty"):
            restore.prepare_archive("fixture.dump", ["psql"], runner=runner)
        self.assertEqual(runner.call_count, 2)

    def test_migrated_archive_recovers_only_private_namespace_metadata_missing_from_scoped_sql(self):
        from pathlib import Path

        headings = ("COPY auth.users (id) FROM stdin;\n",) + tuple(
            f"COPY fulbo_parejo.{name} (id) FROM stdin;\n" for name in (*TABLES, "player_rating_events"))
        data = ("\\.\n".join(headings) + "\\.\n"
                "SELECT pg_catalog.setval('fulbo_parejo.rating_timeline_order', 8, true);\n").encode()
        namespace = (b"CREATE SCHEMA match_proposal_private;\n"
                     b"GRANT USAGE ON SCHEMA match_proposal_private TO fulbo_match_proposal;\n")
        listing = toc(BASE + MIGRATED + MIGRATED_RLS)

        def runner(args):
            if "--list" in args:
                return listing
            if "--use-list" in args:
                selected = Path(args[args.index("--use-list") + 1]).read_text().splitlines()
                self.assertEqual(len(selected), 2)
                self.assertIn(" SCHEMA - match_proposal_private postgres", selected[0])
                self.assertIn(" ACL - SCHEMA match_proposal_private postgres", selected[1])
                return namespace
            if args[0] == "pg_restore":
                self.assertEqual(args[2:-1], ["--schema=auth", "--schema=fulbo_parejo", "--schema=match_proposal_private"])
                return data
            return b"0|0|0\n" if args[-1] == restore.EMPTY_DESTINATION else b"t\n"

        plan, sql, expected, state = restore.prepare_archive("fixture.dump", ["psql"], runner=runner)
        self.assertTrue(plan.migrated)
        self.assertEqual(sql, namespace + b"\n" + data)
        self.assertEqual(state, (8, True))
        self.assertEqual(len(expected), 11)


if __name__ == "__main__":
    unittest.main()
