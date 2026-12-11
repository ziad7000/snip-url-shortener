"""Central model imports so Alembic autogenerate discovers every table."""

from app.db.base import Base
from app.modules.auth.models import User

__all__ = ["Base", "User"]
