// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

package bpfgen

import (
	"reflect"
	"testing"
)

func TestParseCPUList(t *testing.T) {
	good := map[string][]int{
		"0":         {0},
		"0-3":       {0, 1, 2, 3},
		"0-1,4,6-7": {0, 1, 4, 6, 7},
		" 2-3\n":    {2, 3},
	}
	for in, want := range good {
		got, err := parseCPUList(in)
		if err != nil || !reflect.DeepEqual(got, want) {
			t.Errorf("%q: got %v, %v want %v", in, got, err, want)
		}
	}
	for _, bad := range []string{"", "x", "3-1", "0-3,2", "-1", "1,,2", "0-99999"} {
		if got, err := parseCPUList(bad); err == nil {
			t.Errorf("%q accepted: %v", bad, got)
		}
	}
}
