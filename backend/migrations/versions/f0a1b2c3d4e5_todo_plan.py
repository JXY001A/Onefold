"""Run 级任务计划快照

Revision ID: f0a1b2c3d4e5
Revises: e9f0a1b2c3d4
Create Date: 2026-12-06

只加列；旧 Run 的 plan_json/plan_status 保持 NULL，读取端降级为“无计划”。
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "f0a1b2c3d4e5"
down_revision: Union[str, Sequence[str], None] = "e9f0a1b2c3d4"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("runs", sa.Column("plan_json", sa.Text(), nullable=True))
    op.add_column("runs", sa.Column("plan_status", sa.String(length=16), nullable=True))


def downgrade() -> None:
    op.drop_column("runs", "plan_status")
    op.drop_column("runs", "plan_json")
