from __future__ import annotations

import sqlite3
from pathlib import Path

from .config import resolve_db_path

DB_PATH: Path = resolve_db_path()


def get_connection() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def _column_names(conn: sqlite3.Connection, table_name: str) -> set[str]:
    rows = conn.execute(f"PRAGMA table_info({table_name})").fetchall()
    return {row["name"] for row in rows}


def init_db() -> None:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)

    with get_connection() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
              id INTEGER PRIMARY KEY,
              email TEXT UNIQUE NOT NULL,
              passwordHash TEXT NOT NULL,
              createdAt TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS quotes (
              id INTEGER PRIMARY KEY,
              userId INTEGER NOT NULL,
              title TEXT NOT NULL,
              status TEXT NOT NULL DEFAULT 'draft',
              customerData TEXT,
              lineItems TEXT,
              calculationResult TEXT,
              coverLetter TEXT,
              description TEXT,
              outro TEXT,
              generatedText TEXT,
              createdAt TEXT NOT NULL,
              updatedAt TEXT NOT NULL,
              FOREIGN KEY (userId) REFERENCES users(id)
            );

            CREATE TABLE IF NOT EXISTS customers (
              id INTEGER PRIMARY KEY,
              userId INTEGER NOT NULL,
              companyName TEXT NOT NULL,
              contactName TEXT NOT NULL,
              industry TEXT NOT NULL,
              customerSituation TEXT NOT NULL,
              createdAt TEXT NOT NULL,
              updatedAt TEXT NOT NULL,
              UNIQUE(userId, companyName, contactName, industry, customerSituation),
              FOREIGN KEY (userId) REFERENCES users(id)
            );

            CREATE TABLE IF NOT EXISTS password_resets (
              id INTEGER PRIMARY KEY,
              userId INTEGER NOT NULL,
              token TEXT UNIQUE NOT NULL,
              expiresAt TEXT NOT NULL,
              FOREIGN KEY (userId) REFERENCES users(id)
            );

            CREATE TABLE IF NOT EXISTS product_embeddings (
              productId TEXT PRIMARY KEY,
              embedding TEXT NOT NULL
            );
            """
        )

        user_columns = _column_names(conn, "users")
        if "signatureName" not in user_columns:
            conn.execute("ALTER TABLE users ADD COLUMN signatureName TEXT")
        if "signatureRole" not in user_columns:
            conn.execute("ALTER TABLE users ADD COLUMN signatureRole TEXT")
        if "signatureEmail" not in user_columns:
            conn.execute("ALTER TABLE users ADD COLUMN signatureEmail TEXT")
        if "signaturePhone" not in user_columns:
            conn.execute("ALTER TABLE users ADD COLUMN signaturePhone TEXT")

        quote_columns = _column_names(conn, "quotes")
        if "coverLetter" not in quote_columns:
          conn.execute("ALTER TABLE quotes ADD COLUMN coverLetter TEXT")
        if "description" not in quote_columns:
          conn.execute("ALTER TABLE quotes ADD COLUMN description TEXT")
        if "outro" not in quote_columns:
          conn.execute("ALTER TABLE quotes ADD COLUMN outro TEXT")

        embedding_columns = _column_names(conn, "product_embeddings")
        if "embeddingVersion" not in embedding_columns:
          conn.execute("ALTER TABLE product_embeddings ADD COLUMN embeddingVersion TEXT")
        if "updatedAt" not in embedding_columns:
          conn.execute("ALTER TABLE product_embeddings ADD COLUMN updatedAt TEXT")

        conn.commit()
