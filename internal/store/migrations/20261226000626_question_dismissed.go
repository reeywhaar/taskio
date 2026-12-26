package migrations

// When the account put a question aside without answering it. The message stays as it was said, and
// whoever asked is not told.
var questionDismissed = Migration{
	Name: "20261226000626_question_dismissed",
	Up:   exec(`ALTER TABLE room_messages ADD COLUMN dismissed_at INTEGER`),
}
