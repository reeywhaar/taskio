package migrations

// Since when an agent in a room is muted, or null. On its token, which is what the agent is in the
// room: muted, it goes on asking and is told nothing, and what it says is refused.
var agentMuted = Migration{
	Name: "20261223163200_agent_muted",
	Up: exec(`
ALTER TABLE tokens ADD COLUMN muted_at INTEGER;
`),
}
