package migrations

// What an agent in a room says it is doing, and when it said so. On its token, which is what the
// agent is in the room, and not a message: it is replaced rather than added to.
var agentStatus = Migration{
	Name: "20261223011258_agent_status",
	Up: exec(`
ALTER TABLE tokens ADD COLUMN status TEXT NOT NULL DEFAULT '';
ALTER TABLE tokens ADD COLUMN status_at INTEGER;
`),
}
