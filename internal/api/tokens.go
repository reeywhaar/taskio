package api

import (
	"net/http"
	"strings"
	"time"

	"taskio/internal/store"
)

type tokenBody struct {
	ID    string `json:"id"`
	Label string `json:"label"`
	Hint  string `json:"hint"`
	// Scope is its one row's scope, for a token reaching one project — which is every token
	// minted before projects. Empty for one reaching several: read Projects.
	Scope string `json:"scope"`
	// Projects is what it reaches, one row per project.
	Projects   []tokenRow `json:"projects"`
	CreatedAt  int64      `json:"created_at"`
	ExpiresAt  *int64     `json:"expires_at"`
	LastUsedAt *int64     `json:"last_used_at"`
	RevokedAt  *int64     `json:"revoked_at"`
	// RotatedAt is when it was last given a new secret. Null for one never rotated.
	RotatedAt *int64 `json:"rotated_at"`
	// Where it was last used from, which is the question a token raises: used by what, from
	// where. Empty until it has been used once.
	LastIP    string `json:"last_ip"`
	LastAgent string `json:"last_agent"`
	// IdleSeconds is how long it may go unused before it stops working. 0 is never.
	IdleSeconds int64 `json:"idle_seconds"`
	// Temporary is an agent access token: half an hour, extendable, and gone an hour after.
	Temporary bool `json:"temporary"`
	// Room is the room a room invitation's token reaches, and the only thing it reaches. Empty
	// for any other token.
	Room string `json:"room"`
	// Status is what an agent in a room says it is doing, and StatusAt when it said so.
	Status   string `json:"status"`
	StatusAt *int64 `json:"status_at"`
	// MutedAt is since when an agent in a room is muted. Null for one that is not.
	MutedAt *int64 `json:"muted_at"`
}

// tokenRow is one project a token reaches, and what confines it there.
type tokenRow struct {
	Project string `json:"project"`
	Name    string `json:"name"`
	Scope   string `json:"scope"`
	// Deleted is a project since deleted, which the token still names and is refused on.
	Deleted bool `json:"deleted,omitempty"`
}

// renderToken draws one; projects names the account's projects by id, deleted ones included.
func renderToken(t *store.Token, projects map[string]*store.Project) tokenBody {
	rows := make([]tokenRow, 0, len(t.Projects))
	for _, row := range t.Projects {
		p := projects[row.ProjectID]
		if p == nil {
			continue
		}
		rows = append(rows, tokenRow{Project: p.Slug, Name: p.Name, Scope: row.Scope, Deleted: p.DeletedAt != nil})
	}
	scope := ""
	if len(t.Projects) == 1 {
		scope = t.Projects[0].Scope
	}
	return tokenBody{
		ID:         t.ID,
		Label:      t.Label,
		Hint:       t.Hint,
		Scope:      scope,
		Projects:   rows,
		CreatedAt:  t.CreatedAt.Unix(),
		ExpiresAt:  unixPtr(t.ExpiresAt),
		LastUsedAt: unixPtr(t.LastUsedAt),
		LastIP:     t.LastIP,
		LastAgent:  t.LastAgent,

		IdleSeconds: int64(t.IdleTTL / time.Second),
		RevokedAt:   unixPtr(t.RevokedAt),
		RotatedAt:   unixPtr(t.RotatedAt),
		Temporary:   t.Temporary,
		Room:        t.RoomID,
		Status:      t.Status,
		StatusAt:    unixPtr(t.StatusAt),
		MutedAt:     unixPtr(t.MutedAt),
	}
}

// extendToken gives an agent access token another half hour, so an agent that ran out goes on
// with the token it already has.
func (s *Server) extendToken(w http.ResponseWriter, r *http.Request) {
	tok, err := s.store.ExtendAccess(r.Context(), principalOf(r).ID, r.PathValue("id"))
	if err != nil {
		s.fail(w, r, err)
		return
	}
	s.log.Info("agent access extended", "principal", principalOf(r).ID, "token", tok.ID,
		"expires", tok.ExpiresAt)
	projects, err := s.projectsByID(r, []*store.Token{tok})
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, renderToken(tok, projects))
}

func unixPtr(t *time.Time) *int64 {
	if t == nil {
		return nil
	}
	v := t.Unix()
	return &v
}

