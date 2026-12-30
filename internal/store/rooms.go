package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"math"
	"slices"
	"strings"
	"time"

	"taskio/internal/ids"
)

// How long a room's talk is kept.
const (
	// RoomMessageTTL is how long a message is kept from when it was sent. A room is a place to
	// work something out, and a week of it is what anybody goes back to read.
	RoomMessageTTL = 7 * 24 * time.Hour
	// RoomMessagesKept is how many a room keeps, however new they are: agents at work say more in a
	// day than anybody goes back through.
	RoomMessagesKept = 300
	// RoomClosedTTL is how long a closed room is kept from when it was closed, read-only, before
	// it goes with everything said in it.
	RoomClosedTTL = 7 * 24 * time.Hour
	// RoomGoneTTL is how long a deleted room is remembered, empty and unseen, so the agents that
	// were in it are told it is over rather than that their token is nobody's.
	RoomGoneTTL = 24 * time.Hour

	// StatusTTL is how long what an agent says it is doing stands. One that crashed would otherwise
	// go on saying it was working.
	StatusTTL = 30 * time.Minute
	// StatusMax is the longest a status may be, in characters: it goes on a pill.
	StatusMax = 60

	// AgentHere is how lately an agent has to have asked for something to be there: twice what one
	// following the room takes between two reads.
	AgentHere = time.Minute

	roomTitleMax = 200
	// roomNoteMax is the most a room's note holds, in characters. Every agent reads all of it.
	roomNoteMax = 4000
	// RoomMessageMax is the most a message holds, in bytes: a long one with a block of code in it
	// fits, and a pasted log does not.
	RoomMessageMax = 20000
	// messageKeyMax is the most a message's key holds: a random one is half that.
	messageKeyMax = 64
)

// Room is somewhere the account and the agents it invites talk, beside the tasks rather than
// under one of them.
type Room struct {
	ID          string
	PrincipalID string
	Title       string
	// Note is what the account asks of every agent in it, or empty.
	Note      string
	CreatedAt time.Time
	// ClosedAt is when it was closed: read-only from then, and deleted RoomClosedTTL after.
	ClosedAt *time.Time
	// LastAt is when the last message still kept was sent, if there is one.
	LastAt *time.Time
	// Unread is how many things agents have said since the account last read it. None in a closed
	// room, where nothing is waiting to be answered.
	Unread int
	// Questions are the messages agents asked something with that the account has not answered, oldest
	// first. Only in a list of rooms.
	Questions []int64
	// Access is what its agents reach of the tasks. None is no tasks, only the room.
	Access []RoomAccess
	// ClearedTo is the last message that went when it was last cleared, or 0.
	ClearedTo int64
}

// Closed reports whether nothing more can be said in it.
func (r *Room) Closed() bool { return r.ClosedAt != nil }

// RoomMessage is one thing said in a room.
type RoomMessage struct {
	ID     int64
	RoomID string
	// Author is who said it, as it was when it was said: the account's username, or the name an
	// agent was invited under.
	Author string
	// TokenID is the invitation's token an agent said it with, or empty for the account.
	TokenID   string
	Body      string
	CreatedAt time.Time
	// Key is what whoever said it calls it, or empty.
	Key string
	// For is who it is for, by name, and empty when that is everybody.
	For []string
}

// RoomPost is something to be said in a room.
type RoomPost struct {
	// Author is the account's username, or the name an agent was invited under.
	Author string
	// TokenID is the invitation's token an agent says it with, or empty for the account.
	TokenID string
	Body    string
	// Status is what the agent is doing from here on. Empty clears the one it had: it has said what
	// came of it, and a pill still showing it reads as busy.
	Status string
	// Key is what the sender calls it. Said again under the same one, it is said once: an answer that
	// got lost on its way back leaves whoever sent it not knowing which it was.
	Key string
}

// RoomInvite is what a room's invitation link hands over: a token for that room, and who it is
// for. The token has no end of its own: it works while the room is active.
type RoomInvite struct {
	Token         string
	TokenID       string
	LinkExpiresAt time.Time
	Principal     *Principal
	Room          *Room
	// Name is what the agent is called in the room, which is the token's label.
	Name string
	// Back is that the agent was in the room before, under a token this one took the place of.
	Back bool
}

