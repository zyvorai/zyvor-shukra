// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

package users

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestMain(m *testing.M) {
	iterations = 1000 // fast; the real figure is only for the daemon
	os.Exit(m.Run())
}

const goodPW = "correct horse battery"

func open(t *testing.T) (*Store, string) {
	t.Helper()
	dir := t.TempDir()
	s, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	return s, dir
}

func TestStartsEmptyWithNoDefaultAccount(t *testing.T) {
	s, _ := open(t)
	if s.Count() != 0 || len(s.List()) != 0 {
		t.Fatal("a new store must have no users: there is no default account")
	}
	if _, err := s.Authenticate("admin", "admin"); !errors.Is(err, ErrBad) {
		t.Fatalf("admin/admin must not work: %v", err)
	}
}

func TestAddValidatesNamePasswordAndRole(t *testing.T) {
	s, _ := open(t)
	bad := []struct {
		name, pw string
		role     Role
	}{
		{"", goodPW, Admin}, {"Alice", goodPW, Admin}, {"1abc", goodPW, Admin}, {"a b", goodPW, Admin},
		{strings.Repeat("a", 33), goodPW, Admin}, {"ok", "short", Admin}, {"ok", strings.Repeat("x", 129), Admin}, {"ok", goodPW, "root"},
	}
	for _, c := range bad {
		var ve *ValidationError
		if _, err := s.Add(c.name, c.pw, c.role, "test"); !errors.As(err, &ve) {
			t.Errorf("Add(%q, %d chars, %q) = %v, want a validation error", c.name, len(c.pw), c.role, err)
		}
	}
	if s.Count() != 0 {
		t.Fatal("a refused user must not be stored")
	}
	if _, err := s.Add("alice", goodPW, Admin, "key"); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Add("alice", goodPW, ReadOnly, "key"); !errors.Is(err, ErrExists) {
		t.Fatalf("a second alice = %v, want ErrExists", err)
	}
}

func TestPasswordLengthCountsCharactersNotBytes(t *testing.T) {
	if err := CheckPassword(strings.Repeat("é", 12)); err != nil {
		t.Fatalf("12 characters are enough even when each is 2 bytes: %v", err)
	}
	if err := CheckPassword(strings.Repeat("é", 11)); err == nil {
		t.Fatal("11 characters are too few")
	}
}

func TestPublicViewHasNoSecrets(t *testing.T) {
	s, _ := open(t)
	if _, err := s.Add("alice", goodPW, Admin, "key"); err != nil {
		t.Fatal(err)
	}
	b, _ := json.Marshal(s.List())
	for _, leak := range []string{"hash", "salt", "iter", goodPW} {
		if strings.Contains(strings.ToLower(string(b)), leak) {
			t.Errorf("the public view mentions %q: %s", leak, b)
		}
	}
}

func TestSavedFileIsPrivateAndKeepsNoPlaintext(t *testing.T) {
	s, dir := open(t)
	if _, err := s.Add("alice", goodPW, Admin, "key"); err != nil {
		t.Fatal(err)
	}
	st, err := os.Stat(filepath.Join(dir, "users.json"))
	if err != nil {
		t.Fatal(err)
	}
	if st.Mode().Perm() != 0o600 {
		t.Errorf("users.json mode = %v, want 0600", st.Mode().Perm())
	}
	b, _ := os.ReadFile(filepath.Join(dir, "users.json"))
	if strings.Contains(string(b), goodPW) {
		t.Fatal("the password is saved in plain text")
	}
}

func TestSurvivesARestart(t *testing.T) {
	s, dir := open(t)
	if _, err := s.Add("alice", goodPW, ReadOnly, "key"); err != nil {
		t.Fatal(err)
	}
	s2, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	p, err := s2.Authenticate("alice", goodPW)
	if err != nil || p.Role != ReadOnly {
		t.Fatalf("after reopen: %+v, %v", p, err)
	}
}

func TestAWrongPasswordAndAnUnknownNameLookTheSame(t *testing.T) {
	s, _ := open(t)
	_, _ = s.Add("alice", goodPW, Admin, "key")
	_, e1 := s.Authenticate("alice", "wrong password here")
	_, e2 := s.Authenticate("nobody", goodPW)
	if !errors.Is(e1, ErrBad) || !errors.Is(e2, ErrBad) || e1.Error() != e2.Error() {
		t.Fatalf("e1=%v e2=%v: the two must be the same error so a caller cannot tell which names exist", e1, e2)
	}
}

func TestGoodSignInRecordsTheTime(t *testing.T) {
	s, _ := open(t)
	fixed := time.Date(2026, 12, 16, 10, 0, 0, 0, time.UTC)
	s.now = func() time.Time { return fixed }
	_, _ = s.Add("alice", goodPW, Admin, "key")
	if p, _ := s.Get("alice"); p.LastLoginAt != "" {
		t.Fatal("a user who never signed in has no last sign-in")
	}
	p, err := s.Authenticate("alice", goodPW)
	if err != nil || p.LastLoginAt != "2026-12-16T10:00:00Z" {
		t.Fatalf("got %+v, %v", p, err)
	}
}

