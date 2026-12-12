"""Queue durable object removal after journal purge."""

import sqlalchemy as sa
from alembic import op

revision = "abe6c04e1ab9"
down_revision = "7f64e91c2a36"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "media_object_deletions",
        sa.Column("storage_key", sa.Text(), primary_key=True),
        sa.Column("not_before", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index(
        "idx_media_object_deletions_due", "media_object_deletions", ["not_before"]
    )


def downgrade() -> None:
    op.drop_table("media_object_deletions")
