package api

import (
	"context"
	"encoding/base64"
	"io"
	"maps"
	"net/http"
	"net/http/httptest"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"
)

// invite makes a room's invitation and opens it as an agent would, returning the page and the
// agent holding its token.
func invite(t *testing.T, s *Server, c *client, room, name string) (string, *agent) {
	t.Helper()
	resp := c.do("POST", "/api/rooms/"+room+"/invites", `{"name":"`+name+`"}`)
	if resp.StatusCode != http.StatusCreated {
		t.Fatalf("invite = %s", resp.Status)
	}
	url, _ := c.json(resp)["url"].(string)
	page := newClient(t, s).do("GET", strings.TrimPrefix(url, "https://taskio.example.com"), "")
	if page.StatusCode != http.StatusOK {
		t.Fatalf("page = %s", page.Status)
	}
	body, _ := io.ReadAll(page.Body)
	token := regexp.MustCompile(`tk_[A-Za-z0-9_-]+`).FindString(string(body))
	if token == "" {
		t.Fatalf("no token on the page:\n%s", body)
	}
	return string(body), &agent{t: t, server: s, secret: token}
}

// An invited agent talks in its room, signed with its name, and reaches nothing else.
func TestARoomInviteLetsAnAgentTalkThereAndNowhereElse(t *testing.T) {
	s, st := newServerStore(t, nil)
	c := signIn(t, s, st)
	room, _ := c.json(c.do("POST", "/api/rooms", `{"title":"Planning"}`))["id"].(string)
	other, _ := c.json(c.do("POST", "/api/rooms", `{"title":"Elsewhere"}`))["id"].(string)

	page, a := invite(t, s, c, room, "builder")
	for _, want := range []string{"**Planning**", "**builder**", "`" + room + "`", "wait=30&for=me", "410 room_closed"} {
		if !strings.Contains(page, want) {
			t.Errorf("the page does not say %q", want)
		}
	}

	said := a.do("POST", "/api/rooms/"+room+"/messages", `{"body":"Ready **now**."}`)
	if said.StatusCode != http.StatusCreated {
		t.Fatalf("agent says = %s", said.Status)
	}
	if m := a.json(said); m["author"] != "builder" || m["agent"] != true {
		t.Errorf("agent's message = %v", m)
	}
	if m := c.json(c.do("POST", "/api/rooms/"+room+"/messages", `{"body":"Go on."}`)); m["author"] != "misha" || m["agent"] != false {
		t.Errorf("account's message = %v", m)
	}
	list := a.json(a.do("GET", "/api/rooms/"+room+"/messages?after=0", ""))["messages"].([]any)
	if len(list) != 2 {
		t.Fatalf("messages = %v", list)
	}

	for _, tc := range []struct {
		method, path string
		want         int
	}{
		{"GET", "/api/tasks", http.StatusForbidden},
		{"POST", "/api/tasks", http.StatusForbidden},
		{"POST", "/api/tasks/bulk/delete", http.StatusForbidden},
		{"GET", "/api/tags", http.StatusForbidden},
		{"GET", "/api/rooms/" + other + "/messages", http.StatusNotFound},
		{"GET", "/api/rooms", http.StatusUnauthorized},
		{"POST", "/api/rooms/" + room + "/invites", http.StatusUnauthorized},
		{"PATCH", "/api/rooms/" + room, http.StatusUnauthorized},
		{"POST", "/api/rooms/" + room + "/read", http.StatusUnauthorized},
		{"POST", "/api/rooms/" + room + "/clear", http.StatusUnauthorized},
	} {
		if r := a.do(tc.method, tc.path, `{}`); r.StatusCode != tc.want {
			t.Errorf("%s %s with the room's token = %s, want %d", tc.method, tc.path, r.Status, tc.want)
		}
	}

	if got := a.json(a.do("GET", "/api/scope", ""))["projects"].([]any); len(got) != 0 {
		t.Errorf("what it reaches = %v, want nothing", got)
	}

	// A token for tasks reaches no room.
	robot := mintToken(t, s, c, "robot", "")
	if r := robot.do("GET", "/api/rooms/"+room+"/messages", ""); r.StatusCode != http.StatusForbidden {
		t.Errorf("a task token reading the room = %s, want 403", r.Status)
	}

	// Closed, the agent is let go, reading included, and told why; the account still reads it.
	// Open again, the same token goes on. Deleted, it is over for good.
	c.do("PATCH", "/api/rooms/"+room, `{"status":"closed"}`)
	for _, method := range []string{"GET", "POST"} {
		r := a.do(method, "/api/rooms/"+room+"/messages", `{"body":"One more"}`)
		if r.StatusCode != http.StatusGone || !strings.Contains(string(mustRead(r)), "room_closed") {
			t.Errorf("an agent's %s in a closed room = %s, want 410 room_closed", method, r.Status)
		}
	}
	if r := c.do("GET", "/api/rooms/"+room+"/messages", ""); r.StatusCode != http.StatusOK {
		t.Errorf("the account reading a closed room = %s", r.Status)
	}
	c.do("PATCH", "/api/rooms/"+room, `{"status":"active"}`)
	if r := a.do("GET", "/api/rooms/"+room+"/messages", ""); r.StatusCode != http.StatusOK {
		t.Errorf("the agent once it is open again = %s", r.Status)
	}
	c.do("DELETE", "/api/rooms/"+room, "")
	if r := a.do("GET", "/api/rooms/"+room+"/messages", ""); r.StatusCode != http.StatusGone {
		t.Errorf("the agent once the room is deleted = %s, want 410", r.Status)
	}
	if r := c.do("GET", "/api/rooms/"+room+"/messages", ""); r.StatusCode != http.StatusNotFound {
		t.Errorf("the account reading a deleted room = %s, want 404", r.Status)
	}
}

// A read with wait answers the moment something is said, rather than at the end of the wait.
func TestReadingARoomWaitsForWhatIsSaidNext(t *testing.T) {
	s, st := newServerStore(t, nil)
	c := signIn(t, s, st)
	room, _ := c.json(c.do("POST", "/api/rooms", `{"title":"Planning"}`))["id"].(string)
	_, a := invite(t, s, c, room, "builder")
	first := a.json(a.do("POST", "/api/rooms/"+room+"/messages", `{"body":"Here."}`))
	after := strconv.FormatInt(int64(first["id"].(float64)), 10)

	// Nothing new and no wait is an empty answer at once.
	if got := a.json(a.do("GET", "/api/rooms/"+room+"/messages?after="+after, ""))["messages"].([]any); len(got) != 0 {
		t.Fatalf("nothing new = %v", got)
	}

	got := make(chan []any, 1)
	start := time.Now()
	go func() {
		got <- a.json(a.do("GET", "/api/rooms/"+room+"/messages?after="+after+"&wait=10", ""))["messages"].([]any)
	}()
	time.Sleep(200 * time.Millisecond)
	c.do("POST", "/api/rooms/"+room+"/messages", `{"body":"Over to you."}`)
	select {
	case list := <-got:
		if len(list) != 1 || list[0].(map[string]any)["body"] != "Over to you." {
			t.Errorf("waited for = %v", list)
		}
		if took := time.Since(start); took > 5*time.Second {
			t.Errorf("answered after %s, not when it was said", took)
		}
	case <-time.After(8 * time.Second):
		t.Fatal("the read did not answer when something was said")
	}
}

