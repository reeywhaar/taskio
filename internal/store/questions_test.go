package store

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"
)

func offer(answers ...string) string {
	var b strings.Builder
	for _, a := range answers {
		b.WriteString("\n[[answer: " + a + "]]")
	}
	return b.String()
}

// The same ones the page draws as buttons: web/src/answers.test.ts has these cases too.
func TestAMessageThatOffersAnswersIsAQuestion(t *testing.T) {
	two := offer("Yes", "No")
	for body, want := range map[string]bool{
		"Keep the old one?\n\n[[answer: Yes]]\n[[ Answer:  No, drop it ]] \n": true,
		"Q?\n[[answer: a | b]]\n\n[[answer: c: d]]":                           true,
		"Q?\n[[answer: Yes]] [[answer: No]]":                                  true,
		"Q?" + offer("rows[0]", "[none]"):                                     true,
		"Q?" + offer("1", "2", "3", "4", "5"):                                 true,
		"```\ncode\n```" + two:                                                true,
		"Q?" + offer("1", "2", "3", "4", "5", "6"):                            false,
		"Q?" + offer("Yes"):                                                   false,
		"Q?" + offer("Yes", "Yes"):                                            false,
		"Q?" + offer("Yes", " "):                                              false,
		"Q?\nanswer: Yes\nanswer: No":                                         false,
		"Q?\n`[[answer: Yes]]`\n`[[answer: No]]`":                             false,
		two + "\nis how it is written":                                        false,
		"```\nQ?" + two + "\n```":                                             false,
		"```\nQ?" + two:                                                       false,
		"Shall I?":                                                            false,
	} {
		if got := asks(body); got != want {
			t.Errorf("%q asks = %v", body, got)
		}
	}
	slow := strings.Repeat("[[answer: x", 900)
	began := time.Now()
	asks(slow + strings.Repeat(" ", RoomMessageMax-len(slow)) + ".")
	if took := time.Since(began); took > time.Second {
		t.Errorf("a message written to be slow took %s", took)
	}
}

// A question waits until the account answers it or puts it aside, or whoever asked asks it again or
// is dropped.
func TestAQuestionWaitsUntilItIsSeenTo(t *testing.T) {
	st, p, _, _ := accessFixture(t)
	ctx := context.Background()
	r, _ := st.CreateRoom(ctx, p.ID, "Planning", "")
	other, _ := st.CreateRoom(ctx, p.ID, "Elsewhere", "")
	tokens := map[string]string{}
	for _, name := range []string{"builder", "judge"} {
		_, inv, err := st.CreateRoomInvite(ctx, p.ID, r.ID, name, false)
		if err != nil {
			t.Fatal(err)
		}
		tokens[name] = inv.TokenID
	}
	say := func(author, body string) int64 {
		t.Helper()
		m, err := st.PostRoomMessage(ctx, p.ID, r.ID, RoomPost{Author: author, TokenID: tokens[author], Body: body})
		if err != nil {
			t.Fatal(err)
		}
		return m.ID
	}
	to := func(id int64, body string) string { return fmt.Sprintf("[[reply-to: @%d]]\n%s", id, body) }
	waiting := func(what string, want ...int64) {
		t.Helper()
		rooms, err := st.Rooms(ctx, p.ID)
		if err != nil {
			t.Fatal(err)
		}
		for _, room := range rooms {
			if room.ID == r.ID && !slices.Equal(room.Questions, want) {
				t.Errorf("%s: %v wait, want %v", what, room.Questions, want)
			}
			if room.ID == other.ID && room.Questions != nil {
				t.Errorf("%s: %v wait in the other room", what, room.Questions)
			}
		}
	}
	two := offer("Yes", "No")

	say("builder", "Tests pass.")
	say(p.Username, "Not mine to answer"+two)
	waiting("nothing asked")
	a := say("builder", "Merge it?"+two)
	b := say("judge", "Close it?"+two)
	c := say("builder", "Deploy it?"+two)
	waiting("three asked", a, b, c)

	say(p.Username, "Yes to all of that")
	say("judge", to(a, "I would"))
	say("builder", to(a, "Still waiting for this one."))
	waiting("others say something, and a reminder", a, b, c)

	say(p.Username, to(a, "Why?"))
	waiting("answered in other words", b, c)
	again := say("builder", to(c, "Deploy it tonight?"+two))
	waiting("asked again", b, again)
	mine := say("judge", to(again, "And do we tell anybody?"+two))
	waiting("another agent asks something about it", b, again, mine)

	if err := st.DismissQuestion(ctx, p.ID, r.ID, again); err != nil {
		t.Fatal(err)
	}
	if err := st.DismissQuestion(ctx, p.ID, r.ID, again); err != nil {
		t.Errorf("put aside twice = %v", err)
	}
	waiting("put aside, and not what it was asked instead of", b, mine)
	if err := st.DismissQuestion(ctx, p.ID, other.ID, b); !errors.Is(err, ErrNotFound) {
		t.Errorf("put aside by way of another room = %v", err)
	}

	closed, open := true, false
	st.UpdateRoom(ctx, p.ID, r.ID, RoomChange{Closed: &closed})
	waiting("closed")
	st.UpdateRoom(ctx, p.ID, r.ID, RoomChange{Closed: &open})
	waiting("open again", b, mine)
	if err := st.RevokeToken(ctx, p.ID, tokens["judge"]); err != nil {
		t.Fatal(err)
	}
	waiting("whoever asked is dropped")
}
