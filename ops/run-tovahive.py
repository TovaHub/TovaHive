"""Load the root-owned TovaHive config and exec the API as its dedicated Unix user."""
import os
import pwd
import re
import stat
import sys
from pathlib import Path
from urllib.parse import urlsplit

BIN_PATH = "/usr/local/bin:/usr/bin:/bin"
SERVER = str(Path(__file__).resolve().parents[1] / "tovahive")
CONFIG = Path("/etc/tovahive/tovahive.env")


def settings():
    metadata = CONFIG.lstat()
    if not stat.S_ISREG(metadata.st_mode) or metadata.st_uid or stat.S_IMODE(metadata.st_mode) != 0o600:
        sys.exit("TovaHive environment must be a root-owned mode-0600 regular file.")
    values = {}
    for line in CONFIG.read_text().splitlines():
        key, separator, value = line.partition("=")
        if key in {"MONGO_URI", "MONGO_DB_NAME"}:
            sys.exit("Legacy database settings detected. Verify the SQLite migration before starting.")
        if separator and key in {"TOVAHIVE_DB", "STAFF_ORIGIN", "STAFF_BASE_PATH"}:
            values[key] = value
    if not re.fullmatch(r"/var/lib/tovahive/[a-zA-Z0-9_-]{1,64}\.sqlite", values.get("TOVAHIVE_DB", "")):
        sys.exit("Configure TOVAHIVE_DB in /var/lib/tovahive.")
    origin = urlsplit(values.get("STAFF_ORIGIN", ""))
    if origin.scheme != "https" or not origin.hostname or origin.username or origin.path not in ("", "/") or origin.query or origin.fragment:
        sys.exit("Configure a public HTTPS origin.")
    return values


def main():
    if len(sys.argv) == 1:
        command = []
    elif sys.argv[1:] in (["init-db"], ["check-db"]):
        command = ["db", sys.argv[1].split("-")[0]]
    elif len(sys.argv) == 3 and sys.argv[1] in {"backup", "restore"} and Path(sys.argv[2]).is_absolute():
        command = ["db", *sys.argv[1:]]
    elif sys.argv[1:] == ["bootstrap-manager"]:
        command = ["account", "bootstrap", "admin", "--temporary"]
    elif len(sys.argv) == 3 and sys.argv[1] == "init-units":
        command = ["init-units", sys.argv[2]]
    else:
        sys.exit("Unknown TovaHive service command.")
    values = settings()
    identity = pwd.getpwnam("tovahive")
    os.initgroups(identity.pw_name, identity.pw_gid)
    os.setgid(identity.pw_gid)
    os.setuid(identity.pw_uid)
    os.umask(0o077)
    env = dict(values, NODE_ENV="production", PATH=BIN_PATH)
    os.execve(SERVER, [SERVER, *command], env)


if __name__ == "__main__":
    main()
