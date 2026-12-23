package migrations

import (
	"context"
	"database/sql"
	"path/filepath"
	"testing"
)

// A reply said before keeps what it answers, and nothing else that was said is touched.
func TestRepliesSaidBeforeAreBracketed(t *testing.T) {
	db, err := sql.Open("sqlite", "file:"+filepath.Join(t.TempDir(), "t.db")+"?_pragma=foreign_keys(1)")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	runUpTo(t, db, "20261223013252_reply_brackets")

	bodies := map[string]string{
		"reply-to: @42\nYep\n\nreply-to: @43": "[[reply-to: @42]]\nYep\n\nreply-to: @43",
		"reply-to: @7":                        "[[reply-to: @7]]",
		"reply-to: @42 is the shortcode":      "reply-to: @42 is the shortcode",
		"Type this:\nreply-to: @42":           "Type this:\nreply-to: @42",
	}
	if _, err := db.Exec(`
		INSERT INTO principals (id, username, password_hash, role, created_at) VALUES ('p_a', 'robin', 'x', 'admin', 1);
		INSERT INTO rooms (id, principal_id, title, created_at) VALUES ('rm_a', 'p_a', 'Planning', 1);`); err != nil {
		t.Fatal(err)
	}
	ids := map[string]int64{}
	for body := range bodies {
		res, err := db.Exec(`INSERT INTO room_messages (room_id, author, body, created_at) VALUES ('rm_a', 'builder', ?, 1)`, body)
		if err != nil {
			t.Fatal(err)
		}
		ids[body], _ = res.LastInsertId()
	}
	if err := Run(context.Background(), db); err != nil {
		t.Fatal(err)
	}
	for body, want := range bodies {
		var got string
		if err := db.QueryRow(`SELECT body FROM room_messages WHERE id = ?`, ids[body]).Scan(&got); err != nil {
			t.Fatal(err)
		}
		if got != want {
			t.Errorf("%q = %q, want %q", body, got, want)
		}
	}
}
