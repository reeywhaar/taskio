package store

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"taskio/internal/filter"
)

// How a token is spelled on the wire.
const (
	// TokenPrefix marks a secret in a log and in a config file.
	TokenPrefix = "tk_"

	// NoncedPrefix marks what a nonced token puts on the wire, which is not a secret at all.
	//
	// It exists because this credential ends up in transcripts: a tool call carrying a raw
	// token is a live credential in a document nobody thinks of as one.
	NoncedPrefix = "tkc_"

	// NonceSep is a dot: unreserved in a URL, where a colon is a delimiter, so a nonced value
	// goes into a query parameter without escaping. No field can contain one — they are digits
	// and hex.
	NonceSep = "."

	// NonceWindow is how far a nonce may be from now, either way, to allow for clock skew.
	NonceWindow = 5 * time.Minute

	// hintLen is how much of a secret is kept to identify it in a listing, counted after the
	// prefix, which every secret carries and which therefore identifies nothing.
	hintLen = 8
)

// Token is an API credential belonging to one account.
type Token struct {
	// ID is the first 12 hex of sha256 of the secret. Derived, because a nonced value has to
	// name which token is being proved and is built by the caller, who has never asked the
	// server anything.
	ID          string
	PrincipalID string
	Label       string
	Hint        string
	// Projects is what it reaches: one row per project, each with its own scope.
	Projects   []TokenProject
	CreatedAt  time.Time
	ExpiresAt  *time.Time
	LastUsedAt *time.Time
	RevokedAt  *time.Time
	// RotatedAt is when it was last given a new secret, if ever.
	RotatedAt *time.Time
	// LastIP and LastAgent are where it was used from, for the one question a token raises:
	// used by what, from where.
	LastIP    string
	LastAgent string
	// IdleTTL is how long it may go unused before it stops working. Zero is never.
	IdleTTL time.Duration
	// Temporary is an access link's: a half-hour token whose making, changing and going are not
	// changes a backup is sent for.
	Temporary bool
	// RoomID is the room a room invitation's token reaches. It lists no projects of its own, which
	// for any other token would be every one of them: what it reaches of the tasks is its room's to
	// say, see RoomReach, and is none until the room says so. It has no expiry: it works while the
	// room is active, which is checked on every request.
	RoomID string
	// Status is what an agent in a room says it is doing, and StatusAt when it said so. Empty when
	// it has said nothing, or nothing lately: see StatusTTL.
	Status   string
	StatusAt *time.Time
	// MutedAt is since when an agent in a room is muted: it may say nothing and is told nothing,
	// until it is let speak again and reads what it missed.
	MutedAt *time.Time
}

// Idle reports whether this token has gone too long unused. Counted from the last use, or from
// the last rotation or the day it was minted if its secret has never been used.
func (t *Token) Idle(now time.Time) bool {
	if t.IdleTTL <= 0 {
		return false
	}
	since := t.CreatedAt
	if t.RotatedAt != nil {
		since = *t.RotatedAt
	}
	if t.LastUsedAt != nil {
		since = *t.LastUsedAt
	}
	return now.Sub(since) > t.IdleTTL
}

// Live reports whether this token would authenticate now.
func (t *Token) Live(now time.Time) bool {
	return t.RevokedAt == nil &&
		(t.ExpiresAt == nil || t.ExpiresAt.After(now)) &&
		!t.Idle(now)
}

// TokenProject is one project a token reaches, and what confines it there.
type TokenProject struct {
	ProjectID string
	// Scope is a flat and() or or() of the project's tags, or empty for the whole project.
	Scope string
}

// Reach is what the token may touch: each project it reaches, with its scope parsed. A token
// with no rows reaches every project the account has, now and later, which is a nil Reach. Not so a
// room's, which has none either: by itself it reaches no task, and RoomReach is what it does.
func (t *Token) Reach() (Reach, error) {
	if t.RoomID != "" {
		return Reach{}, nil
	}
	if len(t.Projects) == 0 {
		return nil, nil
	}
	reach := Reach{}
	for _, row := range t.Projects {
		var scope *filter.Node
		if row.Scope != "" {
			var err error
			if scope, err = filter.Parse(row.Scope); err != nil {
				return nil, err
			}
		}
		reach[row.ProjectID] = scope
	}
	return reach, nil
}

