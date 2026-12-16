// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/zyvorai/shukra/internal/state"
	"github.com/zyvorai/shukra/internal/users"
)

const (
	adminKey = "adminkey-for-tests"
	roKey    = "readonlykey-for-tests"
	pw       = "correct horse battery"
)

func newUsersServer(t *testing.T) (http.Handler, *UserAuth) {
	t.Helper()
	store, err := users.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	ua := NewUserAuth(store)
	return NewWithAuth(state.New("node-07"), Keys{Admin: adminKey, ReadOnly: roKey}, ua), ua
}

func call(h http.Handler, method, path, token, body string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	req.RemoteAddr = "203.0.113.9:50000"
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func mkUser(t *testing.T, h http.Handler, name string, role string) {
	t.Helper()
	rec := call(h, "POST", "/api/v1/users", adminKey, `{"name":"`+name+`","password":"`+pw+`","role":"`+role+`"}`)
	if rec.Code != 201 {
		t.Fatalf("creating %s: %d %s", name, rec.Code, rec.Body)
	}
}

func signIn(t *testing.T, h http.Handler, name string) string {
	t.Helper()
	rec := call(h, "POST", "/api/v1/auth/login", "", `{"username":"`+name+`","password":"`+pw+`"}`)
	if rec.Code != 200 {
		t.Fatalf("signing in %s: %d %s", name, rec.Code, rec.Body)
	}
	var out struct {
		Token, User, Role, ExpiresAt string
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &out)
	if len(out.Token) < 43 || out.User != name || out.ExpiresAt == "" {
		t.Fatalf("login result %+v", out)
	}
	return out.Token
}

func field(t *testing.T, rec *httptest.ResponseRecorder, k string) any {
	t.Helper()
	var m map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &m); err != nil {
		t.Fatalf("not JSON: %s", rec.Body)
	}
	return m[k]
}

func TestMethodsSaysWhatSignInOffers(t *testing.T) {
	plain := NewWithKeys(state.New("n"), Keys{Admin: adminKey})
	rec := call(plain, "GET", "/api/v1/auth/methods", "", "")
	if rec.Code != 200 || field(t, rec, "available") != false || field(t, rec, "password") != false || field(t, rec, "bootstrap") != false {
		t.Fatalf("without -data-dir: %d %s", rec.Code, rec.Body)
	}
	h, _ := newUsersServer(t)
	rec = call(h, "GET", "/api/v1/auth/methods", "", "")
	if field(t, rec, "available") != true || field(t, rec, "password") != false || field(t, rec, "bootstrap") != true {
		t.Fatalf("no users yet should say bootstrap: %s", rec.Body)
	}
	mkUser(t, h, "alice", "admin")
	rec = call(h, "GET", "/api/v1/auth/methods", "", "")
	if field(t, rec, "password") != true || field(t, rec, "bootstrap") != false {
		t.Fatalf("with a user: %s", rec.Body)
	}
}

func TestThereIsNoDefaultAccount(t *testing.T) {
	h, _ := newUsersServer(t)
	for _, c := range [][2]string{{"admin", "admin"}, {"admin", "shukra"}, {"admin", ""}, {"root", "root"}} {
		rec := call(h, "POST", "/api/v1/auth/login", "", `{"username":"`+c[0]+`","password":"`+c[1]+`"}`)
		if rec.Code != 401 {
			t.Errorf("%v: %d, want 401", c, rec.Code)
		}
	}
}

func TestSignInThenUseTheSessionLikeAKey(t *testing.T) {
	h, _ := newUsersServer(t)
	mkUser(t, h, "alice", "admin")
	tok := signIn(t, h, "alice")
	if rec := call(h, "GET", "/api/v1/status", tok, ""); rec.Code != 200 {
		t.Fatalf("a session token must work like a key: %d %s", rec.Code, rec.Body)
	}
	rec := call(h, "GET", "/api/v1/auth/me", tok, "")
	if field(t, rec, "user") != "alice" || field(t, rec, "role") != "admin" || field(t, rec, "via") != "user" {
		t.Fatalf("me: %s", rec.Body)
	}
	if rec := call(h, "GET", "/api/v1/status", "", ""); rec.Code != 401 {
		t.Fatalf("no token: %d", rec.Code)
	}
	if rec := call(h, "GET", "/api/v1/status", tok+"x", ""); rec.Code != 401 {
		t.Fatalf("a wrong token: %d", rec.Code)
	}
}

