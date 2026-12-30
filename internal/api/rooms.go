package api

import (
	"crypto/sha256"
	_ "embed"
	"encoding/hex"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"text/template"
	"time"

	"taskio/internal/store"
)

// roomWaitMax is the longest a read waits for something new. Under the minute a proxy gives an
// idle connection, and long enough that an agent asking in a loop asks a couple of times a
// minute while nothing is said.
const roomWaitMax = 30 * time.Second

// roomReadMax is the most messages one read returns. It says when there are more, and a reader asks
// again from the last one it was given.
const roomReadMax = 200

// roomBackMax is the most one read going back returns: a page of it, for somebody scrolling up.
const roomBackMax = 100

type roomBody struct {
	ID    string `json:"id"`
	Title string `json:"title"`
	// Note is what the account asks of every agent in it, or empty.
	Note      string `json:"note"`
	Status    string `json:"status"`
	CreatedAt int64  `json:"created_at"`
	ClosedAt  *int64 `json:"closed_at"`
	LastAt    *int64 `json:"last_at"`
	// Access is what its agents reach of the tasks, and empty when that is none.
	Access []roomAccessBody `json:"access"`
	// Unread is the account's, and left out for an agent.
	Unread *int `json:"unread,omitempty"`
	// ClearedTo is the account's, for a page to drop what it still has: the last message that went.
	ClearedTo int64 `json:"cleared_to,omitempty"`
	// Questions are what agents asked and the account has not answered, by number and oldest first. In
	// a list of rooms.
	Questions []int64 `json:"questions,omitempty"`
	// Agents is who is in it, for a room asked for by itself.
	Agents []roomAgentBody `json:"agents,omitempty"`
	// Muted is said to a muted agent, which is not told who is in it or what they are doing.
	Muted bool `json:"muted,omitempty"`
}

// roomAgentBody is an agent in a room, as the others in it see it.
type roomAgentBody struct {
	Name     string `json:"name"`
	Status   string `json:"status"`
	StatusAt *int64 `json:"status_at"`
	SeenAt   *int64 `json:"seen_at"`
	Muted    bool   `json:"muted"`
}

// statusesOf is a mark of what every agent but the reader is doing: the same for as long as none of
// them says otherwise, comes or goes. Not of when it was said, so saying the same again changes nothing.
func statusesOf(agents []store.RoomAgent, reader string) string {
	h := sha256.New()
	for _, a := range agents {
		if a.TokenID != reader {
			fmt.Fprintf(h, "%q %q %t\n", a.Name, a.Status, a.Muted)
		}
	}
	return hex.EncodeToString(h.Sum(nil))[:12]
}

func renderAgents(agents []store.RoomAgent) []roomAgentBody {
	out := make([]roomAgentBody, len(agents))
	for i, a := range agents {
		out[i] = roomAgentBody{Name: a.Name, Status: a.Status, StatusAt: unixPtr(a.StatusAt),
			SeenAt: unixPtr(a.SeenAt), Muted: a.Muted}
	}
	return out
}

// roomAccessBody is one project a room's agents reach, or one group in it.
type roomAccessBody struct {
	Project string `json:"project"`
	Name    string `json:"name"`
	// Group is null for the whole of the project.
	Group *roomGroupBody `json:"group"`
}

type roomGroupBody struct {
	ID   string   `json:"id"`
	Name string   `json:"name"`
	Tags []string `json:"tags"`
}

func renderAccess(access []store.RoomAccess) []roomAccessBody {
	out := make([]roomAccessBody, len(access))
	for i, a := range access {
		out[i] = roomAccessBody{Project: a.Project.Slug, Name: a.Project.Name}
		if a.Group != nil {
			out[i].Group = &roomGroupBody{ID: a.Group.ID, Name: a.Group.Name, Tags: a.Group.Tags}
		}
	}
	return out
}

