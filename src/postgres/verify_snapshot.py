"""Compare an offline SQLite snapshot against the PostgreSQL database selected by libpq.

Usage: PGDATABASE=chotmau_trial python3 verify_snapshot.py snapshot.sqlite restored/uploads
Database credentials should be supplied through local libpq configuration.
"""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import sqlite3
import subprocess
from tempfile import TemporaryFile

from import_snapshot import identifier


def upload_hashes(directory):
    if not directory.is_dir():
        raise ValueError("Missing uploads directory")
    result = {}
    for path in directory.rglob("*"):
        if path.is_file():
            digest = sha256()
            with path.open("rb") as stream:
                for chunk in iter(lambda: stream.read(1024 * 1024), b""):
                    digest.update(chunk)
            result[path.relative_to(directory).as_posix()] = digest.hexdigest()
    return result


def compare(snapshot, uploads):
    source = sqlite3.connect(snapshot.resolve().as_uri() + "?mode=ro", uri=True)
    try:
        source.execute("BEGIN")
        if upload_hashes(snapshot.parent / "uploads") != upload_hashes(uploads):
            raise ValueError("Upload filenames or content differ")
        for (url,) in source.execute("SELECT image_path FROM versions UNION SELECT image_path FROM version_pages"):
            if url.startswith("/uploads/") and not (uploads / url.removeprefix("/uploads/")).is_file():
                raise ValueError("A proof refers to a missing upload")
        tables = [r[0] for r in source.execute(
            "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")]
        statements = ["BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY", "SET LOCAL search_path = public"]
        queries = []
        for name in tables:
            table = identifier(name)
            fields = source.execute(f"PRAGMA table_info({table})").fetchall()
            keys = [identifier(f[1]) for f in sorted(fields, key=lambda f: f[5]) if f[5]]
            if len(keys) != 1:
                raise ValueError(f"Expected one primary key for {name}")
            key = keys[0]
            columns = [identifier(field[1]) for field in fields]
            select = []
            for col, field in zip(columns, fields):
                select.append(f"encode({col},'hex')" if field[2].upper() == "BLOB" else col)
            # Byte ordering is independent of the PostgreSQL server's locale.
            statements.append(f"SELECT json_build_array('{name}', {', '.join(select)}) FROM {table} "
                              f"ORDER BY convert_to({key}::text,'UTF8')")
            queries.append(f"SELECT {', '.join(columns)} FROM {table} ORDER BY CAST({key} AS TEXT) COLLATE BINARY")
        statements.append("COMMIT")
        with TemporaryFile(mode="w+", encoding="utf-8") as output:
            subprocess.run(["psql", "-X", "-w", "-qAt", "-v", "ON_ERROR_STOP=1"],
                           input=";\n".join(statements) + ";\n", text=True, stdout=output, check=True)
            output.seek(0)
            total = 0
            for table, query in zip(tables, queries):
                for row in source.execute(query):
                    expected = [v.hex() if isinstance(v, bytes) else v for v in row]
                    line = output.readline()
                    if not line or json.loads(line) != [table, *expected]:
                        raise ValueError(f"Row mismatch in {table}")
                    total += 1
            if output.readline():
                raise ValueError("Unexpected extra PostgreSQL rows")
        print(f"Verified {len(tables)} tables, {total} rows and upload contents")
    finally:
        source.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("snapshot", type=Path)
    parser.add_argument("uploads", type=Path)
    args = parser.parse_args()
    compare(args.snapshot, args.uploads)
