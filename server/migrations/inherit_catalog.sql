INSERT INTO work_types(project,id,unit,name,icon,enabled,createdAt,updatedAt)
        SELECT t.project,u.key||':'||t.id,u.key,t.name,t.icon,t.enabled,t.createdAt,t.updatedAt
        FROM work_types t JOIN units u ON u.project=t.project
        WHERE t.unit IS NULL AND t.copiedToGroups=0 ON CONFLICT(project,id) DO NOTHING;
        UPDATE work_types SET copiedToGroups=1 WHERE unit IS NULL AND copiedToGroups=0
          AND EXISTS(SELECT 1 FROM units WHERE project=work_types.project);
