package api

import (
	"errors"
	"net"
	"net/http"
	"net/netip"
	"strings"
	"time"

	"taskio/internal/session"
	"taskio/internal/store"
)

type loginRequest struct {
	Username string `json:"username"`
	Password string `json:"password"`
}

// login checks a password and issues a cookie.
//
// Two buckets, with two different jobs. The global one bounds bcrypt, which at cost 12 on an
// unauthenticated endpoint is a CPU exhaustion vector before it is an authentication one. The
// per-username one stops somebody working through a password list against one account, which
// the global limit alone would only make them share with everybody else.
func (s *Server) login(w http.ResponseWriter, r *http.Request) {
	var req loginRequest
	if !decode(w, r, &req) {
		return
	}
	if !s.loginAll.allow("") {
		s.refused(r, "sign-in rate limited")
		refuse(w, http.StatusTooManyRequests, CodeRateLimited, "Too many sign-in attempts. Wait a minute.")
		return
	}
	if !s.loginUser.allow(strings.ToLower(req.Username)) {
		s.refused(r, "sign-in rate limited")
		refuse(w, http.StatusTooManyRequests, CodeRateLimited, "Too many sign-in attempts for that account. Wait a minute.")
		return
	}

	p, err := s.store.Authenticate(r.Context(), req.Username, req.Password)
	if err != nil {
		// One refusal for a wrong password and a missing account, in the log as on the wire.
		s.refused(r, "sign-in refused")
		refuse(w, http.StatusUnauthorized, CodeUnauthenticated, "That username and password do not match.")
		return
	}
	if err := s.sessions.Issue(r.Context(), w, r, p.ID); err != nil {
		s.fail(w, r, err)
		return
	}
	s.log.Info("signed in", "principal", p.ID)
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) logout(w http.ResponseWriter, r *http.Request) {
	if err := s.sessions.Revoke(r.Context(), w, r); err != nil {
		s.fail(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) me(w http.ResponseWriter, r *http.Request) {
	p := principalOf(r)
	writeJSON(w, http.StatusOK, map[string]any{
		"id":         p.ID,
		"username":   p.Username,
		"role":       p.Role,
		"created_at": p.CreatedAt.Unix(),
	})
}

// getInvite tells the acceptance page whether a link is live before somebody types a password
// into it. It reveals nothing but its own validity.
func (s *Server) getInvite(w http.ResponseWriter, r *http.Request) {
	inv, err := s.store.InviteByToken(r.Context(), r.PathValue("token"))
	if err != nil {
		s.refusedLink(r, err)
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"role":       inv.Role,
		"expires_at": inv.ExpiresAt.Unix(),
	})
}

type acceptRequest struct {
	Username string `json:"username"`
	Password string `json:"password"`
}

// acceptInvite spends a link and signs the new account in.
//
// Signing in immediately, because being shown a login form straight afterwards is asking
// somebody to prove something they just proved.
func (s *Server) acceptInvite(w http.ResponseWriter, r *http.Request) {
	var req acceptRequest
	if !decode(w, r, &req) {
		return
	}
	p, err := s.store.AcceptInvite(r.Context(), r.PathValue("token"), req.Username, req.Password)
	if err != nil {
		s.refusedLink(r, err)
		s.fail(w, r, err)
		return
	}
	if err := s.sessions.Issue(r.Context(), w, r, p.ID); err != nil {
		s.fail(w, r, err)
		return
	}
	s.log.Info("account created", "principal", p.ID, "role", p.Role)
	w.WriteHeader(http.StatusNoContent)
}

// requireSession admits a request that carries a live session, and nothing else.
//
// Applied at registration rather than inside a handler, so a handler cannot forget to check:
// one registered without this is visibly registered without it.
func (s *Server) requireSession(next http.HandlerFunc) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		sess, err := s.sessions.Resolve(r.Context(), w, r)
		if errors.Is(err, session.ErrNoSession) {
			// Never a redirect: a 302 to an HTML page is the least useful thing a fetch can
			// receive. The island reads this and navigates itself.
			refuse(w, http.StatusUnauthorized, CodeUnauthenticated, "Sign in first.")
			return
		}
		if err != nil {
			s.fail(w, r, err)
			return
		}
		p, err := s.store.PrincipalByID(r.Context(), sess.PrincipalID)
		if err != nil || p.DisabledAt != nil {
			s.sessions.Clear(w)
			refuse(w, http.StatusUnauthorized, CodeUnauthenticated, "Sign in first.")
			return
		}
		next.ServeHTTP(w, withPrincipal(r, p, sess))
	})
}

