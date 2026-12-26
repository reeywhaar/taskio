package migrations

// What the account asks of every agent in a room, shown to each in its invitation.
var roomNote = Migration{
	Name: "20261226001748_room_note",
	Up:   exec(`ALTER TABLE rooms ADD COLUMN note TEXT NOT NULL DEFAULT ''`),
}
