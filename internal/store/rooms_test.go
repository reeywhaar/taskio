package store

import (
	"context"
	"errors"
	"testing"
	"time"
)

// Making, talking, closing, inviting and deleting are none of them content a backup is sent for.
func TestRoomsAreNotAChangeABackupIsSentFor(t *testing.T) {
	st, p, _, _ := accessFixture(t)
	ctx := context.Background()
	before := st.Changes()

	r, err := st.CreateRoom(ctx, p.ID, "Planning")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := st.PostRoomMessage(ctx, p.ID, r.ID, "misha", "", "Hello"); err != nil {
		t.Fatal(err)
	}
	if _, _, err := st.CreateRoomInvite(ctx, p.ID, r.ID, "builder"); err != nil {
		t.Fatal(err)
	}
	closed := true
	if _, err := st.UpdateRoom(ctx, p.ID, r.ID, RoomChange{Closed: &closed}); err != nil {
		t.Fatal(err)
	}
	if err := st.DeleteRoom(ctx, p.ID, r.ID); err != nil {
		t.Fatal(err)
	}
	if st.Changes() != before {
		t.Errorf("changes went from %d to %d", before, st.Changes())
	}
}

// What is said comes back in order, from after the one asked for; a closed room takes nothing
// more until it is opened again.
func TestTalkingInARoom(t *testing.T) {
	st, p, _, _ := accessFixture(t)
	ctx := context.Background()
	r, _ := st.CreateRoom(ctx, p.ID, "Planning")
	first, err := st.PostRoomMessage(ctx, p.ID, r.ID, "misha", "", "One")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := st.PostRoomMessage(ctx, p.ID, r.ID, "builder", "k_x", "Two"); err != nil {
		t.Fatal(err)
	}
	all, _ := st.RoomMessages(ctx, p.ID, r.ID, 0, 100)
	if len(all) != 2 || all[0].Body != "One" || all[1].Author != "builder" || all[1].TokenID != "k_x" {
		t.Fatalf("all = %+v", all)
	}
	rest, _ := st.RoomMessages(ctx, p.ID, r.ID, first.ID, 100)
	if len(rest) != 1 || rest[0].Body != "Two" {
		t.Fatalf("after the first = %+v", rest)
	}
	if _, err := st.PostRoomMessage(ctx, p.ID, r.ID, "misha", "", "   "); !errors.Is(err, ErrInvalid) {
		t.Errorf("an empty message = %v, want invalid", err)
	}

	closed := true
	st.UpdateRoom(ctx, p.ID, r.ID, RoomChange{Closed: &closed})
	if _, err := st.PostRoomMessage(ctx, p.ID, r.ID, "misha", "", "Three"); !errors.Is(err, ErrGone) {
		t.Errorf("saying something in a closed room = %v, want gone", err)
	}
	if _, _, err := st.CreateRoomInvite(ctx, p.ID, r.ID, "late"); !errors.Is(err, ErrGone) {
		t.Errorf("inviting to a closed room = %v, want gone", err)
	}
	open := false
	st.UpdateRoom(ctx, p.ID, r.ID, RoomChange{Closed: &open})
	if _, err := st.PostRoomMessage(ctx, p.ID, r.ID, "misha", "", "Three"); err != nil {
		t.Errorf("saying something once it is open again = %v", err)
	}

	// Somebody else's room is no room at all.
	other, _ := st.CreatePrincipal(ctx, "robin", "a good password", RoleUser)
	if _, err := st.RoomMessages(ctx, other.ID, r.ID, 0, 100); !errors.Is(err, ErrNotFound) {
		t.Errorf("another account reading it = %v, want not found", err)
	}
}

// A message is kept a week from when it was said; a closed room a week from when it was closed.
func TestRoomTalkIsKeptAWeek(t *testing.T) {
	st, p, _, at := accessFixture(t)
	ctx := context.Background()
	r, _ := st.CreateRoom(ctx, p.ID, "Planning")
	st.PostRoomMessage(ctx, p.ID, r.ID, "misha", "", "Old")
	at(24 * time.Hour)
	st.PostRoomMessage(ctx, p.ID, r.ID, "misha", "", "Newer")
	done, _ := st.CreateRoom(ctx, p.ID, "Done with")
	closed := true
	st.UpdateRoom(ctx, p.ID, done.ID, RoomChange{Closed: &closed})

	at(7*24*time.Hour + time.Second)
	if _, err := st.SweepRooms(ctx); err != nil {
		t.Fatal(err)
	}
	left, _ := st.RoomMessages(ctx, p.ID, r.ID, 0, 100)
	if len(left) != 1 || left[0].Body != "Newer" {
		t.Errorf("after a week = %+v, want only the newer one", left)
	}
	if _, err := st.Room(ctx, p.ID, done.ID); err != nil {
		t.Errorf("the closed room six days after closing = %v, want kept", err)
	}

	at(8*24*time.Hour + time.Second)
	st.SweepRooms(ctx)
	if _, err := st.Room(ctx, p.ID, done.ID); !errors.Is(err, ErrNotFound) {
		t.Errorf("the closed room a week after closing = %v, want gone", err)
	}
	if _, err := st.Room(ctx, p.ID, r.ID); err != nil {
		t.Errorf("the open room = %v, want kept", err)
	}
}

// The invitation's token reaches the room, is named for the agent, can be given nothing else, and
// goes with the room.
func TestARoomsTokenIsTheRoomsAlone(t *testing.T) {
	st, p, project, at := accessFixture(t)
	ctx := context.Background()
	r, _ := st.CreateRoom(ctx, p.ID, "Planning")
	code, inv, err := st.CreateRoomInvite(ctx, p.ID, r.ID, "builder")
	if err != nil {
		t.Fatal(err)
	}
	at(4 * time.Minute)
	opened, err := st.OpenRoomInvite(ctx, code)
	if err != nil {
		t.Fatal(err)
	}
	if opened.Token != inv.Token || opened.Name != "builder" || opened.Room.ID != r.ID {
		t.Fatalf("opened = %+v", opened)
	}
	tok, err := st.AuthenticateToken(ctx, inv.Token)
	if err != nil {
		t.Fatal(err)
	}
	if tok.RoomID != r.ID || tok.Label != "builder" || !tok.Temporary || len(tok.Projects) != 0 {
		t.Fatalf("token = %+v", tok)
	}
	if _, err := st.UpdateToken(ctx, p.ID, tok.ID, TokenChange{Projects: &[]TokenProject{{ProjectID: project}}}); !errors.Is(err, ErrInvalid) {
		t.Errorf("giving it a project = %v, want invalid", err)
	}
	at(5 * time.Minute)
	if _, err := st.OpenRoomInvite(ctx, code); !errors.Is(err, ErrNotFound) {
		t.Errorf("the invitation after five minutes = %v, want not found", err)
	}

	if err := st.DeleteRoom(ctx, p.ID, r.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := st.AuthenticateToken(ctx, inv.Token); !errors.Is(err, ErrNotFound) {
		t.Errorf("the token once the room is deleted = %v, want not found", err)
	}
}
