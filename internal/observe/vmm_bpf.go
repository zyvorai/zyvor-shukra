// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

//go:build shukrabpf && linux

package observe

import (
	"sync"

	"github.com/cilium/ebpf/ringbuf"
	"github.com/zyvorai/shukra/internal/bpfgen"
	"github.com/zyvorai/shukra/internal/event"
)

var vmmStartOnce sync.Once

// DisableVMM keeps the VMM tripwire program from being loaded (shukrad -vmm-tripwires=false). It must be called
// before the programs are attached. The reason starts with "turned off with ", which the doctor reads as a choice
// and not a fault (state.switchedOff).
func DisableVMM() { bpfgen.Disable("vmm", "turned off with -vmm-tripwires=false") }

// StartVMM reads the VMM tripwire ring: the files a VMM process (or something it started) opens, and the calls it
// has no business making. A record that does not decode is counted as lost, never guessed at.
func StartVMM(handler func(event.Event)) {
	vmmStartOnce.Do(func() {
		if handler == nil {
			return
		}
		for _, live := range bpfgen.Collections() {
			if live.Coll == nil || live.Name != "vmm" {
				continue
			}
			m := live.Coll.Maps["vmm_events"]
			if m == nil {
				continue
			}
			rd, err := ringbuf.NewReader(m)
			if err != nil {
				lost.Add(1)
				return
			}
			readTapRing(rd, handler, decodeVMM)
		}
	})
}

// vmmStatNames are the slots of vmm_stats in bpf/vmm.bpf.c, in the order of its VMM_STAT_ enum.
var vmmStatNames = []string{
	"root_direct", "root_walk", "rate_denied", "reserve_failed", "path_empty", "fork_recorded", "fork_failed", "submitted",
	"open_entered", "call_entered", "not_watched",
}

// VMMStats returns the diagnostic counters of the VMM tripwire program, summed over the CPUs: where a call went that
// a test expected to see. ok is false when the program is not loaded. They are read only from the integration test.
func VMMStats() (stats map[string]uint64, ok bool) {
	for _, live := range bpfgen.Collections() {
		if live.Coll == nil || live.Name != "vmm" {
			continue
		}
		m := live.Coll.Maps["vmm_stats"]
		if m == nil {
			return nil, false
		}
		stats = make(map[string]uint64, len(vmmStatNames))
		for i, name := range vmmStatNames {
			var perCPU []uint64
			if err := m.Lookup(uint32(i), &perCPU); err != nil {
				return nil, false
			}
			var sum uint64
			for _, v := range perCPU {
				sum += v
			}
			stats[name] = sum
		}
		return stats, true
	}
	return nil, false
}
