package migrations

// The pictures a room's message shows. It answers two questions: whether anything still refers to a
// picture, which the sweep asks, and whether a room's token may open one, which it may only for
// what was shown in its own room.
var roomPictures = Migration{
	Name: "20261223005340_room_pictures",
	Up: exec(`
CREATE TABLE room_message_assets (
  message_id INTEGER NOT NULL REFERENCES room_messages (id) ON DELETE CASCADE,
  asset_id   TEXT NOT NULL REFERENCES assets (id) ON DELETE CASCADE,
  PRIMARY KEY (message_id, asset_id)
) WITHOUT ROWID;
CREATE INDEX room_message_assets_asset ON room_message_assets (asset_id);
`),
}
