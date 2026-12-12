"""Track stale summaries when journal inputs change."""

import sqlalchemy as sa
from alembic import op

revision = "7f64e91c2a36"
down_revision = "c87edd81a7de"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "summaries",
        sa.Column("is_stale", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.execute("""
        CREATE FUNCTION invalidate_journal_summaries(entry_id uuid, journal_day uuid)
        RETURNS void LANGUAGE plpgsql AS $$
        DECLARE
            owner_id uuid;
            week_start date;
            week_end date;
        BEGIN
            SELECT user_id, date_trunc('week', date::timestamp)::date
            INTO owner_id, week_start FROM days WHERE id = journal_day;

            IF NOT FOUND THEN
                RETURN;
            END IF;

            week_end := week_start + 6;
            PERFORM pg_advisory_xact_lock(hashtextextended('daycache:summaries:' || owner_id, 0));

            UPDATE summaries SET is_stale = true
            WHERE user_id = owner_id AND NOT is_stale AND (
                (scope = 'entry' AND journal_entry_id = entry_id)
                OR (scope = 'day' AND day_id = journal_day)
                OR (scope IN ('week', 'month', 'year')
                    AND period_start <= week_end AND period_end >= week_start)
            );
        END;
        $$
    """)
    op.execute("""
        CREATE FUNCTION invalidate_summaries_on_entry_change()
        RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            IF TG_OP = 'INSERT' THEN
                IF NEW.deleted_at IS NULL AND btrim(coalesce(NEW.content_text, '')) <> '' THEN
                    PERFORM invalidate_journal_summaries(NEW.id, NEW.day_id);
                END IF;
                RETURN NEW;
            END IF;

            IF OLD.day_id = NEW.day_id
                AND (OLD.deleted_at IS NULL) = (NEW.deleted_at IS NULL)
                AND OLD.content_text IS NOT DISTINCT FROM NEW.content_text THEN
                RETURN NEW;
            END IF;

            IF OLD.deleted_at IS NULL AND btrim(coalesce(OLD.content_text, '')) <> '' THEN
                PERFORM invalidate_journal_summaries(OLD.id, OLD.day_id);
            END IF;
            IF NEW.deleted_at IS NULL AND btrim(coalesce(NEW.content_text, '')) <> ''
                AND (NEW.day_id <> OLD.day_id OR OLD.deleted_at IS NOT NULL
                     OR btrim(coalesce(OLD.content_text, '')) = '') THEN
                PERFORM invalidate_journal_summaries(NEW.id, NEW.day_id);
            END IF;
            RETURN NEW;
        END;
        $$
    """)
    op.execute("""
        CREATE TRIGGER invalidate_summaries_on_entry_change
        AFTER INSERT OR UPDATE OF content_text, day_id, deleted_at ON journal_entries
        FOR EACH ROW EXECUTE FUNCTION invalidate_summaries_on_entry_change()
    """)
    op.execute("""
        SELECT invalidate_journal_summaries(id, day_id)
        FROM journal_entries
        WHERE deleted_at IS NOT NULL
    """)


def downgrade() -> None:
    op.execute("DROP TRIGGER invalidate_summaries_on_entry_change ON journal_entries")
    op.execute("DROP FUNCTION invalidate_summaries_on_entry_change()")
    op.execute("DROP FUNCTION invalidate_journal_summaries(uuid, uuid)")
    op.drop_column("summaries", "is_stale")
