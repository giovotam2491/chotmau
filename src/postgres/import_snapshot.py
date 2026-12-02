"""Emit a transaction for psql -X, using an offline SQLite snapshot as input.

Pipe stdout directly to psql connected to a new, empty PostgreSQL database.
The output includes private application data.
"""
import argparse
import math
from pathlib import Path
import sqlite3


def identifier(name):
    return '"' + name.replace('"', '""') + '"'


def literal(value):
    if value is None:
        return "NULL"
    if isinstance(value, bytes):
        return "decode('" + value.hex() + "','hex')"
    if isinstance(value, str):
        if "\0" in value:
            raise ValueError("PostgreSQL text cannot contain a NUL character")
        return "'" + value.replace("'", "''") + "'"
    if isinstance(value, float) and not math.isfinite(value):
        raise ValueError("Non-finite coordinate in SQLite snapshot")
    return repr(value)


def export(snapshot):
    schema = Path(__file__).with_name("001_initial.sql").read_text()
    db = sqlite3.connect(snapshot.resolve().as_uri() + "?mode=ro", uri=True)
    try:
        db.execute("BEGIN")
        if db.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
            raise ValueError("SQLite integrity check failed")
        if db.execute("PRAGMA foreign_key_check").fetchone():
            raise ValueError("Snapshot contains broken foreign keys")
        # The schema declares parent tables before dependent tables.
        tables = [line.split()[2] for line in schema.splitlines()
                  if line.startswith("CREATE TABLE ")]
        actual = {row[0] for row in db.execute(
            "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")}
        if actual != set(tables):
            raise ValueError("Snapshot table set differs from the migration schema")
        print(r"\set ON_ERROR_STOP on")
        print("BEGIN; SET LOCAL standard_conforming_strings = on; SET LOCAL search_path = public;")
        print(schema)
        for name in tables:
            table = identifier(name)
            rows = db.execute("SELECT * FROM " + table)
            columns = ", ".join(identifier(col[0]) for col in rows.description)
            count = 0
            for row in rows:
                values = ", ".join(literal(value) for value in row)
                print(f"INSERT INTO {table} ({columns}) VALUES ({values});")
                count += 1
            print(f"DO $$ BEGIN IF (SELECT count(*) FROM {table}) <> {count} THEN "
                  f"RAISE EXCEPTION 'Count mismatch: {name}'; END IF; END $$;")
        print("COMMIT;")
    finally:
        db.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("snapshot", type=Path)
    export(parser.parse_args().snapshot)
