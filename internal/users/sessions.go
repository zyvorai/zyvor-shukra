// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

package users

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"sync"
	"time"
)

const (
	// MaxSession is the longest a sign-in lasts, however busy it is. Idle is how long it lasts with no requests.
	MaxSession = 12 * time.Hour
	Idle       = 2 * time.Hour
	maxSession = 10_000 // a bound on memory: when full, the oldest session is dropped
)

type session struct {
	user    string
	created time.Time
	seen    time.Time
}

// Sessions are the live sign-ins. A token is 32 random bytes; only its SHA-256 is kept, so a memory dump does not
// hold a usable token. They live in memory only, so a daemon restart signs everyone out.
type Sessions struct {
	mu  sync.Mutex
	m   map[[32]byte]*session
	now func() time.Time
}

func NewSessions() *Sessions { return &Sessions{m: map[[32]byte]*session{}, now: time.Now} }

func hashToken(t string) [32]byte { return sha256.Sum256([]byte(t)) }

// Start opens a session for user and returns its token and when it ends at the latest.
func (s *Sessions) Start(user string) (token string, expires time.Time, err error) {
	var b [32]byte
	if _, err = rand.Read(b[:]); err != nil {
		return "", time.Time{}, err
	}
	token = base64.RawURLEncoding.EncodeToString(b[:])
	now := s.now()
	s.mu.Lock()
	defer s.mu.Unlock()
	s.purgeLocked(now)
	if len(s.m) >= maxSession {
		var oldest [32]byte
		var ot time.Time
		for k, v := range s.m {
			if ot.IsZero() || v.created.Before(ot) {
				oldest, ot = k, v.created
			}
		}
		delete(s.m, oldest)
	}
	s.m[hashToken(token)] = &session{user: user, created: now, seen: now}
	return token, now.Add(MaxSession), nil
}

// Lookup returns the user a live token belongs to and when the session ends at the latest. A use counts as activity.
func (s *Sessions) Lookup(token string) (user string, expires time.Time, ok bool) {
	if token == "" {
		return "", time.Time{}, false
	}
	now := s.now()
	h := hashToken(token)
	s.mu.Lock()
	defer s.mu.Unlock()
	se, found := s.m[h]
	if !found {
		return "", time.Time{}, false
	}
	if now.Sub(se.created) >= MaxSession || now.Sub(se.seen) >= Idle {
		delete(s.m, h)
		return "", time.Time{}, false
	}
	se.seen = now
	return se.user, se.created.Add(MaxSession), true
}

// Revoke ends one session.
func (s *Sessions) Revoke(token string) {
	s.mu.Lock()
	delete(s.m, hashToken(token))
	s.mu.Unlock()
}

// RevokeUser ends every session a user has, for when they are removed, change role or change password.
func (s *Sessions) RevokeUser(user string) int {
	s.mu.Lock()
	defer s.mu.Unlock()
	n := 0
	for k, v := range s.m {
		if v.user == user {
			delete(s.m, k)
			n++
		}
	}
	return n
}

// RevokeOthers ends every session a user has except the one holding keep, for a password change.
func (s *Sessions) RevokeOthers(user, keep string) int {
	kh := hashToken(keep)
	s.mu.Lock()
	defer s.mu.Unlock()
	n := 0
	for k, v := range s.m {
		if v.user == user && k != kh {
			delete(s.m, k)
			n++
		}
	}
	return n
}

func (s *Sessions) purgeLocked(now time.Time) {
	for k, v := range s.m {
		if now.Sub(v.created) >= MaxSession || now.Sub(v.seen) >= Idle {
			delete(s.m, k)
		}
	}
}

// Limiter slows password guessing. After Max failures for one key within Window, that key is refused until the
// oldest failure ages out. The sign-in handler keys it on the user name and on the client address.
type Limiter struct {
	mu  sync.Mutex
	m   map[string][]time.Time
	now func() time.Time
}

const (
	LimitMax    = 5
	LimitWindow = 5 * time.Minute
	limitKeys   = 20_000
)

func NewLimiter() *Limiter { return &Limiter{m: map[string][]time.Time{}, now: time.Now} }

// Blocked reports whether key is over the limit, and how long until it is not.
func (l *Limiter) Blocked(key string) (bool, time.Duration) {
	now := l.now()
	l.mu.Lock()
	defer l.mu.Unlock()
	fs := l.fresh(key, now)
	if len(fs) < LimitMax {
		return false, 0
	}
	return true, fs[0].Add(LimitWindow).Sub(now).Round(time.Second) + time.Second
}

// Fail records one failure for key.
func (l *Limiter) Fail(key string) {
	now := l.now()
	l.mu.Lock()
	defer l.mu.Unlock()
	if len(l.m) >= limitKeys {
		for k := range l.m {
			if len(l.fresh(k, now)) == 0 {
				delete(l.m, k)
			}
		}
		if len(l.m) >= limitKeys { // still full of live failures: drop one rather than grow without bound
			for k := range l.m {
				delete(l.m, k)
				break
			}
		}
	}
	l.m[key] = append(l.fresh(key, now), now)
}

// Reset forgets key's failures, after a good sign-in.
func (l *Limiter) Reset(key string) {
	l.mu.Lock()
	delete(l.m, key)
	l.mu.Unlock()
}

func (l *Limiter) fresh(key string, now time.Time) []time.Time {
	var keep []time.Time
	for _, t := range l.m[key] {
		if now.Sub(t) < LimitWindow {
			keep = append(keep, t)
		}
	}
	if len(keep) == 0 {
		delete(l.m, key)
	} else {
		l.m[key] = keep
	}
	return keep
}