// requireAuth admits a session or a token.
//
// The two axes are decided at registration: a route registered with this is one an agent may
// reach, and one registered with requireSession is one only a browser may.
//
// A request carrying Authorization is a token request and the cookie is ignored entirely — one
// identity per request, decided by one rule, before any handler runs. Without that, a
// cross-site post from a page somebody is signed in to could be reclassified by a stray header.
//
// A room's token is refused here while its room reaches no task. Once the room is given some, its
// agents work on those as any other token does on its own.
func (s *Server) requireAuth(next http.HandlerFunc) http.Handler {
	return s.authed(next, taskRoute)
}

// requireRoom admits a session, or the token of an invitation to the room the path names. Only a
// room's own token: one for tasks reaches no room, and one for another room reaches this one no
// more than a stranger does.
func (s *Server) requireRoom(next http.HandlerFunc) http.Handler {
	return s.authed(next, roomRoute)
}

// requireEither admits what either of those does, for what a room's token may ask whatever its room
// reaches: a picture, which a room has as well as a task, and what it reaches. A room's token arrives
// here with a reach that may be empty, so the handler has to look.
func (s *Server) requireEither(next http.HandlerFunc) http.Handler {
	return s.authed(next, eitherRoute)
}

// Which tokens a route is for.
type routeKind int

const (
	taskRoute routeKind = iota
	roomRoute
	eitherRoute
)

func (s *Server) authed(next http.HandlerFunc, kind routeKind) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		presented := bearer(r)
		if presented == "" && r.Header.Get("Authorization") == "" {
			s.requireSession(next).ServeHTTP(w, r)
			return
		}
		if !s.tokenAuth.allow(s.clientOf(r)) {
			s.refused(r, "token rate limited")
			refuse(w, http.StatusTooManyRequests, CodeRateLimited, "Too many attempts. Wait a minute.")
			return
		}

		// Where it was used from, written down by the read that proves it.
		ctx := store.WithSeen(r.Context(), store.Seen{
			IP:    s.clientOf(r),
			Agent: r.UserAgent(),
		})
		tok, err := s.store.AuthenticateToken(ctx, presented)
		if err != nil {
			if refusal, ok := store.AsNonceRefusal(err); ok {
				// The log says which, for the value's own shape and timestamp only. It never
				// reads the token table, so it is no oracle for whether an id exists.
				s.refused(r, "token refused", "id", refusal.ID, "reason", refusal.Reason)
			} else if errors.Is(err, store.ErrTokenEnded) {
				// Not a refusal a ban counts: it proved a token this issued, so it is an agent that
				// has not noticed yet, asking again as fast as it is answered, and its address is as
				// likely as not the account's own.
				s.log.Info("token ended", "ip", s.clientOf(r))
				s.holdBack(r)
			} else {
				s.refused(r, "token refused")
			}
			refuse(w, http.StatusUnauthorized, CodeUnauthenticated, "That token is not one this accepts.")
			return
		}

		p, err := s.store.PrincipalByID(r.Context(), tok.PrincipalID)
		if err != nil || p.DisabledAt != nil {
			s.refused(r, "token refused", "reason", "account disabled")
			refuse(w, http.StatusUnauthorized, CodeUnauthenticated, "That token is not one this accepts.")
			return
		}
		switch {
		case kind == roomRoute && tok.RoomID == "":
			refuse(w, http.StatusForbidden, CodeForbidden, "That token reaches no room. A room gives an agent its own when it is invited.")
			return
		case kind == roomRoute && tok.RoomID != r.PathValue("id"):
			// Said as if there were no such room: what other rooms there are is not this
			// token's to learn.
			refuse(w, http.StatusNotFound, CodeNotFound, "There is no such room.")
			return
		}
		if tok.RoomID != "" && !s.roomOpen(w, r, tok, false) {
			return
		}
		reach, err := tok.Reach()
		if tok.RoomID != "" && kind != roomRoute {
			reach, err = s.store.RoomReach(r.Context(), tok.RoomID)
		}
		if err != nil {
			s.fail(w, r, err)
			return
		}
		if tok.RoomID != "" && kind == taskRoute && len(reach) == 0 {
			refuse(w, http.StatusForbidden, CodeForbidden,
				"This room reaches no tasks. Whoever invited you can let it, under Access in the room.")
			return
		}

		authed := contextWith(contextWith(r.Context(), ctxPrincipal, p), ctxReach, reach)
		r = r.WithContext(contextWith(authed, ctxToken, tok))
		next.ServeHTTP(w, r)
	})
}

// roomOpen reports whether a room's token still works, which is while its room is active, and
// answers the request when it does not.
//
// Closed rather than unauthenticated: an agent told 401 asks for another token, and one told the
// room is closed knows it is done. Nor is it written down as a refusal, which is what a ban counts:
// an agent following a room would be banned for the room having been closed.
//
// waited is that this request has been held already, by a room that was open when it came: it is told
// the moment that changes.
func (s *Server) roomOpen(w http.ResponseWriter, r *http.Request, tok *store.Token, waited bool) bool {
	active, err := s.store.RoomActive(r.Context(), tok.RoomID)
	if err != nil {
		s.fail(w, r, err)
		return false
	}
	if !active {
		if !waited {
			s.holdBack(r)
		}
		refuse(w, http.StatusGone, CodeRoomClosed, "That room is closed.")
	}
	return active
}