func TestWrongPasswordAndUnknownUserGetTheSameAnswer(t *testing.T) {
	h, _ := newUsersServer(t)
	mkUser(t, h, "alice", "admin")
	a := call(h, "POST", "/api/v1/auth/login", "", `{"username":"alice","password":"not the password"}`)
	b := call(h, "POST", "/api/v1/auth/login", "", `{"username":"nobody","password":"`+pw+`"}`)
	if a.Code != 401 || b.Code != 401 || a.Body.String() != b.Body.String() {
		t.Fatalf("must match so names cannot be guessed: %d %q vs %d %q", a.Code, a.Body, b.Code, b.Body)
	}
}

func TestTheKeysStillWork(t *testing.T) {
	h, _ := newUsersServer(t)
	if rec := call(h, "GET", "/api/v1/status", adminKey, ""); rec.Code != 200 {
		t.Fatalf("admin key: %d", rec.Code)
	}
	if rec := call(h, "GET", "/api/v1/status", roKey, ""); rec.Code != 200 {
		t.Fatalf("read-only key: %d", rec.Code)
	}
	rec := call(h, "GET", "/api/v1/auth/me", adminKey, "")
	if field(t, rec, "via") != "key" || field(t, rec, "role") != "admin" || field(t, rec, "user") != "" {
		t.Fatalf("me as a key: %s", rec.Body)
	}
	rec = call(h, "POST", "/api/v1/auth/password", adminKey, `{"current":"x","new":"`+pw+`"}`)
	if rec.Code != 400 || !strings.Contains(rec.Body.String(), "no password") {
		t.Fatalf("a key has no password: %d %s", rec.Code, rec.Body)
	}
}

func TestReadOnlyUserReadsButCannotWrite(t *testing.T) {
	h, _ := newUsersServer(t)
	mkUser(t, h, "vera", "readonly")
	tok := signIn(t, h, "vera")
	if rec := call(h, "GET", "/api/v1/status", tok, ""); rec.Code != 200 {
		t.Fatalf("read: %d", rec.Code)
	}
	rec := call(h, "POST", "/api/v1/isolate", tok, `{"vm":"x"}`)
	if rec.Code != 403 || !strings.Contains(rec.Body.String(), "read-only") {
		t.Fatalf("a read-only account must not write: %d %s", rec.Code, rec.Body)
	}
	if rec := call(h, "POST", "/api/v1/auth/logout", tok, ""); rec.Code != 204 {
		t.Fatalf("a read-only user may sign out: %d", rec.Code)
	}
}

func TestUserManagementIsAdminOnly(t *testing.T) {
	h, _ := newUsersServer(t)
	mkUser(t, h, "alice", "admin")
	mkUser(t, h, "vera", "readonly")
	admin, ro := signIn(t, h, "alice"), signIn(t, h, "vera")
	for _, tc := range []struct {
		name, token string
		want        int
	}{
		{"no token", "", 401}, {"read-only key", roKey, 403}, {"read-only user", ro, 403}, {"admin user", admin, 200}, {"admin key", adminKey, 200},
	} {
		if rec := call(h, "GET", "/api/v1/users", tc.token, ""); rec.Code != tc.want {
			t.Errorf("GET /users as %s = %d, want %d", tc.name, rec.Code, tc.want)
		}
	}
	for _, tok := range []string{roKey, ro} {
		if rec := call(h, "POST", "/api/v1/users", tok, `{"name":"x","password":"`+pw+`","role":"admin"}`); rec.Code != 403 {
			t.Errorf("a read-only caller must not create users: %d", rec.Code)
		}
	}
	rec := call(h, "GET", "/api/v1/users", admin, "")
	if strings.Contains(strings.ToLower(rec.Body.String()), "hash") || strings.Contains(rec.Body.String(), pw) {
		t.Fatalf("the user list leaks secrets: %s", rec.Body)
	}
}