func cleanRoomTitle(title string) (string, error) {
	title = strings.TrimSpace(title)
	if title == "" {
		return "", Invalid("A room needs a title.")
	}
	if len([]rune(title)) > roomTitleMax {
		return "", Invalid("That title is longer than %d characters.", roomTitleMax)
	}
	return title, nil
}

func cleanRoomNote(note string) (string, error) {
	note = strings.TrimSpace(note)
	if len([]rune(note)) > roomNoteMax {
		return "", Invalid("That note is longer than %d characters.", roomNoteMax)
	}
	return note, nil
}

// CreateRoom opens a room. Not a change a backup is sent for, like everything about rooms.
func (s *Store) CreateRoom(ctx context.Context, principalID, title, note string) (*Room, error) {
	title, err := cleanRoomTitle(title)
	if err != nil {
		return nil, err
	}
	if note, err = cleanRoomNote(note); err != nil {
		return nil, err
	}
	r := &Room{
		ID:          ids.New(ids.Room, s.Now().UnixMilli()),
		PrincipalID: principalID,
		Title:       title,
		Note:        note,
		CreatedAt:   s.Now().UTC().Truncate(time.Second),
	}
	if _, err := s.writer.ExecContext(ctx,
		`INSERT INTO rooms (id, principal_id, title, note, created_at) VALUES (?, ?, ?, ?, ?)`,
		r.ID, principalID, title, note, unix(r.CreatedAt)); err != nil {
		return nil, fmt.Errorf("create room: %w", err)
	}
	s.notify(principalID)
	return r, nil
}

const roomColumns = `r.id, r.principal_id, r.title, r.note, r.created_at, r.closed_at, r.cleared_to,
	(SELECT MAX(m.created_at) FROM room_messages m WHERE m.room_id = r.id),
	CASE WHEN r.closed_at IS NULL THEN
		(SELECT COUNT(*) FROM room_messages m
		  WHERE m.room_id = r.id AND m.id > r.read_to AND m.token_id IS NOT NULL)
	ELSE 0 END`

func scanRoom(row interface{ Scan(...any) error }) (*Room, error) {
	r := &Room{}
	var created int64
	var closed, last sql.NullInt64
	if err := row.Scan(&r.ID, &r.PrincipalID, &r.Title, &r.Note, &created, &closed, &r.ClearedTo, &last, &r.Unread); err != nil {
		return nil, err
	}
	r.CreatedAt = time.Unix(created, 0).UTC()
	r.ClosedAt = nullTime(closed)
	r.LastAt = nullTime(last)
	return r, nil
}

