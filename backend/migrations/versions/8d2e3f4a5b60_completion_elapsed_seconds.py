"""completion elapsed seconds

Revision ID: 8d2e3f4a5b60
Revises: 7c1d9e4f2a10
Create Date: 2026-12-01 10:00:00.000000

"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "8d2e3f4a5b60"
down_revision: Union[str, Sequence[str], None] = "7c1d9e4f2a10"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column("completions", sa.Column("elapsed_seconds", sa.Integer(), nullable=True))


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column("completions", "elapsed_seconds")
