package migrations

// What a message answers is written [[reply-to: @42]] from here on, so that no line somebody types
// by hand is taken for one. The replies already said are rewritten: only their first line, and only
// where it was read as one.
var replyBrackets = Migration{
	Name: "20261223013252_reply_brackets",
	Up: exec(`
UPDATE room_messages
   SET body = '[[' || substr(body, 1, instr(body || char(10), char(10)) - 1) || ']]'
              || substr(body, instr(body || char(10), char(10)))
 WHERE body GLOB 'reply-to: @[0-9]*'
   AND substr(body, 1, instr(body || char(10), char(10)) - 1) NOT GLOB 'reply-to: @*[^0-9]*';
`),
}
