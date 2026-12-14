#!/usr/bin/env python3
"""Create a server-side config outside the release directory."""
import argparse
import os
from pathlib import Path
import re
import sys

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--stage", action="store_true")
    args = parser.parse_args()
    if not sys.stdin.isatty() or os.geteuid() != 0:
        sys.exit("Run interactively as root on the application host.")
    origin = input("Public HTTPS origin (no trailing slash): ").strip()
    if not re.fullmatch(r"https://[a-zA-Z0-9.-]+(?::[0-9]{1,5})?", origin):
        sys.exit("Invalid HTTPS origin.")
    database = input("SQLite filename in /var/lib/tovahive [tovahive.sqlite]: ").strip() or "tovahive.sqlite"
    if not re.fullmatch(r"[a-zA-Z0-9_-]{1,64}\.sqlite", database):
        sys.exit("Invalid SQLite filename.")
    os.umask(0o077)
    dest = Path("/etc/tovahive") / ("tovahive.env.next" if args.stage else "tovahive.env")
    dest.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with dest.open("x", encoding="utf-8") as output:
        output.write(f"TOVAHIVE_DB=/var/lib/tovahive/{database}\nSTAFF_ORIGIN={origin}\nSTAFF_BASE_PATH=/\n")

if __name__ == "__main__":
    main()
