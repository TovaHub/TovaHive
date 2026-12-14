ALTER TABLE projects DROP COLUMN monitorHash;
ALTER TABLE employees DROP COLUMN threadTitle;
UPDATE employees SET state=NULL, since=NULL, observedAt=NULL WHERE observedAt IS NOT NULL OR state IS NOT NULL;