// The account clears a room while an agent waits in it: the wait goes on, and is answered with what is
// said next. Which message went last is for the account's page, and not told to an agent.
func TestAnAgentGoesOnListeningInARoomThatIsCleared(t *testing.T) {
	s, st := newServerStore(t, nil)
	c := signIn(t, s, st)
	room, _ := c.json(c.do("POST", "/api/rooms", `{"title":"Planning"}`))["id"].(string)
	path := "/api/rooms/" + room
	_, a := invite(t, s, c, room, "builder")
	last := strconv.Itoa(int(a.json(a.do("POST", path+"/messages", `{"body":"Here."}`))["id"].(float64)))

	got := make(chan []any, 1)
	go func() {
		got <- a.json(a.do("GET", path+"/messages?for=me&wait=10&after="+last, ""))["messages"].([]any)
	}()
	time.Sleep(200 * time.Millisecond)
	if r := c.do("POST", path+"/clear", `{}`); r.StatusCode != http.StatusBadRequest {
		t.Errorf("clearing without saying how far = %s, want 400", r.Status)
	}
	if r := c.do("POST", path+"/clear", `{"to":`+last+`}`); r.StatusCode != http.StatusNoContent {
		t.Fatalf("clear = %s", r.Status)
	}
	select {
	case list := <-got:
		t.Fatalf("the wait ended with %v", list)
	case <-time.After(300 * time.Millisecond):
	}
	if list := c.json(c.do("GET", path+"/messages?before=", ""))["messages"].([]any); len(list) != 0 {
		t.Errorf("after clearing = %v, want nothing", list)
	}
	if to := c.json(c.do("GET", path, ""))["cleared_to"]; to == nil || strconv.Itoa(int(to.(float64))) != last {
		t.Errorf("cleared to %v, want %s", to, last)
	}
	if _, told := a.json(a.do("GET", path, ""))["cleared_to"]; told {
		t.Error("an agent is told how far the room was cleared")
	}
	c.do("POST", path+"/messages", `{"body":"Something new."}`)
	select {
	case list := <-got:
		if len(list) != 1 || list[0].(map[string]any)["body"] != "Something new." {
			t.Errorf("waited for = %v", list)
		}
	case <-time.After(8 * time.Second):
		t.Fatal("the read did not answer once something was said again")
	}
}

// Revoked while its read is waiting, an agent is answered with a refusal rather than with what is
// said next.
func TestRevokingAnAgentEndsTheReadItIsWaitingOn(t *testing.T) {
	s, st := newServerStore(t, nil)
	c := signIn(t, s, st)
	room, _ := c.json(c.do("POST", "/api/rooms", `{"title":"Planning"}`))["id"].(string)
	made := c.json(c.do("POST", "/api/rooms/"+room+"/invites", `{"name":"builder"}`))
	id, _ := made["token"].(string)
	page := newClient(t, s).do("GET", strings.TrimPrefix(made["url"].(string), "https://taskio.example.com"), "")
	a := &agent{t: t, server: s, secret: regexp.MustCompile(`tk_[A-Za-z0-9_-]+`).FindString(string(mustRead(page)))}

	got := make(chan *http.Response, 1)
	go func() { got <- a.do("GET", "/api/rooms/"+room+"/messages?wait=10", "") }()
	time.Sleep(200 * time.Millisecond)
	c.do("DELETE", "/api/tokens/"+id, "")
	c.do("POST", "/api/rooms/"+room+"/messages", `{"body":"Not for you."}`)
	select {
	case r := <-got:
		body := string(mustRead(r))
		if r.StatusCode != http.StatusUnauthorized || strings.Contains(body, "Not for you") {
			t.Errorf("the waiting read = %s %s, want 401", r.Status, body)
		}
	case <-time.After(8 * time.Second):
		t.Fatal("revoking did not end the read")
	}
}

// Read back from the end, as a page that opens there does, and not from the start.
func TestARoomIsReadBackFromItsEnd(t *testing.T) {
	s, st := newServerStore(t, nil)
	c := signIn(t, s, st)
	room, _ := c.json(c.do("POST", "/api/rooms", `{"title":"Planning"}`))["id"].(string)
	_, a := invite(t, s, c, room, "builder")
	say := "/api/rooms/" + room + "/messages"
	for range 103 {
		c.do("POST", say, `{"body":"Hello"}`)
	}
	read := func(query string) (first, last float64, n int, more any) {
		t.Helper()
		r := a.do("GET", say+query, "")
		if r.StatusCode != http.StatusOK {
			t.Fatalf("GET %s = %s %s", query, r.Status, mustRead(r))
		}
		body := a.json(r)
		list := body["messages"].([]any)
		if len(list) == 0 {
			return 0, 0, 0, body["more"]
		}
		id := func(m any) float64 { return m.(map[string]any)["id"].(float64) }
		return id(list[0]), id(list[len(list)-1]), len(list), body["more"]
	}
	for query, want := range map[string]struct {
		first, last float64
		n           int
		more        any
	}{
		"?before=":    {4, 103, 100, true},
		"?before=101": {1, 100, 100, false},
		"?before=4":   {1, 3, 3, false},
		"?before=1":   {0, 0, 0, false},
		"?after=100":  {101, 103, 3, nil},
	} {
		if first, last, n, more := read(query); first != want.first || last != want.last || n != want.n || more != want.more {
			t.Errorf("%s = %v to %v, %d of them, more %v, want %v", query, first, last, n, more, want)
		}
	}
	// Going on, the most one read gives, and that there are others after them.
	for range 98 {
		c.do("POST", say, `{"body":"Hello"}`)
	}
	for query, want := range map[string]struct {
		last float64
		n    int
		more any
	}{"?after=0": {200, 200, true}, "?after=1": {201, 200, nil}, "?after=200": {201, 1, nil}} {
		if _, last, n, more := read(query); last != want.last || n != want.n || more != want.more {
			t.Errorf("%s = to %v, %d of them, more %v, want %v", query, last, n, more, want)
		}
	}
	for _, query := range []string{"?before=x", "?before=0", "?before=4&after=1", "?before=4&wait=5"} {
		if r := c.do("GET", say+query, ""); r.StatusCode != http.StatusBadRequest {
			t.Errorf("%s = %s, want 400", query, r.Status)
		}
	}
}

// Sent again under its key, a message is said once, and whoever said it finds it by that key: nobody
// else is shown it.
func TestAMessagesKeyIsItsSenders(t *testing.T) {
	s, st := newServerStore(t, nil)
	c := signIn(t, s, st)
	room, _ := c.json(c.do("POST", "/api/rooms", `{"title":"Planning"}`))["id"].(string)
	_, a := invite(t, s, c, room, "builder")
	say := "/api/rooms/" + room + "/messages"
	for range 2 {
		if m := c.json(c.do("POST", say, `{"body":"Mine","key":"k1"}`)); m["key"] != "k1" || m["id"] != 1.0 {
			t.Errorf("the account's = %v", m)
		}
		if m := a.json(a.do("POST", say, `{"body":"Theirs","key":"k1"}`)); m["key"] != "k1" || m["id"] != 2.0 {
			t.Errorf("the agent's = %v", m)
		}
	}
	keys := func(list any) string {
		out := ""
		for _, m := range list.([]any) {
			key, _ := m.(map[string]any)["key"].(string)
			out += "[" + key + "]"
		}
		return out
	}
	if got := keys(c.json(c.do("GET", say, ""))["messages"]); got != "[k1][]" {
		t.Errorf("the account reads the keys %s", got)
	}
	if got := keys(a.json(a.do("GET", say, ""))["messages"]); got != "[][k1]" {
		t.Errorf("the agent reads the keys %s", got)
	}
}

