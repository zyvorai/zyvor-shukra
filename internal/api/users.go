// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

package api

import (
	"encoding/json"
	"errors"
	"log"
	"net"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/zyvorai/shukra/internal/users"
)

// UserAuth is what the API needs to let people sign in: the saved users, the live sessions and the guess limiter.
type UserAuth struct {
	Store    *users.Store
	Sessions *users.Sessions
	Limiter  *users.Limiter
}

// NewUserAuth wraps a store with fresh sessions and a limiter.
func NewUserAuth(store *users.Store) *UserAuth {
	return &UserAuth{Store: store, Sessions: users.NewSessions(), Limiter: users.NewLimiter()}
}

const unavailableMsg = "users need the daemon to run with -data-dir"

func jsonErr(w http.ResponseWriter, code int, msg string) {
	writeJSON(w, code, map[string]any{"error": msg})
}

func decodeBody(w http.ResponseWriter, r *http.Request, v any) bool {
	r.Body = http.MaxBytesReader(w, r.Body, 8<<10)
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	if err := dec.Decode(v); err != nil {
		jsonErr(w, http.StatusBadRequest, "the request body is not the JSON this endpoint expects")
		return false
	}
	return true
}

func principalOf(r *http.Request) principal {
	p, _ := r.Context().Value(principalKey{}).(principal)
	return p
}

func bearerOf(r *http.Request) string {
	return strings.TrimSpace(strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer "))
}

func clientHost(r *http.Request) string {
	h, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return h
}

// mountUsers adds the sign-in and user endpoints. With ua nil they exist only to say users are unavailable.
func mountUsers(mux *http.ServeMux, ua *UserAuth) {
	mux.HandleFunc("GET /api/v1/auth/methods", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		avail := ua != nil
		n := 0
		if avail {
			n = ua.Store.Count()
		}
		writeJSON(w, http.StatusOK, map[string]any{"available": avail, "password": avail && n > 0, "bootstrap": avail && n == 0})
	})
	mux.HandleFunc("GET /api/v1/auth/me", func(w http.ResponseWriter, r *http.Request) {
		p := principalOf(r)
		w.Header().Set("Cache-Control", "no-store")
		if p.User == "" {
			writeJSON(w, http.StatusOK, map[string]any{"user": "", "role": p.Role, "via": "key"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"user": p.User, "role": p.Role, "via": "user", "expiresAt": p.Expires.UTC().Format(time.RFC3339)})
	})
	if ua == nil {
		for _, pat := range []string{"POST /api/v1/auth/login", "POST /api/v1/auth/password", "GET /api/v1/users", "POST /api/v1/users", "PATCH /api/v1/users/{name}", "DELETE /api/v1/users/{name}"} {
			mux.HandleFunc(pat, func(w http.ResponseWriter, r *http.Request) {
				jsonErr(w, http.StatusServiceUnavailable, unavailableMsg)
			})
		}
		mux.HandleFunc("POST /api/v1/auth/logout", func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(http.StatusNoContent) })
		return
	}

	mux.HandleFunc("POST /api/v1/auth/login", ua.login)
	mux.HandleFunc("POST /api/v1/auth/logout", func(w http.ResponseWriter, r *http.Request) {
		if p := principalOf(r); p.User != "" {
			ua.Sessions.Revoke(bearerOf(r))
			log.Printf("users: %s signed out (req %s)", p.User, p.RequestID)
		}
		w.WriteHeader(http.StatusNoContent)
	})
	mux.HandleFunc("POST /api/v1/auth/password", ua.changeOwnPassword)
	mux.HandleFunc("GET /api/v1/users", ua.adminOnly(func(w http.ResponseWriter, r *http.Request, p principal) {
		writeJSON(w, http.StatusOK, map[string]any{"users": ua.Store.List()})
	}))
	mux.HandleFunc("POST /api/v1/users", ua.adminOnly(ua.createUser))
	mux.HandleFunc("PATCH /api/v1/users/{name}", ua.adminOnly(ua.updateUser))
	mux.HandleFunc("DELETE /api/v1/users/{name}", ua.adminOnly(ua.deleteUser))
}

