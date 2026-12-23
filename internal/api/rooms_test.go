package api

import (
	"context"
	"encoding/base64"
	"io"
	"net/http"
	"net/http/httptest"
	"regexp"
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
	for _, want := range []string{"**Planning**", "**builder**", "`" + room + "`", "wait=30", "410 room_closed"} {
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
		{"GET", "/api/scope", http.StatusForbidden},
		{"GET", "/api/rooms/" + other + "/messages", http.StatusNotFound},
		{"GET", "/api/rooms", http.StatusUnauthorized},
		{"POST", "/api/rooms/" + room + "/invites", http.StatusUnauthorized},
		{"PATCH", "/api/rooms/" + room, http.StatusUnauthorized},
		{"POST", "/api/rooms/" + room + "/read", http.StatusUnauthorized},
	} {
		if r := a.do(tc.method, tc.path, `{}`); r.StatusCode != tc.want {
			t.Errorf("%s %s with the room's token = %s, want %d", tc.method, tc.path, r.Status, tc.want)
		}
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
