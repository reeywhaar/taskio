package migrations

import (
	"context"
	"database/sql"
	"path/filepath"
	"testing"
)

// A token handed out for a room before this lasts as long as the room, lapsed or not; a revoked
// one stays as it was, and an access link's keeps its half hour.
func TestARoomsOldTokensLastAsLongAsTheRoom(t *testing.T) {
	db, err := sql.Open("sqlite", "file:"+filepath.Join(t.TempDir(), "t.db")+"?_pragma=foreign_keys(1)")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	runUpTo(t, db, "20261223004824_room_tokens")

	for _, q := range []string{
		`INSERT INTO principals (id, username, password_hash, role, created_at) VALUES ('p_a', 'robin', 'x', 'admin', 1)`,
		`INSERT INTO rooms (id, principal_id, title, created_at) VALUES ('rm_a', 'p_a', 'Planning', 1)`,
		`INSERT INTO tokens (id, principal_id, label, secret_hash, hint, created_at, expires_at, revoked_at, temporary, room_id) VALUES
			('room', 'p_a', 'builder', x'01', 'a', 1, 100, NULL, 1, 'rm_a'),
			('gone', 'p_a', 'late', x'02', 'b', 1, 100, 50, 1, 'rm_a'),
			('link', 'p_a', 'Agent access', x'03', 'c', 1, 100, NULL, 1, NULL)`,
	} {
		if _, err := db.Exec(q); err != nil {
			t.Fatalf("%s: %v", q, err)
		}
	}
	if err := Run(context.Background(), db); err != nil {
		t.Fatal(err)
	}
	for id, want := range map[string]sql.NullInt64{
		"room": {},
		"gone": {Int64: 100, Valid: true},
		"link": {Int64: 100, Valid: true},
	} {
		var got sql.NullInt64
		if err := db.QueryRow(`SELECT expires_at FROM tokens WHERE id = ?`, id).Scan(&got); err != nil {
			t.Fatal(err)
		}
		if got != want {
			t.Errorf("%s expires_at = %v, want %v", id, got, want)
		}
	}
}
