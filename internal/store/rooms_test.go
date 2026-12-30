package store

import (
	"bytes"
	"context"
	"encoding/base64"
	"errors"
	"image"
	"image/color"
	"image/png"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"
)

// Making, talking, closing, inviting and deleting are none of them content a backup is sent for.
func TestRoomsAreNotAChangeABackupIsSentFor(t *testing.T) {
	st, p, _, _ := accessFixture(t)
	ctx := context.Background()
	before := st.Changes()

	r, err := st.CreateRoom(ctx, p.ID, "Planning", "")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := st.PostRoomMessage(ctx, p.ID, r.ID, RoomPost{Author: "misha", Body: "Hello"}); err != nil {
		t.Fatal(err)
	}
	if _, _, err := st.CreateRoomInvite(ctx, p.ID, r.ID, "builder", false); err != nil {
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
	r, _ := st.CreateRoom(ctx, p.ID, "Planning", "")
	first, err := st.PostRoomMessage(ctx, p.ID, r.ID, RoomPost{Author: "misha", Body: "One"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := st.PostRoomMessage(ctx, p.ID, r.ID, RoomPost{Author: "builder", TokenID: "k_x", Body: "Two"}); err != nil {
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
	if _, err := st.PostRoomMessage(ctx, p.ID, r.ID, RoomPost{Author: "misha", Body: "   "}); !errors.Is(err, ErrInvalid) {
		t.Errorf("an empty message = %v, want invalid", err)
	}

	closed := true
	st.UpdateRoom(ctx, p.ID, r.ID, RoomChange{Closed: &closed})
	if _, err := st.PostRoomMessage(ctx, p.ID, r.ID, RoomPost{Author: "misha", Body: "Three"}); !errors.Is(err, ErrGone) {
		t.Errorf("saying something in a closed room = %v, want gone", err)
	}
	if _, _, err := st.CreateRoomInvite(ctx, p.ID, r.ID, "late", false); !errors.Is(err, ErrGone) {
		t.Errorf("inviting to a closed room = %v, want gone", err)
	}
	open := false
	st.UpdateRoom(ctx, p.ID, r.ID, RoomChange{Closed: &open})
	if _, err := st.PostRoomMessage(ctx, p.ID, r.ID, RoomPost{Author: "misha", Body: "Three"}); err != nil {
		t.Errorf("saying something once it is open again = %v", err)
	}

	// Somebody else's room is no room at all.
	other, _ := st.CreatePrincipal(ctx, "robin", "a good password", RoleUser)
	if _, err := st.RoomMessages(ctx, other.ID, r.ID, 0, 100); !errors.Is(err, ErrNotFound) {
		t.Errorf("another account reading it = %v, want not found", err)
	}
}

// Cleared as far as a message, a room has what was said after it, with its number, and is otherwise as it
// was: its agents, and what is said in any other room.
func TestClearingARoomLeavesTheRoom(t *testing.T) {
	st, p, _, _ := accessFixture(t)
	ctx := context.Background()
	r, _ := st.CreateRoom(ctx, p.ID, "Planning", "Link it.")
	other, _ := st.CreateRoom(ctx, p.ID, "Elsewhere", "")
	_, agent, err := st.CreateRoomInvite(ctx, p.ID, r.ID, "builder", false)
	if err != nil {
		t.Fatal(err)
	}
	say := func(room, body string) *RoomMessage {
		t.Helper()
		m, err := st.PostRoomMessage(ctx, p.ID, room, RoomPost{Author: "builder", TokenID: agent.TokenID, Body: body})
		if err != nil {
			t.Fatal(err)
		}
		return m
	}
	room := func() *Room {
		t.Helper()
		list, err := st.Rooms(ctx, p.ID)
		if err != nil {
			t.Fatal(err)
		}
		return list[slices.IndexFunc(list, func(each *Room) bool { return each.ID == r.ID })]
	}
	before := st.Changes()

	// Nothing there yet to clear, and what is said next is not taken for cleared.
	if err := st.ClearRoom(ctx, p.ID, r.ID, 1000); err != nil {
		t.Fatal(err)
	}
	if got := room().ClearedTo; got != 0 {
		t.Errorf("an empty room is cleared to %d", got)
	}

	say(other.ID, "Not here")
	shown := say(r.ID, "![](data:image/png;base64,"+base64.StdEncoding.EncodeToString(pngOf(t, 7))+")")
	asked := say(r.ID, "Go on?\n[[answer: Yes]]\n[[answer: No]]")
	late := say(r.ID, "One more thing")
	if got := room(); got.Unread != 3 || len(got.Questions) != 1 {
		t.Fatalf("before = %+v", got)
	}
	if err := st.ClearRoom(ctx, p.ID, r.ID, asked.ID); err != nil {
		t.Fatal(err)
	}
	left, _ := st.RoomMessages(ctx, p.ID, r.ID, 0, 100)
	if len(left) != 1 || left[0].ID != late.ID {
		t.Errorf("left = %+v, want what was said after", left)
	}
	got := room()
	if got.ClearedTo != asked.ID || got.Unread != 1 || len(got.Questions) != 0 || got.Note != "Link it." {
		t.Errorf("after = %+v", got)
	}
	if ok, _ := st.RoomShows(ctx, r.ID, AssetIDs(shown.Body)[0]); ok {
		t.Error("a picture is still shown by a message that is gone")
	}

	// All of it, asked for further than there is: numbers go on, and the next is not cleared.
	if err := st.ClearRoom(ctx, p.ID, r.ID, late.ID+1000); err != nil {
		t.Fatal(err)
	}
	if got := room(); got.ClearedTo != late.ID || got.LastAt != nil {
		t.Errorf("cleared of all of it = %+v", got)
	}
	next := say(r.ID, "Again")
	if next.ID <= late.ID {
		t.Errorf("the next message is %d, after %d", next.ID, late.ID)
	}
	// Not back, from a page that is behind.
	st.ClearRoom(ctx, p.ID, r.ID, asked.ID)
	if got := room(); got.ClearedTo != late.ID || got.LastAt == nil {
		t.Errorf("cleared from a page behind = %+v", got)
	}

	// Closed, it can be cleared too, and stays closed.
	closed := true
	st.UpdateRoom(ctx, p.ID, r.ID, RoomChange{Closed: &closed})
	if err := st.ClearRoom(ctx, p.ID, r.ID, next.ID); err != nil {
		t.Fatal(err)
	}
	if got := room(); got.ClearedTo != next.ID || got.LastAt != nil || !got.Closed() {
		t.Errorf("a closed room cleared = %+v", got)
	}

	if agents, _ := st.RoomAgents(ctx, p.ID, r.ID); len(agents) != 1 || agents[0].Name != "builder" {
		t.Errorf("agents = %+v, want them as they were", agents)
	}
	if list, _ := st.RoomMessages(ctx, p.ID, other.ID, 0, 100); len(list) != 1 {
		t.Errorf("another room has %d messages, want 1", len(list))
	}
	if st.Changes() != before {
		t.Error("clearing a room is a change a backup is sent for")
	}
	stranger, _ := st.CreatePrincipal(ctx, "robin", "a good password", RoleUser)
	if err := st.ClearRoom(ctx, stranger.ID, r.ID, next.ID); !errors.Is(err, ErrNotFound) {
		t.Errorf("another account clearing it = %v, want not found", err)
	}
}

// Sent again under the same key, not knowing whether it arrived, a message is said once; and in a
// room closed since, it was said all the same.
func TestAMessageSentAgainIsSaidOnce(t *testing.T) {
	st, p, _, _ := accessFixture(t)
	ctx := context.Background()
	r, _ := st.CreateRoom(ctx, p.ID, "Planning", "")
	other, _ := st.CreateRoom(ctx, p.ID, "Elsewhere", "")
	say := func(room string, post RoomPost) int64 {
		t.Helper()
		m, err := st.PostRoomMessage(ctx, p.ID, room, post)
		if err != nil {
			t.Fatal(err)
		}
		return m.ID
	}
	mine := RoomPost{Author: "misha", Body: "One", Key: "k1"}
	first := say(r.ID, mine)
	if again := say(r.ID, mine); again != first {
		t.Errorf("said again = %d, want %d", again, first)
	}
	// Another's key, another room's and none at all are other messages.
	agent := RoomPost{Author: "builder", TokenID: "k_x", Body: "One", Key: "k1"}
	bare := RoomPost{Author: "misha", Body: "One"}
	for name, id := range map[string]int64{
		"an agent's": say(r.ID, agent), "another room's": say(other.ID, mine),
		"one without": say(r.ID, bare), "another without": say(r.ID, bare),
	} {
		if id == first {
			t.Errorf("%s is the same message", name)
		}
	}
	var wait sync.WaitGroup
	ids := make([]int64, 8)
	for i := range ids {
		wait.Go(func() { ids[i] = say(r.ID, RoomPost{Author: "misha", Body: "Two", Key: "k2"}) })
	}
	wait.Wait()
	if slices.Min(ids) != slices.Max(ids) {
		t.Errorf("said at once = %v, want one message", ids)
	}
	closed := true
	if _, err := st.UpdateRoom(ctx, p.ID, r.ID, RoomChange{Closed: &closed}); err != nil {
		t.Fatal(err)
	}
	if again := say(r.ID, mine); again != first {
		t.Errorf("said again once closed = %d, want %d", again, first)
	}
	if _, err := st.PostRoomMessage(ctx, p.ID, other.ID, RoomPost{Author: "misha", Body: "x", Key: strings.Repeat("k", 65)}); !errors.Is(err, ErrInvalid) {
		t.Errorf("a long key = %v, want refused", err)
	}
}

// A message is kept a week from when it was said; a closed room a week from when it was closed.
func TestARoomKeepsItsLastMessages(t *testing.T) {
	st, p, _, _ := accessFixture(t)
	ctx := context.Background()
	r, _ := st.CreateRoom(ctx, p.ID, "Planning", "")
	other, _ := st.CreateRoom(ctx, p.ID, "Elsewhere", "")
	say := func(room string) int64 {
		t.Helper()
		m, err := st.PostRoomMessage(ctx, p.ID, room, RoomPost{Author: "misha", Body: "Hello"})
		if err != nil {
			t.Fatal(err)
		}
		return m.ID
	}
	say(other.ID)
	var last int64
	for range RoomMessagesKept + 5 {
		last = say(r.ID)
	}
	ids := func(list []*RoomMessage, err error) (first, last int64, n int) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
		if len(list) == 0 {
			return 0, 0, 0
		}
		return list[0].ID, list[len(list)-1].ID, len(list)
	}
	oldest := last - RoomMessagesKept + 1
	if a, b, n := ids(st.RoomMessages(ctx, p.ID, r.ID, 0, 1000)); a != oldest || b != last || n != RoomMessagesKept {
		t.Errorf("kept %d to %d, %d of them, want %d to %d", a, b, n, oldest, last)
	}
	if _, _, n := ids(st.RoomMessages(ctx, p.ID, other.ID, 0, 1000)); n != 1 {
		t.Errorf("the other room has %d, want its one", n)
	}
	// Back from the end, a page at a time, each oldest first.
	if a, b, n := ids(st.RoomMessagesBefore(ctx, p.ID, r.ID, 0, 100)); a != last-99 || b != last || n != 100 {
		t.Errorf("the end = %d to %d, %d of them", a, b, n)
	}
	if a, b, n := ids(st.RoomMessagesBefore(ctx, p.ID, r.ID, oldest+30, 100)); a != oldest || b != oldest+29 || n != 30 {
		t.Errorf("the start = %d to %d, %d of them", a, b, n)
	}
	if _, _, n := ids(st.RoomMessagesBefore(ctx, p.ID, r.ID, oldest, 100)); n != 0 {
		t.Errorf("before the start = %d, want none", n)
	}
}

func TestRoomTalkIsKeptAWeek(t *testing.T) {
	st, p, _, at := accessFixture(t)
	ctx := context.Background()
	r, _ := st.CreateRoom(ctx, p.ID, "Planning", "")
	st.PostRoomMessage(ctx, p.ID, r.ID, RoomPost{Author: "misha", Body: "Old"})
	at(24 * time.Hour)
	st.PostRoomMessage(ctx, p.ID, r.ID, RoomPost{Author: "misha", Body: "Newer"})
	done, _ := st.CreateRoom(ctx, p.ID, "Done with", "")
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
	r, _ := st.CreateRoom(ctx, p.ID, "Planning", "")
	code, inv, err := st.CreateRoomInvite(ctx, p.ID, r.ID, "builder", false)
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

	// No half hour: it is the room that ends it, however long that takes, and no sweep does.
	at(6 * 24 * time.Hour)
	if _, err := st.SweepAccess(ctx); err != nil {
		t.Fatal(err)
	}
	if _, err := st.AuthenticateToken(ctx, inv.Token); err != nil {
		t.Errorf("the token six days on = %v, want working", err)
	}
	if _, err := st.ExtendAccess(ctx, p.ID, tok.ID); !errors.Is(err, ErrNotFound) {
		t.Errorf("extending it = %v, want nothing to extend", err)
	}

	// Deleted, the room is over at once and its token is still known for a day: nobody the agent
	// is told it is not.
	if err := st.DeleteRoom(ctx, p.ID, r.ID); err != nil {
		t.Fatal(err)
	}
	if active, err := st.RoomActive(ctx, r.ID); err != nil || active {
		t.Errorf("a deleted room is active = %v, %v", active, err)
	}
	if _, err := st.Room(ctx, p.ID, r.ID); !errors.Is(err, ErrNotFound) {
		t.Errorf("a deleted room = %v, want not found", err)
	}
	st.SweepRooms(ctx)
	if _, err := st.AuthenticateToken(ctx, inv.Token); err != nil {
		t.Errorf("the token of a room just deleted = %v, want known", err)
	}
	at(7*24*time.Hour + time.Second)
	st.SweepRooms(ctx)
	if _, err := st.AuthenticateToken(ctx, inv.Token); !errors.Is(err, ErrNotFound) || errors.Is(err, ErrTokenEnded) {
		t.Errorf("a day after the room was deleted = %v, want unknown", err)
	}
}

// Listed under Access while it opens something: not while its room is closed, and again once it is
// open. Revoked, it is gone from the list at once and from the table a day later.
func TestARoomsTokenIsListedWhileItsRoomIsActive(t *testing.T) {
	st, p, _, at := accessFixture(t)
	ctx := context.Background()
	r, _ := st.CreateRoom(ctx, p.ID, "Planning", "")
	code, inv, err := st.CreateRoomInvite(ctx, p.ID, r.ID, "builder", false)
	if err != nil {
		t.Fatal(err)
	}
	listed := func() int {
		t.Helper()
		list, err := st.Tokens(ctx, p.ID)
		if err != nil {
			t.Fatal(err)
		}
		return len(list)
	}
	if n := listed(); n != 1 {
		t.Fatalf("listed in an active room = %d, want 1", n)
	}
	closed, open := true, false
	st.UpdateRoom(ctx, p.ID, r.ID, RoomChange{Closed: &closed})
	if n := listed(); n != 0 {
		t.Errorf("listed in a closed room = %d, want 0", n)
	}
	if _, err := st.OpenRoomInvite(ctx, code); !errors.Is(err, ErrNotFound) {
		t.Errorf("opening an invitation to a closed room = %v, want not found", err)
	}
	st.UpdateRoom(ctx, p.ID, r.ID, RoomChange{Closed: &open})
	if n := listed(); n != 1 {
		t.Errorf("listed once it is open again = %d, want 1", n)
	}

	if err := st.RevokeToken(ctx, p.ID, inv.TokenID); err != nil {
		t.Fatal(err)
	}
	if n := listed(); n != 0 {
		t.Errorf("listed once revoked = %d, want 0", n)
	}
	st.SweepAccess(ctx)
	if _, err := st.AuthenticateToken(ctx, inv.Token); !errors.Is(err, ErrTokenEnded) {
		t.Errorf("the revoked token = %v, want known to have ended", err)
	}
	at(24 * time.Hour)
	st.SweepAccess(ctx)
	if _, err := st.token(ctx, p.ID, inv.TokenID); !errors.Is(err, ErrNotFound) {
		t.Errorf("the revoked token a day later = %v, want gone", err)
	}
}

// One of a name in a room, whatever its case, and none that is the account's: it signs what is said
// and it is what is dropped. Dropped, its name is free again.
func TestNoTwoInARoomShareAName(t *testing.T) {
	st, p, _, _ := accessFixture(t)
	ctx := context.Background()
	r, _ := st.CreateRoom(ctx, p.ID, "Planning", "")
	other, _ := st.CreateRoom(ctx, p.ID, "Elsewhere", "")
	_, inv, err := st.CreateRoomInvite(ctx, p.ID, r.ID, "judge", false)
	if err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"judge", "Judge", p.Username} {
		if _, _, err := st.CreateRoomInvite(ctx, p.ID, r.ID, name, false); !errors.Is(err, ErrConflict) {
			t.Errorf("a second %q = %v, want a conflict", name, err)
		}
	}
	if _, _, err := st.CreateRoomInvite(ctx, p.ID, other.ID, "judge", false); err != nil {
		t.Errorf("the same name in another room = %v", err)
	}
	st.RevokeToken(ctx, p.ID, inv.TokenID)
	if _, _, err := st.CreateRoomInvite(ctx, p.ID, r.ID, "judge", false); err != nil {
		t.Errorf("the name once it is dropped = %v", err)
	}
}

// What a message shows is what the room's agents may open. The account shows what it names; an
// agent only what it sent as bytes or what the room was shown, and never by naming an address.
func TestNamingAPictureDoesNotShowIt(t *testing.T) {
	st, p, project, at := accessFixture(t)
	ctx := context.Background()
	r, _ := st.CreateRoom(ctx, p.ID, "Planning", "")
	other, _ := st.CreateRoom(ctx, p.ID, "Elsewhere", "")
	shows := func(room, id string) bool {
		t.Helper()
		ok, err := st.RoomShows(ctx, room, id)
		if err != nil {
			t.Fatal(err)
		}
		return ok
	}
	say := func(room, token, body string) *RoomMessage {
		t.Helper()
		m, err := st.PostRoomMessage(ctx, p.ID, room, RoomPost{Author: "x", TokenID: token, Body: body})
		if err != nil {
			t.Fatal(err)
		}
		return m
	}

	private, err := st.PutAsset(ctx, p.ID, "image/png", pngOf(t, 1))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := st.CreateTask(ctx, p.ID, project, nil, TaskNew{Title: "Private", Description: private.URL()}); err != nil {
		t.Fatal(err)
	}
	before := st.Changes()

	say(r.ID, "k_agent", "Look at ![this]("+private.URL()+")")
	if shows(r.ID, private.ID) {
		t.Fatal("an agent opened a task's picture to the room by naming it")
	}
	// With a picture of its own in the same breath, still only its own.
	uri := "data:image/png;base64," + base64.StdEncoding.EncodeToString(pngOf(t, 2))
	m := say(r.ID, "k_agent", "![mine]("+uri+") and ![this]("+private.URL()+")")
	mine := AssetIDs(m.Body)[0]
	if strings.Contains(m.Body, "base64") || mine == private.ID {
		t.Fatalf("body = %q", m.Body)
	}
	if !shows(r.ID, mine) || shows(r.ID, private.ID) {
		t.Errorf("mine shown = %v, theirs = %v; want true, false", shows(r.ID, mine), shows(r.ID, private.ID))
	}
	if shows(other.ID, mine) {
		t.Error("a picture shown in one room is open in another")
	}
	if st.Changes() != before {
		t.Error("a picture in a room is a change a backup is sent for")
	}

	// The account shows what it likes of its own, and then the agent may name it.
	say(r.ID, "", "Here: ![this]("+private.URL()+")")
	if !shows(r.ID, private.ID) {
		t.Error("the account could not show its own picture")
	}

	// Kept past the grace an unused upload has, and gone with the message, unless a task has it.
	at(3 * 24 * time.Hour)
	st.SweepOrphanAssets(ctx)
	if _, err := st.Asset(ctx, p.ID, mine); err != nil {
		t.Errorf("a room's picture three days on = %v, want kept", err)
	}
	at(7*24*time.Hour + time.Second)
	st.SweepRooms(ctx)
	st.SweepOrphanAssets(ctx)
	if _, err := st.Asset(ctx, p.ID, mine); !errors.Is(err, ErrNotFound) {
		t.Errorf("the room's picture once its message went = %v, want gone", err)
	}
	if _, err := st.Asset(ctx, p.ID, private.ID); err != nil {
		t.Errorf("the task's picture = %v, want kept", err)
	}
	if shows(r.ID, private.ID) {
		t.Error("the room still opens a picture whose message is gone")
	}
}

// A picture whose bytes are missing or garbled is refused by name, and one only written about is not.
func TestAPictureThatCannotBeReadIsRefused(t *testing.T) {
	st, p, _, _ := accessFixture(t)
	ctx := context.Background()
	r, _ := st.CreateRoom(ctx, p.ID, "Planning", "")
	good := "![good](data:image/png;base64," + base64.StdEncoding.EncodeToString(pngOf(t, 1)) + ")"
	for body, refused := range map[string]bool{
		"![shot](data:image/png;base64,)":             true,
		"![shot](data:image/png;base64,!!!!)":         true,
		"![shot]( data:image/png,abc )":               true,
		good + " and ![shot](data:image/png;base64,)": true,
		good: false,
		"Send it as `![shot](data:image/png;base64,…)`.":         false,
		"So:\n```\n![shot](data:image/png;base64,…)\n```\nThen.": false,
		"So:\n```\n![shot](data:image/png;base64,…)":             false,
		"It starts with data:image/png;base64, and goes on.":     false,
	} {
		_, err := st.PostRoomMessage(ctx, p.ID, r.ID, RoomPost{Author: "x", TokenID: "k_agent", Body: body})
		if refused && (!errors.Is(err, ErrInvalid) || !strings.Contains(err.Error(), `"shot"`)) {
			t.Errorf("%q = %v, want it refused by its name", body, err)
		}
		if !refused && err != nil {
			t.Errorf("%q = %v, want it said", body, err)
		}
	}
}

// pngOf is a picture unlike the others, one pixel of a shade of its own.
func pngOf(t *testing.T, shade byte) []byte {
	t.Helper()
	img := image.NewGray(image.Rect(0, 0, 1, 1))
	img.SetGray(0, 0, color.Gray{Y: shade})
	var b bytes.Buffer
	if err := png.Encode(&b, img); err != nil {
		t.Fatal(err)
	}
	return b.Bytes()
}

// A room reaches what its groups and projects are, wherever they go, and a room with nothing left
// reaches nothing: an empty reach and never a missing one, which is everything.
func TestWhatARoomReachesFollowsItsGroups(t *testing.T) {
	st, p, main, _ := accessFixture(t)
	ctx := context.Background()
	garden, err := st.CreateProject(ctx, p.ID, "Garden", "")
	if err != nil {
		t.Fatal(err)
	}
	beds, err := st.CreateGroup(ctx, p.ID, garden.ID, "Beds", []string{"beds"}, "")
	if err != nil {
		t.Fatal(err)
	}
	r, _ := st.CreateRoom(ctx, p.ID, "Planning", "")
	reach := func() Reach {
		t.Helper()
		got, err := st.RoomReach(ctx, r.ID)
		if err != nil {
			t.Fatal(err)
		}
		if got == nil {
			t.Fatal("a room's reach is missing, which is every task there is")
		}
		return got
	}
	if got := reach(); len(got) != 0 {
		t.Fatalf("a new room reaches %v", got)
	}

	if _, err := st.UpdateRoom(ctx, p.ID, r.ID, RoomChange{Access: &[]RoomAccessPick{{GroupID: beds.ID}}}); err != nil {
		t.Fatal(err)
	}
	if got := reach(); got.Reaches(main) || got.Scope(garden.ID) == nil {
		t.Errorf("reaches %v, want the garden's group", got)
	}
	// Renamed, the room still reaches what it did: only what it is given changes that.
	title := "Plans"
	if _, err := st.UpdateRoom(ctx, p.ID, r.ID, RoomChange{Title: &title}); err != nil {
		t.Fatal(err)
	}
	if _, err := st.UpdateGroup(ctx, p.ID, beds.ID, "Beds", []string{"beds"}, "", main); err != nil {
		t.Fatal(err)
	}
	if got := reach(); got.Reaches(garden.ID) || got.Scope(main) == nil {
		t.Errorf("once the group is moved it reaches %v, want the main project's group", got)
	}

	if _, err := st.UpdateRoom(ctx, p.ID, r.ID, RoomChange{Access: &[]RoomAccessPick{{ProjectID: garden.ID}}}); err != nil {
		t.Fatal(err)
	}
	if got := reach(); !got.Reaches(garden.ID) || got.Scope(garden.ID) != nil {
		t.Errorf("reaches %v, want all of the garden", got)
	}
	if err := st.DeleteProject(ctx, p.ID, garden.ID); err != nil {
		t.Fatal(err)
	}
	if got := reach(); len(got) != 0 {
		t.Errorf("once the project is deleted it reaches %v", got)
	}

	// Somebody else's is not there to be given.
	other, err := st.CreatePrincipal(ctx, "robin", "a good password", RoleUser)
	if err != nil {
		t.Fatal(err)
	}
	theirs, err := st.DefaultProject(ctx, other.ID)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := st.UpdateRoom(ctx, p.ID, r.ID, RoomChange{Access: &[]RoomAccessPick{{ProjectID: theirs.ID}}}); !errors.Is(err, ErrNotFound) {
		t.Errorf("giving somebody else's project = %v, want not found", err)
	}

	// Nor does its token, asked by itself, say everything.
	_, inv, err := st.CreateRoomInvite(ctx, p.ID, r.ID, "builder", false)
	if err != nil {
		t.Fatal(err)
	}
	tok, err := st.AuthenticateToken(ctx, inv.Token)
	if err != nil {
		t.Fatal(err)
	}
	if got, err := tok.Reach(); err != nil || got == nil || len(got) != 0 {
		t.Errorf("its token by itself reaches %v, %v", got, err)
	}
}

// A room's note is what it was given last, and an edit of something else leaves it.
func TestARoomKeepsItsNote(t *testing.T) {
	st, p, _, _ := accessFixture(t)
	ctx := context.Background()
	r, err := st.CreateRoom(ctx, p.ID, "Planning", "  Link every pull request.\n")
	if err != nil || r.Note != "Link every pull request." {
		t.Fatalf("made with %q, %v", r.Note, err)
	}
	title, note, none, long := "Release", "I push.", " ", strings.Repeat("ж", roomNoteMax+1)
	for _, tc := range []struct {
		change RoomChange
		want   string
	}{
		{RoomChange{Title: &title}, "Link every pull request."},
		{RoomChange{Note: &note}, "I push."},
		{RoomChange{Note: &none}, ""},
	} {
		if _, err := st.UpdateRoom(ctx, p.ID, r.ID, tc.change); err != nil {
			t.Fatal(err)
		}
		if got, _ := st.Room(ctx, p.ID, r.ID); got.Note != tc.want {
			t.Errorf("note = %q, want %q", got.Note, tc.want)
		}
	}
	if _, err := st.UpdateRoom(ctx, p.ID, r.ID, RoomChange{Note: &long}); !errors.Is(err, ErrInvalid) {
		t.Errorf("a long one = %v", err)
	}
	if _, err := st.CreateRoom(ctx, p.ID, "Planning", long); !errors.Is(err, ErrInvalid) {
		t.Errorf("made with a long one = %v", err)
	}
}

func TestAnAgentIsAwayOnceItAsksForNothing(t *testing.T) {
	now := time.Now()
	at := func(ago time.Duration) *time.Time { then := now.Add(-ago); return &then }
	for _, tc := range []struct {
		name  string
		agent RoomAgent
		want  bool
	}{
		{"following", RoomAgent{SeenAt: at(35 * time.Second)}, false},
		{"gone", RoomAgent{SeenAt: at(AgentHere)}, true},
		{"not come yet", RoomAgent{}, true},
		{"at work on something long", RoomAgent{SeenAt: at(10 * time.Minute), Status: "building"}, false},
	} {
		if got := tc.agent.Away(now); got != tc.want {
			t.Errorf("%s: away = %v", tc.name, got)
		}
	}
}