// Rooms lists the account's rooms: open ones first, then closed, newest first within each.
func (s *Store) Rooms(ctx context.Context, principalID string) ([]*Room, error) {
	rows, err := s.reader.QueryContext(ctx,
		`SELECT `+roomColumns+` FROM rooms r WHERE r.principal_id = ? AND r.deleted_at IS NULL
		  ORDER BY r.closed_at IS NOT NULL, r.created_at DESC, r.id DESC`, principalID)
	if err != nil {
		return nil, fmt.Errorf("rooms: %w", err)
	}
	defer rows.Close()
	out := []*Room{}
	for rows.Next() {
		r, err := scanRoom(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	access, err := s.roomAccess(ctx, principalID, "")
	if err != nil {
		return nil, err
	}
	asked, err := s.questions(ctx, principalID)
	if err != nil {
		return nil, err
	}
	for _, r := range out {
		r.Access, r.Questions = access[r.ID], asked[r.ID]
	}
	return out, nil
}

// Room is one of the account's rooms.
func (s *Store) Room(ctx context.Context, principalID, id string) (*Room, error) {
	r, err := scanRoom(s.reader.QueryRowContext(ctx,
		`SELECT `+roomColumns+` FROM rooms r
		  WHERE r.principal_id = ? AND r.id = ? AND r.deleted_at IS NULL`, principalID, id))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, NotFound("There is no such room.")
	}
	if err != nil {
		return nil, fmt.Errorf("room: %w", err)
	}
	access, err := s.roomAccess(ctx, principalID, id)
	if err != nil {
		return nil, err
	}
	r.Access = access[id]
	return r, nil
}

// RoomChange is what an edit asks for. A nil field is left as it is.
type RoomChange struct {
	Title *string
	// Note replaces what is asked of its agents. Empty takes it away.
	Note *string
	// Closed closes the room, or opens it again.
	Closed *bool
	// Access replaces what its agents reach of the tasks. Empty is none of them.
	Access *[]RoomAccessPick
}

// UpdateRoom renames a room, gives its agents tasks to reach, or closes it or opens it again. What
// they reach is asked on each of their requests, so a change is theirs from the next one. Closing keeps what was said, for
// RoomClosedTTL, and shuts out the agents invited to it; opening again stops that clock and lets
// them back in.
func (s *Store) UpdateRoom(ctx context.Context, principalID, id string, change RoomChange) (*Room, error) {
	r, err := s.Room(ctx, principalID, id)
	if err != nil {
		return nil, err
	}
	if change.Title != nil {
		if r.Title, err = cleanRoomTitle(*change.Title); err != nil {
			return nil, err
		}
	}
	if change.Note != nil {
		if r.Note, err = cleanRoomNote(*change.Note); err != nil {
			return nil, err
		}
	}
	if change.Closed != nil {
		switch {
		case *change.Closed && r.ClosedAt == nil:
			at := s.Now().UTC().Truncate(time.Second)
			r.ClosedAt = &at
		case !*change.Closed:
			r.ClosedAt = nil
		}
	}
	var closed any
	if r.ClosedAt != nil {
		closed = unix(*r.ClosedAt)
	}
	var access []RoomAccessPick
	if change.Access != nil {
		if access, err = s.cleanAccess(ctx, principalID, *change.Access); err != nil {
			return nil, err
		}
	}
	tx, err := s.writer.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx,
		`UPDATE rooms SET title = ?, note = ?, closed_at = ? WHERE principal_id = ? AND id = ?`,
		r.Title, r.Note, closed, principalID, id); err != nil {
		return nil, fmt.Errorf("update room: %w", err)
	}
	if change.Access != nil {
		if err := writeAccess(ctx, tx, id, access); err != nil {
			return nil, err
		}
	}
	if err := tx.Commit(); err != nil {
		return nil, fmt.Errorf("update room: %w", err)
	}
	s.notify(principalID)
	return s.Room(ctx, principalID, id)
}

// ReadRoom says the account has read a room as far as a message. Kept here rather than in the
// browser, so a phone and a computer agree. It only moves forward, and no further than what has been
// said: a tab behind another one takes nothing back, and what is said next is new.
func (s *Store) ReadRoom(ctx context.Context, principalID, id string, to int64) error {
	if _, err := s.Room(ctx, principalID, id); err != nil {
		return err
	}
	res, err := s.writer.ExecContext(ctx,
		`UPDATE rooms SET read_to = seen.id
		   FROM (SELECT MAX(id) AS id FROM room_messages WHERE room_id = ? AND id <= ?) AS seen
		  WHERE rooms.principal_id = ? AND rooms.id = ? AND seen.id > rooms.read_to`,
		id, to, principalID, id)
	if err != nil {
		return fmt.Errorf("read room: %w", err)
	}
	// The other tabs, which have the same count.
	if n, err := res.RowsAffected(); err == nil && n > 0 {
		s.notify(principalID)
	}
	return nil
}

// ClearRoom deletes what was said in a room, as far as a message: what came after it was not there to be
// seen when this was asked for. The room and its agents stay as they are. Numbers go on from where they
// were, so an agent asking for what is new misses nothing.
func (s *Store) ClearRoom(ctx context.Context, principalID, id string, to int64) error {
	if _, err := s.Room(ctx, principalID, id); err != nil {
		return err
	}
	tx, err := s.writer.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	// No further than what has been said, or a page would take what is said next for gone.
	res, err := tx.ExecContext(ctx,
		`UPDATE rooms SET cleared_to = seen.id
		   FROM (SELECT MAX(id) AS id FROM room_messages WHERE room_id = ? AND id <= ?) AS seen
		  WHERE rooms.principal_id = ? AND rooms.id = ? AND seen.id IS NOT NULL`,
		id, to, principalID, id)
	if err != nil {
		return fmt.Errorf("clear room: %w", err)
	}
	if n, err := res.RowsAffected(); err != nil || n == 0 {
		return err
	}
	if _, err := tx.ExecContext(ctx,
		`DELETE FROM room_messages WHERE room_id = ? AND id <= ?`, id, to); err != nil {
		return fmt.Errorf("clear room: %w", err)
	}
	if err := tx.Commit(); err != nil {
		return fmt.Errorf("clear room: %w", err)
	}
	s.notify(principalID)
	return nil
}

