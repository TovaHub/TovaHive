CREATE TABLE accounts (
  id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE, displayName TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role='admin'), enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),
  passwordHash TEXT NOT NULL, mustChangePassword INTEGER NOT NULL CHECK(mustChangePassword IN (0,1)),
  credentialVersion INTEGER NOT NULL CHECK(credentialVersion>0), createdAt INTEGER NOT NULL, updatedAt INTEGER NOT NULL
) STRICT;
CREATE TABLE sessions (
  id TEXT PRIMARY KEY, accountId TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  credentialVersion INTEGER NOT NULL, expiresAt INTEGER NOT NULL
) STRICT;
CREATE INDEX session_account ON sessions(accountId,credentialVersion);
CREATE INDEX session_expiry ON sessions(expiresAt);
CREATE TABLE projects (
  slug TEXT PRIMARY KEY, name TEXT NOT NULL, createdAt TEXT NOT NULL, monitorHash TEXT
) STRICT;
CREATE TABLE employees (
  project TEXT NOT NULL REFERENCES projects(slug), id TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('channel','support')), avatar TEXT,
  canManageWorkTypes INTEGER NOT NULL DEFAULT 0 CHECK(canManageWorkTypes IN (0,1)),
  tokenHash TEXT, leadTokenSuffix TEXT CHECK(length(leadTokenSuffix)<=4), leadCredential INTEGER,
  workFolder TEXT, currentThread TEXT, threadTitle TEXT, state TEXT, since INTEGER, observedAt INTEGER,
  PRIMARY KEY(project,id), UNIQUE(project,tokenHash), UNIQUE(project,workFolder), UNIQUE(project,currentThread)
) STRICT;
CREATE TABLE threads (
  project TEXT NOT NULL, thread TEXT NOT NULL, employeeId TEXT NOT NULL,
  PRIMARY KEY(project,thread), FOREIGN KEY(project,employeeId) REFERENCES employees(project,id)
) STRICT;
CREATE TABLE units (
  project TEXT NOT NULL REFERENCES projects(slug), key TEXT NOT NULL, name TEXT NOT NULL, ownerId TEXT NOT NULL,
  memberIds TEXT NOT NULL CHECK(json_type(memberIds)='array'), goal TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('active','waiting','blocked','paused')), result TEXT NOT NULL, blocker TEXT,
  nextAction TEXT NOT NULL, nextDue TEXT NOT NULL, evidenceUrl TEXT, updatedAt TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK(revision>0), PRIMARY KEY(project,key)
) STRICT;
CREATE TABLE work_types (
  project TEXT NOT NULL REFERENCES projects(slug), id TEXT NOT NULL, unit TEXT, name TEXT NOT NULL, icon TEXT,
  enabled INTEGER NOT NULL CHECK(enabled IN (0,1)), createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL,
  copiedToGroups INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(project,id)
) STRICT;
CREATE INDEX group_catalog ON work_types(project,unit,id);
CREATE TABLE work_records (
  project TEXT NOT NULL REFERENCES projects(slug), id TEXT NOT NULL, employeeId TEXT NOT NULL,
  summary TEXT NOT NULL, unit TEXT, implicitUnit INTEGER NOT NULL DEFAULT 0,
  typeKey TEXT, typeName TEXT, eventKey TEXT, digest TEXT, at INTEGER NOT NULL, evidence TEXT,
  PRIMARY KEY(project,id), UNIQUE(project,employeeId,eventKey),
  CHECK(implicitUnit IN (0,1) AND (implicitUnit=0 OR unit IS NULL)),
  CHECK((eventKey IS NULL AND digest IS NULL AND implicitUnit=1) OR (eventKey IS NOT NULL AND digest IS NOT NULL))
) STRICT;
CREATE INDEX timeline ON work_records(project,at DESC,id DESC);
CREATE INDEX by_employee ON work_records(project,employeeId,at DESC,id DESC);
CREATE INDEX by_unit ON work_records(project,unit,at DESC,id DESC);
CREATE INDEX by_type ON work_records(project,typeKey,at DESC,id DESC);
CREATE INDEX historical ON work_records(project,at DESC,id DESC) WHERE implicitUnit=1;
