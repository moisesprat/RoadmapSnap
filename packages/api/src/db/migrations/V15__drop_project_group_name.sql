-- V15: groups live only in the groups table (Phase 3, D-15).
--
-- V14 copied every projects.group_name into groups and projects.group_id; the change engine and
-- the read shape have used group_id since 03-06 and 03-07. The legacy text column goes, and so
-- does the stored settings.group_order key: group order is groups.position.
-- Like V7-V14 this runs as the owner role, so the update below reads across tenants.

ALTER TABLE projects DROP COLUMN group_name;

-- User triggers are switched off so a schema cleanup writes no audit_events and leaves
-- workspaces.updated_at alone (same approach as the V14 backfill).
ALTER TABLE workspaces DISABLE TRIGGER USER;
UPDATE workspaces SET settings = settings - 'group_order' WHERE settings ? 'group_order';
ALTER TABLE workspaces ENABLE TRIGGER USER;
