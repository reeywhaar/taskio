package store

import (
	"context"
	"fmt"
	"slices"
	"strings"
	"testing"
)

// Who a message is for: those it names, and whoever said what it answers. Everybody when that leaves
// nobody.
func TestAMessageIsForWhomItNamesAndWhomItAnswers(t *testing.T) {
	st, p, _, _ := accessFixture(t)
	ctx := context.Background()
	r, _ := st.CreateRoom(ctx, p.ID, "Planning", "")
	tokens := map[string]string{}
	for _, name := range []string{"judge", "Judge two", "builder-2", "Ведущий", "a.b (old)", "gone"} {
		_, inv, err := st.CreateRoomInvite(ctx, p.ID, r.ID, name, false)
		if err != nil {
			t.Fatal(err)
		}
		tokens[name] = inv.TokenID
	}
	// In any order: who came first says nothing about a message.
	forWhom := func(m *RoomMessage) string { return strings.Join(slices.Sorted(slices.Values(m.For)), "|") }
	say := func(author, body string) *RoomMessage {
		t.Helper()
		m, err := st.PostRoomMessage(ctx, p.ID, r.ID, RoomPost{Author: author, TokenID: tokens[author], Body: body})
		if err != nil {
			t.Fatalf("%q: %v", body, err)
		}
		return m
	}
	mine := say(p.Username, "Hello.").ID
	judges := say("judge", "Hello.").ID
	gones := say("gone", "Hello.").ID
	if err := st.RevokeToken(ctx, p.ID, tokens["gone"]); err != nil {
		t.Fatal(err)
	}

	for _, tc := range []struct{ author, body, want string }{
		{p.Username, "Why does it not open", ""},
		{p.Username, "@judge, are you here?", "judge"},
		{p.Username, "ask @JUDGE.", "judge"},
		{p.Username, "**@judge**: look", "judge"},
		{p.Username, "judge, look", ""},
		{p.Username, "@judge two things", "Judge two"},
		{p.Username, "@judge twofold", "judge"},
		{p.Username, "@judge @judge two", "Judge two|judge"},
		{p.Username, "@judge\n@builder-2", "builder-2|judge"},
		{p.Username, "@builder-20 and @builder", ""},
		{p.Username, "@builder-2- wait", "builder-2"},
		{p.Username, "@judge-3 and @judges and @judge_3", ""},
		{p.Username, "me@judge and https://example.com/@judge", ""},
		{p.Username, "@ведущий, глянь", "Ведущий"},
		{p.Username, "@ведущийся", ""},
		{p.Username, "@a.b (old) and not @axb (old)", "a.b (old)"},
		{p.Username, "`@judge` is how one is called\n```\n@builder-2\n```", ""},
		{p.Username, "> @judge, look\n> at this\n\nDone.", ""},
		{p.Username, "> @judge, look\n\n@builder-2 did", "builder-2"},
		{p.Username, "@gone, are you here?", ""},
		{p.Username, "@" + p.Username + " is me", ""},
		{"judge", "@" + strings.ToUpper(p.Username) + " may I?", p.Username},
		{"judge", "@judge is me", ""},
		{"judge", "@judge and @builder-2", "builder-2"},
		{p.Username, fmt.Sprintf("[[reply-to: @%d]]\nYes", judges), "judge"},
		{"judge", fmt.Sprintf("[[reply-to: @%d]]\nYes", mine), p.Username},
		{"judge", fmt.Sprintf("[[reply-to: @%d]]\nYes, @builder-2 can start", mine), "builder-2|" + p.Username},
		{"judge", fmt.Sprintf("[[reply-to: @%d]]\nAnd one more thing", judges), ""},
		{p.Username, fmt.Sprintf("[[reply-to: @%d]]\nYes", gones), ""},
		{p.Username, "[[reply-to: @99999]]\nYes", ""},
		{p.Username, "[[reply-to: @99999999999999999999999]]\nYes", ""},
		{p.Username, fmt.Sprintf("See:\n[[reply-to: @%d]]", judges), ""},
	} {
		m := say(tc.author, tc.body)
		if got := forWhom(m); got != tc.want {
			t.Errorf("%s says %q, for %q, want %q", tc.author, tc.body, got, tc.want)
		}
		list, err := st.RoomMessages(ctx, p.ID, r.ID, m.ID-1, 1)
		if err != nil {
			t.Fatal(err)
		}
		if got := forWhom(list[0]); got != tc.want {
			t.Errorf("%q is read as for %q, want %q", tc.body, got, tc.want)
		}
	}
}