func (ua *UserAuth) adminOnly(h func(http.ResponseWriter, *http.Request, principal)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		p := principalOf(r)
		if p.Role != "admin" {
			jsonErr(w, http.StatusForbidden, "admin only")
			return
		}
		h(w, r, p)
	}
}

// who names the caller for the audit line and for a new user's createdBy: the user, or the key that was used.
func who(p principal) string {
	if p.User != "" {
		return p.User
	}
	return p.KeyID
}

func (ua *UserAuth) login(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	var in struct {
		Username string `json:"username"`
		Password string `json:"password"`
	}
	if !decodeBody(w, r, &in) {
		return
	}
	name := strings.ToLower(strings.TrimSpace(in.Username))
	if len(name) > 64 {
		name = name[:64]
	}
	uk, ik := "u:"+name, "ip:"+clientHost(r)
	for _, k := range []string{uk, ik} {
		if blocked, wait := ua.Limiter.Blocked(k); blocked {
			secs := int(wait / time.Second)
			if secs < 1 {
				secs = 1
			}
			w.Header().Set("Retry-After", strconv.Itoa(secs))
			writeJSON(w, http.StatusTooManyRequests, map[string]any{"error": "too many attempts, try again later", "retryAfterSeconds": secs})
			return
		}
	}
	u, err := ua.Store.Authenticate(name, in.Password)
	if err != nil {
		ua.Limiter.Fail(uk)
		ua.Limiter.Fail(ik)
		log.Printf("users: failed sign-in for %q from %s (req %s)", name, clientHost(r), requestID(r))
		jsonErr(w, http.StatusUnauthorized, "invalid username or password")
		return
	}
	ua.Limiter.Reset(uk)
	token, exp, err := ua.Sessions.Start(u.Name)
	if err != nil {
		jsonErr(w, http.StatusInternalServerError, "could not start a session")
		return
	}
	log.Printf("users: %s signed in from %s as %s (req %s)", u.Name, clientHost(r), u.Role, requestID(r))
	writeJSON(w, http.StatusOK, map[string]any{"token": token, "user": u.Name, "role": u.Role, "expiresAt": exp.UTC().Format(time.RFC3339)})
}

func (ua *UserAuth) changeOwnPassword(w http.ResponseWriter, r *http.Request) {
	p := principalOf(r)
	if p.User == "" {
		jsonErr(w, http.StatusBadRequest, "API keys have no password")
		return
	}
	var in struct {
		Current string `json:"current"`
		New     string `json:"new"`
	}
	if !decodeBody(w, r, &in) {
		return
	}
	// A stolen session must not be able to guess the current password without limit.
	uk := "u:" + p.User
	if blocked, wait := ua.Limiter.Blocked(uk); blocked {
		secs := int(wait/time.Second) + 1
		w.Header().Set("Retry-After", strconv.Itoa(secs))
		writeJSON(w, http.StatusTooManyRequests, map[string]any{"error": "too many attempts, try again later", "retryAfterSeconds": secs})
		return
	}
	if !ua.Store.VerifyPassword(p.User, in.Current) {
		ua.Limiter.Fail(uk)
		jsonErr(w, http.StatusUnauthorized, "the current password is wrong")
		return
	}
	if err := ua.Store.SetPassword(p.User, in.New); err != nil {
		var ve *users.ValidationError
		if errors.As(err, &ve) {
			jsonErr(w, http.StatusBadRequest, ve.Msg)
			return
		}
		jsonErr(w, http.StatusInternalServerError, "could not save the new password")
		return
	}
	ua.Limiter.Reset(uk)
	n := ua.Sessions.RevokeOthers(p.User, bearerOf(r))
	log.Printf("users: %s changed their own password, ended %d other sessions (req %s)", p.User, n, p.RequestID)
	w.WriteHeader(http.StatusNoContent)
}