func TestGuessingIsLimited(t *testing.T) {
	h, _ := newUsersServer(t)
	mkUser(t, h, "alice", "admin")
	for i := 0; i < users.LimitMax; i++ {
		if rec := call(h, "POST", "/api/v1/auth/login", "", `{"username":"alice","password":"wrong wrong wrong"}`); rec.Code != 401 {
			t.Fatalf("attempt %d: %d", i, rec.Code)
		}
	}
	rec := call(h, "POST", "/api/v1/auth/login", "", `{"username":"alice","password":"`+pw+`"}`)
	if rec.Code != 429 || rec.Header().Get("Retry-After") == "" || field(t, rec, "retryAfterSeconds") == nil {
		t.Fatalf("after %d failures even the right password waits: %d %s", users.LimitMax, rec.Code, rec.Body)
	}
}

func TestSignOutEndsTheSession(t *testing.T) {
	h, _ := newUsersServer(t)
	mkUser(t, h, "alice", "admin")
	tok := signIn(t, h, "alice")
	if rec := call(h, "POST", "/api/v1/auth/logout", tok, ""); rec.Code != 204 {
		t.Fatal(rec.Code)
	}
	if rec := call(h, "GET", "/api/v1/status", tok, ""); rec.Code != 401 {
		t.Fatalf("a signed-out token must stop working: %d", rec.Code)
	}
}

func TestChangeOwnPassword(t *testing.T) {
	h, _ := newUsersServer(t)
	mkUser(t, h, "alice", "admin")
	a, b := signIn(t, h, "alice"), signIn(t, h, "alice")
	if rec := call(h, "POST", "/api/v1/auth/password", a, `{"current":"wrong wrong wrong","new":"another long password"}`); rec.Code != 401 {
		t.Fatalf("wrong current: %d", rec.Code)
	}
	if rec := call(h, "POST", "/api/v1/auth/password", a, `{"current":"`+pw+`","new":"short"}`); rec.Code != 400 {
		t.Fatalf("weak new: %d", rec.Code)
	}
	if rec := call(h, "POST", "/api/v1/auth/password", a, `{"current":"`+pw+`","new":"another long password"}`); rec.Code != 204 {
		t.Fatalf("good change: %d", rec.Code)
	}
	if rec := call(h, "GET", "/api/v1/status", a, ""); rec.Code != 200 {
		t.Fatalf("the session that changed it stays signed in: %d", rec.Code)
	}
	if rec := call(h, "GET", "/api/v1/status", b, ""); rec.Code != 401 {
		t.Fatalf("other sessions must end: %d", rec.Code)
	}
	if rec := call(h, "POST", "/api/v1/auth/login", "", `{"username":"alice","password":"`+pw+`"}`); rec.Code != 401 {
		t.Fatalf("the old password must stop working: %d", rec.Code)
	}
}

func TestAdminCannotLockThemselvesOut(t *testing.T) {
	h, _ := newUsersServer(t)
	mkUser(t, h, "alice", "admin")
	tok := signIn(t, h, "alice")
	if rec := call(h, "PATCH", "/api/v1/users/alice", tok, `{"role":"readonly"}`); rec.Code != 400 {
		t.Errorf("demoting yourself: %d", rec.Code)
	}
	if rec := call(h, "DELETE", "/api/v1/users/alice", tok, ""); rec.Code != 400 {
		t.Errorf("removing yourself: %d", rec.Code)
	}
	if rec := call(h, "PATCH", "/api/v1/users/alice", tok, `{"password":"`+pw+`x"}`); rec.Code != 400 {
		t.Errorf("resetting your own password here: %d", rec.Code)
	}
	if rec := call(h, "GET", "/api/v1/status", tok, ""); rec.Code != 200 {
		t.Fatal("the refusals must not have ended the session")
	}
}

