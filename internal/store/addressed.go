package store

import (
	"cmp"
	"context"
	"fmt"
	"regexp"
	"slices"
	"strings"
)

// answering is the line a message answers another with. web/src/replyTo.ts reads the same one.
var answering = regexp.MustCompile(`(?i)^\s*\[\[\s*reply-to:\s*@(\d+)\s*\]\][ \t]*(?:\n|$)`)

// address says who each message is for: those it names with an @, and whoever said what it answers.
// Neither, or only its own author, is everybody.
//
// Worked out as they are read, by who is in the room now. So one that is for nobody still there is for
// everybody, rather than for nobody.
func (s *Store) address(ctx context.Context, principalID, roomID string, list ...*RoomMessage) error {
	if len(list) == 0 {
		return nil
	}
	p, err := s.PrincipalByID(ctx, principalID)
	if err != nil {
		return err
	}
	agents, err := s.RoomAgents(ctx, principalID, roomID)
	if err != nil {
		return err
	}
	names := []string{p.Username}
	for _, a := range agents {
		names = append(names, a.Name)
	}
	said, err := naming(names)
	if err != nil {
		return fmt.Errorf("room names: %w", err)
	}

	answers := map[int64]int64{}
	for _, m := range list {
		if to := answered(m.Body); to != 0 {
			answers[m.ID] = to
		}
	}
	authors, err := s.roomAuthors(ctx, roomID, p.Username, answers)
	if err != nil {
		return err
	}
	for _, m := range list {
		called := named(said, m.Body)
		if author, ok := authors[answers[m.ID]]; ok {
			called = append(called, author)
		}
		m.For = nil
		for _, name := range names {
			is := func(other string) bool { return strings.EqualFold(name, other) }
			if !is(m.Author) && slices.ContainsFunc(called, is) {
				m.For = append(m.For, name)
			}
		}
	}
	return nil
}

// roomAuthors returns who said each of the messages answered, the account by the name it has now.
func (s *Store) roomAuthors(ctx context.Context, roomID, username string, answers map[int64]int64) (map[int64]string, error) {
	out := map[int64]string{}
	if len(answers) == 0 {
		return out, nil
	}
	args := []any{username, roomID}
	for _, id := range answers {
		args = append(args, id)
	}
	rows, err := s.reader.QueryContext(ctx,
		`SELECT id, CASE WHEN token_id IS NULL THEN ? ELSE author END FROM room_messages
		  WHERE room_id = ? AND id IN (?`+strings.Repeat(", ?", len(answers)-1)+`)`, args...)
	if err != nil {
		return nil, fmt.Errorf("room authors: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var id int64
		var author string
		if err := rows.Scan(&id, &author); err != nil {
			return nil, err
		}
		out[id] = author
	}
	return out, rows.Err()
}

// naming matches an @ and one of names, whatever its case, as a word of its own: not in an address,
// and not the start of a longer name. The longest is tried first, since one may begin another.
func naming(names []string) (*regexp.Regexp, error) {
	quoted := make([]string, len(names))
	for i, name := range slices.SortedFunc(slices.Values(names), func(a, b string) int { return cmp.Compare(len(b), len(a)) }) {
		quoted[i] = regexp.QuoteMeta(name)
	}
	return regexp.Compile(`(?i)(?:^|[^\pL\pN_@/])@(` + strings.Join(quoted, "|") + `)(?:$|[^\pL\pN_-]|-(?:$|[^\pL\pN_]))`)
}

// quoted is a line said before, by somebody else or to somebody else.
var quoted = regexp.MustCompile(`(?m)^ {0,3}>.*$`)

// named returns the names said in text, which code only writes about and a quote only repeats.
func named(said *regexp.Regexp, text string) []string {
	text = quoted.ReplaceAllString(inCode.ReplaceAllString(text, " "), "")
	var out []string
	for {
		m := said.FindStringSubmatchIndex(text)
		if m == nil {
			return out
		}
		out = append(out, text[m[2]:m[3]])
		// From the end of the name: what comes after it may begin the next.
		text = text[m[3]:]
	}
}