func (ua *UserAuth) createUser(w http.ResponseWriter, r *http.Request, p principal) {
	var in struct {
		Name     string     `json:"name"`
		Password string     `json:"password"`
		Role     users.Role `json:"role"`
	}
	if !decodeBody(w, r, &in) {
		return
	}
	u, err := ua.Store.Add(in.Name, in.Password, in.Role, who(p))
	if err != nil {
		ua.storeError(w, err)
		return
	}
	log.Printf("users: %s created user %s as %s (req %s)", who(p), u.Name, u.Role, p.RequestID)
	writeJSON(w, http.StatusCreated, u)
}

func (ua *UserAuth) updateUser(w http.ResponseWriter, r *http.Request, p principal) {
	name := r.PathValue("name")
	var in struct {
		Role     *users.Role `json:"role"`
		Password *string     `json:"password"`
	}
	if !decodeBody(w, r, &in) {
		return
	}
	if in.Role == nil && in.Password == nil {
		jsonErr(w, http.StatusBadRequest, "send a role, a password, or both")
		return
	}
	if _, ok := ua.Store.Get(name); !ok {
		jsonErr(w, http.StatusNotFound, users.ErrNotFound.Error())
		return
	}
	if in.Role != nil && name == p.User && *in.Role != users.Admin {
		jsonErr(w, http.StatusBadRequest, "you cannot change your own role: ask another admin")
		return
	}
	if in.Password != nil && name == p.User {
		jsonErr(w, http.StatusBadRequest, "change your own password from the account menu, which asks for the current one")
		return
	}
	// Check both before saving either, so a bad password does not leave the role changed.
	if in.Role != nil && !in.Role.Valid() {
		jsonErr(w, http.StatusBadRequest, "the role is admin or readonly")
		return
	}
	if in.Password != nil {
		if err := users.CheckPassword(*in.Password); err != nil {
			ua.storeError(w, err)
			return
		}
	}
	if in.Role != nil {
		if _, err := ua.Store.SetRole(name, *in.Role); err != nil {
			ua.storeError(w, err)
			return
		}
	}
	if in.Password != nil {
		if err := ua.Store.SetPassword(name, *in.Password); err != nil {
			ua.storeError(w, err)
			return
		}
	}
	ended := ua.Sessions.RevokeUser(name) // a changed role or password means signing in again
	log.Printf("users: %s updated user %s (role changed: %t, password reset: %t), ended %d sessions (req %s)", who(p), name, in.Role != nil, in.Password != nil, ended, p.RequestID)
	u, _ := ua.Store.Get(name)
	writeJSON(w, http.StatusOK, u)
}

func (ua *UserAuth) deleteUser(w http.ResponseWriter, r *http.Request, p principal) {
	name := r.PathValue("name")
	if name == p.User {
		jsonErr(w, http.StatusBadRequest, "you cannot remove your own account: ask another admin")
		return
	}
	if err := ua.Store.Remove(name); err != nil {
		ua.storeError(w, err)
		return
	}
	ended := ua.Sessions.RevokeUser(name)
	log.Printf("users: %s removed user %s, ended %d sessions (req %s)", who(p), name, ended, p.RequestID)
	w.WriteHeader(http.StatusNoContent)
}

func (ua *UserAuth) storeError(w http.ResponseWriter, err error) {
	var ve *users.ValidationError
	switch {
	case errors.As(err, &ve):
		jsonErr(w, http.StatusBadRequest, ve.Msg)
	case errors.Is(err, users.ErrExists):
		jsonErr(w, http.StatusConflict, err.Error())
	case errors.Is(err, users.ErrNotFound):
		jsonErr(w, http.StatusNotFound, err.Error())
	default:
		log.Printf("users: store error: %v", err)
		jsonErr(w, http.StatusInternalServerError, "could not save the change")
	}
}
