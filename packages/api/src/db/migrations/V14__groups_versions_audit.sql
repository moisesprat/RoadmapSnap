-- V14: groups as a first-class table, item versions, dependency order and uniqueness, and
-- change-set stamping of the audit trail (Phase 3, D-10, D-15, D-18).
--
-- projects.group_name is kept: V15 (plan 03-10) drops it once the API stops writing it.
-- Like V7-V13 this runs as the owner role. The owner is the cluster superuser (see README), so
-- the backfill below reads and writes across tenants despite FORCE ROW LEVEL SECURITY.

-- Block 1: groups. A group belongs to one workspace; names are unique inside it.
CREATE TABLE groups (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  workspace_id  UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  org_id        UUID NOT NULL REFERENCES organizations(id),
  name          TEXT NOT NULL,
  position      INTEGER NOT NULL,
  version       INTEGER NOT NULL DEFAULT 1,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (workspace_id, name)
);

CREATE INDEX idx_groups_workspace ON groups(workspace_id);
CREATE INDEX idx_groups_org       ON groups(org_id);

-- Block 2: new columns. Milestones and dependencies ride on the blocked project's version, so
-- only projects and groups carry one.
ALTER TABLE projects
  ADD COLUMN group_id UUID REFERENCES groups(id) ON DELETE SET NULL,
  ADD COLUMN version  INTEGER NOT NULL DEFAULT 1;
CREATE INDEX idx_projects_group ON projects(group_id);

ALTER TABLE dependencies ADD COLUMN position INTEGER NOT NULL DEFAULT 0;

-- Block 3: backfill groups from projects.group_name, per workspace.
-- Order: the name's index in workspaces.settings->'group_order' first (names that are not listed
-- come after every listed one), then by name. '' and NULL (and whitespace only) mean no group
-- (D-15). The audit and updated_at triggers are switched off for the project update so a schema
-- backfill neither floods audit_events nor rewrites updated_at.
INSERT INTO groups (workspace_id, org_id, name, position)
SELECT n.workspace_id,
       n.org_id,
       n.name,
       (row_number() OVER (PARTITION BY n.workspace_id ORDER BY n.ord, n.name) - 1)::int
  FROM (
    SELECT d.workspace_id,
           d.org_id,
           d.name,
           COALESCE(
             (SELECT o.idx::int
                FROM jsonb_array_elements_text(
                       CASE WHEN jsonb_typeof(d.settings -> 'group_order') = 'array'
                            THEN d.settings -> 'group_order'
                            ELSE '[]'::jsonb END
                     ) WITH ORDINALITY AS o(val, idx)
               WHERE btrim(o.val) = d.name
               ORDER BY o.idx
               LIMIT 1),
             2147483647
           ) AS ord
      FROM (
        SELECT w.id AS workspace_id,
               w.org_id AS org_id,
               w.settings AS settings,
               NULLIF(btrim(p.group_name), '') AS name
          FROM projects p
          JOIN workspaces w ON w.id = p.workspace_id
         WHERE NULLIF(btrim(p.group_name), '') IS NOT NULL
         GROUP BY w.id, w.org_id, w.settings, NULLIF(btrim(p.group_name), '')
      ) d
  ) n;

ALTER TABLE projects DISABLE TRIGGER USER;
UPDATE projects p
   SET group_id = g.id
  FROM groups g
 WHERE g.workspace_id = p.workspace_id
   AND g.name = NULLIF(btrim(p.group_name), '');
ALTER TABLE projects ENABLE TRIGGER USER;

-- Block 4: groups are tenant data like every other table: RLS enabled and forced, one
-- org_isolation policy over the NULLIF-safe reader, explicit grants, updated_at and audit triggers.
ALTER TABLE groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE groups FORCE ROW LEVEL SECURITY;
CREATE POLICY org_isolation ON groups USING (org_id = app_current_org_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON groups TO roadmapsnap_app;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON groups FOR EACH ROW EXECUTE FUNCTION trigger_set_updated_at();
CREATE TRIGGER audit_groups   AFTER INSERT OR UPDATE OR DELETE ON groups FOR EACH ROW EXECUTE FUNCTION audit_trigger_function();

-- Block 5: dependencies get an order inside the blocked task and a unique edge.
-- Duplicate edges keep the row with the smallest id; NULL milestone keys count as equal.
DELETE FROM dependencies d
 USING dependencies k
 WHERE d.to_project_id = k.to_project_id
   AND d.from_project_id = k.from_project_id
   AND COALESCE(d.from_milestone_key, '') = COALESCE(k.from_milestone_key, '')
   AND COALESCE(d.to_milestone_key, '') = COALESCE(k.to_milestone_key, '')
   AND d.id > k.id;

UPDATE dependencies d
   SET position = r.rn
  FROM (
    SELECT id, (row_number() OVER (PARTITION BY to_project_id ORDER BY created_at, id) - 1)::int AS rn
      FROM dependencies
  ) r
 WHERE d.id = r.id;

CREATE UNIQUE INDEX dependencies_edge_uniq ON dependencies (
  to_project_id,
  from_project_id,
  COALESCE(from_milestone_key, ''),
  COALESCE(to_milestone_key, '')
);

CREATE TRIGGER audit_dependencies AFTER INSERT OR UPDATE OR DELETE ON dependencies FOR EACH ROW EXECUTE FUNCTION audit_trigger_function();

-- Block 6: audit rows written inside a change set carry metadata.change_set_id. The body is the
-- V3 body; only the metadata object gains the key. CREATE OR REPLACE drops function-level
-- settings, so the V13 search_path pin is applied again right after (RESEARCH Pitfall 4).
CREATE OR REPLACE FUNCTION audit_trigger_function()
RETURNS TRIGGER AS $$
DECLARE
  v_org_id UUID;
  v_user_id UUID;
BEGIN
  -- Get org_id from the row being changed
  IF TG_OP = 'DELETE' THEN
    v_org_id := OLD.org_id;
  ELSE
    v_org_id := NEW.org_id;
  END IF;

  -- Get current user from session variable (set by API per request)
  BEGIN
    v_user_id := current_setting('app.current_user_id', true)::uuid;
  EXCEPTION WHEN OTHERS THEN
    v_user_id := NULL;
  END;

  INSERT INTO audit_events (
    org_id,
    user_id,
    action,
    entity_type,
    entity_id,
    payload_before,
    payload_after,
    metadata
  ) VALUES (
    v_org_id,
    v_user_id,
    TG_OP,
    TG_TABLE_NAME,
    CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END,
    CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN to_jsonb(OLD) ELSE NULL END,
    CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN to_jsonb(NEW) ELSE NULL END,
    jsonb_build_object(
      'table', TG_TABLE_NAME,
      'schema', TG_TABLE_SCHEMA,
      'change_set_id', NULLIF(current_setting('app.current_change_set_id', true), '')
    )
  );

  RETURN NULL;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

ALTER FUNCTION audit_trigger_function() SET search_path = public, pg_temp;
