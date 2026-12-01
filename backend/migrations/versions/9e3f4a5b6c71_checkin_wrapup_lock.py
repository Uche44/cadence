"""check-in wrap-up lock

Revision ID: 9e3f4a5b6c71
Revises: 8d2e3f4a5b60
Create Date: 2026-12-01 12:00:00.000000

"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "9e3f4a5b6c71"
down_revision: Union[str, Sequence[str], None] = "8d2e3f4a5b60"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column("checkins", sa.Column("wrapped_at", sa.DateTime(), nullable=True))
    op.add_column("checkins", sa.Column("reopened_at", sa.DateTime(), nullable=True))
    op.add_column("checkins", sa.Column("felt_rating", sa.String(length=20), nullable=True))


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column("checkins", "felt_rating")
    op.drop_column("checkins", "reopened_at")
    op.drop_column("checkins", "wrapped_at")