// DeleteRoom deletes a room at once: its title, what was said in it, and its unopened invitations.
// What is left for RoomGoneTTL is its id, which the tokens of the agents it had are told is over.
func (s *Store) DeleteRoom(ctx context.Context, principalID, id string) error {
	tx, err := s.writer.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	now := unix(s.Now())
	res, err := tx.ExecContext(ctx,
		`UPDATE rooms SET deleted_at = ?, closed_at = COALESCE(closed_at, ?), title = ''
		  WHERE principal_id = ? AND id = ? AND deleted_at IS NULL`, now, now, principalID, id)
	if err != nil {
		return fmt.Errorf("delete room: %w", err)
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return NotFound("There is no such room.")
	}
	for _, q := range []string{
		`DELETE FROM room_messages WHERE room_id = ?`,
		`DELETE FROM room_invites WHERE room_id = ?`,
	} {
		if _, err := tx.ExecContext(ctx, q, id); err != nil {
			return fmt.Errorf("delete room: %w", err)
		}
	}
	if err := tx.Commit(); err != nil {
		return fmt.Errorf("delete room: %w", err)
	}
	s.notify(principalID)
	return nil
}

// RoomActive reports whether a room is open: not closed, and not deleted.
func (s *Store) RoomActive(ctx context.Context, id string) (bool, error) {
	var active bool
	err := s.reader.QueryRowContext(ctx,
		`SELECT EXISTS (SELECT 1 FROM rooms
		                 WHERE id = ? AND closed_at IS NULL AND deleted_at IS NULL)`, id).Scan(&active)
	if err != nil {
		return false, fmt.Errorf("room: %w", err)
	}
	return active, nil
}

