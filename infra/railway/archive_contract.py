"""Release archive inventory shared by backups and the guarded restore."""
from dataclasses import dataclass
import re

APP_TABLES = frozenset({
    "admin_users", "match_participants", "match_results", "matches", "players",
    "roster_access", "roster_invitations", "roster_preferences", "rosters",
})
# Private Elo snapshot kept by the Bayesian ratings migration (20261211100000) for a
# manual rollback. Only valid on the timeline generation, and only as a complete pair.
ELO_SNAPSHOT_TABLES = frozenset({"player_elo_backup", "match_participant_elo_backup"})
# Per-match guests added by 20261211200000_guest_match_results. Only valid on the timeline
# generation, and then with its data and RLS like every other application table.
GUEST_RESULT_TABLES = frozenset({"match_guests"})
# Posterior snapshot of 20261211210000_incremental_rating_replay. Derived and rebuildable, but archived
# like the rest so a restore is an exact copy; a missing or stale row only makes the next replay full.
# Only valid on the timeline generation, with its data and RLS.
RATING_STATE_TABLES = frozenset({"roster_rating_state"})
# Public match links of 20261212130000_public_matches. Only valid on the timeline generation,
# with its data and RLS (the table has RLS and no client grants; links stay valid after a restore).
PUBLIC_MATCH_TABLES = frozenset({"public_matches"})
# Player account links of 20261212120000_player_accounts (pending one-player links and linked
# accounts). Only valid on the timeline generation, with its data and RLS like match_guests.
PLAYER_ACCOUNT_TABLES = frozenset({"player_accounts"})
# Web Push devices, preferences and delivery outbox of 20261212140000_push_notifications. Only valid
# on the timeline generation and only as a complete set, with data and RLS. The functions they use
# grant EXECUTE to the NOLOGIN role fulbo_push_sender, which a restore destination must already have.
PUSH_TABLES = frozenset({"notification_outbox", "notification_preferences", "push_subscriptions"})
PRIVATE_NAMESPACE = (b"SCHEMA - match_proposal_private ", b"ACL - SCHEMA match_proposal_private ")
MIGRATION_OBJECTS = (
    b"TABLE fulbo_parejo player_rating_events ",
    b"TABLE DATA fulbo_parejo player_rating_events ",
    b"SEQUENCE fulbo_parejo rating_timeline_order ",
    b"SEQUENCE SET fulbo_parejo rating_timeline_order ",
    b"FUNCTION fulbo_parejo update_roster_player(uuid, text, numeric, text, text, text, text, boolean) ",
    b"FUNCTION fulbo_parejo reset_player_learning(uuid) ",
    b"FUNCTION fulbo_parejo get_roster_role(uuid) ",
    b"FUNCTION fulbo_parejo proposal_roster_catalog(uuid) ",
    b"FUNCTION match_proposal_private roster_role(uuid, uuid) ",
    b"FUNCTION match_proposal_private proposal_inputs(uuid, uuid, uuid[]) ",
    b"ACL match_proposal_private FUNCTION roster_role(p_actor_id uuid, p_roster_id uuid) ",
    b"ACL match_proposal_private FUNCTION proposal_inputs(p_actor_id uuid, p_roster_id uuid, p_selected uuid[]) ",
) + PRIVATE_NAMESPACE
MIGRATION_HINTS = tuple(entry.split(b"(", 1)[0] for entry in MIGRATION_OBJECTS)
TOC_ENTRY = re.compile(rb"^\d+; \d+ \d+ ([^\r\n]+)$")


@dataclass(frozen=True)
class ArchivePlan:
    selection: tuple[str, ...]
    tables: tuple[str, ...]
    migrated: bool
    private_namespace_entries: tuple[bytes, ...]


def archive_plan(toc, *, expect_migrated=False):
    """Admit only the complete legacy or timeline-plus-privacy generation (with or without the Elo snapshot pair, guest results, the rating state, public match links, player accounts and push notifications)."""
    entries = tuple((match[1], line) for line in toc.splitlines() if (match := TOC_ENTRY.fullmatch(line)))

    def find(prefix):
        return tuple(line for body, line in entries if body.startswith(prefix))

    migrated = expect_migrated or any(
        body.startswith(MIGRATION_HINTS) or b" match_proposal_private " in body for body, _ in entries
    )
    if migrated and any(len(find(marker)) != 1 for marker in MIGRATION_OBJECTS):
        raise RuntimeError("Archive has an incomplete rating/private proposal migration lineage")

    actual_tables = [body.split()[2] for body, _ in entries if body.startswith(b"TABLE fulbo_parejo ")]
    elo_snapshot = migrated and any(table.decode() in ELO_SNAPSHOT_TABLES for table in actual_tables)
    guest_results = migrated and any(table.decode() in GUEST_RESULT_TABLES for table in actual_tables)
    rating_state = migrated and any(table.decode() in RATING_STATE_TABLES for table in actual_tables)
    public_matches = migrated and any(table.decode() in PUBLIC_MATCH_TABLES for table in actual_tables)
    player_accounts = migrated and any(table.decode() in PLAYER_ACCOUNT_TABLES for table in actual_tables)
    push = migrated and any(table.decode() in PUSH_TABLES for table in actual_tables)
    expected_tables = (APP_TABLES | ({"player_rating_events"} if migrated else set())
                       | (ELO_SNAPSHOT_TABLES if elo_snapshot else set())
                       | (GUEST_RESULT_TABLES if guest_results else set())
                       | (RATING_STATE_TABLES if rating_state else set())
                       | (PUBLIC_MATCH_TABLES if public_matches else set())
                       | (PLAYER_ACCOUNT_TABLES if player_accounts else set())
                       | (PUSH_TABLES if push else set()))
    required_rows = (b"TABLE DATA auth users ",) + tuple(
        f"{kind} fulbo_parejo {table} ".encode()
        for kind in ("TABLE DATA", "ROW SECURITY") for table in expected_tables
    )
    if (sorted(actual_tables) != sorted(table.encode() for table in expected_tables)
            or any(len(find(marker)) != 1 for marker in required_rows)):
        raise RuntimeError("Archive application or Auth inventory is incompatible")

    schemas = ("auth", "fulbo_parejo", "match_proposal_private") if migrated else ("auth", "fulbo_parejo")
    namespace_entries = tuple(line for body, line in entries if body.startswith(PRIVATE_NAMESPACE))
    return ArchivePlan(tuple(f"--schema={schema}" for schema in schemas),
                       tuple(sorted(expected_tables)), migrated, namespace_entries)
