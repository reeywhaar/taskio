package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"time"

	"taskio/internal/ids"
)

// How long a room's talk is kept.
const (
	// RoomMessageTTL is how long a message is kept from when it was sent. A room is a place to
	// work something out, and a week of it is what anybody goes back to read.
	RoomMessageTTL = 7 * 24 * time.Hour
	// RoomClosedTTL is how long a closed room is kept from when it was closed, read-only, before
	// it goes with everything said in it.
	RoomClosedTTL = 7 * 24 * time.Hour

	roomTitleMax = 200
	// RoomMessageMax is the most a message holds, in bytes: a long one with a block of code in it
	// fits, and a pasted log does not.
	RoomMessageMax = 20000
)

// Room is somewhere the account and the agents it invites talk, beside the tasks rather than
// under one of them.
type Room struct {
	ID          string
	PrincipalID string
	Title       string
	CreatedAt   time.Time
	// ClosedAt is when it was closed: read-only from then, and deleted RoomClosedTTL after.
	ClosedAt *time.Time
	// LastAt is when the last message still kept was sent, if there is one.
	LastAt *time.Time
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

// CreateRoom opens a room. Not a change a backup is sent for, like everything about rooms.
func (s *Store) CreateRoom(ctx context.Context, principalID, title string) (*Room, error) {
	title, err := cleanRoomTitle(title)
	if err != nil {
		return nil, err
	}
	r := &Room{
		ID:          ids.New(ids.Room, s.Now().UnixMilli()),
		PrincipalID: principalID,
		Title:       title,
		CreatedAt:   s.Now().UTC().Truncate(time.Second),
	}
	if _, err := s.writer.ExecContext(ctx,
		`INSERT INTO rooms (id, principal_id, title, created_at) VALUES (?, ?, ?, ?)`,
		r.ID, principalID, title, unix(r.CreatedAt)); err != nil {
		return nil, fmt.Errorf("create room: %w", err)
	}
	s.notify(principalID)
	return r, nil
}

const roomColumns = `r.id, r.principal_id, r.title, r.created_at, r.closed_at,
	(SELECT MAX(m.created_at) FROM room_messages m WHERE m.room_id = r.id)`

func scanRoom(row interface{ Scan(...any) error }) (*Room, error) {
	r := &Room{}
	var created int64
	var closed, last sql.NullInt64
	if err := row.Scan(&r.ID, &r.PrincipalID, &r.Title, &created, &closed, &last); err != nil {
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
		`SELECT `+roomColumns+` FROM rooms r WHERE r.principal_id = ?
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
	return out, rows.Err()
}

// Room is one of the account's rooms.
func (s *Store) Room(ctx context.Context, principalID, id string) (*Room, error) {
	r, err := scanRoom(s.reader.QueryRowContext(ctx,
		`SELECT `+roomColumns+` FROM rooms r WHERE r.principal_id = ? AND r.id = ?`, principalID, id))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, NotFound("There is no such room.")
	}
	if err != nil {
		return nil, fmt.Errorf("room: %w", err)
	}
	return r, nil
}

// RoomChange is what an edit asks for. A nil field is left as it is.
type RoomChange struct {
	Title *string
	// Closed closes the room, or opens it again.
	Closed *bool
}

// UpdateRoom renames a room, or closes it or opens it again. Closing keeps what was said, for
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
	if _, err := s.writer.ExecContext(ctx,
		`UPDATE rooms SET title = ?, closed_at = ? WHERE principal_id = ? AND id = ?`,
		r.Title, closed, principalID, id); err != nil {
		return nil, fmt.Errorf("update room: %w", err)
	}
	s.notify(principalID)
	return r, nil
}

// DeleteRoom deletes a room at once, with what was said in it and the tokens of everybody
// invited, which stop working there and then.
func (s *Store) DeleteRoom(ctx context.Context, principalID, id string) error {
	res, err := s.writer.ExecContext(ctx,
		`DELETE FROM rooms WHERE principal_id = ? AND id = ?`, principalID, id)
	if err != nil {
		return fmt.Errorf("delete room: %w", err)
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return NotFound("There is no such room.")
	}
	s.notify(principalID)
	return nil
}

// PostRoomMessage says something in a room. tokenID is the invitation's token an agent says it
// with, or empty for the account. A closed room takes nothing more.
func (s *Store) PostRoomMessage(ctx context.Context, principalID, roomID, author, tokenID, body string) (*RoomMessage, error) {
	body = strings.TrimSpace(body)
	if body == "" {
		return nil, Invalid("A message needs something in it.")
	}
	if len(body) > RoomMessageMax {
		return nil, Invalid("That message is longer than %d bytes.", RoomMessageMax)
	}
	r, err := s.Room(ctx, principalID, roomID)
	if err != nil {
		return nil, err
	}
	if r.Closed() {
		return nil, Gone("That room is closed.")
	}
	m := &RoomMessage{
		RoomID:    roomID,
		Author:    author,
		TokenID:   tokenID,
		Body:      body,
		CreatedAt: s.Now().UTC().Truncate(time.Second),
	}
	var tok any
	if tokenID != "" {
		tok = tokenID
	}
	res, err := s.writer.ExecContext(ctx,
		`INSERT INTO room_messages (room_id, author, token_id, body, created_at) VALUES (?, ?, ?, ?, ?)`,
		roomID, author, tok, body, unix(m.CreatedAt))
	if err != nil {
		return nil, fmt.Errorf("post message: %w", err)
	}
	if m.ID, err = res.LastInsertId(); err != nil {
		return nil, err
	}
	// Whoever is reading the room is told, and so is an agent waiting on it; a backup is not.
	s.notify(principalID)
	return m, nil
}

// RoomMessages is what was said in a room after the message numbered after, oldest first, at
// most limit of them.
func (s *Store) RoomMessages(ctx context.Context, principalID, roomID string, after int64, limit int) ([]*RoomMessage, error) {
	if _, err := s.Room(ctx, principalID, roomID); err != nil {
		return nil, err
	}
	rows, err := s.reader.QueryContext(ctx,
		`SELECT id, author, COALESCE(token_id, ''), body, created_at FROM room_messages
		  WHERE room_id = ? AND id > ? ORDER BY id LIMIT ?`, roomID, after, limit)
	if err != nil {
		return nil, fmt.Errorf("room messages: %w", err)
	}
	defer rows.Close()
	out := []*RoomMessage{}
	for rows.Next() {
		m := &RoomMessage{RoomID: roomID}
		var created int64
		if err := rows.Scan(&m.ID, &m.Author, &m.TokenID, &m.Body, &created); err != nil {
			return nil, err
		}
		m.CreatedAt = time.Unix(created, 0).UTC()
		out = append(out, m)
	}
	return out, rows.Err()
}

// SweepRooms drops messages a week old and rooms a week closed. Not a change: none of it was
// content a backup is sent for.
func (s *Store) SweepRooms(ctx context.Context) (int64, error) {
	now := s.Now()
	msgs, err := s.writer.ExecContext(ctx,
		`DELETE FROM room_messages WHERE created_at <= ?`, unix(now.Add(-RoomMessageTTL)))
	if err != nil {
		return 0, err
	}
	rooms, err := s.writer.ExecContext(ctx,
		`DELETE FROM rooms WHERE closed_at IS NOT NULL AND closed_at <= ?`, unix(now.Add(-RoomClosedTTL)))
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
// name is what the agent is called in the room, and the token's label.
func (s *Store) CreateRoomInvite(ctx context.Context, principalID, roomID, name string) (string, *RoomInvite, error) {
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
	now := s.Now()
	tok, value, err := s.mintToken(ctx, principalID, name, nil, nil, 0, true, roomID)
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
	p, err := s.PrincipalByID(ctx, principalID)
	if err != nil {
		return "", nil, err
	}
	return code, &RoomInvite{
		Token:         value,
		TokenID:       tok.ID,
		LinkExpiresAt: link,
		Principal:     p,
		Room:          r,
		Name:          tok.Label,
	}, nil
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
	}, nil
}
