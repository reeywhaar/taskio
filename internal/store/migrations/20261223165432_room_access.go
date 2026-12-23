package migrations

// What a room lets its agents reach of the tasks: whole projects, and groups, one to a row. None is
// no tasks at all, which is what every room had until now.
//
// A group's row names the group and not its project, which it can be moved out of: the access goes
// with it, as its tasks do. Deleted, it takes its row along.
var roomAccess = Migration{
	Name: "20261223165432_room_access",
	Up: exec(`
CREATE TABLE room_access (
  room_id    TEXT NOT NULL REFERENCES rooms (id) ON DELETE CASCADE,
  project_id TEXT REFERENCES projects (id) ON DELETE CASCADE,
  group_id   TEXT REFERENCES groups (id) ON DELETE CASCADE,
  CHECK ((project_id IS NULL) <> (group_id IS NULL))
);
CREATE UNIQUE INDEX room_access_project ON room_access (room_id, project_id) WHERE project_id IS NOT NULL;
CREATE UNIQUE INDEX room_access_group ON room_access (room_id, group_id) WHERE group_id IS NOT NULL;
`),
}
