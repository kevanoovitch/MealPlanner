"""Run with sudo on the Docker host. Restore only into an unused volume."""
import argparse
import os
from pathlib import Path
import sqlite3
import subprocess

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("action", choices=["backup", "restore"])
parser.add_argument("file", type=Path)
parser.add_argument("--volume", default="mealplanner-data")
args = parser.parse_args()
mount = Path(subprocess.check_output(
    ["docker", "volume", "inspect", "--format", "{{.Mountpoint}}", args.volume],
    text=True).strip())
db = mount / "mealplanner.db"
if args.action == "restore":
    if any(mount.iterdir()):
        raise SystemExit("Restore requires an empty volume.")
    source, destination = args.file, db
    owner = (1654, 1654)  # .NET Linux image APP_UID
else:
    source, destination = db, args.file
    owner = (int(os.getenv("SUDO_UID", os.getuid())), int(os.getenv("SUDO_GID", os.getgid())))

with sqlite3.connect(source.resolve().as_uri() + "?mode=ro", uri=True) as src:
    os.close(os.open(destination, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600))
    try:
        with sqlite3.connect(destination) as dst:
            src.backup(dst)
            if dst.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
                raise ValueError("Database failed integrity check")
            for table in ("Ingredients", "Recipes", "MealPlans"):
                print(table, dst.execute(f"SELECT count(*) FROM {table}").fetchone()[0])
            if dst.execute("SELECT 1 FROM sqlite_master WHERE name='PlannerState'").fetchone():
                print("Planner revision", dst.execute("SELECT Revision FROM PlannerState").fetchone()[0])
        if args.action == "restore":
            os.chown(mount, *owner)
        os.chown(destination, *owner)
    except BaseException:
        destination.unlink()
        raise
