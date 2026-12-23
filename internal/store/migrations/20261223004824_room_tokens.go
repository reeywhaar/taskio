package migrations

// A room's token works for as long as its room is active, rather than for half an hour. Those
// handed out before this keep to it too: one that had lapsed was still there to be extended, and
// there is no Extend for them any more.
var roomTokens = Migration{
	Name: "20261223004824_room_tokens",
	Up: exec(`
UPDATE tokens SET expires_at = NULL WHERE room_id IS NOT NULL AND revoked_at IS NULL;
`),
}