func (s *Server) listTokens(w http.ResponseWriter, r *http.Request) {
	list, err := s.store.Tokens(r.Context(), principalOf(r).ID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	out := make([]tokenBody, 0, len(list))
	projects, err := s.projectsByID(r, list)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	for _, t := range list {
		out = append(out, renderToken(t, projects))
	}
	writeJSON(w, http.StatusOK, map[string]any{"tokens": out})
}

// rowRequest is one project in a mint or an edit.
type rowRequest struct {
	Project string `json:"project"`
	Scope   string `json:"scope"`
}

type createTokenRequest struct {
	Label string `json:"label"`
	// Projects says each project and its scope, and an empty list is every project. Left out,
	// a scope alone is a token confined inside the default project — minting as it was before
	// projects — and no scope either is a token for every project.
	Scope     string       `json:"scope"`
	Projects  []rowRequest `json:"projects"`
	ExpiresAt *int64       `json:"expires_at"`
	// IdleSeconds retires it after that long unused. 0, or absent, is never.
	IdleSeconds int64 `json:"idle_seconds"`
}

// createToken mints one. The secret is in this response and nowhere else, ever.
func (s *Server) createToken(w http.ResponseWriter, r *http.Request) {
	var req createTokenRequest
	if !decode(w, r, &req) {
		return
	}
	var expires *time.Time
	if req.ExpiresAt != nil {
		at := time.Unix(*req.ExpiresAt, 0).UTC()
		expires = &at
	}
	var rows []store.TokenProject
	switch {
	case req.Projects != nil:
		var ok bool
		if rows, ok = s.rowsOf(w, r, req.Projects); !ok {
			return
		}
	case req.Scope != "":
		p, err := s.store.DefaultProject(r.Context(), principalOf(r).ID)
		if err != nil {
			s.fail(w, r, err)
			return
		}
		rows = []store.TokenProject{{ProjectID: p.ID, Scope: req.Scope}}
	}
	tok, secret, err := s.store.CreateToken(r.Context(), principalOf(r).ID, req.Label, rows,
		expires, time.Duration(req.IdleSeconds)*time.Second)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	projects, err := s.projectsByID(r, []*store.Token{tok})
	if err != nil {
		s.fail(w, r, err)
		return
	}
	body := renderToken(tok, projects)
	s.log.Info("token minted", "principal", principalOf(r).ID, "token", tok.ID, "projects", tok.Projects)
	writeJSON(w, http.StatusCreated, map[string]any{"token": body, "secret": secret})
}

type patchTokenRequest struct {
	Label *string `json:"label"`
	// Scope changes the one row of a token that reaches one project. Projects replaces them all.
	Scope    *string       `json:"scope"`
	Projects *[]rowRequest `json:"projects"`
	// ExpiresAt is a unix time, and 0 clears it so the token never expires.
	ExpiresAt *int64 `json:"expires_at"`
	// IdleSeconds retires it after that long unused. 0 is never.
	IdleSeconds *int64 `json:"idle_seconds"`
	// Muted is for an agent in a room: it says nothing and is told nothing until it is false again.
	Muted *bool `json:"muted"`
}

// patchToken changes what a token is called, what it reaches and when it stops working,
// without reissuing it. Absent leaves a field alone.
//
// The value in somebody's config does not change, which is the whole point: narrowing an
// agent's reach otherwise means revoking, minting, and finding every place the old one was
// pasted. Logged like minting, because it is the same question asked later — what this
// credential can reach, and for how long.
func (s *Server) patchToken(w http.ResponseWriter, r *http.Request) {
	var req patchTokenRequest
	if !decode(w, r, &req) {
		return
	}
	change := store.TokenChange{Label: req.Label, Muted: req.Muted}
	switch {
	case req.Projects != nil:
		rows, ok := s.rowsOf(w, r, *req.Projects)
		if !ok {
			return
		}
		change.Projects = &rows
	case req.Scope != nil:
		asked, ok := s.onlyRow(w, r, *req.Scope)
		if !ok {
			return
		}
		if asked != nil {
			rows, ok := s.rowsOf(w, r, asked)
			if !ok {
				return
			}
			change.Projects = &rows
		}
	}
	if req.ExpiresAt != nil {
		var at time.Time
		if *req.ExpiresAt != 0 {
			at = time.Unix(*req.ExpiresAt, 0).UTC()
		}
		change.Expires = &at
	}
	if req.IdleSeconds != nil {
		idle := time.Duration(*req.IdleSeconds) * time.Second
		change.Idle = &idle
	}
	tok, err := s.store.UpdateToken(r.Context(), principalOf(r).ID, r.PathValue("id"), change)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	s.log.Info("token changed", "principal", principalOf(r).ID, "token", tok.ID,
		"projects", tok.Projects, "expires", tok.ExpiresAt, "idle", tok.IdleTTL)
	projects, err := s.projectsByID(r, []*store.Token{tok})
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, renderToken(tok, projects))
}

// rotateToken gives a token a new secret, everything else about it kept, and answers like a mint:
// the token and its secret, shown once.
func (s *Server) rotateToken(w http.ResponseWriter, r *http.Request) {
	tok, secret, err := s.store.RotateToken(r.Context(), principalOf(r).ID, r.PathValue("id"))
	if err != nil {
		s.fail(w, r, err)
		return
	}
	projects, err := s.projectsByID(r, []*store.Token{tok})
	if err != nil {
		s.fail(w, r, err)
		return
	}
	s.log.Info("token rotated", "principal", principalOf(r).ID, "from", r.PathValue("id"), "to", tok.ID)
	writeJSON(w, http.StatusCreated, map[string]any{"token": renderToken(tok, projects), "secret": secret})
}