// PostRoomMessage says something in a room. A closed room takes nothing more. One said already,
// under the same key, is given back as it was, in a room closed since as well.
//
// Pictures come as a description's do, by address or inline as bytes. What a message shows is what
// everybody in the room may open, so naming a picture does not show it: the account shows whatever
// of its own it names, and an agent only what it sent as bytes or what the room was shown already.
// Otherwise an agent that came by the address of a picture on a task would open it to itself by
// writing it down.
func (s *Store) PostRoomMessage(ctx context.Context, principalID, roomID string, post RoomPost) (*RoomMessage, error) {
	doing, err := statusText(post.Status)
	if err != nil {
		return nil, err
	}
	body := strings.TrimSpace(post.Body)
	if body == "" {
		return nil, Invalid("A message needs something in it.")
	}
	if len(post.Key) > messageKeyMax {
		return nil, Invalid("A message's key is at most %d characters.", messageKeyMax)
	}
	r, err := s.Room(ctx, principalID, roomID)
	if err != nil {
		return nil, err
	}
	if said, err := s.saidAs(ctx, principalID, roomID, post.TokenID, post.Key); said != nil || err != nil {
		return said, err
	}
	if r.Closed() {
		return nil, Gone("That room is closed.")
	}
	// Before the transaction, like a comment's: storing a picture takes the one writer.
	body, sent, err := s.inlinePictures(ctx, principalID, body)
	if err != nil {
		return nil, err
	}
	// Measured with the pictures taken out of it, so the limit is on what is said.
	if len(body) > RoomMessageMax {
		return nil, Invalid("That message is longer than %d bytes.", RoomMessageMax)
	}
	m := &RoomMessage{
		RoomID:    roomID,
		Author:    post.Author,
		TokenID:   post.TokenID,
		Body:      body,
		CreatedAt: s.Now().UTC().Truncate(time.Second),
		Key:       post.Key,
	}
	// Before it is said, so nothing that fails after can have it said twice.
	if err := s.address(ctx, principalID, roomID, m); err != nil {
		return nil, err
	}
	var tok, key any
	if m.TokenID != "" {
		tok = m.TokenID
	}
	if m.Key != "" {
		key = m.Key
	}
	tx, err := s.writer.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	res, err := tx.ExecContext(ctx,
		`INSERT INTO room_messages (room_id, author, token_id, body, created_at, key)
		 VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
		roomID, m.Author, tok, body, unix(m.CreatedAt), key)
	if err != nil {
		return nil, fmt.Errorf("post message: %w", err)
	}
	if n, _ := res.RowsAffected(); n == 0 {
		// Said by the same request sent again, since this one looked.
		tx.Rollback()
		return s.saidAs(ctx, principalID, roomID, post.TokenID, post.Key)
	}
	if m.ID, err = res.LastInsertId(); err != nil {
		return nil, err
	}
	// The oldest go as new ones come, so there are never more than are kept.
	if _, err := tx.ExecContext(ctx,
		`DELETE FROM room_messages
		  WHERE room_id = ? AND id <= (SELECT id FROM room_messages WHERE room_id = ?
		                                ORDER BY id DESC LIMIT 1 OFFSET ?)`,
		roomID, roomID, RoomMessagesKept); err != nil {
		return nil, fmt.Errorf("post message: %w", err)
	}
	for _, id := range AssetIDs(body) {
		own := m.TokenID == "" || slices.Contains(sent, id)
		if _, err := tx.ExecContext(ctx,
			`INSERT INTO room_message_assets (message_id, asset_id)
			 SELECT ?, a.id FROM assets a
			  WHERE a.id = ? AND a.principal_id = ?
			    AND (? OR EXISTS (SELECT 1 FROM room_message_assets s
			                        JOIN room_messages m ON m.id = s.message_id
			                       WHERE s.asset_id = a.id AND m.room_id = ?))`,
			m.ID, id, principalID, own, roomID); err != nil {
			return nil, fmt.Errorf("post message: %w", err)
		}
	}
	if m.TokenID != "" {
		if err := setStatus(ctx, tx, principalID, m.TokenID, doing, s.Now()); err != nil {
			return nil, err
		}
	}
	if err := tx.Commit(); err != nil {
		return nil, fmt.Errorf("post message: %w", err)
	}
	// Whoever is reading the room is told, and so is an agent waiting on it; a backup is not.
	s.notify(principalID)
	return m, nil
}

// saidAs is what a sender said in a room under a key, or nil when there is none, or no key.
func (s *Store) saidAs(ctx context.Context, principalID, roomID, tokenID, key string) (*RoomMessage, error) {
	if key == "" {
		return nil, nil
	}
	m, err := scanRoomMessage(s.reader.QueryRowContext(ctx,
		`SELECT `+roomMessageColumns+` FROM room_messages
		  WHERE room_id = ? AND COALESCE(token_id, '') = ? AND key = ?`, roomID, tokenID, key))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("room message: %w", err)
	}
	return m, s.address(ctx, principalID, roomID, m)
}

const roomMessageColumns = `id, room_id, author, COALESCE(token_id, ''), body, created_at, COALESCE(key, '')`

func scanRoomMessage(row interface{ Scan(...any) error }) (*RoomMessage, error) {
	m := &RoomMessage{}
	var created int64
	if err := row.Scan(&m.ID, &m.RoomID, &m.Author, &m.TokenID, &m.Body, &created, &m.Key); err != nil {
		return nil, err
	}
	m.CreatedAt = time.Unix(created, 0).UTC()
	return m, nil
}

// RoomAgent is one agent let into a room, as the others in it see it.
type RoomAgent struct {
	// TokenID is what it is let in by, which tells a reader itself from the rest.
	TokenID string
	Name    string
	// Status is what it says it is doing, and StatusAt when it said so. Empty when it has said
	// nothing, or nothing lately: see StatusTTL.
	Status   string
	StatusAt *time.Time
	// SeenAt is when it last asked for anything, which one following the room does twice a minute. Nil
	// for one that has not come yet.
	SeenAt *time.Time
	Muted  bool
}

// Away reports whether an agent was not following the room at a time, nor saying that it is at work:
// one busy with something long asks for nothing until it is done.
func (a RoomAgent) Away(now time.Time) bool {
	return a.Status == "" && (a.SeenAt == nil || now.Sub(*a.SeenAt) >= AgentHere)
}

// RoomAgents is who is in a room and not let go, in the order they were let in.
func (s *Store) RoomAgents(ctx context.Context, principalID, roomID string) ([]RoomAgent, error) {
	rows, err := s.reader.QueryContext(ctx,
		`SELECT id, label, status, status_at, last_used_at, muted_at IS NOT NULL FROM tokens
		  WHERE principal_id = ? AND room_id = ? AND revoked_at IS NULL
		  ORDER BY created_at, id`, principalID, roomID)
	if err != nil {
		return nil, fmt.Errorf("room agents: %w", err)
	}
	defer rows.Close()
	out := []RoomAgent{}
	for rows.Next() {
		var a RoomAgent
		var said, seen sql.NullInt64
		if err := rows.Scan(&a.TokenID, &a.Name, &a.Status, &said, &seen, &a.Muted); err != nil {
			return nil, err
		}
		a.Status, a.StatusAt = s.standing(a.Status, said)
		a.SeenAt = nullTime(seen)
		out = append(out, a)
	}
	return out, rows.Err()
}

// standing is a status and when it was said, or neither once it has lapsed.
func (s *Store) standing(status string, said sql.NullInt64) (string, *time.Time) {
	at := nullTime(said)
	if at == nil || s.Now().Sub(*at) >= StatusTTL {
		return "", nil
	}
	return status, at
}

// SetStatus says what an agent in a room is doing, or that it is doing nothing in particular when
// text is empty. The room's readers are told; nothing is kept of what it said before.
func (s *Store) SetStatus(ctx context.Context, principalID, tokenID, text string) error {
	text, err := statusText(text)
	if err != nil {
		return err
	}
	if err := setStatus(ctx, s.writer, principalID, tokenID, text, s.Now()); err != nil {
		return err
	}
	s.notify(principalID)
	return nil
}

// statusText is a status as it is kept: one line, short enough for a pill.
func statusText(text string) (string, error) {
	text = strings.Join(strings.Fields(text), " ")
	if len([]rune(text)) > StatusMax {
		return "", Invalid("A status is at most %d characters: a few words on what you are doing.", StatusMax)
	}
	return text, nil
}

func setStatus(ctx context.Context, db interface {
	ExecContext(context.Context, string, ...any) (sql.Result, error)
}, principalID, tokenID, text string, now time.Time) error {
	var at any
	if text != "" {
		at = unix(now)
	}
	if _, err := db.ExecContext(ctx,
		`UPDATE tokens SET status = ?, status_at = ? WHERE principal_id = ? AND id = ? AND room_id IS NOT NULL`,
		text, at, principalID, tokenID); err != nil {
		return fmt.Errorf("set status: %w", err)
	}
	return nil
}

// RoomShows reports whether a message still kept in a room shows a picture, which is what lets the
// room's agents open it.
func (s *Store) RoomShows(ctx context.Context, roomID, assetID string) (bool, error) {
	var shown bool
	err := s.reader.QueryRowContext(ctx,
		`SELECT EXISTS (SELECT 1 FROM room_message_assets a
		                  JOIN room_messages m ON m.id = a.message_id
		                 WHERE a.asset_id = ? AND m.room_id = ?)`, assetID, roomID).Scan(&shown)
	if err != nil {
		return false, fmt.Errorf("room shows: %w", err)
	}
	return shown, nil
}

// RoomMessages is what was said in a room after the message numbered after, oldest first, at
// most limit of them.
func (s *Store) RoomMessages(ctx context.Context, principalID, roomID string, after int64, limit int) ([]*RoomMessage, error) {
	return s.roomMessages(ctx, principalID, roomID, `id > ? ORDER BY id LIMIT ?`, after, limit)
}

// RoomMessagesMissed returns what others said after a message and before m, oldest first: what
// whoever said m had not read when it did.
func (s *Store) RoomMessagesMissed(ctx context.Context, principalID, roomID string, after int64, m *RoomMessage) ([]*RoomMessage, error) {
	return s.roomMessages(ctx, principalID, roomID,
		`id > ? AND id < ? AND COALESCE(token_id, '') <> ? ORDER BY id`, after, m.ID, m.TokenID)
}

// RoomMessagesBefore is the last of what was said in a room before the message numbered before,
// oldest first, at most limit of them. Before 0 it is the last of everything.
func (s *Store) RoomMessagesBefore(ctx context.Context, principalID, roomID string, before int64, limit int) ([]*RoomMessage, error) {
	if before <= 0 {
		before = math.MaxInt64
	}
	list, err := s.roomMessages(ctx, principalID, roomID, `id < ? ORDER BY id DESC LIMIT ?`, before, limit)
	slices.Reverse(list)
	return list, err
}

func (s *Store) roomMessages(ctx context.Context, principalID, roomID, which string, args ...any) ([]*RoomMessage, error) {
	if _, err := s.Room(ctx, principalID, roomID); err != nil {
		return nil, err
	}
	rows, err := s.reader.QueryContext(ctx,
		`SELECT `+roomMessageColumns+` FROM room_messages WHERE room_id = ? AND `+which,
		append([]any{roomID}, args...)...)
	if err != nil {
		return nil, fmt.Errorf("room messages: %w", err)
	}
	defer rows.Close()
	out := []*RoomMessage{}
	for rows.Next() {
		m, err := scanRoomMessage(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, m)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return out, s.address(ctx, principalID, roomID, out...)
}

// SweepRooms drops messages a week old, rooms a week closed, and what is left of ones deleted a day
// ago. Not a change: none of it was
// content a backup is sent for.
func (s *Store) SweepRooms(ctx context.Context) (int64, error) {
	now := s.Now()
	msgs, err := s.writer.ExecContext(ctx,
		`DELETE FROM room_messages WHERE created_at <= ?`, unix(now.Add(-RoomMessageTTL)))
	if err != nil {
		return 0, err
	}
	rooms, err := s.writer.ExecContext(ctx,
		`DELETE FROM rooms WHERE closed_at <= ? OR deleted_at <= ?`,
		unix(now.Add(-RoomClosedTTL)), unix(now.Add(-RoomGoneTTL)))
	if err != nil {
		return 0, err
	}
	a, _ := msgs.RowsAffected()
	b, _ := rooms.RowsAffected()
	if a+b > 0 {
		s.notify("")
	}
	return a + b, nil
}

// CreateRoomInvite makes a token for one room, and a link that shows it for AccessLinkTTL, as an
// agent access link does: the code stored only as a hash, the token sealed with a key the code
// gives.
//
// The token has no expiry. A room is made for one piece of work and closed or deleted when that is
// done, so the room is what ends it: half an hour cut a conversation off in the middle.
//
// name is what the agent is called in the room, and the token's label. One of that name there already
// is refused, or with again gets the new token in place of its own: see renewRoomToken.
func (s *Store) CreateRoomInvite(ctx context.Context, principalID, roomID, name string, again bool) (string, *RoomInvite, error) {
	r, err := s.Room(ctx, principalID, roomID)
	if err != nil {
		return "", nil, err
	}
	if r.Closed() {
		return "", nil, Gone("That room is closed.")
	}
	name = strings.TrimSpace(name)
	if name == "" {
		return "", nil, Invalid("An agent needs a name to be called by in the room.")
	}
	p, err := s.PrincipalByID(ctx, principalID)
	if err != nil {
		return "", nil, err
	}
	// One of a name: it is what signs a message and what is dropped, and an agent called what the
	// account is would read as the account.
	if strings.EqualFold(name, p.Username) {
		return "", nil, Conflict("That is your own name in the room.")
	}
	var there string
	if err := s.reader.QueryRowContext(ctx,
		`SELECT id FROM tokens WHERE room_id = ? AND revoked_at IS NULL AND label = ? COLLATE NOCASE`,
		roomID, name).Scan(&there); err != nil && !errors.Is(err, sql.ErrNoRows) {
		return "", nil, fmt.Errorf("create room invite: %w", err)
	}
	if there != "" && !again {
		return "", nil, Conflict("%s is in the room already. Invite it again, or use another name.", name)
	}
	now := s.Now()
	var tok *Token
	var value string
	if there != "" {
		tok, value, err = s.renewRoomToken(ctx, principalID, there)
	} else {
		tok, value, err = s.mintToken(ctx, principalID, name, nil, nil, 0, true, roomID)
	}
	if err != nil {
		return "", nil, err
	}
	code, err := secret()
	if err != nil {
		return "", nil, err
	}
	sealed, err := seal(code, value)
	if err != nil {
		return "", nil, err
	}
	link := now.Add(AccessLinkTTL)
	if _, err := s.writer.ExecContext(ctx,
		`INSERT INTO room_invites (id, principal_id, token_id, room_id, sealed, created_at, expires_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?)`,
		accessID(code), principalID, tok.ID, roomID, sealed, unix(now), unix(link)); err != nil {
		return "", nil, fmt.Errorf("create room invite: %w", err)
	}
	s.notify(principalID)
	return code, &RoomInvite{
		Token:         value,
		TokenID:       tok.ID,
		LinkExpiresAt: link,
		Principal:     p,
		Room:          r,
		Name:          tok.Label,
		Back:          tok.RotatedAt != nil,
	}, nil
}

// renewRoomToken gives an agent in a room a new token in place of the one it has, and keeps the rest:
// its name and place in the list, what it said and asked, when it was last heard from, and whether it is
// muted. What it was doing goes, since whoever was doing it is let go.
//
// The old one is revoked rather than given a new secret, as RotateToken does: what still uses it has to
// be known as one of ours, and not refused as a guess that a ban counts.
func (s *Store) renewRoomToken(ctx context.Context, principalID, id string) (*Token, string, error) {
	raw, err := secret()
	if err != nil {
		return nil, "", err
	}
	value := TokenPrefix + raw
	renewed, now := tokenID(value), unix(s.Now())
	tx, err := s.writer.BeginTx(ctx, nil)
	if err != nil {
		return nil, "", err
	}
	defer tx.Rollback()
	res, err := tx.ExecContext(ctx,
		// One that never came is as new, with nothing to be back to.
		`INSERT INTO tokens (id, principal_id, label, secret_hash, hint, created_at, temporary, room_id,
		                     muted_at, last_used_at, last_ip, last_agent, rotated_at)
		 SELECT ?, principal_id, label, ?, ?, created_at, temporary, room_id,
		        muted_at, last_used_at, last_ip, last_agent, CASE WHEN last_used_at IS NOT NULL THEN ? END
		   FROM tokens WHERE principal_id = ? AND id = ? AND room_id IS NOT NULL AND revoked_at IS NULL`,
		renewed, tokenKey(value), raw[:hintLen], now, principalID, id)
	if err != nil {
		return nil, "", fmt.Errorf("renew room token: %w", err)
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return nil, "", NotFound("That agent is not in the room any more.")
	}
	for _, step := range []struct {
		query string
		args  []any
	}{
		{`UPDATE tokens SET revoked_at = ? WHERE id = ?`, []any{now, id}},
		{`UPDATE room_messages SET token_id = ? WHERE token_id = ?`, []any{renewed, id}},
		{`UPDATE comments SET token_id = ? WHERE token_id = ?`, []any{renewed, id}},
	} {
		if _, err := tx.ExecContext(ctx, step.query, step.args...); err != nil {
			return nil, "", fmt.Errorf("renew room token: %w", err)
		}
	}
	if err := tx.Commit(); err != nil {
		return nil, "", fmt.Errorf("renew room token: %w", err)
	}
	tok, err := s.token(ctx, principalID, renewed)
	return tok, value, err
}

// OpenRoomInvite reads what an invitation hands over, while it still does: not after
// AccessLinkTTL, not once its token has been revoked, and not while the room is closed or once it
// is gone.
func (s *Store) OpenRoomInvite(ctx context.Context, code string) (*RoomInvite, error) {
	gone := NotFound("That link has expired, or was never one of ours.")
	var principalID, tokenID, roomID string
	var sealed []byte
	var expires int64
	err := s.reader.QueryRowContext(ctx,
		`SELECT principal_id, token_id, room_id, sealed, expires_at
		   FROM room_invites WHERE id = ? AND expires_at > ?`,
		accessID(code), unix(s.Now())).
		Scan(&principalID, &tokenID, &roomID, &sealed, &expires)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, gone
	}
	if err != nil {
		return nil, fmt.Errorf("room invite: %w", err)
	}
	value, err := unseal(code, sealed)
	if err != nil {
		return nil, gone
	}
	tok, err := s.token(ctx, principalID, tokenID)
	if errors.Is(err, ErrNotFound) {
		return nil, gone
	}
	if err != nil {
		return nil, err
	}
	if !tok.Live(s.Now()) {
		return nil, gone
	}
	p, err := s.PrincipalByID(ctx, principalID)
	if err != nil {
		return nil, err
	}
	if p.DisabledAt != nil {
		return nil, gone
	}
	r, err := s.Room(ctx, principalID, roomID)
	if errors.Is(err, ErrNotFound) {
		return nil, gone
	}
	if err != nil {
		return nil, err
	}
	if r.Closed() {
		return nil, gone
	}
	return &RoomInvite{
		Token:         value,
		TokenID:       tokenID,
		LinkExpiresAt: time.Unix(expires, 0).UTC(),
		Principal:     p,
		Room:          r,
		Name:          tok.Label,
		Back:          tok.RotatedAt != nil,
	}, nil
}