// holdBack makes somebody whose token is over wait to be told so.
//
// Every request counts against the limit on tokens before it is known whose it is, and going over
// that limit is written down as what a ban counts. An agent asking again the moment it is answered
// went over it in seconds. Asking no faster than it is answered, and answered this slowly, a few of
// them at one address stay under what the limit gives back.
func (s *Server) holdBack(r *http.Request) {
	select {
	case <-r.Context().Done():
	case <-time.After(s.hold):
	}
}

// refused writes down a refusal at the door, with who it came from, for fail2ban or anything
// like it to count. Before this a wrong password, a bad token and a guessed link left no line at
// all, and an address trying passwords all night was not in the log once.
//
// One shape, so a filter is one expression: level WARN, a fixed message, and the address first —
// msg="sign-in refused" ip=203.0.113.9. Never the username that was tried: it is sometimes a
// password typed into the wrong field, and a refusal for a missing account reads the same as one
// for a wrong password, here as on the wire.
func (s *Server) refused(r *http.Request, what string, attrs ...any) {
	s.log.Warn(what, append([]any{"ip", s.clientOf(r)}, attrs...)...)
}

// refusedLink counts a link that is not one of ours: an invitation or a recovery link somebody
// guessed or mangled. A recovery link that was ours, used or out of date, is a person, and not
// counted. A used invitation is not found at all, so it is; one press is far from a ban.
func (s *Server) refusedLink(r *http.Request, err error) {
	if errors.Is(err, store.ErrNotFound) {
		s.refused(r, "link refused")
	}
}

// clientOf is who the request came from: what the proxies in front say they accepted, or the peer.
//
// It is what the rate limiters bucket on and what a token records, so behind a proxy both were
// wrong in the same way — every caller sharing the proxy's address shares one bucket, and every
// token records the proxy.
//
// X-Forwarded-For is read only from a trusted peer, right to left: each proxy appends who it
// accepted, so the first hop that is not a trusted proxy is the caller, and everything left of it
// is whatever the caller sent. From any other peer it is the caller's own claim, and a fresh one
// per request is a fresh rate-limit bucket. X-Real-IP is never read, since a proxy that does not
// set it passes the caller's along.
func (s *Server) clientOf(r *http.Request) string {
	peer, ok := peerOf(r)
	if !ok {
		return r.RemoteAddr
	}
	trusted := s.cfg.TrustedProxies
	if !trusted.Trusts(peer) {
		return peer.String()
	}
	client := peer
	hops := strings.Split(strings.Join(r.Header.Values("X-Forwarded-For"), ","), ",")
	for i := len(hops) - 1; i >= 0; i-- {
		hop, err := netip.ParseAddr(strings.TrimSpace(hops[i]))
		if err != nil {
			break
		}
		client = hop.Unmap()
		if !trusted.Trusts(client) {
			break
		}
	}
	return client.String()
}

// peerOf is the address the connection itself came from.
func peerOf(r *http.Request) (netip.Addr, bool) {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	addr, err := netip.ParseAddr(host)
	if err != nil {
		return netip.Addr{}, false
	}
	return addr.Unmap(), true
}

// requireAdmin is requireSession and one more question.
func (s *Server) requireAdmin(next http.HandlerFunc) http.Handler {
	return s.requireSession(func(w http.ResponseWriter, r *http.Request) {
		if !principalOf(r).IsAdmin() {
			refuse(w, http.StatusForbidden, CodeForbidden, "That is an administrator's.")
			return
		}
		next(w, r)
	})
}

type ctxKey int

const (
	ctxPrincipal ctxKey = iota
	ctxSession
	ctxReach
	ctxStart
	ctxToken
)

func withPrincipal(r *http.Request, p *store.Principal, sess *store.Session) *http.Request {
	ctx := r.Context()
	ctx = contextWith(ctx, ctxPrincipal, p)
	ctx = contextWith(ctx, ctxSession, sess)
	return r.WithContext(ctx)
}

// tokenOf is the token a request came with, or nil when it came with a session.
func tokenOf(r *http.Request) *store.Token {
	tok, _ := r.Context().Value(ctxToken).(*store.Token)
	return tok
}

func principalOf(r *http.Request) *store.Principal {
	p, _ := r.Context().Value(ctxPrincipal).(*store.Principal)
	return p
}

func sessionOf(r *http.Request) *store.Session {
	sess, _ := r.Context().Value(ctxSession).(*store.Session)
	return sess
}
