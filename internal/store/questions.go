package store

import (
	"context"
	"fmt"
	"regexp"
	"slices"
	"strconv"
	"strings"
)

var (
	// One of the answers a message offers. The last two of a run of brackets close it, so an answer
	// may have brackets in it.
	offered = regexp.MustCompile(`(?i)\[\[\s*answer:(.*?)(\]{2,})`)
	fence   = regexp.MustCompile("^\\s*(?:```|~~~)")
)

// asks reports whether a message ends by offering answers, which is what makes it a question: two to
// five of them, on lines of nothing else, and not in a block of code. web/src/answers.ts draws the
// same ones as buttons.
func asks(body string) bool {
	lines := strings.Split(strings.TrimSpace(body), "\n")
	answers := map[string]bool{}
	end := len(lines)
	for ; end > 0 && strings.TrimSpace(offered.ReplaceAllString(lines[end-1], "")) == ""; end-- {
		for _, m := range offered.FindAllStringSubmatch(lines[end-1], -1) {
			if answer := strings.TrimSpace(m[1] + m[2][2:]); answer != "" {
				answers[answer] = true
			}
		}
	}
	fences := 0
	for _, line := range lines[:end] {
		if fence.MatchString(line) {
			fences++
		}
	}
	return len(answers) >= 2 && len(answers) <= 5 && fences%2 == 0
}

// answered is the message this one answers, or 0.
func answered(body string) int64 {
	if m := answering.FindStringSubmatch(body); m != nil {
		if id, err := strconv.ParseInt(m[1], 10, 64); err == nil {
			return id
		}
	}
	return 0
}

// questions lists, for each of the account's open rooms, what agents asked and it has neither
// answered nor put aside, oldest first.
//
// Any answer of the account's will do: said in other words, or asking something back, it is the
// agent's turn. One an agent asks again, as an answer to itself, takes the place of the first. One
// from an agent since dropped is waited on by nobody.
func (s *Store) questions(ctx context.Context, principalID string) (map[string][]int64, error) {
	rows, err := s.reader.QueryContext(ctx,
		`SELECT m.room_id, m.id, COALESCE(m.token_id, ''), m.body, m.dismissed_at IS NULL AND t.id IS NOT NULL
		   FROM rooms r
		   JOIN room_messages m ON m.room_id = r.id
		   LEFT JOIN tokens t ON t.id = m.token_id AND t.revoked_at IS NULL
		  WHERE r.principal_id = ? AND r.closed_at IS NULL AND r.deleted_at IS NULL
		    AND (m.body LIKE '%answer:%' OR m.body LIKE '%reply-to:%')
		  ORDER BY m.id DESC`, principalID)
	if err != nil {
		return nil, fmt.Errorf("room questions: %w", err)
	}
	defer rows.Close()
	type said struct {
		room string
		id   int64
		// by is the token of whoever asked it again, or empty when the account answered.
		by string
	}
	out := map[string][]int64{}
	done := map[said]bool{}
	// Newest first, so what answers a question is seen before it.
	for rows.Next() {
		var room, token, body string
		var id int64
		var waiting bool
		if err := rows.Scan(&room, &id, &token, &body, &waiting); err != nil {
			return nil, err
		}
		asked := token != "" && asks(body)
		if asked && waiting && !done[said{room, id, ""}] && !done[said{room, id, token}] {
			out[room] = append(out[room], id)
		}
		if to := answered(body); to != 0 && (asked || token == "") {
			done[said{room, to, token}] = true
		}
	}
	for _, list := range out {
		slices.Reverse(list)
	}
	return out, rows.Err()
}

// DismissQuestion puts a question aside: it is waited on no more, and nothing is said to whoever
// asked it. The message stays, and can still be answered.
func (s *Store) DismissQuestion(ctx context.Context, principalID, roomID string, id int64) error {
	if _, err := s.Room(ctx, principalID, roomID); err != nil {
		return err
	}
	res, err := s.writer.ExecContext(ctx,
		`UPDATE room_messages SET dismissed_at = COALESCE(dismissed_at, ?)
		  WHERE room_id = ? AND id = ? AND token_id IS NOT NULL`, unix(s.Now()), roomID, id)
	if err != nil {
		return fmt.Errorf("dismiss question: %w", err)
	}
	if n, err := res.RowsAffected(); err != nil {
		return err
	} else if n == 0 {
		return NotFound("No agent said that in this room.")
	}
	s.notify(principalID)
	return nil
}