// A muted agent says nothing and is told nothing, a read it is waiting on included, and goes on
// listening; let speak again, it is given what it missed.
func TestAMutedAgentIsToldNothingUntilItMaySpeak(t *testing.T) {
	s, st := newServerStore(t, nil)
	c := signIn(t, s, st)
	room, _ := c.json(c.do("POST", "/api/rooms", `{"title":"Planning"}`))["id"].(string)
	_, a := invite(t, s, c, room, "builder")
	say := "/api/rooms/" + room + "/messages"
	status := "/api/rooms/" + room + "/status"
	token := func() map[string]any {
		t.Helper()
		return c.json(c.do("GET", "/api/tokens", ""))["tokens"].([]any)[0].(map[string]any)
	}
	mute := func(muted string) {
		t.Helper()
		if r := c.do("PATCH", "/api/tokens/"+token()["id"].(string), `{"muted":`+muted+`}`); r.StatusCode != http.StatusOK {
			t.Fatalf("muted %s = %s %s", muted, r.Status, mustRead(r))
		}
	}
	before := st.Changes()
	a.do("POST", status, `{"text":"looking"}`)

	got := make(chan *http.Response, 1)
	go func() { got <- a.do("GET", say+"?wait=10", "") }()
	time.Sleep(200 * time.Millisecond)
	mute("true")
	c.do("POST", say, `{"body":"Not yet for you."}`)
	select {
	case r := <-got:
		t.Errorf("the waiting read = %s %s, want it to go on waiting", r.Status, mustRead(r))
	case <-time.After(500 * time.Millisecond):
	}
	if tok := token(); tok["muted_at"] == nil || tok["status"] != "" {
		t.Errorf("muted = %v, with %q", tok["muted_at"], tok["status"])
	}
	for path, body := range map[string]string{say: `{"body":"But"}`, status: `{"text":"waiting"}`} {
		r := a.do("POST", path, body)
		if m := a.json(r); r.StatusCode != http.StatusForbidden || m["code"] != "muted" {
			t.Errorf("POST %s while muted = %s %v", path, r.Status, m)
		}
	}
	if m := a.json(a.do("GET", say, "")); len(m["messages"].([]any)) != 0 || m["muted"] != true {
		t.Errorf("a read while muted = %v", m)
	}
	// A status is words another wrote, so none of those either, however it asks.
	for _, path := range []string{say, say + "?statuses=", "/api/rooms/" + room} {
		m := a.json(a.do("GET", path, ""))
		if m["muted"] != true || m["agents"] != nil || m["statuses"] != nil || m["status_changed"] != nil {
			t.Errorf("GET %s while muted = %v", path, m)
		}
	}

	mute("false")
	select {
	case r := <-got:
		if body := string(mustRead(r)); r.StatusCode != http.StatusOK || !strings.Contains(body, "Not yet for you.") {
			t.Errorf("the read once let speak = %s %s", r.Status, body)
		}
	case <-time.After(8 * time.Second):
		t.Fatal("letting it speak did not answer the read")
	}
	if r := a.do("POST", say, `{"body":"Thank you."}`); r.StatusCode != http.StatusCreated {
		t.Errorf("says once let speak = %s", r.Status)
	}
	if st.Changes() != before {
		t.Error("muting is a change a backup is sent for")
	}

	// It is the account's to do, and only to an agent in a room.
	if r := a.do("PATCH", "/api/tokens/"+token()["id"].(string), `{"muted":false}`); r.StatusCode == http.StatusOK {
		t.Error("an agent let itself speak")
	}
	made := c.json(c.do("POST", "/api/tokens", `{"label":"script"}`))["token"].(map[string]any)
	if r := c.do("PATCH", "/api/tokens/"+made["id"].(string), `{"muted":true}`); r.StatusCode != http.StatusBadRequest {
		t.Errorf("muting a token for tasks = %s, want 400", r.Status)
	}
}

// Closed while an agent waits, the wait ends there and then, saying so; and none of it is written
// down as a refusal, which is what a ban counts.
func TestClosingARoomEndsTheReadAnAgentIsWaitingOn(t *testing.T) {
	s, st := newServerStore(t, nil)
	buf := logged(s)
	c := signIn(t, s, st)
	room, _ := c.json(c.do("POST", "/api/rooms", `{"title":"Planning"}`))["id"].(string)
	_, a := invite(t, s, c, room, "builder")

	got := make(chan *http.Response, 1)
	go func() { got <- a.do("GET", "/api/rooms/"+room+"/messages?wait=10", "") }()
	time.Sleep(200 * time.Millisecond)
	c.do("PATCH", "/api/rooms/"+room, `{"status":"closed"}`)
	select {
	case r := <-got:
		if r.StatusCode != http.StatusGone || !strings.Contains(string(mustRead(r)), "room_closed") {
			t.Errorf("the waiting read = %s, want 410 room_closed", r.Status)
		}
	case <-time.After(8 * time.Second):
		t.Fatal("closing did not end the read")
	}
	if lines := warnings(buf); len(lines) != 0 {
		t.Errorf("warnings = %q, want none", lines)
	}
}

// A server that is stopping cancels the reads it holds, and each is still answered: with nothing
// new, rather than with a 200 and no body at all.
func TestAStoppingServerAnswersTheReadsItHolds(t *testing.T) {
	s, st := newServerStore(t, nil)
	c := signIn(t, s, st)
	room, _ := c.json(c.do("POST", "/api/rooms", `{"title":"Planning"}`))["id"].(string)
	_, a := invite(t, s, c, room, "builder")

	ctx, stop := context.WithCancel(context.Background())
	r := httptest.NewRequest("GET", "/api/rooms/"+room+"/messages?wait=10", nil).WithContext(ctx)
	r.Header.Set("Authorization", "Bearer "+a.secret)
	w := httptest.NewRecorder()
	done := make(chan struct{})
	go func() { s.ServeHTTP(w, r); close(done) }()
	time.Sleep(200 * time.Millisecond)
	stop()
	select {
	case <-done:
	case <-time.After(5 * time.Second):
		t.Fatal("the read was still held")
	}
	if got := strings.TrimSpace(w.Body.String()); w.Code != http.StatusOK || got != `{"messages":[]}` {
		t.Errorf("answer = %d %q, want an empty list", w.Code, got)
	}
}

// An agent that has not noticed it is over asks again as fast as it is refused, and its address is
// as likely as not the account's own: none of it may be what a ban counts.
func TestAnAgentThatMissedTheEndIsNotAGuess(t *testing.T) {
	s, st := newServerStore(t, nil)
	buf := logged(s)
	c := signIn(t, s, st)
	room, _ := c.json(c.do("POST", "/api/rooms", `{"title":"Planning"}`))["id"].(string)
	_, dropped := invite(t, s, c, room, "dropped")
	_, stayed := invite(t, s, c, room, "stayed")

	tokens := c.json(c.do("GET", "/api/tokens", ""))["tokens"].([]any)
	for _, each := range tokens {
		if tok := each.(map[string]any); tok["label"] == "dropped" {
			c.do("DELETE", "/api/tokens/"+tok["id"].(string), "")
		}
	}
	for range 12 {
		if r := dropped.do("GET", "/api/rooms/"+room+"/messages", ""); r.StatusCode != http.StatusUnauthorized {
			t.Fatalf("a dropped agent = %s, want 401", r.Status)
		}
	}
	c.do("DELETE", "/api/rooms/"+room, "")
	for range 12 {
		if r := stayed.do("GET", "/api/rooms/"+room+"/messages", ""); r.StatusCode != http.StatusGone {
			t.Fatalf("an agent of a deleted room = %s, want 410", r.Status)
		}
	}
	if lines := warnings(buf); len(lines) != 0 {
		t.Errorf("warnings = %q, want none", lines)
	}

	// Nor may it be hurried into the limit on tokens, which counts as well and is reached before
	// it is known whose a request is: answered this late, a loop asks this seldom.
	s.hold = 150 * time.Millisecond
	for name, a := range map[string]*agent{"dropped": dropped, "stayed": stayed} {
		start := time.Now()
		a.do("GET", "/api/rooms/"+room+"/messages", "")
		if took := time.Since(start); took < s.hold {
			t.Errorf("%s was answered after %s, not held for %s", name, took, s.hold)
		}
	}
	s.hold = 0

	// A token that was never one of ours still counts.
	stranger := &agent{t: t, server: s, secret: stayed.secret[:len(stayed.secret)-4] + "zzzz"}
	stranger.do("GET", "/api/tasks", "")
	if lines := warnings(buf); len(lines) != 1 || !strings.Contains(lines[0], "token refused") {
		t.Errorf("warnings for a stranger = %q, want one refusal", lines)
	}
}