func TestChangePasswordRoleAndRemove(t *testing.T) {
	s, _ := open(t)
	_, _ = s.Add("alice", goodPW, Admin, "key")
	if err := s.SetPassword("alice", "a brand new password"); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Authenticate("alice", goodPW); !errors.Is(err, ErrBad) {
		t.Fatal("the old password must stop working")
	}
	if _, err := s.Authenticate("alice", "a brand new password"); err != nil {
		t.Fatal(err)
	}
	if err := s.SetPassword("alice", "short"); err == nil {
		t.Fatal("a weak new password must be refused")
	}
	if p, err := s.SetRole("alice", ReadOnly); err != nil || p.Role != ReadOnly {
		t.Fatalf("%+v %v", p, err)
	}
	if _, err := s.SetRole("alice", "root"); err == nil {
		t.Fatal("an unknown role must be refused")
	}
	if err := s.Remove("alice"); err != nil {
		t.Fatal(err)
	}
	if err := s.Remove("alice"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("removing twice = %v", err)
	}
	if _, err := s.Authenticate("alice", "a brand new password"); !errors.Is(err, ErrBad) {
		t.Fatal("a removed user must not sign in")
	}
}

func TestADamagedFileIsRefusedNotReplaced(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "users.json")
	if err := os.WriteFile(path, []byte(`{not json`), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := Open(dir); err == nil {
		t.Fatal("a damaged users.json must stop the daemon from starting with an empty list")
	}
	if b, _ := os.ReadFile(path); string(b) != `{not json` {
		t.Fatal("the damaged file was overwritten")
	}
	if err := os.WriteFile(path, []byte(`[{"name":"BAD NAME","role":"admin"}]`), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := Open(dir); err == nil {
		t.Fatal("an invalid entry must be refused")
	}
}

func TestOldHashesStillVerifyAfterTheWorkFactorChanges(t *testing.T) {
	s, _ := open(t)
	_, _ = s.Add("alice", goodPW, Admin, "key")
	iterations = 2000
	defer func() { iterations = 1000 }()
	if _, err := s.Authenticate("alice", goodPW); err != nil {
		t.Fatalf("a hash made with the old figure must still verify: %v", err)
	}
}

func TestSessionsExpireAndRevoke(t *testing.T) {
	ss := NewSessions()
	now := time.Date(2026, 12, 16, 10, 0, 0, 0, time.UTC)
	ss.now = func() time.Time { return now }
	tok, exp, err := ss.Start("alice")
	if err != nil || exp != now.Add(MaxSession) {
		t.Fatalf("%v %v", exp, err)
	}
	if u, _, ok := ss.Lookup(tok); !ok || u != "alice" {
		t.Fatal("a fresh session must be found")
	}
	if _, _, ok := ss.Lookup(tok + "x"); ok {
		t.Fatal("a wrong token must not be found")
	}
	now = now.Add(Idle - time.Minute)
	if _, _, ok := ss.Lookup(tok); !ok {
		t.Fatal("still within the idle time")
	}
	now = now.Add(Idle - time.Minute) // each use pushes the idle time out
	if _, _, ok := ss.Lookup(tok); !ok {
		t.Fatal("use must keep the session alive")
	}
	now = now.Add(Idle)
	if _, _, ok := ss.Lookup(tok); ok {
		t.Fatal("an idle session must end")
	}
	tok2, _, _ := ss.Start("bob")
	for i := 0; i < 8; i++ { // busy the whole time, but 12 hours is the most
		now = now.Add(90 * time.Minute)
		ss.Lookup(tok2)
	}
	if _, _, ok := ss.Lookup(tok2); ok {
		t.Fatal("a session must end after 12 hours however busy it is")
	}
	tok3, _, _ := ss.Start("carol")
	ss.Revoke(tok3)
	if _, _, ok := ss.Lookup(tok3); ok {
		t.Fatal("a revoked session must end")
	}
}

func TestRevokeUserEndsEverySessionOfThatUserOnly(t *testing.T) {
	ss := NewSessions()
	a1, _, _ := ss.Start("alice")
	a2, _, _ := ss.Start("alice")
	b1, _, _ := ss.Start("bob")
	if n := ss.RevokeUser("alice"); n != 2 {
		t.Fatalf("revoked %d, want 2", n)
	}
	for _, tok := range []string{a1, a2} {
		if _, _, ok := ss.Lookup(tok); ok {
			t.Fatal("alice's session survived")
		}
	}
	if _, _, ok := ss.Lookup(b1); !ok {
		t.Fatal("bob's session must be untouched")
	}
}

func TestTokensAreLongAndUnique(t *testing.T) {
	ss := NewSessions()
	seen := map[string]bool{}
	for i := 0; i < 200; i++ {
		tok, _, _ := ss.Start("alice")
		if len(tok) < 43 || seen[tok] {
			t.Fatalf("token %q is short or repeated", tok)
		}
		seen[tok] = true
	}
}

func TestLimiterBlocksAfterFiveFailuresAndReleases(t *testing.T) {
	l := NewLimiter()
	now := time.Date(2026, 12, 16, 10, 0, 0, 0, time.UTC)
	l.now = func() time.Time { return now }
	for i := 0; i < LimitMax-1; i++ {
		l.Fail("u:alice")
	}
	if b, _ := l.Blocked("u:alice"); b {
		t.Fatal("four failures must not block")
	}
	l.Fail("u:alice")
	b, wait := l.Blocked("u:alice")
	if !b || wait <= 0 || wait > LimitWindow+time.Second {
		t.Fatalf("blocked=%v wait=%v", b, wait)
	}
	if b, _ := l.Blocked("u:bob"); b {
		t.Fatal("one name's failures must not block another")
	}
	now = now.Add(LimitWindow + time.Second)
	if b, _ := l.Blocked("u:alice"); b {
		t.Fatal("the block must lift when the failures age out")
	}
	l.Fail("u:carol")
	l.Reset("u:carol")
	for i := 0; i < LimitMax-1; i++ {
		l.Fail("u:carol")
	}
	if b, _ := l.Blocked("u:carol"); b {
		t.Fatal("a good sign-in must reset the count")
	}
}