func (s *Server) revokeToken(w http.ResponseWriter, r *http.Request) {
	if err := s.store.RevokeToken(r.Context(), principalOf(r).ID, r.PathValue("id")); err != nil {
		s.fail(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// forgetRevokedTokens clears the revoked rows out of the listing.
//
// A route of its own rather than a flag on the listing: it is the one thing here that loses
// something, and DELETE /api/tokens/{id} could never mean it — an id is twelve hex characters,
// so nothing can be named "revoked".
func (s *Server) forgetRevokedTokens(w http.ResponseWriter, r *http.Request) {
	n, err := s.store.ForgetRevokedTokens(r.Context(), principalOf(r).ID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	s.log.Info("revoked tokens forgotten", "principal", principalOf(r).ID, "count", n)
	writeJSON(w, http.StatusOK, map[string]any{"forgotten": n})
}

// bearer is the presented credential, from the header or from ?token= for a nonced value.
//
// A raw token is header-only; a nonced one is also accepted in the URL, and that asymmetry is
// the whole point — a value useless in five minutes is safe somewhere a permanent one is not.
func bearer(r *http.Request) string {
	if h := r.Header.Get("Authorization"); h != "" {
		if v, ok := strings.CutPrefix(h, "Bearer "); ok {
			return strings.TrimSpace(v)
		}
		return ""
	}
	// Nonced only, prefixed or bare: a raw token in a URL is written down everywhere it goes.
	if v := r.URL.Query().Get("token"); store.IsNonced(v) {
		return v
	}
	return ""
}

// rowsOf turns the projects a mint or an edit names, by slug, into rows. None is every project.
func (s *Server) rowsOf(w http.ResponseWriter, r *http.Request, asked []rowRequest) ([]store.TokenProject, bool) {
	ctx := r.Context()
	principal := principalOf(r).ID
	rows := make([]store.TokenProject, 0, len(asked))
	for _, a := range asked {
		// A row naming no project means the default one, as a URL naming none does.
		var p *store.Project
		var err error
		if slug := strings.TrimSpace(a.Project); slug != "" {
			p, err = s.store.ProjectBySlug(ctx, principal, slug)
		} else {
			p, err = s.store.DefaultProject(ctx, principal)
		}
		if err != nil {
			s.fail(w, r, err)
			return nil, false
		}
		rows = append(rows, store.TokenProject{ProjectID: p.ID, Scope: a.Scope})
	}
	return rows, true
}

// onlyRow is a scope alone, read the way minting reads one. On a token reaching one project it
// is that row's scope. On one reaching every project it confines the token inside the default
// project — as a scope alone does when a token is minted — and an empty one changes nothing,
// which comes back as no rows. One reaching several has no one row it could mean, and is told
// to send its projects.
func (s *Server) onlyRow(w http.ResponseWriter, r *http.Request, scope string) ([]rowRequest, bool) {
	tokens, err := s.store.Tokens(r.Context(), principalOf(r).ID)
	if err != nil {
		s.fail(w, r, err)
		return nil, false
	}
	for _, t := range tokens {
		if t.ID != r.PathValue("id") {
			continue
		}
		switch len(t.Projects) {
		case 0:
			if strings.TrimSpace(scope) == "" {
				return nil, true
			}
			return []rowRequest{{Project: "", Scope: scope}}, true
		case 1:
		default:
			refuse(w, http.StatusBadRequest, CodeInvalid,
				"This token reaches several projects, so a scope alone could mean any of them. Send projects.")
			return nil, false
		}
		p, err := s.store.ProjectByID(r.Context(), principalOf(r).ID, t.Projects[0].ProjectID)
		if err != nil {
			s.fail(w, r, err)
			return nil, false
		}
		return []rowRequest{{Project: p.Slug, Scope: scope}}, true
	}
	s.fail(w, r, store.NotFound("There is no such token."))
	return nil, false
}

// projectsByID loads every project the tokens name, deleted ones included.
func (s *Server) projectsByID(r *http.Request, tokens []*store.Token) (map[string]*store.Project, error) {
	out := map[string]*store.Project{}
	for _, t := range tokens {
		for _, row := range t.Projects {
			if out[row.ProjectID] != nil {
				continue
			}
			p, err := s.store.ProjectByID(r.Context(), principalOf(r).ID, row.ProjectID)
			if err != nil {
				return nil, err
			}
			out[row.ProjectID] = p
		}
	}
	return out, nil
}