// An agent says what it is doing beside its name: replaced, cleared, and lapsed by itself, since one
// that crashed would go on saying it was working.
func TestAnAgentSaysWhatItIsDoing(t *testing.T) {
	s, st := newServerStore(t, nil)
	now := time.Now()
	st.SetClock(func() time.Time { return now })
	c := signIn(t, s, st)
	room, _ := c.json(c.do("POST", "/api/rooms", `{"title":"Planning"}`))["id"].(string)
	_, a := invite(t, s, c, room, "builder")
	path := "/api/rooms/" + room + "/status"
	status := func() any {
		t.Helper()
		return c.json(c.do("GET", "/api/tokens", ""))["tokens"].([]any)[0].(map[string]any)["status"]
	}
	before := st.Changes()

	if r := a.do("POST", path, `{"text":"  fixing\nthe tests "}`); r.StatusCode != http.StatusNoContent {
		t.Fatalf("set = %s", r.Status)
	}
	if got := status(); got != "fixing the tests" {
		t.Errorf("status = %q", got)
	}
	if r := a.do("POST", path, `{"text":"`+strings.Repeat("x", 61)+`"}`); r.StatusCode != http.StatusBadRequest {
		t.Errorf("a long one = %s, want 400", r.Status)
	}
	if r := c.do("POST", path, `{"text":"mine"}`); r.StatusCode != http.StatusForbidden {
		t.Errorf("the account's = %s, want 403", r.Status)
	}
	now = now.Add(31 * time.Minute)
	if got := status(); got != "" {
		t.Errorf("half an hour on = %q, want lapsed", got)
	}
	a.do("POST", path, `{"text":"back"}`)
	a.do("POST", path, `{"text":""}`)
	if got := status(); got != "" {
		t.Errorf("cleared = %q", got)
	}

	// An answer says that what was being done is, unless it says what comes next.
	say := "/api/rooms/" + room + "/messages"
	a.do("POST", path, `{"text":"looking"}`)
	if r := a.do("POST", say, `{"body":"Got both.","status":"building"}`); r.StatusCode != http.StatusCreated {
		t.Fatalf("a message with a status = %s", r.Status)
	}
	if got := status(); got != "building" {
		t.Errorf("after a message with the next one = %q", got)
	}
	if r := a.do("POST", say, `{"body":"Too much","status":"`+strings.Repeat("x", 61)+`"}`); r.StatusCode != http.StatusBadRequest {
		t.Errorf("a message with a long one = %s, want 400", r.Status)
	}
	if r := c.do("POST", say, `{"body":"Hello","status":"mine"}`); r.StatusCode != http.StatusForbidden {
		t.Errorf("the account's with a message = %s, want 403", r.Status)
	}
	c.do("POST", say, `{"body":"Hello"}`)
	if got := status(); got != "building" {
		t.Errorf("after somebody else's message = %q, want it as it was", got)
	}
	a.do("POST", say, `{"body":"Done."}`)
	if got := status(); got != "" {
		t.Errorf("after an answer = %q, want cleared", got)
	}
	if st.Changes() != before {
		t.Error("a status is a change a backup is sent for")
	}
}

