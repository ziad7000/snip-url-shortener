"""Central model imports so Alembic autogenerate discovers every table."""

from app.db.base import Base
from app.modules.auth.models import User
from app.modules.links.models import Link

__all__ = ["Base", "Link", "User"]
