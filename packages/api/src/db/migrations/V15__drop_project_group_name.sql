-- V15: groups live only in the groups table (Phase 3, D-15).
--
-- V14 copied every projects.group_name into groups and projects.group_id; the change engine and
-- the read shape have used group_id since 03-06 and 03-07. The legacy text column goes, and so
-- does the stored settings.group_order key: group order is groups.position.
-- Like V7-V14 this runs as the owner role, so the update below reads across tenants.

-- Guard (WR-03): dropping the column is irreversible and group_name is the only copy of the old
-- group data, so refuse to run unless V14 demonstrably copied it. Two checks:
--   1. The role must bypass row-level security. Under FORCE RLS a plain owner sees zero rows
--      (app_current_org_id() is NULL), so V14 would have "succeeded" with an empty backfill and the
--      check in 2 would see nothing either.
--   2. No project may still have a group name without a group_id.
-- Either failure aborts and rolls back the migration (the runner wraps each file in a transaction).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)) THEN
    RAISE EXCEPTION 'V15 must run as a role that bypasses row-level security (superuser or BYPASSRLS); otherwise the V14 backfill read no rows and dropping projects.group_name would destroy the only copy of the group data';
  END IF;
  IF EXISTS (SELECT 1 FROM projects WHERE NULLIF(btrim(group_name), '') IS NOT NULL AND group_id IS NULL) THEN
    RAISE EXCEPTION 'V15: some projects have a group_name but no group_id; the V14 backfill is incomplete, so projects.group_name is kept';
  END IF;
END $$;

ALTER TABLE projects DROP COLUMN group_name;

-- User triggers are switched off so a schema cleanup writes no audit_events and leaves
-- workspaces.updated_at alone (same approach as the V14 backfill).
ALTER TABLE workspaces DISABLE TRIGGER USER;
UPDATE workspaces SET settings = settings - 'group_order' WHERE settings ? 'group_order';
ALTER TABLE workspaces ENABLE TRIGGER USER;