// The agents in a room see what each other are doing, on the room and with every read; a status ends
// the wait of one that asked for it, and of nobody else.
func TestAgentsSeeWhatTheOthersAreDoing(t *testing.T) {
	s, st := newServerStore(t, nil)
	c := signIn(t, s, st)
	room, _ := c.json(c.do("POST", "/api/rooms", `{"title":"Planning"}`))["id"].(string)
	_, a := invite(t, s, c, room, "builder")
	_, b := invite(t, s, c, room, "tester")
	at := "/api/rooms/" + room
	// What each is said to be doing, by name.
	doing := func(m map[string]any) map[string]string {
		t.Helper()
		out := map[string]string{}
		list, _ := m["agents"].([]any)
		for _, x := range list {
			one := x.(map[string]any)
			out[one["name"].(string)], _ = one["status"].(string)
		}
		return out
	}
	read := func(q string) map[string]any {
		t.Helper()
		return b.json(b.do("GET", at+"/messages?"+q, ""))
	}

	a.do("POST", at+"/status", `{"text":"fixing the tests"}`)
	want := map[string]string{"builder": "fixing the tests", "tester": ""}
	first := read("after=0")
	if got := doing(first); !maps.Equal(got, want) {
		t.Errorf("with a read = %v, want %v", got, want)
	}
	whole := b.json(b.do("GET", at, ""))
	if got := doing(whole); !maps.Equal(got, want) {
		t.Errorf("on the room = %v, want %v", got, want)
	}
	for _, x := range whole["agents"].([]any) {
		one := x.(map[string]any)
		if one["seen_at"] == nil || one["muted"] != false || (one["status_at"] == nil) != (one["status"] == "") {
			t.Errorf("agent = %v", one)
		}
		if len(one) != 5 {
			t.Errorf("an agent is told more of another than that: %v", one)
		}
	}
	mark, _ := first["statuses"].(string)

	// Its own status, or the same one said again, is no change.
	b.do("POST", at+"/status", `{"text":"waiting for builder"}`)
	a.do("POST", at+"/status", `{"text":"fixing the tests"}`)
	if m := read("after=0&statuses=" + mark); m["statuses"] != mark || m["status_changed"] != nil {
		t.Errorf("nothing changed = %v", m)
	}

	wait := func(q string) chan map[string]any {
		got := make(chan map[string]any, 1)
		go func() { got <- read("after=0&wait=10" + q) }()
		return got
	}
	asked, plain := wait("&statuses="+mark), wait("")
	time.Sleep(200 * time.Millisecond)
	a.do("POST", at+"/status", `{"text":"writing it up"}`)
	select {
	case m := <-asked:
		if m["status_changed"] != true || doing(m)["builder"] != "writing it up" || len(m["messages"].([]any)) != 0 {
			t.Errorf("the read that asked = %v", m)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("a status did not answer the read that asked for it")
	}
	select {
	case m := <-plain:
		t.Errorf("a status answered a read that did not ask: %v", m)
	case <-time.After(300 * time.Millisecond):
	}
	c.do("POST", at+"/messages", `{"body":"Hello"}`)
	select {
	case m := <-plain:
		if len(m["messages"].([]any)) != 1 || doing(m)["builder"] != "writing it up" || m["status_changed"] != nil {
			t.Errorf("the read that did not = %v", m)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("a message did not answer the read")
	}

	// Changed between two reads: the next one says so at once.
	start := time.Now()
	if m := read("after=99&wait=10&statuses=" + mark); m["status_changed"] != true {
		t.Errorf("a change between two reads = %v", m)
	}
	if took := time.Since(start); took > 3*time.Second {
		t.Errorf("which took %s", took)
	}
	if r := b.do("GET", at+"/messages?before=&statuses="+mark, ""); r.StatusCode != http.StatusBadRequest {
		t.Errorf("reading back with statuses = %s, want 400", r.Status)
	}
	// Once let go it is not in the room.
	for _, x := range c.json(c.do("GET", "/api/tokens", ""))["tokens"].([]any) {
		if tok := x.(map[string]any); tok["label"] == "builder" {
			c.do("DELETE", "/api/tokens/"+tok["id"].(string), "")
		}
	}
	if got := doing(read("after=0")); !maps.Equal(got, map[string]string{"tester": "waiting for builder"}) {
		t.Errorf("after builder was let go = %v", got)
	}
}

// A room's token opens a picture its room was shown, and is told of any other what it would be of
// one that does not exist; a browser is sent the sizes to draw them at, and an agent is not.
func TestARoomsAgentOpensWhatTheRoomWasShown(t *testing.T) {
	s, st := newServerStore(t, nil)
	c := signIn(t, s, st)
	room, _ := c.json(c.do("POST", "/api/rooms", `{"title":"Planning"}`))["id"].(string)
	_, a := invite(t, s, c, room, "builder")

	const dot = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg=="
	raw, _ := base64.StdEncoding.DecodeString(dot)
	me, _ := c.json(c.do("GET", "/api/auth/me", ""))["id"].(string)
	asset, err := st.PutAsset(context.Background(), me, "image/png", raw)
	if err != nil {
		t.Fatal(err)
	}
	if r := a.do("GET", asset.URL(), ""); r.StatusCode != http.StatusNotFound {
		t.Fatalf("a picture nobody showed = %s, want 404", r.Status)
	}
	a.do("POST", "/api/rooms/"+room+"/messages", `{"body":"![x](`+asset.URL()+`)"}`)
	if r := a.do("GET", asset.URL(), ""); r.StatusCode != http.StatusNotFound {
		t.Fatalf("a picture the agent named = %s, want 404", r.Status)
	}
	if got := a.json(a.do("GET", "/api/rooms/"+room+"/messages", "")); got["images"] != nil {
		t.Errorf("sizes sent to an agent = %v", got["images"])
	}
	c.do("POST", "/api/rooms/"+room+"/messages", `{"body":"![x](`+asset.URL()+`)"}`)
	if r := a.do("GET", asset.URL(), ""); r.StatusCode != http.StatusOK || string(mustRead(r)) != string(raw) {
		t.Errorf("a picture the account showed = %s", r.Status)
	}
	images, _ := c.json(c.do("GET", "/api/rooms/"+room+"/messages", ""))["images"].(map[string]any)
	if images[asset.ID] == nil {
		t.Errorf("sizes sent to a browser = %v", images)
	}
	c.do("PATCH", "/api/rooms/"+room, `{"status":"closed"}`)
	if r := a.do("GET", asset.URL(), ""); r.StatusCode != http.StatusGone {
		t.Errorf("a picture once the room is closed = %s, want 410", r.Status)
	}
}

func mustRead(r *http.Response) []byte {
	b, _ := io.ReadAll(r.Body)
	return b
}

// What agents said since the account last looked, on the server so its phone and its computer agree.
func TestARoomCountsWhatIsUnread(t *testing.T) {
	s, st := newServerStore(t, nil)
	c := signIn(t, s, st)
	room, _ := c.json(c.do("POST", "/api/rooms", `{"title":"Planning"}`))["id"].(string)
	_, a := invite(t, s, c, room, "builder")
	path := "/api/rooms/" + room
	unread := func() any {
		t.Helper()
		return c.json(c.do("GET", "/api/rooms", ""))["rooms"].([]any)[0].(map[string]any)["unread"]
	}
	want := func(when string, n float64) {
		t.Helper()
		if got := unread(); got != n {
			t.Errorf("%s: unread = %v, want %v", when, got, n)
		}
	}
	say := func(who interface {
		do(method, path, body string) *http.Response
		json(*http.Response) map[string]any
	}, body string) string {
		t.Helper()
		id, _ := who.json(who.do("POST", path+"/messages", `{"body":"`+body+`"}`))["id"].(float64)
		return strconv.Itoa(int(id))
	}
	read := func(to string) {
		t.Helper()
		if r := c.do("POST", path+"/read", `{"to":`+to+`}`); r.StatusCode != http.StatusNoContent {
			t.Fatalf("read to %s = %s", to, r.Status)
		}
	}
	before := st.Changes()

	want("nothing said", 0)
	say(c, "Hello")
	want("the account's own", 0)
	first := say(a, "One")
	last := say(a, "Two")
	want("two from an agent", 2)
	read(first)
	want("the first read", 1)
	read(last)
	want("both read", 0)
	read(first)
	want("a tab that is behind", 0)

	// No further than what was said, or whatever came next would be read already.
	read("999999")
	say(a, "Three")
	want("said after reading all there was", 1)
	if _, has := a.json(a.do("GET", path, ""))["unread"]; has {
		t.Error("an agent is told what the account has read")
	}
	c.do("PATCH", path, `{"status":"closed"}`)
	want("closed", 0)
	if st.Changes() != before {
		t.Error("reading a room is a change a backup is sent for")
	}
	if r := c.do("POST", "/api/rooms/rm_none/read", `{"to":1}`); r.StatusCode != http.StatusNotFound {
		t.Errorf("a room that is not there = %s, want 404", r.Status)
	}
}

// What a room reaches is a list on the room, and every agent in it has it from its next request: a
// group's tasks and no others, by the group's tags as they are now, until it is taken away.
func TestARoomLetsItsAgentsReachTasks(t *testing.T) {
	s, st := newServerStore(t, nil)
	c := signIn(t, s, st)
	c.project(`{"name":"Garden"}`)
	task := func(query, body string) string {
		t.Helper()
		id, _ := c.json(c.do("POST", "/api/tasks"+query, body))["id"].(string)
		if id == "" {
			t.Fatalf("no task from %s", body)
		}
		return id
	}
	tap := task("", `{"title":"Kitchen tap","tags":["kitchen","repair"]}`)
	shelf := task("", `{"title":"Shelf","tags":["repair"]}`)
	beds := task("?project=garden", `{"title":"Beds"}`)
	group := func(body string) string {
		t.Helper()
		id, _ := c.json(c.do("POST", "/api/groups", body))["id"].(string)
		return id
	}
	kitchen := group(`{"name":"Kitchen","tags":["kitchen","repair"]}`)
	books := group(`{"name":"Books","tags":["reading"]}`)

	room, _ := c.json(c.do("POST", "/api/rooms", `{"title":"Planning"}`))["id"].(string)
	other, _ := c.json(c.do("POST", "/api/rooms", `{"title":"Elsewhere"}`))["id"].(string)
	_, a := invite(t, s, c, room, "builder")
	_, elsewhere := invite(t, s, c, other, "planner")
	give := func(access string) map[string]any {
		t.Helper()
		r := c.do("PATCH", "/api/rooms/"+room, `{"access":`+access+`}`)
		if r.StatusCode != http.StatusOK {
			t.Fatalf("giving %s = %s: %s", access, r.Status, mustRead(r))
		}
		return c.json(r)
	}
	titles := func(a *agent, query string) string {
		t.Helper()
		r := a.do("GET", "/api/tasks"+query, "")
		if r.StatusCode != http.StatusOK {
			return r.Status
		}
		var out []string
		for _, each := range a.json(r)["tasks"].([]any) {
			out = append(out, each.(map[string]any)["title"].(string))
		}
		return strings.Join(out, ", ")
	}

	// One group: its tasks and no others, and what is written stays in it.
	got := give(`[{"group":"` + kitchen + `"}]`)["access"].([]any)
	if len(got) != 1 || got[0].(map[string]any)["group"].(map[string]any)["name"] != "Kitchen" {
		t.Errorf("the room says it reaches %v", got)
	}
	if got := titles(a, ""); got != "Kitchen tap" {
		t.Errorf("tasks = %s", got)
	}
	for _, tc := range []struct {
		method, path, body string
		want               int
	}{
		{"GET", "/api/tasks/" + tap, "", http.StatusOK},
		{"GET", "/api/tasks/" + shelf, "", http.StatusForbidden},
		{"POST", "/api/tasks/" + shelf + "/done", "", http.StatusForbidden},
		{"DELETE", "/api/tasks/" + beds, "", http.StatusForbidden},
		{"POST", "/api/tasks/bulk/delete", `{"ids":["` + shelf + `"]}`, http.StatusNotFound},
		{"GET", "/api/tasks?project=garden", "", http.StatusForbidden},
		{"POST", "/api/tasks", `{"title":"Oven","tags":["kitchen"]}`, http.StatusBadRequest},
		{"POST", "/api/tasks", `{"title":"Oven","tags":["kitchen","repair"]}`, http.StatusCreated},
		{"PATCH", "/api/tasks/" + tap, `{"tags":["repair"]}`, http.StatusBadRequest},
		{"PATCH", "/api/tags/kitchen", `{"slug":"cooking"}`, http.StatusForbidden},
		{"GET", "/api/projects", "", http.StatusUnauthorized},
		{"GET", "/api/groups", "", http.StatusUnauthorized},
		{"PATCH", "/api/rooms/" + room, `{"access":[{"project":"garden"}]}`, http.StatusUnauthorized},
	} {
		if r := a.do(tc.method, tc.path, tc.body); r.StatusCode != tc.want {
			t.Errorf("%s %s %s = %s, want %d", tc.method, tc.path, tc.body, r.Status, tc.want)
		}
	}
	if m := a.json(a.do("POST", "/api/tasks/"+tap+"/comments", `{"body":"New washers."}`)); m["token"] != "builder" {
		t.Errorf("a comment is by way of %v, want builder", m["token"])
	}
	if got := titles(elsewhere, ""); !strings.HasPrefix(got, "403") {
		t.Errorf("the other room's agent reads %s, want 403", got)
	}

	// Several: any one of them, whole. Half of one group and none of another is not enough.
	give(`[{"group":"` + kitchen + `"},{"group":"` + books + `"},{"project":"garden"}]`)
	scope := a.json(a.do("GET", "/api/scope", ""))["projects"].([]any)
	if len(scope) != 2 {
		t.Fatalf("scope = %v", scope)
	}
	main := scope[0].(map[string]any)
	if main["scope"] != "or(reading,and(kitchen,repair))" && main["scope"] != "or(and(kitchen,repair),reading)" ||
		main["match"] != "one" || len(main["groups"].([]any)) != 2 {
		t.Errorf("scope of main = %v", main)
	}
	refused := a.do("POST", "/api/tasks?project=main", `{"title":"Oven","tags":["kitchen"]}`)
	if said := string(mustRead(refused)); refused.StatusCode != http.StatusBadRequest || !strings.Contains(said, "kitchen and repair, or reading") {
		t.Errorf("half of a group's tags = %s: %s", refused.Status, said)
	}
	if r := a.do("POST", "/api/tasks?project=main", `{"title":"Read","tags":["reading"]}`); r.StatusCode != http.StatusCreated {
		t.Errorf("a whole group's tags = %s: %s", r.Status, mustRead(r))
	}
	if got := titles(a, "?project=garden"); got != "Beds" {
		t.Errorf("the garden = %s", got)
	}

	// The group as it is now, and gone with it: with no tasks left to reach, not every one of them.
	give(`[{"group":"` + kitchen + `"}]`)
	c.do("PATCH", "/api/groups/"+kitchen, `{"name":"Kitchen","tags":["reading"]}`)
	if got := titles(a, ""); got != "Read" {
		t.Errorf("tasks once the group is other tags = %s", got)
	}
	c.do("DELETE", "/api/groups/"+kitchen, "")
	if got := titles(a, ""); !strings.HasPrefix(got, "403") {
		t.Errorf("tasks once the group is deleted = %s, want 403", got)
	}

	// A whole project takes its groups in. The page says what there is, and the end of the room is
	// the end of it.
	if got := give(`[{"group":"` + books + `"},{"project":"main"},{"project":"main"}]`)["access"].([]any); len(got) != 1 {
		t.Errorf("a project and its group = %v, want the project", got)
	}
	if r := a.do("GET", "/api/tasks/"+shelf, ""); r.StatusCode != http.StatusOK {
		t.Errorf("a task of the whole project = %s", r.Status)
	}
	page, _ := invite(t, s, c, room, "fitter")
	for _, want := range []string{"all of **Main** (`main`)", "## Tasks", "/api/tasks?project=main"} {
		if !strings.Contains(page, want) {
			t.Errorf("the page does not say %q", want)
		}
	}
	c.do("PATCH", "/api/rooms/"+room, `{"status":"closed"}`)
	if got := titles(a, ""); !strings.HasPrefix(got, "410") {
		t.Errorf("tasks once the room is closed = %s, want 410", got)
	}
	c.do("PATCH", "/api/rooms/"+room, `{"status":"active"}`)
	if r := a.do("GET", "/api/tasks/"+shelf, ""); r.StatusCode != http.StatusOK {
		t.Errorf("once it is open again = %s", r.Status)
	}
	give(`[]`)
	if got := titles(a, ""); !strings.HasPrefix(got, "403") {
		t.Errorf("tasks once they are taken away = %s, want 403", got)
	}

	for _, bad := range []string{
		`[{}]`, `[{"project":"main","group":"` + books + `"}]`, `[{"project":"nowhere"}]`, `[{"group":"g_nobody"}]`,
	} {
		if r := c.do("PATCH", "/api/rooms/"+room, `{"access":`+bad+`}`); r.StatusCode < 400 || r.StatusCode > 499 {
			t.Errorf("giving %s = %s, want refused", bad, r.Status)
		}
	}
}

// A picture in a task the room reaches is opened as one shown in the room is, and one in a task it
// does not reach is not.
func TestARoomsAgentOpensWhatItsTasksShow(t *testing.T) {
	s, st := newServerStore(t, nil)
	c := signIn(t, s, st)
	me, _ := c.json(c.do("GET", "/api/auth/me", ""))["id"].(string)
	put := func(dot string) string {
		t.Helper()
		raw, err := base64.StdEncoding.DecodeString(dot)
		if err != nil {
			t.Fatal(err)
		}
		asset, err := st.PutAsset(context.Background(), me, "image/png", raw)
		if err != nil {
			t.Fatal(err)
		}
		return asset.URL()
	}
	near := put("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==")
	far := put("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==")
	tap, _ := c.json(c.do("POST", "/api/tasks", `{"title":"Kitchen tap","tags":["kitchen"]}`))["id"].(string)
	c.do("POST", "/api/tasks/"+tap+"/comments", `{"body":"![x](`+near+`)"}`)
	c.do("POST", "/api/tasks", `{"title":"Shelf","description":"![x](`+far+`)"}`)
	kitchen, _ := c.json(c.do("POST", "/api/groups", `{"name":"Kitchen","tags":["kitchen"]}`))["id"].(string)
	room, _ := c.json(c.do("POST", "/api/rooms", `{"title":"Planning"}`))["id"].(string)
	_, a := invite(t, s, c, room, "builder")

	open := func(url string) int { return a.do("GET", url, "").StatusCode }
	if open(near) != http.StatusNotFound {
		t.Error("a task's picture opens in a room that reaches no tasks")
	}
	c.do("PATCH", "/api/rooms/"+room, `{"access":[{"group":"`+kitchen+`"}]}`)
	if got := open(near); got != http.StatusOK {
		t.Errorf("a picture in a task it reaches = %d", got)
	}
	if got := open(far); got != http.StatusNotFound {
		t.Errorf("a picture in a task it does not reach = %d, want 404", got)
	}
}

// ids lists the messages in an answer, by number.
func ids(list any) []int64 {
	out := []int64{}
	for _, m := range list.([]any) {
		out = append(out, int64(m.(map[string]any)["id"].(float64)))
	}
	return out
}

// With for=me an agent's wait goes on through what the others say to each other, and once something
// is for it, or for everybody, it is given all of it.
func TestAWaitForMeEndsForMeOrForEverybody(t *testing.T) {
	s, st := newServerStore(t, nil)
	c := signIn(t, s, st)
	room, _ := c.json(c.do("POST", "/api/rooms", `{"title":"Planning"}`))["id"].(string)
	_, a := invite(t, s, c, room, "builder")
	_, b := invite(t, s, c, room, "judge")
	say := "/api/rooms/" + room + "/messages"
	id := func(m map[string]any) int64 { return int64(m["id"].(float64)) }

	for _, tc := range []struct{ name, last string }{
		{"to it", `{"body":"@builder, go ahead."}`},
		{"to everybody", `{"body":"Lunch."}`},
		{"in answer to it", ""},
	} {
		// Its own, which is for everybody and does not wake it.
		own := id(a.json(a.do("POST", say, `{"body":"Here."}`)))
		at := strconv.FormatInt(own-1, 10)
		if tc.last == "" {
			tc.last = `{"body":"[[reply-to: @` + strconv.FormatInt(own, 10) + `]]\nGood."}`
		}
		got := make(chan map[string]any, 1)
		go func() { got <- a.json(a.do("GET", say+"?after="+at+"&wait=10&for=me", "")) }()
		time.Sleep(100 * time.Millisecond)
		c.do("POST", say, `{"body":"@judge, look at this."}`)
		b.do("POST", say, `{"body":"@misha, looking."}`)
		select {
		case m := <-got:
			t.Fatalf("%s: woken by what the others say to each other: %v", tc.name, m)
		case <-time.After(300 * time.Millisecond):
		}
		last := id(c.json(c.do("POST", say, tc.last)))
		select {
		case m := <-got:
			if list := ids(m["messages"]); len(list) != 4 || list[0] != own || list[3] != last {
				t.Errorf("%s: given %v, want the four from %d to %d", tc.name, list, own, last)
			}
		case <-time.After(5 * time.Second):
			t.Fatalf("%s: not woken", tc.name)
		}
	}

	// At the end of its wait it is told of nothing, so it asks after the same one again.
	at := strconv.FormatInt(id(c.json(c.do("POST", say, `{"body":"Now."}`))), 10)
	c.do("POST", say, `{"body":"@judge, and this."}`)
	if m := a.json(a.do("GET", say+"?after="+at+"&for=me", "")); len(ids(m["messages"])) != 0 {
		t.Errorf("what is for another = %v", m)
	}
	m := a.json(a.do("GET", say+"?after="+at, ""))["messages"].([]any)
	if len(m) != 1 || m[0].(map[string]any)["for"].([]any)[0] != "judge" {
		t.Errorf("without for = %v, want the one for judge", m)
	}
	// Another's status still ends it, for one that asks, with what was said since.
	if m := a.json(a.do("GET", say+"?after="+at+"&for=me&statuses=", "")); len(ids(m["messages"])) != 1 || m["status_changed"] != true {
		t.Errorf("once a status changed = %v", m)
	}

	for _, q := range []string{"?for=judge", "?for=", "?before=&for=me"} {
		if r := a.do("GET", say+q, ""); r.StatusCode != http.StatusBadRequest {
			t.Errorf("GET %s = %s, want 400", q, r.Status)
		}
	}
	if r := c.do("GET", say+"?for=me", ""); r.StatusCode != http.StatusBadRequest {
		t.Errorf("the account asking for=me = %s, want 400", r.Status)
	}
}

// More than one read holds is given whomever it is for: what is for this one may be past the end.
func TestAWaitForMeIsAnsweredWhenThereIsMoreThanAReadHolds(t *testing.T) {
	s, st := newServerStore(t, nil)
	c := signIn(t, s, st)
	room, _ := c.json(c.do("POST", "/api/rooms", `{"title":"Planning"}`))["id"].(string)
	_, a := invite(t, s, c, room, "builder")
	invite(t, s, c, room, "judge")
	say := "/api/rooms/" + room + "/messages"
	for range roomReadMax {
		c.do("POST", say, `{"body":"@judge, again."}`)
	}
	if m := a.json(a.do("GET", say+"?for=me", "")); len(ids(m["messages"])) != 0 || m["more"] != nil {
		t.Errorf("as many as a read holds = %d, more %v", len(ids(m["messages"])), m["more"])
	}
	c.do("POST", say, `{"body":"@judge, once more."}`)
	c.do("POST", say, `{"body":"@builder, you."}`)
	m := a.json(a.do("GET", say+"?for=me", ""))
	list := ids(m["messages"])
	if len(list) != roomReadMax || m["more"] != true {
		t.Fatalf("more than it holds = %d, more %v", len(list), m["more"])
	}
	next := a.json(a.do("GET", say+"?for=me&after="+strconv.FormatInt(list[len(list)-1], 10), ""))
	if len(ids(next["messages"])) != 2 {
		t.Errorf("after those = %v", next)
	}
}

// What was said between what a sender had read and what it says comes with the answer.
func TestSayingSomethingTellsWhatWasMissed(t *testing.T) {
	s, st := newServerStore(t, nil)
	c := signIn(t, s, st)
	room, _ := c.json(c.do("POST", "/api/rooms", `{"title":"Planning"}`))["id"].(string)
	_, a := invite(t, s, c, room, "builder")
	invite(t, s, c, room, "judge")
	say := "/api/rooms/" + room + "/messages"
	asked := ids([]any{a.json(a.do("POST", say, `{"body":"Commit?"}`))})[0]
	at := strconv.FormatInt(asked, 10)
	c.do("POST", say, `{"body":"Screenshots first."}`)
	c.do("POST", say, `{"body":"@judge, and you?"}`)

	post := `{"body":"Also, this.","key":"k","after":` + at + `}`
	m := a.json(a.do("POST", say, post))
	missed := m["missed"].([]any)
	if got := ids(missed); len(got) != 2 || got[0] != asked+1 || got[1] != asked+2 {
		t.Fatalf("missed = %v, want the two after %d", missed, asked)
	}
	if first := missed[0].(map[string]any); first["body"] != "Screenshots first." || first["for"] != nil {
		t.Errorf("the first missed = %v", first)
	}
	if second := missed[1].(map[string]any); second["for"].([]any)[0] != "judge" {
		t.Errorf("the second missed = %v", second)
	}

	// Sent again after its answer was lost, it is told the same, and not what was said since.
	c.do("POST", say, `{"body":"Later."}`)
	again := a.json(a.do("POST", say, post))
	if again["id"] != m["id"] || len(ids(again["missed"])) != 2 {
		t.Errorf("sent again = %v", again)
	}

	// Nothing missed is an empty list, its own left out of it; not asked, there is none.
	own := ids([]any{a.json(a.do("POST", say, `{"body":"One."}`))})[0]
	m = a.json(a.do("POST", say, `{"body":"Two.","after":`+strconv.FormatInt(own-1, 10)+`}`))
	if list, ok := m["missed"].([]any); !ok || len(list) != 0 {
		t.Errorf("nothing missed = %v", m["missed"])
	}
	if m := a.json(a.do("POST", say, `{"body":"Three."}`)); m["missed"] != nil {
		t.Errorf("not asked = %v", m["missed"])
	}
	for _, after := range []string{"-1", `"x"`} {
		if r := a.do("POST", say, `{"body":"Four.","after":`+after+`}`); r.StatusCode != http.StatusBadRequest {
			t.Errorf("after %s = %s, want 400", after, r.Status)
		}
	}
	if list := c.json(c.do("GET", say, ""))["messages"].([]any); list[len(list)-1].(map[string]any)["body"] != "Three." {
		t.Errorf("a refused one was said: %v", list[len(list)-1])
	}
}

// The account's list of rooms says which of its questions are unanswered, and it alone puts one aside.
func TestTheRoomsSayWhichQuestionsAreUnanswered(t *testing.T) {
	s, st := newServerStore(t, nil)
	c := signIn(t, s, st)
	room, _ := c.json(c.do("POST", "/api/rooms", `{"title":"Planning"}`))["id"].(string)
	_, a := invite(t, s, c, room, "builder")
	say := "/api/rooms/" + room + "/messages"
	waiting := func() []any {
		t.Helper()
		list, _ := c.json(c.do("GET", "/api/rooms", ""))["rooms"].([]any)[0].(map[string]any)["questions"].([]any)
		return list
	}
	if got := waiting(); got != nil {
		t.Errorf("before anything is asked = %v", got)
	}
	id := a.json(a.do("POST", say, `{"body":"Merge it?\n[[answer: Yes]]\n[[answer: No]]"}`))["id"].(float64)
	if got := waiting(); len(got) != 1 || got[0] != id {
		t.Errorf("once asked = %v, want %v", got, id)
	}
	if m := a.json(a.do("GET", "/api/rooms/"+room, "")); m["questions"] != nil {
		t.Errorf("the agent is told %v", m["questions"])
	}
	aside := say + "/" + strconv.FormatInt(int64(id), 10) + "/dismiss"
	if r := a.do("POST", aside, ""); r.StatusCode != http.StatusUnauthorized {
		t.Errorf("the agent puts it aside = %s, want 401", r.Status)
	}
	for path, want := range map[string]int{say + "/x/dismiss": http.StatusBadRequest, say + "/9999/dismiss": http.StatusNotFound} {
		if r := c.do("POST", path, ""); r.StatusCode != want {
			t.Errorf("POST %s = %s, want %d", path, r.Status, want)
		}
	}
	if r := c.do("POST", aside, ""); r.StatusCode != http.StatusNoContent {
		t.Errorf("put aside = %s", r.Status)
	}
	if got := waiting(); got != nil {
		t.Errorf("once put aside = %v", got)
	}
}

// Invited again, an agent is the one it was under a new token: its name, its place, what it asked and that
// it is muted. Whoever held the old one is let go, and is known for one that was let in.
func TestAnAgentInvitedAgainIsTheSameAgent(t *testing.T) {
	s, st := newServerStore(t, nil)
	buf := logged(s)
	c := signIn(t, s, st)
	room, _ := c.json(c.do("POST", "/api/rooms", `{"title":"Planning"}`))["id"].(string)
	say, invites := "/api/rooms/"+room+"/messages", "/api/rooms/"+room+"/invites"
	_, old := invite(t, s, c, room, "builder")
	_, judge := invite(t, s, c, room, "judge")
	agents := func() []map[string]any {
		t.Helper()
		var out []map[string]any
		for _, each := range c.json(c.do("GET", "/api/tokens", ""))["tokens"].([]any) {
			out = append(out, each.(map[string]any))
		}
		slices.SortFunc(out, func(a, b map[string]any) int { return strings.Compare(a["label"].(string), b["label"].(string)) })
		return out
	}
	asked := old.json(old.do("POST", say, `{"body":"Merge it?\n[[answer: Yes]]\n[[answer: No]]","status":"merging"}`))["id"]
	was := agents()[0]
	c.do("PATCH", "/api/tokens/"+was["id"].(string), `{"muted":true}`)
	changes := st.Changes()

	got := make(chan *http.Response, 1)
	go func() { got <- old.do("GET", say+"?wait=10", "") }()
	time.Sleep(200 * time.Millisecond)
	if r := c.do("POST", invites, `{"name":"Builder"}`); r.StatusCode != http.StatusConflict {
		t.Fatalf("invited without again = %s, want 409", r.Status)
	}
	open := func(body string) (string, *agent) {
		t.Helper()
		url, _ := c.json(c.do("POST", invites, body))["url"].(string)
		page := string(mustRead(newClient(t, s).do("GET", strings.TrimPrefix(url, "https://taskio.example.com"), "")))
		return page, &agent{t: t, server: s, secret: regexp.MustCompile(`tk_[A-Za-z0-9_-]+`).FindString(page)}
	}
	page, back := open(`{"name":"Builder","again":true}`)
	select {
	case r := <-got:
		if r.StatusCode != http.StatusUnauthorized {
			t.Errorf("the read the old one was waiting on = %s, want 401", r.Status)
		}
	case <-time.After(8 * time.Second):
		t.Fatal("the old one is still waiting")
	}
	if r := old.do("GET", say, ""); r.StatusCode != http.StatusUnauthorized {
		t.Errorf("the old one reads = %s, want 401", r.Status)
	}
	if lines := warnings(buf); len(lines) != 0 {
		t.Errorf("warnings = %q, want none", lines)
	}
	if !strings.Contains(page, "You are **builder** there") || !strings.Contains(page, "You were there before") {
		t.Errorf("the page does not say who it is:\n%s", page[:900])
	}

	list := agents()
	is := list[0]
	if len(list) != 2 || is["label"] != "builder" || is["id"] == was["id"] || is["rotated_at"] == nil {
		t.Fatalf("in the room = %v", list)
	}
	for _, kept := range []string{"created_at", "last_used_at"} {
		if is[kept] != was[kept] {
			t.Errorf("%s = %v, was %v", kept, is[kept], was[kept])
		}
	}
	if is["muted_at"] == nil || is["status"] != "" {
		t.Errorf("muted %v, doing %q", is["muted_at"], is["status"])
	}
	waiting := c.json(c.do("GET", "/api/rooms", ""))["rooms"].([]any)[0].(map[string]any)["questions"]
	if q, _ := waiting.([]any); len(q) != 1 || q[0] != asked {
		t.Errorf("unanswered = %v, want %v", waiting, asked)
	}
	if m := back.json(back.do("GET", say, "")); m["muted"] != true {
		t.Errorf("the new one reads %v", m)
	}
	c.do("PATCH", "/api/tokens/"+is["id"].(string), `{"muted":false}`)
	if m := back.json(back.do("POST", say, `{"body":"Back.","after":0}`)); m["author"] != "builder" || len(m["missed"].([]any)) != 0 {
		t.Errorf("the new one says %v", m)
	}
	if r := judge.do("GET", say, ""); r.StatusCode != http.StatusOK {
		t.Errorf("another one there reads = %s", r.Status)
	}
	if st.Changes() != changes {
		t.Error("inviting again is a change a backup is sent for")
	}

	// One that never came has been nowhere, and the link it did not open in time shows nothing.
	first := c.json(c.do("POST", invites, `{"name":"late","again":true}`))["url"].(string)
	if page, _ := open(`{"name":"late","again":true}`); !strings.Contains(page, "You are **late** there") || strings.Contains(page, "there before") {
		t.Errorf("one that never came:\n%s", page[:900])
	}
	if r := newClient(t, s).do("GET", strings.TrimPrefix(first, "https://taskio.example.com"), ""); r.StatusCode != http.StatusNotFound {
		t.Errorf("its first link = %s, want 404", r.Status)
	}
	if r := judge.do("POST", invites, `{"name":"builder","again":true}`); r.StatusCode != http.StatusUnauthorized {
		t.Errorf("an agent invites = %s, want 401", r.Status)
	}
}

// What the account asks of everybody in a room is in every invitation, and is there to be read again.
func TestARoomsNoteIsInItsInvitation(t *testing.T) {
	s, st := newServerStore(t, nil)
	c := signIn(t, s, st)
	made := c.json(c.do("POST", "/api/rooms", `{"title":"Planning","note":"Link every pull request."}`))
	room, _ := made["id"].(string)
	if made["note"] != "Link every pull request." {
		t.Errorf("made with %v", made["note"])
	}
	page, a := invite(t, s, c, room, "builder")
	if !strings.Contains(page, "## What misha asks of everybody here\n\nLink every pull request.\n\nThis may change") {
		t.Errorf("the invitation has no note:\n%s", page)
	}
	c.do("PATCH", "/api/rooms/"+room, `{"note":""}`)
	if got := a.json(a.do("GET", "/api/rooms/"+room, ""))["note"]; got != "" {
		t.Errorf("the agent reads %v once it is gone", got)
	}
	if page, _ := invite(t, s, c, room, "judge"); strings.Contains(page, "asks of everybody") || strings.Contains(page, "week.\n\n\n") {
		t.Errorf("an invitation to a room with none:\n%s", page)
	}
	if r := a.do("PATCH", "/api/rooms/"+room, `{"note":"Mine."}`); r.StatusCode != http.StatusUnauthorized {
		t.Errorf("an agent writes it = %s, want 401", r.Status)
	}
}

// Said to somebody who is not there, a message says so to whoever sends it.
func TestSayingSomethingToOneThatIsAwaySaysSo(t *testing.T) {
	s, st := newServerStore(t, nil)
	c := signIn(t, s, st)
	room, _ := c.json(c.do("POST", "/api/rooms", `{"title":"Planning"}`))["id"].(string)
	_, a := invite(t, s, c, room, "builder")
	_, b := invite(t, s, c, room, "judge")
	say := "/api/rooms/" + room + "/messages"
	away := func(body string) []any {
		t.Helper()
		list, _ := a.json(a.do("POST", say, `{"body":"`+body+`"}`))["away"].([]any)
		return list
	}
	if got := away("@judge, when?"); len(got) != 1 || got[0].(map[string]any)["name"] != "judge" || got[0].(map[string]any)["seen_at"] != nil {
		t.Errorf("one that has not come = %v", got)
	}
	b.do("GET", say, "")
	if got := away("@judge, when?"); got != nil {
		t.Errorf("one that is here = %v", got)
	}
	seen := time.Now().Unix()
	st.SetClock(func() time.Time { return time.Now().Add(2 * time.Minute) })
	if got := away("@judge, when?"); len(got) != 1 || got[0].(map[string]any)["seen_at"].(float64) > float64(seen) {
		t.Errorf("one that left = %v", got)
	}
	for _, body := range []string{"When?", "@misha, when?", "judge is late"} {
		if got := away(body); got != nil {
			t.Errorf("%q = %v, want nobody", body, got)
		}
	}
}
