package api

import (
	"io"
	"net/http"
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
	// Open again, the same token goes on. Deleted, the token goes with it.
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
	if r := a.do("GET", "/api/rooms/"+room+"/messages", ""); r.StatusCode != http.StatusUnauthorized {
		t.Errorf("the token once the room is deleted = %s, want 401", r.Status)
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

func mustRead(r *http.Response) []byte {
	b, _ := io.ReadAll(r.Body)
	return b
}