func TestRemovingOrChangingAUserEndsTheirSessionsAtOnce(t *testing.T) {
	h, _ := newUsersServer(t)
	mkUser(t, h, "bob", "admin")
	mkUser(t, h, "carol", "admin")
	bob, carol := signIn(t, h, "bob"), signIn(t, h, "carol")
	if rec := call(h, "PATCH", "/api/v1/users/bob", adminKey, `{"role":"readonly"}`); rec.Code != 200 {
		t.Fatalf("%d %s", rec.Code, rec.Body)
	}
	if rec := call(h, "GET", "/api/v1/status", bob, ""); rec.Code != 401 {
		t.Fatalf("a role change must end the session: %d", rec.Code)
	}
	if rec := call(h, "DELETE", "/api/v1/users/carol", adminKey, ""); rec.Code != 204 {
		t.Fatal(rec.Code)
	}
	if rec := call(h, "GET", "/api/v1/status", carol, ""); rec.Code != 401 {
		t.Fatalf("a removed user's token must stop working: %d", rec.Code)
	}
	if rec := call(h, "PATCH", "/api/v1/users/nobody", adminKey, `{"role":"admin"}`); rec.Code != 404 {
		t.Fatalf("%d", rec.Code)
	}
}

func TestCreateValidationAndDuplicates(t *testing.T) {
	h, _ := newUsersServer(t)
	mkUser(t, h, "alice", "admin")
	if rec := call(h, "POST", "/api/v1/users", adminKey, `{"name":"alice","password":"`+pw+`","role":"admin"}`); rec.Code != 409 {
		t.Errorf("duplicate: %d", rec.Code)
	}
	for _, body := range []string{`{"name":"Bad Name","password":"` + pw + `","role":"admin"}`, `{"name":"ok","password":"short","role":"admin"}`, `{"name":"ok","password":"` + pw + `","role":"root"}`, `{"name":"ok","password":"` + pw + `","role":"admin","extra":1}`, `not json`} {
		if rec := call(h, "POST", "/api/v1/users", adminKey, body); rec.Code != 400 {
			t.Errorf("%s: %d, want 400", body, rec.Code)
		}
	}
	rec := call(h, "POST", "/api/v1/users", adminKey, `{"name":"x","password":"`+strings.Repeat("a", 20000)+`","role":"admin"}`)
	if rec.Code != 400 {
		t.Errorf("an oversized body: %d", rec.Code)
	}
}

func TestWithoutADataDirUsersSaySoAndKeysStillWork(t *testing.T) {
	h := NewWithKeys(state.New("n"), Keys{Admin: adminKey})
	for _, tc := range []struct{ method, path, tok, body string }{
		{"POST", "/api/v1/auth/login", "", `{"username":"a","password":"b"}`},
		{"GET", "/api/v1/users", adminKey, ""},
		{"POST", "/api/v1/users", adminKey, `{"name":"a","password":"` + pw + `","role":"admin"}`},
	} {
		rec := call(h, tc.method, tc.path, tc.tok, tc.body)
		if rec.Code != 503 || !strings.Contains(rec.Body.String(), "-data-dir") {
			t.Errorf("%s %s: %d %s", tc.method, tc.path, rec.Code, rec.Body)
		}
	}
	if rec := call(h, "GET", "/api/v1/status", adminKey, ""); rec.Code != 200 {
		t.Fatalf("the key must still work: %d", rec.Code)
	}
}

func TestActionsAreAttributedToTheUser(t *testing.T) {
	store, _ := users.Open(t.TempDir())
	ua := NewUserAuth(store)
	_, _ = store.Add("alice", pw, users.Admin, "test")
	tok, _, _ := ua.Sessions.Start("alice")
	h := authWith(Keys{Admin: adminKey}, ua, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(actorOf(r, "isolate")))
	}))
	rec := call(h, "GET", "/api/v1/anything", tok, "")
	if !strings.Contains(rec.Body.String(), "key=user:alice") || !strings.Contains(rec.Body.String(), "role=admin") {
		t.Fatalf("the audit trail must say who: %q", rec.Body)
	}
}