func renderRoom(r *store.Room) roomBody {
	b := roomBody{ID: r.ID, Title: r.Title, Note: r.Note, Status: "active", CreatedAt: r.CreatedAt.Unix(),
		Access: renderAccess(r.Access), Unread: &r.Unread, ClearedTo: r.ClearedTo, Questions: r.Questions}
	if r.ClosedAt != nil {
		b.Status = "closed"
		at := r.ClosedAt.Unix()
		b.ClosedAt = &at
	}
	if r.LastAt != nil {
		at := r.LastAt.Unix()
		b.LastAt = &at
	}
	return b
}

type roomMessageBody struct {
	ID     int64  `json:"id"`
	Author string `json:"author"`
	// Agent is whether an invited agent said it, rather than the account.
	Agent     bool   `json:"agent"`
	Body      string `json:"body"`
	CreatedAt int64  `json:"created_at"`
	// Key is what the reader called it when it said it, and left out for anybody else.
	Key string `json:"key,omitempty"`
	// For is who it is for, by name, and left out when that is everybody.
	For []string `json:"for,omitempty"`
}

// renderRoomMessage is a message as a reader sees it, by the token it reads with, or empty for the
// account.
func renderRoomMessage(m *store.RoomMessage, reader string) roomMessageBody {
	b := roomMessageBody{
		ID:        m.ID,
		Author:    m.Author,
		Agent:     m.TokenID != "",
		Body:      m.Body,
		CreatedAt: m.CreatedAt.Unix(),
		For:       m.For,
	}
	if m.TokenID == reader {
		b.Key = m.Key
	}
	return b
}

// roomFail says a closed room is closed, rather than that a project was deleted, which is what a
// bare Gone would say.
func (s *Server) roomFail(w http.ResponseWriter, r *http.Request, err error) {
	if errors.Is(err, store.ErrGone) {
		refuse(w, http.StatusGone, CodeRoomClosed, sentence(err, "That room is closed."))
		return
	}
	s.fail(w, r, err)
}

func (s *Server) listRooms(w http.ResponseWriter, r *http.Request) {
	list, err := s.store.Rooms(r.Context(), principalOf(r).ID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	out := make([]roomBody, 0, len(list))
	for _, room := range list {
		out = append(out, renderRoom(room))
	}
	writeJSON(w, http.StatusOK, map[string]any{"rooms": out})
}

type roomRequest struct {
	Title *string `json:"title"`
	Note  *string `json:"note"`
	// Status is "active" or "closed".
	Status *string `json:"status"`
	// Access is what its agents are to reach of the tasks, all of it: a project by its slug, or a
	// group by its id.
	Access *[]struct {
		Project string `json:"project"`
		Group   string `json:"group"`
	} `json:"access"`
}

func (s *Server) createRoom(w http.ResponseWriter, r *http.Request) {
	var req roomRequest
	if !decode(w, r, &req) {
		return
	}
	title, note := "", ""
	if req.Title != nil {
		title = *req.Title
	}
	if req.Note != nil {
		note = *req.Note
	}
	room, err := s.store.CreateRoom(r.Context(), principalOf(r).ID, title, note)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, renderRoom(room))
}

// getRoom is a room as its reader sees it: the account any of its own, an agent its own. With who is
// in it and what each is doing, so an agent waiting on another can look rather than ask. Not for a
// muted one: a status is words another wrote, and it is told nothing.
func (s *Server) getRoom(w http.ResponseWriter, r *http.Request) {
	room, err := s.store.Room(r.Context(), principalOf(r).ID, r.PathValue("id"))
	if err != nil {
		s.fail(w, r, err)
		return
	}
	body := renderRoom(room)
	if tokenOf(r) != nil {
		body.Unread, body.ClearedTo = nil, 0
	}
	if isMuted(tokenOf(r)) {
		body.Muted = true
	} else {
		agents, err := s.store.RoomAgents(r.Context(), room.PrincipalID, room.ID)
		if err != nil {
			s.fail(w, r, err)
			return
		}
		body.Agents = renderAgents(agents)
	}
	writeJSON(w, http.StatusOK, body)
}

