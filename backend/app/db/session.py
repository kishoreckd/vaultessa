from collections.abc import Generator

from sqlalchemy import create_engine
from sqlalchemy.engine import make_url
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker
from sqlalchemy.pool import NullPool

from app.core.config import get_settings


def _engine_options(database_url: str) -> dict:
    """Transaction poolers (Supabase on 6543, PgBouncer) can't keep server-side prepared statements,
    and an extra SQLAlchemy pool in front of them just holds idle connections."""
    if make_url(database_url).port == 6543:
        return {"poolclass": NullPool, "connect_args": {"prepare_threshold": None}}
    return {"pool_pre_ping": True}


engine = create_engine(get_settings().database_url, **_engine_options(get_settings().database_url))
SessionLocal = sessionmaker(bind=engine, expire_on_commit=False, autoflush=False)


class Base(DeclarativeBase):
    pass


def get_db() -> Generator[Session, None, None]:
    """One session per request. Routers commit; services only add/flush."""
    with SessionLocal() as session:
        yield session
