// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

// Package users keeps the people who may sign in to the console: a name, a role and a
// salted password hash, saved in the daemon's data directory. The shared API keys are
// separate and keep working for tools. There is no default account.
package users

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"sync"
	"time"
	"unicode/utf8"

	"crypto/pbkdf2"

	"github.com/zyvorai/shukra/internal/persist"
)

// Role is what a user may do. Admin may do everything, including manage users. ReadOnly may only read.
type Role string

const (
	Admin    Role = "admin"
	ReadOnly Role = "readonly"
)

// Valid reports whether r is a role the daemon knows.
func (r Role) Valid() bool { return r == Admin || r == ReadOnly }

const (
	MinPassword = 12
	MaxPassword = 128
	file        = "users.json"
	keyLen      = 32
	saltLen     = 16
)

// iterations is the PBKDF2-HMAC-SHA256 work factor for new hashes (OWASP's figure for this PRF). Each
// record stores the figure it was made with, so raising it later still verifies old hashes. Tests lower it.
var iterations = 600_000

var nameRE = regexp.MustCompile(`^[a-z][a-z0-9._-]{0,31}$`)

var (
	ErrExists   = errors.New("a user with that name already exists")
	ErrNotFound = errors.New("no such user")
	ErrBad      = errors.New("invalid username or password")
)

// ValidationError says in plain words why a name, password or role was refused.
type ValidationError struct{ Msg string }

func (e *ValidationError) Error() string { return e.Msg }

// User is one account as it is saved. The hash and salt never leave this package: use Public.
type User struct {
	Name        string    `json:"name"`
	Role        Role      `json:"role"`
	Salt        string    `json:"salt"`
	Hash        string    `json:"hash"`
	Iter        int       `json:"iter"`
	CreatedAt   time.Time `json:"createdAt"`
	CreatedBy   string    `json:"createdBy"`
	LastLoginAt time.Time `json:"lastLoginAt,omitzero"`
}

// Public is a user as the API shows it: no hash, no salt.
type Public struct {
	Name        string `json:"name"`
	Role        Role   `json:"role"`
	CreatedAt   string `json:"createdAt"`
	CreatedBy   string `json:"createdBy"`
	LastLoginAt string `json:"lastLoginAt"`
}

func (u *User) public() Public {
	p := Public{Name: u.Name, Role: u.Role, CreatedAt: u.CreatedAt.UTC().Format(time.RFC3339), CreatedBy: u.CreatedBy}
	if !u.LastLoginAt.IsZero() {
		p.LastLoginAt = u.LastLoginAt.UTC().Format(time.RFC3339)
	}
	return p
}

// Store is the set of users, kept in memory and saved to <dir>/users.json (mode 0600, replaced atomically).
type Store struct {
	mu    sync.Mutex
	path  string
	users map[string]*User
	now   func() time.Time
	dummy *User // hashed against when the name is unknown, so a miss takes as long as a wrong password
}

// Open reads the users in dir. A missing file is an empty store. A file that cannot be read or parsed is an
// error, so a damaged file is never silently replaced by an empty one.
func Open(dir string) (*Store, error) {
	if dir == "" {
		return nil, errors.New("users need a data directory")
	}
	s := &Store{path: filepath.Join(dir, file), users: map[string]*User{}, now: time.Now}
	b, err := os.ReadFile(s.path)
	switch {
	case errors.Is(err, os.ErrNotExist):
	case err != nil:
		return nil, fmt.Errorf("reading %s: %w", s.path, err)
	default:
		var list []*User
		if err := jsonUnmarshal(b, &list); err != nil {
			return nil, fmt.Errorf("parsing %s: %w (fix or move the file; it is not replaced)", s.path, err)
		}
		for _, u := range list {
			if u == nil || !nameRE.MatchString(u.Name) || !u.Role.Valid() {
				return nil, fmt.Errorf("%s has an entry that is not a valid user", s.path)
			}
			s.users[u.Name] = u
		}
	}
	return s, nil
}

func (s *Store) dummyUser() *User {
	if s.dummy == nil {
		salt := make([]byte, saltLen)
		_, _ = rand.Read(salt)
		h, _ := derive("not-a-real-password", salt, iterations)
		s.dummy = &User{Salt: b64(salt), Hash: b64(h), Iter: iterations}
	}
	return s.dummy
}

// Count is how many users exist.
func (s *Store) Count() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return len(s.users)
}

// List returns every user without secrets, by name.
func (s *Store) List() []Public {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make([]Public, 0, len(s.users))
	for _, u := range s.users {
		out = append(out, u.public())
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Name < out[j].Name })
	return out
}

// Get returns one user without secrets.
func (s *Store) Get(name string) (Public, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	u, ok := s.users[name]
	if !ok {
		return Public{}, false
	}
	return u.public(), true
}

// CheckName and CheckPassword explain a refusal in words an operator can act on.
func CheckName(name string) error {
	if !nameRE.MatchString(name) {
		return &ValidationError{"a user name starts with a lowercase letter and has 1 to 32 lowercase letters, digits, dots, dashes or underscores"}
	}
	return nil
}