// readRoom is the account saying how far it has read, which its page does as it shows it.
func (s *Server) readRoom(w http.ResponseWriter, r *http.Request) {
	var req struct {
		To int64 `json:"to"`
	}
	if !decode(w, r, &req) {
		return
	}
	if err := s.store.ReadRoom(r.Context(), principalOf(r).ID, r.PathValue("id"), req.To); err != nil {
		s.fail(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// clearRoom deletes what was said in a room as far as a message, and leaves the room and who is in it.
func (s *Server) clearRoom(w http.ResponseWriter, r *http.Request) {
	var req struct {
		To int64 `json:"to"`
	}
	if !decode(w, r, &req) {
		return
	}
	if req.To < 1 {
		refuse(w, http.StatusBadRequest, CodeInvalid, "to is the last message to clear, by its id.")
		return
	}
	if err := s.store.ClearRoom(r.Context(), principalOf(r).ID, r.PathValue("id"), req.To); err != nil {
		s.fail(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// dismissQuestion puts aside something an agent asked, for the account not to be shown it as waiting.
func (s *Server) dismissQuestion(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("message"), 10, 64)
	if err != nil {
		refuse(w, http.StatusBadRequest, CodeInvalid, "A message is named by its id, a whole number.")
		return
	}
	if err := s.store.DismissQuestion(r.Context(), principalOf(r).ID, r.PathValue("id"), id); err != nil {
		s.fail(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) patchRoom(w http.ResponseWriter, r *http.Request) {
	var req roomRequest
	if !decode(w, r, &req) {
		return
	}
	change := store.RoomChange{Title: req.Title, Note: req.Note}
	if req.Status != nil {
		switch *req.Status {
		case "active":
			closed := false
			change.Closed = &closed
		case "closed":
			closed := true
			change.Closed = &closed
		default:
			refuse(w, http.StatusBadRequest, CodeInvalid, `A room's status is "active" or "closed".`)
			return
		}
	}
	if req.Access != nil {
		picks := make([]store.RoomAccessPick, 0, len(*req.Access))
		for _, a := range *req.Access {
			pick := store.RoomAccessPick{GroupID: a.Group}
			if a.Project != "" {
				p, err := s.store.ProjectBySlug(r.Context(), principalOf(r).ID, a.Project)
				if err != nil {
					s.fail(w, r, err)
					return
				}
				pick.ProjectID = p.ID
			}
			picks = append(picks, pick)
		}
		change.Access = &picks
	}
	room, err := s.store.UpdateRoom(r.Context(), principalOf(r).ID, r.PathValue("id"), change)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if req.Access != nil {
		s.log.Info("room access set", "principal", principalOf(r).ID, "room", room.ID, "parts", len(room.Access))
	}
	writeJSON(w, http.StatusOK, renderRoom(room))
}

func (s *Server) deleteRoom(w http.ResponseWriter, r *http.Request) {
	if err := s.store.DeleteRoom(r.Context(), principalOf(r).ID, r.PathValue("id")); err != nil {
		s.fail(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

/*
listRoomMessages is what was said after ?after=, oldest first; or with ?before=, the last of what was
said before it, which with nothing after the = is the last of everything.

With ?wait= it waits, up to that many seconds and never more than thirty, for something to be
said when there is nothing yet: an agent reads a room with a loop of plain requests, each one
answered the moment there is something to answer it with. Plain HTTP rather than a socket,
because an agent works in one-off commands, where curl is everywhere and a socket client is not.

An agent is told with each answer what the others are doing, and a wait does not end for that alone:
every one of them would be woken by each status, and one it set in turn would wake the rest. One that
is waiting on another asks with ?statuses=, the mark it was last given, and is answered once it is out
of date. A mark rather than a yes, or what changed between two reads would be missed.

With ?for=me what others say to each other does not end an agent's wait either. It is given with the
next that does, so nothing is skipped.
*/
func (s *Server) listRoomMessages(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	after, err := strconv.ParseInt(q.Get("after"), 10, 64)
	if q.Get("after") != "" && (err != nil || after < 0) {
		refuse(w, http.StatusBadRequest, CodeInvalid, "after is a message's id, a whole number.")
		return
	}
	back := q.Has("before")
	var before int64
	if v := q.Get("before"); v != "" {
		if before, err = strconv.ParseInt(v, 10, 64); err != nil || before < 1 {
			refuse(w, http.StatusBadRequest, CodeInvalid, "before is a message's id, a whole number.")
			return
		}
	}
	if back && (q.Has("after") || q.Has("wait") || q.Has("statuses") || q.Has("for")) {
		refuse(w, http.StatusBadRequest, CodeInvalid, "before goes back, so after, wait, statuses and for do not go with it.")
		return
	}
	forMe := q.Has("for")
	if forMe && (q.Get("for") != "me" || tokenOf(r) == nil) {
		refuse(w, http.StatusBadRequest, CodeInvalid, "for is only ever me, and an agent's to ask.")
		return
	}
	var wait time.Duration
	if v := q.Get("wait"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 0 {
			refuse(w, http.StatusBadRequest, CodeInvalid, "wait is a number of seconds.")
			return
		}
		wait = min(time.Duration(n)*time.Second, roomWaitMax)
	}
	principal := principalOf(r).ID
	room := r.PathValue("id")

	// Watched before the first read, so something said between that read and the wait is not
	// missed.
	var changes <-chan struct{}
	if wait > 0 {
		ch, stop := s.store.Watch(principal)
		defer stop()
		changes = ch
	}
	deadline := time.NewTimer(wait)
	defer deadline.Stop()
	reader := ""
	if tok := tokenOf(r); tok != nil {
		reader = tok.ID
	}
	muted := isMuted(tokenOf(r))
	for {
		// A muted agent is answered as in a room where nobody speaks, so it goes on listening. It
		// asks after the last message it was given, so once it is let speak it is given the rest.
		//
		// Either way one over is asked for, which is whether there are more.
		var list []*store.RoomMessage
		var err error
		switch {
		case muted:
		case back:
			list, err = s.store.RoomMessagesBefore(r.Context(), principal, room, before, roomBackMax+1)
		default:
			list, err = s.store.RoomMessages(r.Context(), principal, room, after, roomReadMax+1)
		}
		if err != nil {
			s.fail(w, r, err)
			return
		}
		// Not for a muted one: a status is words another wrote.
		var agents []store.RoomAgent
		statuses, turned := "", false
		if reader != "" && !muted && !back {
			if agents, err = s.store.RoomAgents(r.Context(), principal, room); err != nil {
				s.fail(w, r, err)
				return
			}
			statuses = statusesOf(agents, reader)
			turned = q.Has("statuses") && q.Get("statuses") != statuses
		}
		// All of it or none: what was said to others goes with what is for this one, which may be about
		// it. Cut short it is given whatever it is, since what is for this one may be past the cut.
		if forMe && !turned && len(list) <= roomReadMax && !saidTo(list, tokenOf(r)) {
			list = nil
		}
		if len(list) > 0 || turned || wait == 0 {
			// The one over is the oldest going back, and the newest going on.
			more := false
			if back && len(list) > roomBackMax {
				more, list = true, list[1:]
			} else if !back && len(list) > roomReadMax {
				more, list = true, list[:roomReadMax]
			}
			out := make([]roomMessageBody, 0, len(list))
			texts := make([]string, 0, len(list))
			for _, m := range list {
				out = append(out, renderRoomMessage(m, reader))
				texts = append(texts, m.Body)
			}
			body := map[string]any{"messages": out}
			if back || more {
				body["more"] = more
			}
			if muted {
				body["muted"] = true
			}
			if agents != nil {
				body["agents"] = renderAgents(agents)
				body["statuses"] = statuses
			}
			if turned {
				body["status_changed"] = true
			}
			// For drawing, which a browser does. Not for an agent: a message can name a picture the
			// room was never shown, and its size would be something said about it.
			if tokenOf(r) == nil {
				images, err := s.imagesIn(r, texts)
				if err != nil {
					s.fail(w, r, err)
					return
				}
				body["images"] = images
			}
			writeJSON(w, http.StatusOK, body)
			return
		}
		select {
		case <-r.Context().Done():
			// The reader left, or the server is stopping, which cancels every request it holds. Then
			// somebody is still there to be answered, and returning without a word is a 200 with
			// nothing in it: an answer that is neither a message nor the lack of one.
			writeJSON(w, http.StatusOK, map[string]any{"messages": []roomMessageBody{}})
			return
		case <-deadline.C:
			wait = 0
		case <-changes:
		}
		// Let in half a minute ago is not let in now: revoking and closing are changes, so they
		// wake this, and what is said after either is not this agent's to hear.
		if tok := tokenOf(r); tok != nil {
			now, err := s.store.TokenNow(r.Context(), principal, tok.ID)
			if err != nil {
				s.fail(w, r, err)
				return
			}
			if now == nil {
				refuse(w, http.StatusUnauthorized, CodeUnauthenticated, "That token is not one this accepts.")
				return
			}
			muted = isMuted(now)
			if !s.roomOpen(w, r, tok, true) {
				return
			}
		}
	}
}

func isMuted(tok *store.Token) bool { return tok != nil && tok.MutedAt != nil }

// saidTo is whether another said any of these to this agent, or to everybody.
func saidTo(list []*store.RoomMessage, tok *store.Token) bool {
	return slices.ContainsFunc(list, func(m *store.RoomMessage) bool {
		return m.TokenID != tok.ID && (len(m.For) == 0 || slices.Contains(m.For, tok.Label))
	})
}

// mayTalk reports whether an agent may say something, and answers the request when it is muted. Not
// a refusal a ban counts: its token is a good one, and it is to go on asking.
func (s *Server) mayTalk(w http.ResponseWriter, tok *store.Token) bool {
	if isMuted(tok) {
		refuse(w, http.StatusForbidden, CodeMuted,
			"You are muted in this room for now, and that was not said. Go on listening: when it ends you are given what you missed.")
		return false
	}
	return true
}

type roomMessageRequest struct {
	Body string `json:"body"`
	// Status is what an agent goes on to do, and saying something without one clears what it had.
	Status string `json:"status"`
	// Key is the sender's own name for it. Sent again under the same one, it is said once.
	Key string `json:"key"`
	// After is the last message the sender has read, to be given what was said since.
	After *int64 `json:"after"`
}

type roomSaidBody struct {
	roomMessageBody
	// Missed is what others said before it that the sender had not read, and left out when it did not
	// say what it had.
	Missed []roomMessageBody `json:"missed,omitzero"`
	// Away is which of those it is for are not there to read it.
	Away []roomAwayBody `json:"away,omitempty"`
}

type roomAwayBody struct {
	Name string `json:"name"`
	// SeenAt is when it was last heard from, and null for one that has not come yet.
	SeenAt *int64 `json:"seen_at"`
}

// postRoomMessage says something in a room, as the account or as the agent whose invitation's
// token it came with, under the name it was invited by.
func (s *Server) postRoomMessage(w http.ResponseWriter, r *http.Request) {
	var req roomMessageRequest
	if !decode(w, r, &req) {
		return
	}
	if req.After != nil && *req.After < 0 {
		refuse(w, http.StatusBadRequest, CodeInvalid, "after is a message's id, a whole number.")
		return
	}
	author, tokenID := principalOf(r).Username, ""
	if tok := tokenOf(r); tok != nil {
		if !s.mayTalk(w, tok) {
			return
		}
		author, tokenID = tok.Label, tok.ID
	} else if req.Status != "" {
		refuse(w, http.StatusForbidden, CodeForbidden, "A status is an agent's.")
		return
	}
	m, err := s.store.PostRoomMessage(r.Context(), principalOf(r).ID, r.PathValue("id"), store.RoomPost{
		Author: author, TokenID: tokenID, Body: req.Body, Status: req.Status, Key: req.Key,
	})
	if err != nil {
		s.roomFail(w, r, err)
		return
	}
	body := roomSaidBody{roomMessageBody: renderRoomMessage(m, tokenID)}
	if req.After != nil {
		missed, err := s.store.RoomMessagesMissed(r.Context(), principalOf(r).ID, m.RoomID, *req.After, m)
		if err != nil {
			s.roomFail(w, r, err)
			return
		}
		body.Missed = make([]roomMessageBody, 0, len(missed))
		for _, m := range missed {
			body.Missed = append(body.Missed, renderRoomMessage(m, tokenID))
		}
	}
	if len(m.For) > 0 {
		agents, err := s.store.RoomAgents(r.Context(), principalOf(r).ID, m.RoomID)
		if err != nil {
			s.roomFail(w, r, err)
			return
		}
		for _, a := range agents {
			if slices.Contains(m.For, a.Name) && a.Away(s.store.Now()) {
				body.Away = append(body.Away, roomAwayBody{Name: a.Name, SeenAt: unixPtr(a.SeenAt)})
			}
		}
	}
	writeJSON(w, http.StatusCreated, body)
}

type statusRequest struct {
	Text string `json:"text"`
}

// setStatus is an agent saying what it is doing, for the pill with its name on it. Beside the
// conversation rather than in it: "working on it" said as a message is one more to read past.
func (s *Server) setStatus(w http.ResponseWriter, r *http.Request) {
	tok := tokenOf(r)
	if tok == nil {
		refuse(w, http.StatusForbidden, CodeForbidden, "A status is an agent's.")
		return
	}
	if !s.mayTalk(w, tok) {
		return
	}
	var req statusRequest
	if !decode(w, r, &req) {
		return
	}
	if err := s.store.SetStatus(r.Context(), tok.PrincipalID, tok.ID, req.Text); err != nil {
		s.fail(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

type roomInviteRequest struct {
	// Name is what the agent is called in the room.
	Name string `json:"name"`
	// Again lets one of that name there already have the link, and its token stops working.
	Again bool `json:"again"`
}

// inviteToRoom makes a link that lets an agent into one room, as agent access does for a
// project: five minutes to open it, and a token that works while the room is active.
func (s *Server) inviteToRoom(w http.ResponseWriter, r *http.Request) {
	var req roomInviteRequest
	if !decode(w, r, &req) {
		return
	}
	code, invite, err := s.store.CreateRoomInvite(r.Context(), principalOf(r).ID, r.PathValue("id"), req.Name, req.Again)
	if err != nil {
		s.roomFail(w, r, err)
		return
	}
	s.log.Info("room invite issued", "principal", principalOf(r).ID, "token", invite.TokenID,
		"room", invite.Room.ID)
	writeJSON(w, http.StatusCreated, map[string]any{
		"url":        s.cfg.Link("/access/" + code),
		"token":      invite.TokenID,
		"expires_at": invite.LinkExpiresAt.Unix(),
	})
}

//go:embed room.md.tmpl
var roomText string

var roomTemplate = template.Must(template.New("room").Parse(roomText))

type roomPage struct {
	Base, Username, Token string
	LinkExpires           string
	RoomID, Title, Name   string
	// Back is that an agent of that name was there before, in another session.
	Back bool
	// Note is what the account asks of every agent in the room, or empty.
	Note string
	// Reach is what the room reaches of the tasks as the page is opened: none, a project, or a group
	// in one.
	Reach []roomReach
	// Query is what lists some of them, in the example.
	Query string
}

type roomReach struct {
	Project, Slug string
	// Group is its name, and Tags them as a sentence names them; both empty for the whole project.
	Group, Tags string
}

// roomMarkdown is the page a room's invitation opens.
func roomMarkdown(base string, inv *store.RoomInvite) string {
	page := roomPage{
		Base:        base,
		Username:    inv.Principal.Username,
		Token:       inv.Token,
		LinkExpires: inv.LinkExpiresAt.UTC().Format(time.RFC3339),
		RoomID:      inv.Room.ID,
		Title:       inv.Room.Title,
		Name:        inv.Name,
		Back:        inv.Back,
		Note:        inv.Room.Note,
	}
	for _, a := range inv.Room.Access {
		r := roomReach{Project: a.Project.Name, Slug: a.Project.Slug}
		if a.Group != nil {
			r.Group = a.Group.Name
			r.Tags = "`" + strings.Join(a.Group.Tags, "`, `") + "`"
		}
		page.Reach = append(page.Reach, r)
	}
	if len(page.Reach) > 0 {
		page.Query = "?project=" + page.Reach[0].Slug
	}
	var b strings.Builder
	if err := roomTemplate.Execute(&b, page); err != nil {
		return "This page could not be drawn: " + err.Error() + "\n"
	}
	return b.String()
}
