// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

//go:build linux && shukrabpf

package bpfgen

import (
	"errors"
	"fmt"
	"os"
	"runtime"
	"strconv"
	"strings"
	"syscall"
	"unsafe"

	"github.com/cilium/ebpf/link"
	"golang.org/x/sys/unix"
)

// A syscall tracepoint (syscalls:sys_enter_*) runs its BPF programs only on the CPUs that have a perf event open for
// it. link.Tracepoint opens one event, on CPU 0, so a program attached that way saw the calls made on CPU 0 and none
// made anywhere else: on a 4-CPU runner the VMM tripwire reported opens made on one CPU in four. The programs on a
// tracepoint are shared by all its events, so the other CPUs only need an event of their own; no program is attached
// to it. Other tracepoints (sched, tcp) do not have this limit and are attached as before.
const perCPUGroup = "syscalls"

// perCPULink is a tracepoint link together with the per-CPU events that make it run on every CPU. Closing it closes both.
type perCPULink struct {
	link.Link
	fds []int
}

func (l *perCPULink) Close() error {
	var errs []error
	for _, fd := range l.fds {
		if err := unix.Close(fd); err != nil {
			errs = append(errs, err)
		}
	}
	l.fds = nil
	errs = append(errs, l.Link.Close())
	return errors.Join(errs...)
}

// onlineCPUs returns the CPUs that are online now.
func onlineCPUs() []int {
	if b, err := os.ReadFile("/sys/devices/system/cpu/online"); err == nil {
		if cpus, err := parseCPUList(string(b)); err == nil {
			return cpus
		}
	}
	n := runtime.NumCPU()
	cpus := make([]int, n)
	for i := range cpus {
		cpus[i] = i
	}
	return cpus
}

func tracepointID(group, name string) (uint64, error) {
	var last error
	for _, root := range []string{"/sys/kernel/tracing", "/sys/kernel/debug/tracing"} {
		b, err := os.ReadFile(root + "/events/" + group + "/" + name + "/id")
		if err != nil {
			last = err
			continue
		}
		return strconv.ParseUint(strings.TrimSpace(string(b)), 10, 64)
	}
	return 0, last
}

// spreadOverCPUs opens a perf event for the tracepoint on every online CPU but 0 (which l already has) and returns l
// wrapped so that closing it closes them. On error nothing is left open and l is returned unchanged for the caller
// to close.
func spreadOverCPUs(l link.Link, group, name string) (link.Link, error) {
	id, err := tracepointID(group, name)
	if err != nil {
		return l, fmt.Errorf("tracepoint id: %w", err)
	}
	w := &perCPULink{Link: l}
	for _, cpu := range onlineCPUs() {
		if cpu == 0 {
			continue
		}
		attr := unix.PerfEventAttr{Type: unix.PERF_TYPE_TRACEPOINT, Config: id, Sample: 1, Sample_type: unix.PERF_SAMPLE_RAW, Wakeup: 1}
		attr.Size = uint32(unsafe.Sizeof(attr))
		fd, err := unix.PerfEventOpen(&attr, -1, cpu, -1, unix.PERF_FLAG_FD_CLOEXEC)
		if err != nil {
			if errors.Is(err, syscall.ENODEV) { // went offline since the list was read
				continue
			}
			for _, f := range w.fds {
				unix.Close(f)
			}
			return l, fmt.Errorf("cpu %d: perf_event_open: %w", cpu, err)
		}
		w.fds = append(w.fds, fd)
	}
	return w, nil
}