func CheckPassword(pw string) error {
	n := utf8.RuneCountInString(pw)
	switch {
	case !utf8.ValidString(pw):
		return &ValidationError{"the password is not valid text"}
	case n < MinPassword:
		return &ValidationError{fmt.Sprintf("the password must be at least %d characters", MinPassword)}
	case n > MaxPassword:
		return &ValidationError{fmt.Sprintf("the password must be at most %d characters", MaxPassword)}
	}
	return nil
}

// Add creates a user. by is who made it (a user name, or "key" for an API key).
func (s *Store) Add(name, password string, role Role, by string) (Public, error) {
	if err := CheckName(name); err != nil {
		return Public{}, err
	}
	if err := CheckPassword(password); err != nil {
		return Public{}, err
	}
	if !role.Valid() {
		return Public{}, &ValidationError{"the role is admin or readonly"}
	}
	salt, hash, err := newHash(password)
	if err != nil {
		return Public{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if _, ok := s.users[name]; ok {
		return Public{}, ErrExists
	}
	u := &User{Name: name, Role: role, Salt: b64(salt), Hash: b64(hash), Iter: iterations, CreatedAt: s.now().UTC(), CreatedBy: by}
	s.users[name] = u
	if err := s.saveLocked(); err != nil {
		delete(s.users, name)
		return Public{}, err
	}
	return u.public(), nil
}

// SetRole changes a user's role.
func (s *Store) SetRole(name string, role Role) (Public, error) {
	if !role.Valid() {
		return Public{}, &ValidationError{"the role is admin or readonly"}
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	u, ok := s.users[name]
	if !ok {
		return Public{}, ErrNotFound
	}
	old := u.Role
	u.Role = role
	if err := s.saveLocked(); err != nil {
		u.Role = old
		return Public{}, err
	}
	return u.public(), nil
}

// SetPassword replaces a user's password.
func (s *Store) SetPassword(name, password string) error {
	if err := CheckPassword(password); err != nil {
		return err
	}
	salt, hash, err := newHash(password)
	if err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	u, ok := s.users[name]
	if !ok {
		return ErrNotFound
	}
	old := *u
	u.Salt, u.Hash, u.Iter = b64(salt), b64(hash), iterations
	if err := s.saveLocked(); err != nil {
		*u = old
		return err
	}
	return nil
}

// Remove deletes a user.
func (s *Store) Remove(name string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	u, ok := s.users[name]
	if !ok {
		return ErrNotFound
	}
	delete(s.users, name)
	if err := s.saveLocked(); err != nil {
		s.users[name] = u
		return err
	}
	return nil
}

// Authenticate checks a password. The answer is the same ErrBad for an unknown name and a wrong password, and
// both take about the same time. A good sign-in stamps LastLoginAt.
func (s *Store) Authenticate(name, password string) (Public, error) {
	s.mu.Lock()
	u, ok := s.users[name]
	if !ok {
		u = s.dummyUser()
	}
	salt, hash, iter := u.Salt, u.Hash, u.Iter
	s.mu.Unlock()

	saltB, err1 := unb64(salt)
	wantB, err2 := unb64(hash)
	if err1 != nil || err2 != nil || len(password) > 4*MaxPassword {
		return Public{}, ErrBad
	}
	got, err := derive(password, saltB, iter)
	match := err == nil && subtle.ConstantTimeCompare(got, wantB) == 1
	if !ok || !match {
		return Public{}, ErrBad
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	cur, still := s.users[name]
	if !still {
		return Public{}, ErrBad
	}
	cur.LastLoginAt = s.now().UTC()
	_ = s.saveLocked() // the time of the last sign-in is a convenience: a failed save must not refuse a good password
	return cur.public(), nil
}

// VerifyPassword reports whether password is name's current password, without recording a sign-in.
func (s *Store) VerifyPassword(name, password string) bool {
	s.mu.Lock()
	u, ok := s.users[name]
	var salt, hash string
	var iter int
	if ok {
		salt, hash, iter = u.Salt, u.Hash, u.Iter
	}
	s.mu.Unlock()
	if !ok {
		return false
	}
	saltB, e1 := unb64(salt)
	wantB, e2 := unb64(hash)
	if e1 != nil || e2 != nil || len(password) > 4*MaxPassword {
		return false
	}
	got, err := derive(password, saltB, iter)
	return err == nil && subtle.ConstantTimeCompare(got, wantB) == 1
}

func (s *Store) saveLocked() error {
	list := make([]*User, 0, len(s.users))
	for _, u := range s.users {
		list = append(list, u)
	}
	sort.Slice(list, func(i, j int) bool { return list[i].Name < list[j].Name })
	return persist.WriteJSON(s.path, list)
}

func newHash(password string) (salt, hash []byte, err error) {
	salt = make([]byte, saltLen)
	if _, err = rand.Read(salt); err != nil {
		return nil, nil, err
	}
	hash, err = derive(password, salt, iterations)
	return salt, hash, err
}

func derive(password string, salt []byte, iter int) ([]byte, error) {
	if iter < 1 {
		return nil, errors.New("bad iteration count")
	}
	return pbkdf2.Key(sha256.New, password, salt, iter, keyLen)
}

func b64(b []byte) string            { return base64.RawStdEncoding.EncodeToString(b) }
func unb64(s string) ([]byte, error) { return base64.RawStdEncoding.DecodeString(s) }