// cleanRows validates a token's projects: each a live project of the account named once, each
// scope in the grammar a scope may use. None at all is a token for every project — a new token
// operates across the account until it is given rows, and only the tokens migrated from before
// projects start out confined to the default one.
func (s *Store) cleanRows(ctx context.Context, principalID string, rows []TokenProject) ([]TokenProject, error) {
	out := make([]TokenProject, 0, len(rows))
	seen := map[string]bool{}
	for _, row := range rows {
		if seen[row.ProjectID] {
			return nil, Invalid("A token names each project once.")
		}
		seen[row.ProjectID] = true
		p, err := s.ProjectByID(ctx, principalID, row.ProjectID)
		if err != nil {
			return nil, err
		}
		if p.DeletedAt != nil {
			return nil, Gone("Project %s was deleted.", p.Slug)
		}
		scope, err := canonicalScope(row.Scope)
		if err != nil {
			return nil, err
		}
		out = append(out, TokenProject{ProjectID: row.ProjectID, Scope: scope})
	}
	return out, nil
}

// loadRows reads what one token reaches, in the order it was given.
func loadRows(ctx context.Context, q querier, tokenID string) ([]TokenProject, error) {
	rows, err := q.QueryContext(ctx,
		`SELECT token_projects.project_id, token_projects.scope
		   FROM token_projects JOIN projects ON projects.id = token_projects.project_id
		  WHERE token_projects.token_id = ?
		  ORDER BY projects.position, projects.created_at`, tokenID)
	if err != nil {
		return nil, fmt.Errorf("token projects: %w", err)
	}
	defer rows.Close()
	out := []TokenProject{}
	for rows.Next() {
		var row TokenProject
		if err := rows.Scan(&row.ProjectID, &row.Scope); err != nil {
			return nil, err
		}
		out = append(out, row)
	}
	return out, rows.Err()
}

func writeRows(ctx context.Context, tx *sql.Tx, tokenID string, rows []TokenProject) error {
	if _, err := tx.ExecContext(ctx, `DELETE FROM token_projects WHERE token_id = ?`, tokenID); err != nil {
		return fmt.Errorf("token projects: %w", err)
	}
	for _, row := range rows {
		if _, err := tx.ExecContext(ctx,
			`INSERT INTO token_projects (token_id, project_id, scope) VALUES (?, ?, ?)`,
			tokenID, row.ProjectID, row.Scope); err != nil {
			return fmt.Errorf("token projects: %w", err)
		}
	}
	return nil
}

// CreateToken mints one and returns it with the secret, readable exactly once.
func (s *Store) CreateToken(ctx context.Context, principalID, label string, projects []TokenProject, expires *time.Time, idle time.Duration) (*Token, string, error) {
	tok, value, err := s.mintToken(ctx, principalID, label, projects, expires, idle, false, "")
	if err != nil {
		return nil, "", err
	}
	s.changed(principalID)
	return tok, value, nil
}

