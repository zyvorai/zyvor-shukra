// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

package observe

import (
	"os"
	"regexp"
	"strings"
	"testing"
)

// The counters are read by index, so the names in vmm_bpf.go must be in the order of the VMM_STAT_ enum in
// bpf/vmm.bpf.c. Neither file can be built outside Linux with the BPF tag, so this reads both as text.
func TestVMMStatNamesMatchTheKernelEnum(t *testing.T) {
	c, err := os.ReadFile("../../bpf/vmm.bpf.c")
	if err != nil {
		t.Fatal(err)
	}
	g, err := os.ReadFile("vmm_bpf.go")
	if err != nil {
		t.Fatal(err)
	}
	var want []string
	for _, m := range regexp.MustCompile(`(?m)^\s*VMM_STAT_([A-Z_]+),`).FindAllStringSubmatch(string(c), -1) {
		if m[1] != "MAX" {
			want = append(want, strings.ToLower(m[1]))
		}
	}
	block := regexp.MustCompile(`(?s)var vmmStatNames = \[\]string\{(.*?)\n\}`).FindStringSubmatch(string(g))
	if block == nil {
		t.Fatal("vmmStatNames not found in vmm_bpf.go")
	}
	var got []string
	for _, m := range regexp.MustCompile(`"([a-z_]+)"`).FindAllStringSubmatch(block[1], -1) {
		got = append(got, m[1])
	}
	if len(want) < 8 || strings.Join(got, ",") != strings.Join(want, ",") {
		t.Fatalf("vmmStatNames and the VMM_STAT_ enum disagree:\n go:   %v\n enum: %v", got, want)
	}
}
