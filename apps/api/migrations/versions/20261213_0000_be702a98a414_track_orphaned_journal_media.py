"""Give unattached journal media a grace period before cleanup."""

import sqlalchemy as sa
from alembic import op

revision = "be702a98a414"
down_revision = "abe6c04e1ab9"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("media", sa.Column("orphaned_at", sa.DateTime(timezone=True)))
    op.create_index(
        "idx_media_orphaned_at",
        "media",
        ["orphaned_at"],
        postgresql_where=sa.text("orphaned_at IS NOT NULL"),
    )
    op.execute("""
        CREATE FUNCTION refresh_media_orphaned_at(asset_id uuid)
        RETURNS void LANGUAGE plpgsql AS $$
        DECLARE
            uploaded boolean;
            referenced boolean;
        BEGIN
            SELECT upload_status = 'uploaded' INTO uploaded
            FROM media WHERE id = asset_id FOR NO KEY UPDATE;
            IF NOT FOUND THEN
                RETURN;
            END IF;

            referenced := EXISTS (
                SELECT 1 FROM journal_media WHERE media_id = asset_id
            ) OR EXISTS (
                SELECT 1 FROM users WHERE avatar_media_id = asset_id
            );
            IF uploaded AND NOT referenced THEN
                UPDATE media SET orphaned_at = clock_timestamp()
                WHERE id = asset_id AND orphaned_at IS NULL;
            ELSE
                UPDATE media SET orphaned_at = NULL
                WHERE id = asset_id AND orphaned_at IS NOT NULL;
            END IF;
        END;
        $$
    """)
    op.execute("""
        CREATE FUNCTION track_media_references()
        RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            IF TG_TABLE_NAME = 'journal_media' THEN
                IF TG_OP <> 'INSERT' THEN
                    PERFORM refresh_media_orphaned_at(OLD.media_id);
                END IF;
                IF TG_OP <> 'DELETE' THEN
                    PERFORM refresh_media_orphaned_at(NEW.media_id);
                END IF;
            ELSE
                IF TG_OP <> 'INSERT' THEN
                    PERFORM refresh_media_orphaned_at(OLD.avatar_media_id);
                END IF;
                IF TG_OP <> 'DELETE' THEN
                    PERFORM refresh_media_orphaned_at(NEW.avatar_media_id);
                END IF;
            END IF;
            RETURN NULL;
        END;
        $$
    """)
    op.execute("""
        CREATE FUNCTION track_confirmed_media()
        RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            PERFORM refresh_media_orphaned_at(NEW.id);
            RETURN NULL;
        END;
        $$
    """)
    op.execute("""
        CREATE TRIGGER track_journal_media_references
        AFTER INSERT OR DELETE OR UPDATE OF media_id ON journal_media
        FOR EACH ROW EXECUTE FUNCTION track_media_references()
    """)
    op.execute("""
        CREATE TRIGGER track_avatar_media_references
        AFTER INSERT OR DELETE OR UPDATE OF avatar_media_id ON users
        FOR EACH ROW EXECUTE FUNCTION track_media_references()
    """)
    op.execute("""
        CREATE TRIGGER track_media_upload_status
        AFTER INSERT OR UPDATE OF upload_status ON media
        FOR EACH ROW EXECUTE FUNCTION track_confirmed_media()
    """)
    op.execute("""
        UPDATE media AS asset SET orphaned_at = now()
        WHERE asset.upload_status = 'uploaded'
        AND NOT EXISTS (SELECT 1 FROM journal_media WHERE media_id = asset.id)
        AND NOT EXISTS (SELECT 1 FROM users WHERE avatar_media_id = asset.id)
    """)


def downgrade() -> None:
    op.execute("DROP TRIGGER track_media_upload_status ON media")
    op.execute("DROP TRIGGER track_avatar_media_references ON users")
    op.execute("DROP TRIGGER track_journal_media_references ON journal_media")
    op.execute("DROP FUNCTION track_confirmed_media()")
    op.execute("DROP FUNCTION track_media_references()")
    op.execute("DROP FUNCTION refresh_media_orphaned_at(uuid)")
    op.drop_index("idx_media_orphaned_at", table_name="media")
    op.drop_column("media", "orphaned_at")
