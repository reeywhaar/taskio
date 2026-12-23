package migrations

// A deleted room is kept a day, empty and out of sight, for the agents that were in it: deleted with
// the room, their tokens became unknown ones, and an agent still following the room read as somebody
// guessing at tokens, which is what a ban counts.
var roomDeleted = Migration{
	Name: "20261223005510_room_deleted",
	Up: exec(`
ALTER TABLE rooms ADD COLUMN deleted_at INTEGER;
`),
}
