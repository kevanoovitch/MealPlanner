"""Common backup interface for the SQLite application."""
import argparse
from contextlib import closing
from pathlib import Path
import sqlite3
import subprocess
import sys


def verify(path):
    uri = path.resolve().as_uri() + "?mode=ro&immutable=1"
    with closing(sqlite3.connect(uri, uri=True)) as db:
        if db.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
            raise ValueError("SQLite integrity check failed")
        for table in ("Ingredients", "Recipes", "MealPlans"):
            db.execute(f"SELECT count(*) FROM {table}").fetchone()
        if not db.execute("SELECT Revision FROM PlannerState WHERE Id=1").fetchone():
            raise ValueError("Missing planner state")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=["backup", "verify", "restore"])
    parser.add_argument("file", type=Path)
    parser.add_argument("--source", default="mealplanner-data")
    args = parser.parse_args()
    if args.action != "backup":
        verify(args.file)
    if args.action != "verify":
        subprocess.run([sys.executable, "-I", Path(__file__).with_name("database.py"),
                        args.action, args.file, "--volume", args.source], check=True)
