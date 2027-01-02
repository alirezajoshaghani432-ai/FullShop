"""initial schema — all platform tables

Revision ID: 0001
Recreate: alembic revision --autogenerate -m "..." after model changes.
"""
from alembic import op

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.db import Base  # noqa: E402
from app import models  # noqa: F401,E402

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    """Create every table in one atomic initial migration.
    Model-driven so the migration can never drift from the ORM schema."""
    bind = op.get_bind()
    Base.metadata.create_all(bind=bind)


def downgrade() -> None:
    bind = op.get_bind()
    Base.metadata.drop_all(bind=bind)
