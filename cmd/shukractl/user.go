// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

package main

import (
	"bufio"
	"encoding/json"
	"fmt"
	"io"
	"net/url"
	"os"
	"os/exec"
	"strings"
	"text/tabwriter"
)

const userUsage = `usage:
  shukractl user list
  shukractl user add <name> [--role admin|readonly] [--password-stdin]
  shukractl user passwd <name> [--password-stdin]
  shukractl user role <name> admin|readonly
  shukractl user remove <name>

These need the daemon's admin API key (SHUKRA_API_KEY or ~/.shukra/api-key) and a daemon started with -data-dir.
A password is asked for without echo, or read from standard input with --password-stdin. It is never a flag.`

func userCmd(args []string, out io.Writer) error {
	if len(args) == 0 || args[0] == "-h" || args[0] == "--help" {
		fmt.Fprintln(out, userUsage)
		return nil
	}
	rest := args[1:]
	switch args[0] {
	case "list", "ls":
		return userList(rest, out)
	case "add":
		name, err := userName("add", rest)
		if err != nil {
			return err
		}
		role := flagValue(rest, "--role", "readonly")
		pw, err := readNewPassword(has(rest, "--password-stdin"), out)
		if err != nil {
			return err
		}
		body, _ := json.Marshal(map[string]string{"name": name, "password": pw, "role": role})
		if _, _, err := do("POST", "/api/v1/users", body); err != nil {
			return err
		}
		fmt.Fprintf(out, "Created %s (%s). They can sign in to the console with that name and password.\n", name, role)
		return nil
	case "passwd":
		name, err := userName("passwd", rest)
		if err != nil {
			return err
		}
		pw, err := readNewPassword(has(rest, "--password-stdin"), out)
		if err != nil {
			return err
		}
		body, _ := json.Marshal(map[string]string{"password": pw})
		if _, _, err := do("PATCH", "/api/v1/users/"+url.PathEscape(name), body); err != nil {
			return err
		}
		fmt.Fprintf(out, "Password changed for %s. Their open sessions ended.\n", name)
		return nil
	case "role":
		if len(rest) < 2 {
			return fmt.Errorf("user role <name> admin|readonly")
		}
		body, _ := json.Marshal(map[string]string{"role": rest[1]})
		if _, _, err := do("PATCH", "/api/v1/users/"+url.PathEscape(rest[0]), body); err != nil {
			return err
		}
		fmt.Fprintf(out, "%s is now %s. Their open sessions ended.\n", rest[0], rest[1])
		return nil
	case "remove", "rm", "delete":
		name, err := userName("remove", rest)
		if err != nil {
			return err
		}
		if _, _, err := do("DELETE", "/api/v1/users/"+url.PathEscape(name), nil); err != nil {
			return err
		}
		fmt.Fprintf(out, "Removed %s. Their open sessions ended.\n", name)
		return nil
	}
	return fmt.Errorf("unknown user command %q\n%s", args[0], userUsage)
}

func userName(sub string, args []string) (string, error) {
	if len(args) == 0 || strings.HasPrefix(args[0], "-") {
		return "", fmt.Errorf("user %s <name>", sub)
	}
	return args[0], nil
}

func userList(args []string, out io.Writer) error {
	b, _, err := do("GET", "/api/v1/users", nil)
	if err != nil {
		return err
	}
	if has(args, "--json") {
		return (bytesPretty{}).write(out, b)
	}
	var res struct {
		Users []struct{ Name, Role, CreatedAt, CreatedBy, LastLoginAt string } `json:"users"`
	}
	if err := json.Unmarshal(b, &res); err != nil {
		return err
	}
	if len(res.Users) == 0 {
		fmt.Fprintln(out, "No users yet. Create the first admin with: shukractl user add <name> --role admin")
		return nil
	}
	tw := tabwriter.NewWriter(out, 0, 4, 2, ' ', 0)
	fmt.Fprintln(tw, "NAME\tROLE\tCREATED\tBY\tLAST SIGN-IN")
	for _, u := range res.Users {
		last := u.LastLoginAt
		if last == "" {
			last = "never"
		}
		fmt.Fprintf(tw, "%s\t%s\t%s\t%s\t%s\n", u.Name, u.Role, u.CreatedAt, u.CreatedBy, last)
	}
	return tw.Flush()
}

// readNewPassword takes a password from stdin (one line) or asks twice with echo off. It never takes one from a flag,
// which would land in shell history and the process list.
func readNewPassword(fromStdin bool, out io.Writer) (string, error) {
	if fromStdin {
		line, err := bufio.NewReader(os.Stdin).ReadString('\n')
		if err != nil && line == "" {
			return "", fmt.Errorf("no password on standard input")
		}
		return strings.TrimRight(line, "\r\n"), nil
	}
	if !isTTY(os.Stdin) {
		return "", fmt.Errorf("no terminal to ask on: pipe the password in with --password-stdin")
	}
	a, err := promptHidden("Password (12 to 128 characters): ", out)
	if err != nil {
		return "", err
	}
	b, err := promptHidden("Again: ", out)
	if err != nil {
		return "", err
	}
	if a != b {
		return "", fmt.Errorf("the two passwords differ")
	}
	return a, nil
}

func promptHidden(msg string, out io.Writer) (string, error) {
	fmt.Fprint(out, msg)
	off := exec.Command("stty", "-echo")
	off.Stdin = os.Stdin
	if err := off.Run(); err != nil {
		return "", fmt.Errorf("could not turn off echo (is stty installed?): use --password-stdin")
	}
	defer func() {
		on := exec.Command("stty", "echo")
		on.Stdin = os.Stdin
		_ = on.Run()
		fmt.Fprintln(out)
	}()
	line, err := bufio.NewReader(os.Stdin).ReadString('\n')
	if err != nil && line == "" {
		return "", err
	}
	return strings.TrimRight(line, "\r\n"), nil
}
