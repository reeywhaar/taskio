package migrations

// What whoever said a message calls it, so that saying it again, not knowing whether it arrived the
// first time, says it once. Each sender's own: two may use the same.
var messageKey = Migration{
	Name: "20261223163732_message_key",
	Up: exec(`
ALTER TABLE room_messages ADD COLUMN key TEXT;
CREATE UNIQUE INDEX room_messages_key ON room_messages (room_id, COALESCE(token_id, ''), key)
 WHERE key IS NOT NULL;
`),
}
