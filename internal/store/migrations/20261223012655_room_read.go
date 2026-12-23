package migrations

// How far the account has read each room, as the last message it saw. Everything said before this
// is read: counted as new, a room somebody has been talking in all day would open with hundreds.
var roomRead = Migration{
	Name: "20261223012655_room_read",
	Up: exec(`
ALTER TABLE rooms ADD COLUMN read_to INTEGER NOT NULL DEFAULT 0;
UPDATE rooms SET read_to = COALESCE((SELECT MAX(m.id) FROM room_messages m WHERE m.room_id = rooms.id), 0);
`),
}
