"""check-in stop state

Revision ID: 7c1d9e4f2a10
Revises: 2f6b7c9d1e30
Create Date: 2026-11-29 10:00:00.000000

"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "7c1d9e4f2a10"
down_revision: Union[str, Sequence[str], None] = "2f6b7c9d1e30"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column("checkins", sa.Column("stopped_at", sa.DateTime(), nullable=True))
    op.add_column("checkins", sa.Column("rested_at", sa.DateTime(), nullable=True))


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column("checkins", "rested_at")
    op.drop_column("checkins", "stopped_at")
