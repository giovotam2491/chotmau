CREATE TABLE IF NOT EXISTS workspace_uploads (
  image_path TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  size_bytes BIGINT NOT NULL CHECK (size_bytes >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS workspace_uploads_by_workspace ON workspace_uploads(workspace_id);

INSERT INTO workspace_uploads (image_path, workspace_id, size_bytes)
SELECT DISTINCT v.image_path, p.workspace_id, 0
FROM versions v
JOIN projects p ON p.id = v.project_id
WHERE v.image_path LIKE '/uploads/%' AND v.image_path NOT LIKE '/uploads/demo-%'
ON CONFLICT (image_path) DO NOTHING;

INSERT INTO workspace_uploads (image_path, workspace_id, size_bytes)
SELECT DISTINCT vp.image_path, p.workspace_id, 0
FROM version_pages vp
JOIN versions v ON v.id = vp.version_id
JOIN projects p ON p.id = v.project_id
WHERE vp.image_path LIKE '/uploads/%' AND vp.image_path NOT LIKE '/uploads/demo-%'
ON CONFLICT (image_path) DO NOTHING;
