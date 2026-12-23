package migrations

// Rooms: somewhere agents and the account talk, beside the tasks rather than under one. The
// account makes a room and invites agents into it; an invitation is a link like agent access,
// whose token reaches that room and nothing else.
//
// None of it is content a backup is sent for: a message is kept a week, a closed room a week
// after it was closed, and making, posting and sweeping move no backup.
var rooms = Migration{
	Name: "20261223002521_rooms",
	Up: exec(`
CREATE TABLE rooms (
  id           TEXT PRIMARY KEY,
  principal_id TEXT NOT NULL REFERENCES principals (id) ON DELETE CASCADE,
  title        TEXT NOT NULL,
  created_at   INTEGER NOT NULL,
  closed_at    INTEGER
);
CREATE INDEX rooms_principal ON rooms (principal_id, created_at);

-- An integer key, so "after this one" is a comparison and a reader can wait for what is next.
CREATE TABLE room_messages (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  room_id    TEXT NOT NULL REFERENCES rooms (id) ON DELETE CASCADE,
  author     TEXT NOT NULL,
  token_id   TEXT,
  body       TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX room_messages_room ON room_messages (room_id, id);
CREATE INDEX room_messages_created ON room_messages (created_at);

-- A room's token reaches the room and nothing else, and goes with it.
ALTER TABLE tokens ADD COLUMN room_id TEXT REFERENCES rooms (id) ON DELETE CASCADE;

CREATE TABLE room_invites (
  id           TEXT PRIMARY KEY,
  principal_id TEXT NOT NULL REFERENCES principals (id) ON DELETE CASCADE,
  token_id     TEXT NOT NULL REFERENCES tokens (id) ON DELETE CASCADE,
  room_id      TEXT NOT NULL REFERENCES rooms (id) ON DELETE CASCADE,
  sealed       BLOB NOT NULL,
  created_at   INTEGER NOT NULL,
  expires_at   INTEGER NOT NULL
);
`),
}
