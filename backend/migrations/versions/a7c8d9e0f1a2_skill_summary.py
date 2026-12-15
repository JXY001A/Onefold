"""Skill 功能简介

Revision ID: a7c8d9e0f1a2
Revises: f6a7b8c9d0e1
Create Date: 2026-12-15
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "a7c8d9e0f1a2"
down_revision: Union[str, Sequence[str], None] = "f6a7b8c9d0e1"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("skills", sa.Column("summary", sa.String(length=80), nullable=True))


def downgrade() -> None:
    op.drop_column("skills", "summary")