// mintToken writes a token without saying the account's content changed, which is the caller's
// to say. A temporary one is an access link's: swept once it lapses, and never a reason to send
// a backup.
func (s *Store) mintToken(ctx context.Context, principalID, label string, projects []TokenProject, expires *time.Time, idle time.Duration, temporary bool, roomID string) (*Token, string, error) {
	label, err := cleanLabel(label)
	if err != nil {
		return nil, "", err
	}

	projects, err = s.cleanRows(ctx, principalID, projects)
	if err != nil {
		return nil, "", err
	}

	raw, err := secret()
	if err != nil {
		return nil, "", err
	}
	value := TokenPrefix + raw

	tok := &Token{
		ID:          tokenID(value),
		PrincipalID: principalID,
		Label:       label,
		Hint:        raw[:hintLen],
		Projects:    projects,
		CreatedAt:   s.Now(),
		ExpiresAt:   expires,
		IdleTTL:     idle,
		Temporary:   temporary,
		RoomID:      roomID,
	}
	if idle < 0 {
		return nil, "", Invalid("That is not a length of time.")
	}
	var exp any
	if expires != nil {
		exp = unix(*expires)
	}
	var room any
	if roomID != "" {
		room = roomID
	}
	tx, err := s.writer.BeginTx(ctx, nil)
	if err != nil {
		return nil, "", err
	}
	defer tx.Rollback()
	_, err = tx.ExecContext(ctx,
		`INSERT INTO tokens (id, principal_id, label, secret_hash, hint, created_at, expires_at, idle_ttl, temporary, room_id)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		tok.ID, principalID, label, tokenKey(value), tok.Hint, unix(tok.CreatedAt), exp,
		int64(idle/time.Second), temporary, room)
	if err != nil {
		return nil, "", fmt.Errorf("create token: %w", err)
	}
	if err := writeRows(ctx, tx, tok.ID, projects); err != nil {
		return nil, "", err
	}
	if err := tx.Commit(); err != nil {
		return nil, "", fmt.Errorf("create token: %w", err)
	}
	return tok, value, nil
}

// Tokens lists one account's, newest first.
//
// An access link's among them while it works, to be revoked, and for AccessGrace after it stops,
// to be extended; not after that, nor once revoked, or there would be one in the list for every
// time somebody let an agent in. The sweep deletes the row soon after; this does not wait for it.
func (s *Store) Tokens(ctx context.Context, principalID string) ([]*Token, error) {
	rows, err := s.reader.QueryContext(ctx,
		`SELECT id, label, hint, created_at, expires_at, last_used_at, revoked_at,
		        last_ip, last_agent, idle_ttl, rotated_at, temporary, COALESCE(room_id, ''),
		        status, status_at, muted_at
		   FROM tokens
		  WHERE principal_id = ?
		    -- A room's token has no expiry, and nothing compared with NULL is false either.
		    AND NOT (temporary = 1 AND (revoked_at IS NOT NULL OR COALESCE(expires_at <= ?, 0)))
		    -- Nor one whose room is closed: it opens nothing until the room is opened again.
		    AND (room_id IS NULL OR room_id IN (SELECT id FROM rooms WHERE closed_at IS NULL))
		  ORDER BY created_at DESC`, principalID, unix(s.Now().Add(-AccessGrace)))
	if err != nil {
		return nil, fmt.Errorf("list tokens: %w", err)
	}
	defer rows.Close()

	out := []*Token{}
	for rows.Next() {
		tok := &Token{PrincipalID: principalID}
		var created, idle int64
		var expires, used, revoked, rotated, said, muted sql.NullInt64
		if err := rows.Scan(&tok.ID, &tok.Label, &tok.Hint, &created,
			&expires, &used, &revoked, &tok.LastIP, &tok.LastAgent, &idle, &rotated, &tok.Temporary, &tok.RoomID,
			&tok.Status, &said, &muted); err != nil {
			return nil, err
		}
		tok.IdleTTL = time.Duration(idle) * time.Second
		if at := nullTime(said); at != nil && s.Now().Sub(*at) < StatusTTL {
			tok.StatusAt = at
		} else {
			tok.Status = ""
		}
		tok.CreatedAt = time.Unix(created, 0).UTC()
		tok.ExpiresAt = nullTime(expires)
		tok.LastUsedAt = nullTime(used)
		tok.RevokedAt = nullTime(revoked)
		tok.RotatedAt = nullTime(rotated)
		tok.MutedAt = nullTime(muted)
		out = append(out, tok)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	rows.Close()
	for _, tok := range out {
		if tok.Projects, err = loadRows(ctx, s.reader, tok.ID); err != nil {
			return nil, err
		}
	}
	return out, nil
}

// canonicalScope validates a scope and returns the spelling it is stored under.
//
// Stored canonically rather than as whatever was typed, so a listing shows one shape and two
// spellings of one scope are one string. Shared by minting and editing: two copies of this is
// two answers to what a scope may be, and the one that drifts is whichever is read less.
func canonicalScope(scope string) (string, error) {
	if scope == "" {
		return "", nil
	}
	parsed, err := filter.Parse(scope)
	if err != nil {
		return "", Invalid("%s", err.Error())
	}
	if !isFlat(parsed) {
		// Unnested, so what a write has to carry can be said in a sentence: every tag of an
		// and(), or one of an or(). Several tags picked for a token make an or().
		return "", Invalid("A scope is a flat and() or or() of tags, like or(work,inbox).")
	}
	return filter.Print(parsed), nil
}

// cleanLabel is the one rule for what a token may be called, minted or renamed.
func cleanLabel(label string) (string, error) {
	label = strings.TrimSpace(label)
	if label == "" {
		return "", Invalid("A token needs a label, so it can be recognised later.")
	}
	if len(label) > 64 {
		return "", Invalid("That label is longer than 64 characters.")
	}
	return label, nil
}

// TokenChange is what an edit asks for. A nil field is left as it is.
type TokenChange struct {
	Label *string
	// Projects replaces what it reaches, rows and all.
	Projects *[]TokenProject
	// Expires set to the zero time clears it: the token stops expiring.
	Expires *time.Time
	Idle    *time.Duration
	// Muted keeps an agent in a room from saying anything and from being told anything, or lets it
	// do both again.
	Muted *bool
}

// UpdateToken changes everything about a token but its secret: what it is called, what it
// reaches, and when it stops working.
//
// The value itself does not change, so whatever holds it keeps working and sees the change on
// its next request. That is the point: the alternative is revoke and mint, which means finding
// every place the old value was pasted.
//
// An edit never stops a live token working. An expiry already past, or an idle limit it has
// already gone beyond, is refused — renaming a token must not be the way an agent's credential
// dies without anybody meaning it to. Revoke says that on purpose. A token that has already
// lapsed can still be edited, and given longer, which brings it back.
//
// A revoked token is refused rather than quietly updated. It reaches nothing either way, and
// succeeding would report a change that changes nothing.
func (s *Store) UpdateToken(ctx context.Context, principalID, id string, change TokenChange) (*Token, error) {
	was, err := s.token(ctx, principalID, id)
	if err != nil {
		return nil, err
	}
	if was.RevokedAt != nil {
		return nil, NotFound("There is no such token.")
	}

	now := s.Now()
	tok := *was
	if change.Label != nil {
		if tok.Label, err = cleanLabel(*change.Label); err != nil {
			return nil, err
		}
	}
	rowsChanged := false
	if change.Projects != nil && tok.RoomID != "" {
		// Its room says what it reaches, for every agent in it at once. A list of its own would be a
		// second answer, and none would read, to anything that did not check, as every project there is.
		return nil, Invalid("What a room's token reaches is set on its room.")
	}
	if change.Projects != nil {
		rows, err := s.cleanRows(ctx, principalID, *change.Projects)
		if err != nil {
			return nil, err
		}
		rowsChanged = !slices.Equal(rows, tok.Projects)
		tok.Projects = rows
	}
	if change.Expires != nil {
		switch {
		case change.Expires.IsZero():
			tok.ExpiresAt = nil
		case !change.Expires.After(now):
			return nil, Invalid("That moment has already passed. To stop it working now, revoke it.")
		default:
			at := change.Expires.UTC().Truncate(time.Second)
			tok.ExpiresAt = &at
		}
	}
	if change.Idle != nil {
		if *change.Idle < 0 {
			return nil, Invalid("That is not a length of time.")
		}
		tok.IdleTTL = *change.Idle
		if was.Live(now) && tok.Idle(now) {
			return nil, Invalid("It has already gone unused for longer than that. To stop it working now, revoke it.")
		}
	}

	if change.Muted != nil {
		if tok.RoomID == "" {
			return nil, Invalid("Only an agent in a room is muted.")
		}
		switch {
		case *change.Muted && tok.MutedAt == nil:
			at := now.UTC().Truncate(time.Second)
			tok.MutedAt = &at
		case !*change.Muted:
			tok.MutedAt = nil
		}
	}

	var exp, muted any
	if tok.ExpiresAt != nil {
		exp = unix(*tok.ExpiresAt)
	}
	if tok.MutedAt != nil {
		muted = unix(*tok.MutedAt)
	}
	idle := int64(tok.IdleTTL / time.Second)
	// The comparison in the WHERE clause is what makes an identical save no change at all: no
	// row, no notification, and nothing for the backup loop to count. The rows are compared in
	// Go, because they are another table.
	tx, err := s.writer.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	res, err := tx.ExecContext(ctx,
		`UPDATE tokens SET label = ?, expires_at = ?, idle_ttl = ?, muted_at = ?
		  WHERE principal_id = ? AND id = ? AND revoked_at IS NULL
		    AND (label <> ? OR expires_at IS NOT ? OR idle_ttl <> ? OR muted_at IS NOT ?)`,
		tok.Label, exp, idle, muted, principalID, id, tok.Label, exp, idle, muted)
	if err != nil {
		return nil, fmt.Errorf("update token: %w", err)
	}
	n, _ := res.RowsAffected()
	if was.MutedAt == nil && tok.MutedAt != nil {
		// What it was doing is said by it, and is over by the time it can say so.
		if err := setStatus(ctx, tx, principalID, id, "", now); err != nil {
			return nil, err
		}
	}
	if rowsChanged {
		if err := writeRows(ctx, tx, id, tok.Projects); err != nil {
			return nil, err
		}
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	if n > 0 || rowsChanged {
		s.tokenChanged(principalID, was.Temporary)
	}
	return &tok, nil
}

// tokenChanged says one of an account's tokens moved: a change for the backup like any other,
// unless it is an access link's, which the open token list is told about and a backup is not.
func (s *Store) tokenChanged(principalID string, temporary bool) {
	if temporary {
		s.notify(principalID)
		return
	}
	s.changed(principalID)
}

// TokenNow is a token as it is now, for a request that was let in with it and has been waiting
// since. Nil when it was revoked, lapsed or deleted meanwhile, and has nothing more to be told.
func (s *Store) TokenNow(ctx context.Context, principalID, id string) (*Token, error) {
	tok, err := s.token(ctx, principalID, id)
	if errors.Is(err, ErrNotFound) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if !tok.Live(s.Now()) {
		return nil, nil
	}
	return tok, nil
}

// token reads one of an account's tokens, revoked or not.
func (s *Store) token(ctx context.Context, principalID, id string) (*Token, error) {
	tok := &Token{PrincipalID: principalID, ID: id}
	var created, idle int64
	var expires, used, revoked, rotated, muted sql.NullInt64
	err := s.reader.QueryRowContext(ctx,
		`SELECT label, hint, created_at, expires_at, last_used_at, revoked_at,
		        last_ip, last_agent, idle_ttl, rotated_at, temporary, COALESCE(room_id, ''), muted_at
		   FROM tokens WHERE principal_id = ? AND id = ?`, principalID, id).
		Scan(&tok.Label, &tok.Hint, &created, &expires, &used, &revoked,
			&tok.LastIP, &tok.LastAgent, &idle, &rotated, &tok.Temporary, &tok.RoomID, &muted)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, NotFound("There is no such token.")
	}
	if err != nil {
		return nil, fmt.Errorf("read token: %w", err)
	}
	tok.CreatedAt = time.Unix(created, 0).UTC()
	tok.ExpiresAt = nullTime(expires)
	tok.LastUsedAt = nullTime(used)
	tok.RevokedAt = nullTime(revoked)
	tok.RotatedAt = nullTime(rotated)
	tok.MutedAt = nullTime(muted)
	tok.IdleTTL = time.Duration(idle) * time.Second
	if tok.Projects, err = loadRows(ctx, s.reader, id); err != nil {
		return nil, err
	}
	return tok, nil
}

// RevokeToken marks one revoked rather than deleting it, so a token that turns up in a log
// afterwards can still be named.
func (s *Store) RevokeToken(ctx context.Context, principalID, id string) error {
	var temporary bool
	err := s.writer.QueryRowContext(ctx,
		`UPDATE tokens SET revoked_at = ? WHERE principal_id = ? AND id = ? AND revoked_at IS NULL
		 RETURNING temporary`,
		unix(s.Now()), principalID, id).Scan(&temporary)
	if errors.Is(err, sql.ErrNoRows) {
		return NotFound("There is no such token.")
	}
	if err != nil {
		return fmt.Errorf("revoke token: %w", err)
	}
	s.tokenChanged(principalID, temporary)
	return nil
}

// RotateToken gives a token a new secret and keeps everything else about it: its place in the
// list, its label, what it reaches, when it ends and how long it may sit unused.
//
// The id is derived from the secret, so it changes with it, and so does everything that names the
// token by it: what it reaches, and the comments it wrote, which it goes on being able to edit.
// One transaction: there is no moment with both secrets working, and none with neither. The old
// id is in the log line that records the rotation.
//
// Where it was last used from goes too — that was whatever held the old secret — and the idle
// clock starts again from now.
func (s *Store) RotateToken(ctx context.Context, principalID, id string) (*Token, string, error) {
	raw, err := secret()
	if err != nil {
		return nil, "", err
	}
	value := TokenPrefix + raw
	now := s.Now()

	tx, err := s.writer.BeginTx(ctx, nil)
	if err != nil {
		return nil, "", err
	}
	defer tx.Rollback()

	var (
		label            string
		created, idle    int64
		expires, revoked sql.NullInt64
	)
	err = tx.QueryRowContext(ctx,
		`SELECT label, created_at, expires_at, idle_ttl, revoked_at FROM tokens
		  WHERE principal_id = ? AND id = ?`,
		principalID, id).Scan(&label, &created, &expires, &idle, &revoked)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, "", NotFound("There is no such token.")
	}
	if err != nil {
		return nil, "", fmt.Errorf("rotate token: %w", err)
	}
	if revoked.Valid {
		return nil, "", Invalid("That token is revoked. Mint a new one instead.")
	}
	// A new secret for a token past its end would be a new secret that does not work either.
	if expires.Valid && expires.Int64 <= unix(now) {
		return nil, "", Invalid("That token has expired. Mint a new one instead.")
	}
	rows, err := loadRows(ctx, tx, id)
	if err != nil {
		return nil, "", fmt.Errorf("rotate token: %w", err)
	}

	tok := &Token{
		ID:          tokenID(value),
		PrincipalID: principalID,
		Label:       label,
		Hint:        raw[:hintLen],
		Projects:    rows,
		CreatedAt:   time.Unix(created, 0).UTC(),
		ExpiresAt:   nullTime(expires),
		RotatedAt:   &now,
		IdleTTL:     time.Duration(idle) * time.Second,
	}
	// The rows go first and come back under the new id: they hold the old one by a foreign key,
	// which would refuse the id changing under them.
	if _, err := tx.ExecContext(ctx, `DELETE FROM token_projects WHERE token_id = ?`, id); err != nil {
		return nil, "", fmt.Errorf("rotate token: %w", err)
	}
	if _, err := tx.ExecContext(ctx,
		`UPDATE tokens SET id = ?, secret_hash = ?, hint = ?, rotated_at = ?,
		        last_used_at = NULL, last_ip = '', last_agent = ''
		  WHERE id = ?`,
		tok.ID, tokenKey(value), tok.Hint, unix(now), id); err != nil {
		return nil, "", fmt.Errorf("rotate token: %w", err)
	}
	if err := writeRows(ctx, tx, tok.ID, rows); err != nil {
		return nil, "", fmt.Errorf("rotate token: %w", err)
	}
	if _, err := tx.ExecContext(ctx,
		`UPDATE comments SET token_id = ? WHERE token_id = ?`, tok.ID, id); err != nil {
		return nil, "", fmt.Errorf("rotate token: %w", err)
	}
	if err := tx.Commit(); err != nil {
		return nil, "", fmt.Errorf("rotate token: %w", err)
	}
	s.changed(principalID)
	return tok, value, nil
}

// ForgetRevokedTokens deletes the revoked ones and reports how many went.
//
// Revoking keeps the row so a token that turns up in a log afterwards can still be named, which
// is worth something for a week and nothing for a year — and until then every revoked token is
// a line in the only list of the live ones. Deliberate rather than swept: what a name is still
// worth is not a question this can answer on somebody's behalf.
//
// A comment names the token that wrote it, and carries its label too, so nothing is orphaned.
func (s *Store) ForgetRevokedTokens(ctx context.Context, principalID string) (int64, error) {
	res, err := s.writer.ExecContext(ctx,
		`DELETE FROM tokens WHERE principal_id = ? AND revoked_at IS NOT NULL`, principalID)
	if err != nil {
		return 0, fmt.Errorf("forget revoked tokens: %w", err)
	}
	n, _ := res.RowsAffected()
	if n > 0 {
		s.changed(principalID)
	}
	return n, nil
}

// AuthenticateToken resolves a presented value, raw or nonced.
//
// One refusal for every way of being wrong — missing, unknown, expired, revoked, or a nonce out
// of the window — because the difference tells whoever is guessing which half they got right.
func (s *Store) AuthenticateToken(ctx context.Context, presented string) (*Token, error) {
	now := s.Now()

	if IsNonced(presented) {
		return s.authenticateNonced(ctx, presented, now)
	}
	if !strings.HasPrefix(presented, TokenPrefix) {
		return nil, ErrNotFound
	}
	return s.tokenByKey(ctx, tokenKey(presented), now)
}

// NonceRefusal explains a nonced value's own shape, for the log and for nothing else.
//
// Clock skew is why this exists: a caller five minutes out fails every request, and a reply
// saying "unknown token" sends somebody to audit a token that is fine.
type NonceRefusal struct {
	ID     string
	Reason string
}

// bareNonced is a nonced value without the prefix: what a client makes that knows the recipe and
// nothing about taskio — one written for proxio, whose prefix and id length differ, included.
var bareNonced = regexp.MustCompile(`^[0-9]+\.[0-9a-f]{8,64}\.[0-9a-f]{64}$`)

// IsNonced reports whether a presented value is the nonced form, prefixed or bare. A raw token
// always carries TokenPrefix, so the two cannot be mistaken for each other.
func IsNonced(presented string) bool {
	return strings.HasPrefix(presented, NoncedPrefix) || bareNonced.MatchString(presented)
}

func (s *Store) authenticateNonced(ctx context.Context, presented string, now time.Time) (*Token, error) {
	parts := strings.Split(strings.TrimPrefix(presented, NoncedPrefix), NonceSep)
	if len(parts) != 3 {
		return nil, noncedErr("", "it is not <nonce>.<id>.<digest>")
	}
	nonce, id, digest := parts[0], parts[1], parts[2]
	// Any length of the key from 8 to 64: the id only says which token to check, and the digest
	// is proved against the whole key. Taskio prints 12; proxio's recipe takes 8.
	if len(id) < 8 || len(id) > 64 || strings.Trim(id, "0123456789abcdef") != "" {
		return nil, noncedErr("", "the id is not 8 to 64 lowercase hex characters of the key")
	}

	// Parsed strictly as digits, which is what keeps the hashed base unambiguous.
	secs, err := strconv.ParseInt(nonce, 10, 64)
	if err != nil {
		return nil, noncedErr(id, "the nonce is not a whole number of seconds")
	}
	at := time.Unix(secs, 0).UTC()
	if skew := at.Sub(now); skew > NonceWindow || skew < -NonceWindow {
		return nil, noncedErr(id, fmt.Sprintf(
			"the nonce is %s from now, outside the %s window; check the clock on the caller",
			skew.Round(time.Second).Abs(), NonceWindow))
	}

	// The stored id is the key's first 12. A longer one is looked up by those and must go on
	// matching the key; a shorter one can name more than one token, and each is tried.
	query, arg := `SELECT secret_hash FROM tokens WHERE id = ?`, id
	if len(id) > 12 {
		arg = id[:12]
	} else if len(id) < 12 {
		query, arg = `SELECT secret_hash FROM tokens WHERE id LIKE ?`, id+"%"
	}
	rows, err := s.reader.QueryContext(ctx, query, arg)
	if err != nil {
		return nil, err
	}
	var keys [][]byte
	for rows.Next() {
		var key []byte
		if err := rows.Scan(&key); err != nil {
			rows.Close()
			return nil, err
		}
		keys = append(keys, key)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}

	for _, key := range keys {
		hexKey := hex.EncodeToString(key)
		if !strings.HasPrefix(hexKey, id) {
			continue
		}
		// The key goes last, where a length extension cannot reach it, and the comparison is
		// constant time.
		want := sha256.Sum256([]byte(nonce + NonceSep + id + NonceSep + hexKey))
		if subtle.ConstantTimeCompare([]byte(digest), []byte(hex.EncodeToString(want[:]))) == 1 {
			return s.tokenByKey(ctx, key, now)
		}
	}
	// Nothing is said about whether the id exists: this must be no oracle for one.
	return nil, ErrNotFound
}

func noncedErr(id, reason string) error {
	return &noncedRefusal{NonceRefusal{ID: id, Reason: reason}}
}

type noncedRefusal struct{ NonceRefusal }

func (n *noncedRefusal) Error() string { return "not found" }
func (n *noncedRefusal) Unwrap() error { return ErrNotFound }

// AsNonceRefusal reports what was wrong with a nonced value's shape, if that is what failed.
func AsNonceRefusal(err error) (NonceRefusal, bool) {
	var n *noncedRefusal
	if errors.As(err, &n) {
		return n.NonceRefusal, true
	}
	return NonceRefusal{}, false
}

func (s *Store) tokenByKey(ctx context.Context, key []byte, now time.Time) (*Token, error) {
	tok := &Token{}
	var created int64
	var expires, used, revoked, rotated, muted sql.NullInt64
	var idle int64
	err := s.reader.QueryRowContext(ctx,
		`SELECT id, principal_id, label, hint, created_at, expires_at, last_used_at, revoked_at,
		        last_ip, last_agent, idle_ttl, rotated_at, temporary, COALESCE(room_id, ''), muted_at
		   FROM tokens WHERE secret_hash = ?`, key).
		Scan(&tok.ID, &tok.PrincipalID, &tok.Label, &tok.Hint, &created,
			&expires, &used, &revoked, &tok.LastIP, &tok.LastAgent, &idle, &rotated,
			&tok.Temporary, &tok.RoomID, &muted)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("token: %w", err)
	}
	tok.CreatedAt = time.Unix(created, 0).UTC()
	tok.ExpiresAt = nullTime(expires)
	tok.LastUsedAt = nullTime(used)
	tok.RevokedAt = nullTime(revoked)
	tok.RotatedAt = nullTime(rotated)
	tok.MutedAt = nullTime(muted)
	tok.IdleTTL = time.Duration(idle) * time.Second

	if !tok.Live(now) {
		return nil, ErrTokenEnded
	}
	if tok.Projects, err = loadRows(ctx, s.reader, tok.ID); err != nil {
		return nil, err
	}
	// Stamping what was seen is the process noticing itself, so it does not mark the database
	// changed and does not schedule a backup.
	//
	// A second at most, and nothing refused if it does not get one: it waits for the one writer
	// connection, and a write stuck on that connection made every token request wait as long as
	// its caller would.
	seen := seenFrom(ctx)
	stamp, cancel := context.WithTimeout(ctx, time.Second)
	defer cancel()
	s.writer.ExecContext(stamp,
		`UPDATE tokens SET last_used_at = ?, last_ip = ?, last_agent = ? WHERE id = ?`,
		unix(now), seen.IP, seen.Agent, tok.ID)
	tok.LastUsedAt = &now
	tok.LastIP, tok.LastAgent = seen.IP, seen.Agent
	return tok, nil
}

// NoncedValue builds what a caller would put on the wire. The CLI prints one; the tests use it.
func NoncedValue(secretValue string, at time.Time) string {
	key := hex.EncodeToString(tokenKey(secretValue))
	id := key[:12]
	nonce := strconv.FormatInt(at.Unix(), 10)
	sum := sha256.Sum256([]byte(nonce + NonceSep + id + NonceSep + key))
	return NoncedPrefix + nonce + NonceSep + id + NonceSep + hex.EncodeToString(sum[:])
}

// tokenKey is what the database stores: sha256 of the secret.
//
// Not bcrypt. A password is low-entropy and needs a slow hash to survive being guessed; a
// 256-bit random secret cannot be guessed at any speed, and a slow hash on every API request
// would be a rate limiter nobody asked for.
func tokenKey(value string) []byte {
	sum := sha256.Sum256([]byte(value))
	return sum[:]
}

// tokenID names a token in public: the first 12 hex of the key, which is what a nonced value
// carries and what a listing shows.
func tokenID(value string) string { return hex.EncodeToString(tokenKey(value))[:12] }

// isFlat reports whether a scope is an unnested and() or or() of slugs, or a single slug.
func isFlat(n *filter.Node) bool {
	switch n.Op {
	case filter.Leaf:
		return true
	case filter.And, filter.Or:
		for _, a := range n.Args {
			if a.Op != filter.Leaf {
				return false
			}
		}
		return true
	}
	return false
}

func nullTime(v sql.NullInt64) *time.Time {
	if !v.Valid {
		return nil
	}
	at := time.Unix(v.Int64, 0).UTC()
	return &at
}

// Seen is where a request came from, carried on the context so the token read can write it down
// without the store learning what an HTTP request is.
type Seen struct {
	IP    string
	Agent string
}

type seenKey struct{}

// WithSeen puts the caller's address on a context. The API does this once, at the door.
func WithSeen(ctx context.Context, seen Seen) context.Context {
	return context.WithValue(ctx, seenKey{}, seen)
}

func seenFrom(ctx context.Context) Seen {
	seen, _ := ctx.Value(seenKey{}).(Seen)
	if len(seen.Agent) > 200 {
		seen.Agent = seen.Agent[:200]
	}
	return seen
}
