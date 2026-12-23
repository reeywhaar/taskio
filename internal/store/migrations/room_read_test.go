package migrations

import (
	"context"
	"database/sql"
	"path/filepath"
	"testing"
)

// What was said before rooms kept count is read, each room up to its own last message.
func TestWhatWasSaidBeforeIsRead(t *testing.T) {
	db, err := sql.Open("sqlite", "file:"+filepath.Join(t.TempDir(), "t.db")+"?_pragma=foreign_keys(1)")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	runUpTo(t, db, "20261223012655_room_read")

	for _, q := range []string{
		`INSERT INTO principals (id, username, password_hash, role, created_at) VALUES ('p_a', 'robin', 'x', 'admin', 1)`,
		`INSERT INTO rooms (id, principal_id, title, created_at) VALUES
			('rm_a', 'p_a', 'Planning', 1), ('rm_b', 'p_a', 'Garden', 1), ('rm_c', 'p_a', 'Quiet', 1)`,
		`INSERT INTO room_messages (id, room_id, author, body, created_at) VALUES
			(1, 'rm_a', 'builder', 'One', 1), (2, 'rm_b', 'builder', 'Two', 1), (3, 'rm_a', 'builder', 'Three', 1)`,
	} {
		if _, err := db.Exec(q); err != nil {
			t.Fatalf("%s: %v", q, err)
		}
	}
	if err := Run(context.Background(), db); err != nil {
		t.Fatal(err)
	}
	for id, want := range map[string]int64{"rm_a": 3, "rm_b": 2, "rm_c": 0} {
		var got int64
		if err := db.QueryRow(`SELECT read_to FROM rooms WHERE id = ?`, id).Scan(&got); err != nil {
			t.Fatal(err)
		}
		if got != want {
			t.Errorf("%s read_to = %d, want %d", id, got, want)
		}
	}
}
