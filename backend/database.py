import os
from pathlib import Path

from dotenv import load_dotenv
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import DeclarativeBase, sessionmaker


# --------------------------------------------------
# Environment
# --------------------------------------------------

# Load backend/.env before anything reads configuration. Variables already set
# in the shell take precedence over the file.
load_dotenv(Path(__file__).resolve().parent / ".env")


# --------------------------------------------------
# Database Configuration
# --------------------------------------------------

DATABASE_URL = os.getenv("DAYMAP_DATABASE_URL", "sqlite:///./daymap.db")


# --------------------------------------------------
# Database Engine
# --------------------------------------------------

engine = create_engine(
    DATABASE_URL,
    connect_args={"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {},
)


# --------------------------------------------------
# Database Session
# --------------------------------------------------

SessionLocal = sessionmaker(
    autocommit=False,
    autoflush=False,
    bind=engine
)


# --------------------------------------------------
# Base Class for Database Models
# --------------------------------------------------

class Base(DeclarativeBase):
    pass


# --------------------------------------------------
# Schema Setup
# --------------------------------------------------

def init_db(bind=engine) -> None:
    """Create missing tables, then add missing nullable columns to existing ones.

    create_all() never alters an existing table, so without this step a new
    column would require deleting daymap.db. Only nullable columns are added;
    anything more involved needs a real migration.
    """
    Base.metadata.create_all(bind=bind)
    inspector = inspect(bind)
    with bind.begin() as connection:
        for table in Base.metadata.sorted_tables:
            existing = {column["name"] for column in inspector.get_columns(table.name)}
            for column in table.columns:
                if column.name in existing or not column.nullable:
                    continue
                column_type = column.type.compile(dialect=bind.dialect)
                connection.execute(text(
                    f'ALTER TABLE "{table.name}" ADD COLUMN "{column.name}" {column_type}'
                ))


# --------------------------------------------------
# Database Dependency
# --------------------------------------------------

def get_db():
    db = SessionLocal()

    try:
        yield db
    finally:
        db.close()
