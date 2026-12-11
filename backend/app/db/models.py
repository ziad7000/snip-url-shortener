"""Central model imports so Alembic autogenerate discovers every table."""

from app.db.base import Base

__all__ = ["Base"]
