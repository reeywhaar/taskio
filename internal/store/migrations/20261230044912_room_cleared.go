package migrations

// How far a room was last cleared, as the last message that went. A page open on the room keeps what it
// has read, and this is how it knows what of that is gone.
var roomCleared = Migration{
	Name: "20261230044912_room_cleared",
	Up:   exec(`ALTER TABLE rooms ADD COLUMN cleared_to INTEGER NOT NULL DEFAULT 0`),
}
