// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

//go:build shukrabpf && linux

package observe

import (
	"fmt"
	"os"
	"os/exec"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"testing"
	"time"
	"unsafe"

	"github.com/cilium/ebpf"
	"golang.org/x/sys/unix"

	"github.com/zyvorai/shukra/internal/bpfgen"
	"github.com/zyvorai/shukra/internal/event"
)

// TestKernelIntegrationVMMTripwires loads the real vmm program and checks what it reports against calls this test
// makes itself. The test process stands in for a QEMU process: it is put on the watched list, so what it opens, and
// what the programs it starts open, are what a VMM and its children would do. Nothing else on the machine is
// watched, so nothing else can move the numbers, and it is safe on a production host: its maps are its own.
//
//	sudo SHUKRA_BPF_TEST=1 go test -tags shukrabpf -run TestKernelIntegrationVMM -v ./internal/observe
func TestKernelIntegrationVMMTripwires(t *testing.T) {
	if os.Getenv("SHUKRA_BPF_TEST") != "1" {
		t.Skip("set SHUKRA_BPF_TEST=1 to load BPF programs into the kernel")
	}
	if os.Geteuid() != 0 {
		t.Skip("loading BPF programs needs root")
	}
	for _, p := range Programs() {
		if p.Name == "vmm" && !strings.HasPrefix(p.Status, "attached") {
			t.Fatalf("vmm is not attached: %s %s", p.Status, p.Detail)
		}
	}

	var mu sync.Mutex
	var events []event.Event
	logEnvironment(t)
	StartVMM(func(e event.Event) {
		mu.Lock()
		events = append(events, e)
		mu.Unlock()
		if e.Path != "" {
			arrivals.LoadOrStore(e.Path, time.Now()) // when the test's reader goroutine got it, for settle()
		}
	})
	t.Cleanup(func() { logVMMStats(t, "at the end") })
	me := uint32(os.Getpid())
	SetWatched([]uint32{me})
	t.Cleanup(func() { SetWatched(nil) })
	logWatched(t, "right after SetWatched", me)
	logVMMStats(t, "before the first subtest")
	probeWatchedOpens(t, me)

	// found waits for an event that satisfies pred, since the ring is read by another goroutine.
	found := func(pred func(event.Event) bool) (event.Event, bool) {
		for i := 0; i < 100; i++ {
			mu.Lock()
			for _, e := range events {
				if pred(e) {
					mu.Unlock()
					return e, true
				}
			}
			mu.Unlock()
			time.Sleep(20 * time.Millisecond)
		}
		diagnose(t, &mu, &events)
		return event.Event{}, false
	}
	openOf := func(path string) func(event.Event) bool {
		return func(e event.Event) bool { return e.Kind == event.KindVMMOpen && e.Path == path }
	}
	callOf := func(name string) func(event.Event) bool {
		return func(e event.Event) bool { return e.Kind == event.KindVMMCall && e.Syscall == name && e.TGID == me }
	}
	unique := func(what string) string {
		return fmt.Sprintf("/nonexistent-shukra-%d-%s-%d", me, what, time.Now().UnixNano())
	}
	quiet := func() { time.Sleep(1100 * time.Millisecond) } // a fresh second for the rate limit

	t.Run("a file the watched process opens is reported with its path, and as a read", func(t *testing.T) {
		p := unique("own")
		_, _ = os.Open(p)
		e, ok := found(openOf(p))
		if !ok {
			t.Fatal("no event")
		}
		if e.Syscall != "openat" || e.PID != me || e.TGID != me || e.Write || e.Comm == "" {
			t.Fatalf("%+v", e)
		}
	})

	t.Run("an open that asks to write says so", func(t *testing.T) {
		p := unique("write")
		f, err := os.OpenFile(p, os.O_WRONLY|os.O_CREATE, 0o600)
		if err == nil {
			f.Close()
			os.Remove(p)
		}
		if e, ok := found(openOf(p)); !ok || !e.Write {
			t.Fatalf("%+v %v", e, ok)
		}
	})

	t.Run("a program the watched process starts is seen, with its own name, and so are its children", func(t *testing.T) {
		child := unique("child")
		_ = exec.Command("cat", child).Run()
		e, ok := found(openOf(child))
		if !ok || e.Comm != "cat" || e.PID == me || e.TGID != me {
			t.Fatalf("a child: %+v %v", e, ok)
		}
		two := unique("two")
		_ = exec.Command("sh", "-c", "cat "+two+"; true").Run()
		if e, ok := found(openOf(two)); !ok || e.Comm != "cat" || e.TGID != me {
			t.Fatalf("a grandchild: %+v %v", e, ok)
		}
		three := unique("three")
		_ = exec.Command("sh", "-c", "sh -c 'cat "+three+"; true'; true").Run()
		if e, ok := found(openOf(three)); !ok || e.Comm != "cat" || e.TGID != me {
			t.Fatalf("a great-grandchild: %+v %v", e, ok)
		}
	})

	t.Run("a process is the VMM's however deep it goes", func(t *testing.T) {
		// a script that runs itself one level less deep until it is at the bottom, where it opens the file: eight
		// shells down, where the walk through parents reaches three, so this is the fork tracking
		f, err := os.CreateTemp("", "shukra-deep-*.sh")
		if err != nil {
			t.Fatal(err)
		}
		defer os.Remove(f.Name())
		_, _ = f.WriteString("n=$1\nif [ \"$n\" -gt 0 ]; then sh \"$0\" $((n-1)) \"$2\"; true; else cat \"$2\"; true; fi\n")
		f.Close()
		deep := unique("deep")
		_ = exec.Command("sh", f.Name(), "8", deep).Run()
		if e, ok := found(openOf(deep)); !ok || e.Comm != "cat" || e.TGID != me {
			t.Fatalf("%+v %v", e, ok)
		}
	})

	t.Run("a process whose parent has exited is still the VMM's: a shell that daemonises does not escape", func(t *testing.T) {
		orphan := unique("orphan")
		// the shell starts a background job and exits at once, so the job is re-parented to init before it opens anything
		_ = exec.Command("sh", "-c", "(sleep 0.4; cat "+orphan+") & exit 0").Run()
		if e, ok := found(openOf(orphan)); !ok || e.Comm != "cat" || e.TGID != me {
			t.Fatalf("%+v %v", e, ok)
		}
	})

	t.Run("a process that was already running when the VMM was first seen is found through its parents", func(t *testing.T) {
		SetWatched(nil)
		early := unique("early")
		cmd := exec.Command("sh", "-c", "read x; cat "+early+"; true")
		in, err := cmd.StdinPipe()
		if err != nil {
			t.Fatal(err)
		}
		if err := cmd.Start(); err != nil {
			t.Fatal(err)
		}
		SetWatched([]uint32{me}) // the shell was forked before this, so it is not in the kernel's table of descendants
		_, _ = in.Write([]byte("go\n"))
		in.Close()
		_ = cmd.Wait()
		if e, ok := found(openOf(early)); !ok || e.Comm != "cat" || e.TGID != me {
			t.Fatalf("%+v %v", e, ok)
		}
	})

	t.Run("nothing is reported for a process that is not watched", func(t *testing.T) {
		SetWatched(nil)
		p := unique("unwatched")
		_, _ = os.Open(p)
		_ = exec.Command("cat", p).Run()
		time.Sleep(500 * time.Millisecond)
		if _, ok := found(openOf(p)); ok {
			t.Fatal("an unwatched process was reported")
		}
		SetWatched([]uint32{me})
		p2 := unique("watched-again")
		_, _ = os.Open(p2)
		if _, ok := found(openOf(p2)); !ok {
			t.Fatal("putting it back on the list did not bring the reports back")
		}
	})

	t.Run("a relative path is reported as given, and one relative to a descriptor says which", func(t *testing.T) {
		rel := fmt.Sprintf("relative-shukra-%d", time.Now().UnixNano())
		_, _ = os.Open(rel)
		if e, ok := found(openOf(rel)); !ok || e.Detail != "" {
			t.Fatalf("%+v %v", e, ok)
		}
		dir, err := os.Open("/tmp")
		if err != nil {
			t.Skip("no /tmp")
		}
		defer dir.Close()
		viaFD := fmt.Sprintf("viafd-shukra-%d", time.Now().UnixNano())
		_, _ = unix.Openat(int(dir.Fd()), viaFD, unix.O_RDONLY, 0)
		if e, ok := found(openOf(viaFD)); !ok || e.Detail != fmt.Sprintf("relative to fd %d", dir.Fd()) {
			t.Fatalf("%+v %v", e, ok)
		}
	})

	t.Run("a path longer than the buffer is cut to it", func(t *testing.T) {
		long := "/nonexistent-" + strings.Repeat("a", 400)
		_, _ = os.Open(long)
		e, ok := found(func(e event.Event) bool {
			return e.Kind == event.KindVMMOpen && strings.HasPrefix(e.Path, "/nonexistent-aaaa") && len(e.Path) > 200
		})
		if !ok || len(e.Path) != vmmPathMax-1 {
			t.Fatalf("%d %v", len(e.Path), ok)
		}
	})

	t.Run("each call a VMM has no business making is reported by name, with its arguments", func(t *testing.T) {
		unix.Syscall6(unix.SYS_PTRACE, 2, 1, 0, 0, 0, 0) // PEEKDATA on init: refused, and reported first
		if e, ok := found(callOf("ptrace")); !ok || e.Detail != "request 2 (PEEKDATA) on pid 1" {
			t.Fatalf("ptrace: %+v %v", e, ok)
		}
		_ = unix.Mount("none", "/nonexistent-shukra-mount", "tmpfs", 0, "")
		if e, ok := found(callOf("mount")); !ok || e.Detail != "flags 0x0" {
			t.Fatalf("mount: %+v %v", e, ok)
		}
		_ = unix.Unshare(0)
		if e, ok := found(callOf("unshare")); !ok || e.Detail != "no namespace flag" {
			t.Fatalf("unshare: %+v %v", e, ok)
		}
		unix.Syscall(unix.SYS_SETNS, ^uintptr(0), 0, 0)
		if e, ok := found(callOf("setns")); !ok || e.Detail != "into the namespace of fd -1, type 0x0" {
			t.Fatalf("setns: %+v %v", e, ok)
		}
		unix.Syscall6(unix.SYS_PROCESS_VM_READV, 1, 0, 0, 0, 0, 0)
		if e, ok := found(callOf("process_vm_readv")); !ok || e.Detail != "reads the memory of pid 1" {
			t.Fatalf("process_vm_readv: %+v %v", e, ok)
		}
		unix.Syscall6(unix.SYS_PROCESS_VM_WRITEV, 1, 0, 0, 0, 0, 0)
		if e, ok := found(callOf("process_vm_writev")); !ok || e.Detail != "writes the memory of pid 1" {
			t.Fatalf("process_vm_writev: %+v %v", e, ok)
		}
	})

	t.Run("a VMM that makes more calls than the limit has the excess counted and reported once the second is over", func(t *testing.T) {
		quiet()
		tag := fmt.Sprintf("/nonexistent-shukra-flood-%d-", me)
		const n = 1200
		for i := 0; i < n; i++ {
			_, _ = os.Open(fmt.Sprintf("%s%d", tag, i))
		}
		quiet()
		_, _ = os.Open(unique("after")) // the next call after the second reports the flood
		f, ok := found(func(e event.Event) bool { return e.Kind == event.KindVMMCall && e.Syscall == "flood" && e.TGID == me })
		if !ok {
			t.Fatal("no flood report")
		}
		mu.Lock()
		reported := 0
		for _, e := range events {
			if e.Kind == event.KindVMMOpen && strings.HasPrefix(e.Path, tag) {
				reported++
			}
		}
		mu.Unlock()
		if reported > 320 || reported < 250 {
			t.Fatalf("%d of %d reported: the limit is 300 a second", reported, n)
		}
		if f.Count < uint64(n-reported-100) || f.Count > uint64(n-reported+50) {
			t.Fatalf("the flood says %d were not reported, and %d were reported of %d", f.Count, reported, n)
		}
	})

	t.Run("the process id of a call is the process, not the thread, and the VMM is the root", func(t *testing.T) {
		// Several goroutines, each pinned to its own OS thread and held there until all are ready, so that at most one of
		// them can be on the process's main thread (the one whose id is the process id) and the rest cannot be.
		const n = 8
		paths := make([]string, n)
		tids := make([]int, n)
		start := make(chan struct{})
		var wg sync.WaitGroup
		for i := range paths {
			paths[i] = unique(fmt.Sprintf("thread%d", i))
			wg.Add(1)
			go func(i int) {
				defer wg.Done()
				runtime.LockOSThread()
				defer runtime.UnlockOSThread()
				tids[i] = syscall.Gettid()
				<-start
				_, _ = os.Open(paths[i])
			}(i)
		}
		time.Sleep(100 * time.Millisecond)
		close(start)
		wg.Wait()
		otherThreads := 0
		for i, p := range paths {
			e, ok := found(openOf(p))
			if !ok || e.PID != me || e.TGID != me {
				t.Fatalf("%+v %v (thread %d)", e, ok, tids[i])
			}
			if uint32(tids[i]) != me {
				otherThreads++
			}
		}
		if otherThreads == 0 {
			t.Fatal("no call was made from a thread other than the main one, so this proves nothing")
		}
	})
}

// logEnvironment says which kernel and which programs this ran against, so a failure on one machine can be told
// from a pass on another.
func logEnvironment(t *testing.T) {
	var u unix.Utsname
	if err := unix.Uname(&u); err == nil {
		t.Logf("kernel %s, pid %d, euid %d", unix.ByteSliceToString(u.Release[:]), os.Getpid(), os.Geteuid())
	}
	for _, p := range Programs() {
		if p.Name == "vmm" {
			t.Logf("vmm program: %s %s", p.Status, p.Detail)
		}
	}
}

// diagnose is called when a wait for an event ran out. It says what did arrive, so a failure shows whether the
// ring delivered nothing (the programs did not fire, or the process was not watched) or delivered other events
// (the wait was for the wrong thing), and how many records the reader had to drop.
func diagnose(t *testing.T, mu *sync.Mutex, events *[]event.Event) {
	mu.Lock()
	defer mu.Unlock()
	counts := map[string]int{}
	for _, e := range *events {
		counts[fmt.Sprintf("%v/%s", e.Kind, e.Syscall)]++
	}
	t.Logf("no matching event; %d received so far, %d dropped by the reader, by kind: %v", len(*events), lost.Load(), counts)
	logVMMStats(t, "at the failed wait")
	logWatched(t, "at the failed wait", uint32(os.Getpid()))
	empty := 0
	for _, e := range *events {
		if e.Kind == event.KindVMMOpen && e.Path == "" {
			empty++
		}
	}
	t.Logf("open events that arrived with an empty path: %d", empty)
	// Every event that arrived, oldest first, so a failure shows which path or call did come and which did not
	// (the watched process is the test's own tgid, printed below). Capped so a flood subtest cannot bury the log.
	const maxListed = 120
	from := len(*events) - maxListed
	if from < 0 {
		from = 0
	}
	if from > 0 {
		t.Logf("  (%d earlier events not listed)", from)
	}
	t.Logf("  test process is tgid %d; listing %d events:", os.Getpid(), len(*events)-from)
	for _, e := range (*events)[from:] {
		t.Logf("  %s %s pid %d tgid %d comm %q path %q", e.TS.UTC().Format("15:04:05.000000"), e.Syscall, e.PID, e.TGID, e.Comm, e.Path)
	}
}

// logVMMStats prints the kernel-side counters of the vmm program (see VMM_STAT_ in bpf/vmm.bpf.c): the reader's
// "dropped" count cannot see a call the program refused to report or a record the ring had no room for.
func logVMMStats(t *testing.T, when string) {
	t.Helper()
	st, ok := VMMStats()
	if !ok {
		t.Logf("vmm kernel counters %s: not available", when)
		return
	}
	t.Logf("vmm kernel counters %s: %v", when, st)
}

// logWatched says which tgids the kernel's vmm_watched map holds, in every loaded collection named "vmm" (there
// should be one), and whether the test process is among them. A failure where the kernel counted opens as
// "not_watched" shows here whether the pid never got into the map, was taken out, or went into a different map
// from the one the attached program reads.
func logWatched(t *testing.T, when string, me uint32) {
	t.Helper()
	n := 0
	for _, live := range bpfgen.Collections() {
		if live.Coll == nil || live.Name != "vmm" {
			continue
		}
		n++
		m := live.Coll.Maps["vmm_watched"]
		if m == nil {
			t.Logf("vmm_watched %s: collection %d has no vmm_watched map", when, n)
			continue
		}
		var keys []uint32
		var k uint32
		var v uint8
		it := m.Iterate()
		for it.Next(&k, &v) {
			keys = append(keys, k)
		}
		var self uint8
		err := m.Lookup(me, &self)
		t.Logf("vmm_watched %s: collection %d (map fd %d) holds %v; test tgid %d lookup: value %d, err %v", when, n, m.FD(), keys, me, self, err)
		if d := live.Coll.Maps["vmm_desc"]; d != nil {
			var root uint32
			t.Logf("vmm_desc %s: test tgid %d lookup err %v (root %d)", when, me, d.Lookup(me, &root), root)
		}
	}
	if n != 1 {
		t.Logf("vmm_watched %s: %d collections named vmm are loaded, expected 1", when, n)
	}
}

// probeWatchedOpens makes a few opens of paths that do not exist, at growing delays after SetWatched, and says for each
// whether the kernel counted it as made by a watched process. CI has shown the first open after SetWatched not being
// counted as watched even though the pid was already in vmm_watched, while opens a couple of seconds later were. This
// shows how long after SetWatched the first open starts being counted, and on which thread each was made, so a
// timing effect can be told from a one-off. It asserts nothing; the subtests below do the testing.
//
// Only root_direct and submitted can be attributed to this process (the other counters also move for every other
// process on the machine), so those are what is reported per open, with the other two for scale.
func probeWatchedOpens(t *testing.T, me uint32) {
	t.Helper()
	delays := []time.Duration{0, time.Millisecond, 2 * time.Millisecond, 5 * time.Millisecond, 10 * time.Millisecond,
		20 * time.Millisecond, 50 * time.Millisecond, 100 * time.Millisecond, 200 * time.Millisecond, 500 * time.Millisecond}
	existing := taskIDs()
	t.Logf("watched-open probe: threads of this process before the first open: %s", describeTasks(existing))
	start := time.Now()
	for i, at := range delays {
		if wait := time.Until(start.Add(at)); wait > 0 {
			time.Sleep(wait)
		}
		before, ok := VMMStats()
		if !ok {
			t.Logf("watched-open probe: the vmm counters are not available")
			return
		}
		path := fmt.Sprintf("/nonexistent-shukra-probe-%d-%d", me, i)
		callAt := time.Now()
		_, _ = os.Open(path)
		returnedAt := time.Now()
		after, _ := VMMStats()
		t.Logf("watched-open probe %d, %v after the start, tid %d (existed before the probe: %v): root_direct %+d, submitted %+d (all processes: open_entered %+d, not_watched %+d)",
			i, time.Since(start).Round(time.Microsecond), unix.Gettid(), existing[unix.Gettid()],
			int64(after["root_direct"])-int64(before["root_direct"]), int64(after["submitted"])-int64(before["submitted"]),
			int64(after["open_entered"])-int64(before["open_entered"]), int64(after["not_watched"])-int64(before["not_watched"]))
		settle(t, fmt.Sprintf("probe %d", i), path, callAt, returnedAt, before, after)
	}
	probeThreads(t, me)
	probeCPUs(t, me, "as attached")
	attachOpenPerCPU(t)
	probeCPUs(t, me, "with a hook on every CPU")
	time.Sleep(1100 * time.Millisecond) // leave the rate limit a fresh second for the first subtest
}

// taskIDs lists the threads of this process (the numbers in /proc/self/task).
func taskIDs() map[int]bool {
	out := map[int]bool{}
	ents, err := os.ReadDir("/proc/self/task")
	if err != nil {
		return out
	}
	for _, e := range ents {
		var id int
		if _, err := fmt.Sscanf(e.Name(), "%d", &id); err == nil {
			out[id] = true
		}
	}
	return out
}

func describeTasks(tasks map[int]bool) string {
	var ids []int
	for id := range tasks {
		ids = append(ids, id)
	}
	sort.Ints(ids)
	var parts []string
	for _, id := range ids {
		comm, _ := os.ReadFile(fmt.Sprintf("/proc/self/task/%d/comm", id))
		parts = append(parts, fmt.Sprintf("%d(%s)", id, strings.TrimSpace(string(comm))))
	}
	return fmt.Sprintf("%d: %s", len(ids), strings.Join(parts, " "))
}

// threadProbeResult is what one open on one thread moved in the kernel counters.
type threadProbeResult struct {
	tid                     int
	rootDirect, submitted   int64
	openEntered, notWatched int64
	existedBefore           bool
}

// probeThreads asks, thread by thread, whether an open made on that thread reaches the vmm program. The probe above
// showed opens on one thread never reaching the hook (open_entered did not move for any process) while opens on
// another thread, a few tens of milliseconds later, did. This separates "the thread" from "the time":
//
//	fresh:   each open is made on a thread that did not exist a moment before (a goroutine locked to its thread
//	         that then exits takes its thread with it, so the next one gets a new thread), eight times in a row;
//	parked:  eight threads are created and kept alive, then each in turn makes an open, so the older threads of
//	         a process are tried as well as new ones.
//
// A line says root_direct +1 when the hook ran and recognised the process, +0 when it did not (not_watched is
// reported too: it moves when the hook ran and did not recognise the caller). One open at a time, so what moved
// can be put down to it. Nothing is asserted.
func probeThreads(t *testing.T, me uint32) {
	t.Helper()
	one := func(label string, i int, before map[int]bool) threadProbeResult {
		tid := unix.Gettid()
		pre, ok := VMMStats()
		if !ok {
			return threadProbeResult{tid: tid}
		}
		path := fmt.Sprintf("/nonexistent-shukra-thread-%d-%s-%d", me, label, i)
		callAt := time.Now()
		_, _ = os.Open(path)
		returnedAt := time.Now()
		post, _ := VMMStats()
		defer settle(t, fmt.Sprintf("thread %s %d", label, i), path, callAt, returnedAt, pre, post)
		d := func(k string) int64 { return int64(post[k]) - int64(pre[k]) }
		return threadProbeResult{tid: tid, rootDirect: d("root_direct"), submitted: d("submitted"), openEntered: d("open_entered"),
			notWatched: d("not_watched"), existedBefore: before[tid]}
	}
	report := func(label string, i int, r threadProbeResult) {
		verdict := "COUNTED"
		if r.rootDirect == 0 {
			verdict = "MISSED"
		}
		t.Logf("thread probe %s %d: tid %d (existed before this probe: %v): %s; root_direct %+d, submitted %+d (all processes: open_entered %+d, not_watched %+d)",
			label, i, r.tid, r.existedBefore, verdict, r.rootDirect, r.submitted, r.openEntered, r.notWatched)
	}

	for i := 0; i < 8; i++ {
		before := taskIDs()
		done := make(chan threadProbeResult)
		go func(i int) {
			runtime.LockOSThread() // never unlocked: the thread ends with the goroutine, so the next round gets a new one
			done <- one("fresh", i, before)
		}(i)
		report("fresh", i, <-done)
	}

	type request struct{ reply chan threadProbeResult }
	workers := make([]chan request, 8)
	ready := make(chan int, 8)
	for i := range workers {
		workers[i] = make(chan request)
		go func(i int) {
			runtime.LockOSThread()
			ready <- unix.Gettid()
			for r := range workers[i] {
				r.reply <- one("parked", i, nil)
			}
		}(i)
	}
	for range workers {
		<-ready
	}
	t.Logf("thread probe parked: threads of this process now: %s", describeTasks(taskIDs()))
	for i, ch := range workers {
		reply := make(chan threadProbeResult)
		ch <- request{reply}
		report("parked", i, <-reply)
	}
	for _, ch := range workers {
		close(ch)
	}
}

// arrivals maps the path of each open event to the time the test's reader callback received it.
var arrivals sync.Map

// settle runs when a probe's function returns. It waits up to a second for the event of an open made at callAt, and
// reads the counters again once it has come (or the second is up). The probes above read the counters straight after
// the open and report a miss when root_direct did not move; this says whether the miss was real, with three possible
// readings:
//   - the event arrives and the counters had not moved when read: the hook ran, and the counters (or the read of
//     them) were behind the open;
//   - the event never arrives and the counters never move: the hook did not run for this call;
//   - the event arrives and the counters move only afterwards, or not at all: the counters do not follow events.
//
// Nothing is asserted.
func settle(t *testing.T, label, path string, callAt, returnedAt time.Time, before, immediate map[string]uint64) {
	t.Helper()
	var arrived time.Time
	for deadline := time.Now().Add(time.Second); time.Now().Before(deadline); time.Sleep(2 * time.Millisecond) {
		if v, ok := arrivals.Load(path); ok {
			arrived = v.(time.Time)
			break
		}
	}
	settled, _ := VMMStats()
	d := func(a, b map[string]uint64, k string) int64 { return int64(b[k]) - int64(a[k]) }
	ev := "no event within 1 s"
	if !arrived.IsZero() {
		ev = fmt.Sprintf("event reached the test %v after the call started (%v after it returned)",
			arrived.Sub(callAt).Round(time.Microsecond), arrived.Sub(returnedAt).Round(time.Microsecond))
	}
	t.Logf("timing %s: %s; root_direct right after the open %+d, after settling %+d; submitted right after %+d, after settling %+d",
		label, ev, d(before, immediate, "root_direct"), d(before, settled, "root_direct"),
		d(before, immediate, "submitted"), d(before, settled, "submitted"))
}

// currentCPU is the CPU the calling thread is on right now (it can change a moment later unless the thread is pinned).
func currentCPU() int {
	var cpu, node uint
	if _, _, e := unix.RawSyscall(unix.SYS_GETCPU, uintptr(unsafe.Pointer(&cpu)), uintptr(unsafe.Pointer(&node)), 0); e != 0 {
		return -1
	}
	return int(cpu)
}

// probeCPUs asks whether the vmm program sees an open depending on which CPU it is made on. The thread is pinned to
// each CPU it is allowed to run on in turn, twice over, makes one open of a path that does not exist, and the
// counters say whether the program counted it as made by the watched process. The earlier probes made opens on
// whatever CPU the scheduler chose and found that some were counted and some were not, at random; if the misses
// follow the CPU, this shows which. The thread's own affinity is put back afterwards. Nothing is asserted.
func probeCPUs(t *testing.T, me uint32, label string) {
	t.Helper()
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	var orig unix.CPUSet
	if err := unix.SchedGetaffinity(0, &orig); err != nil {
		t.Logf("cpu probe %s: cannot read the affinity: %v", label, err)
		return
	}
	defer unix.SchedSetaffinity(0, &orig)
	t.Logf("cpu probe %s: %d CPUs allowed for this thread", label, orig.Count())
	counted, missed := map[int]int{}, map[int]int{}
	for round := 0; round < 2; round++ {
		for cpu := 0; cpu < 1024; cpu++ {
			if !orig.IsSet(cpu) {
				continue
			}
			var one unix.CPUSet
			one.Set(cpu)
			if err := unix.SchedSetaffinity(0, &one); err != nil {
				t.Logf("cpu probe %s: cannot pin to cpu %d: %v", label, cpu, err)
				continue
			}
			pre, ok := VMMStats()
			if !ok {
				t.Logf("cpu probe %s: the vmm counters are not available", label)
				return
			}
			on := currentCPU()
			_, _ = os.Open(fmt.Sprintf("/nonexistent-shukra-cpu-%s-%d-%d-%d", label, me, round, cpu))
			post, _ := VMMStats()
			d := int64(post["root_direct"]) - int64(pre["root_direct"])
			verdict := "COUNTED"
			if d == 0 {
				verdict = "MISSED"
				missed[cpu]++
			} else {
				counted[cpu]++
			}
			t.Logf("cpu probe %s round %d: pinned to cpu %d (running on %d, after: %d): %s; root_direct %+d, submitted %+d",
				label, round, cpu, on, currentCPU(), verdict, d, int64(post["submitted"])-int64(pre["submitted"]))
		}
	}
	t.Logf("cpu probe %s summary: counted on %v, missed on %v (CPU: number of rounds)", label, counted, missed)
}

// attachOpenPerCPU attaches a second copy of the vmm openat program to its tracepoint with one perf event per CPU
// (CPUs 1 and up; the normal attach, link.Tracepoint, opens its single event with cpu 0, which is the one CPU where
// opens have been seen). If the hook is only run on the CPUs that have a perf event, the cpu probe after this should
// count on every CPU where the one before counted on CPU 0 alone; if not, the misses are something else. The events
// stay open until the test ends, and are closed then. Nothing is asserted.
func attachOpenPerCPU(t *testing.T) {
	t.Helper()
	var prog *ebpf.Program
	for _, live := range bpfgen.Collections() {
		if live.Coll != nil && live.Name == "vmm" {
			prog = live.Coll.Programs["vmm_openat"]
		}
	}
	if prog == nil {
		t.Logf("per-cpu attach: the vmm_openat program was not found")
		return
	}
	var id []byte
	var err error
	for _, root := range []string{"/sys/kernel/tracing", "/sys/kernel/debug/tracing"} {
		if id, err = os.ReadFile(root + "/events/syscalls/sys_enter_openat/id"); err == nil {
			break
		}
	}
	if err != nil {
		t.Logf("per-cpu attach: cannot read the tracepoint id: %v", err)
		return
	}
	tid, err := strconv.ParseUint(strings.TrimSpace(string(id)), 10, 64)
	if err != nil {
		t.Logf("per-cpu attach: bad tracepoint id %q: %v", id, err)
		return
	}
	var allowed unix.CPUSet
	if err := unix.SchedGetaffinity(0, &allowed); err != nil {
		t.Logf("per-cpu attach: cannot read the affinity: %v", err)
		return
	}
	var fds []int
	t.Cleanup(func() {
		for _, fd := range fds {
			unix.Close(fd)
		}
	})
	for cpu := 1; cpu < 1024; cpu++ {
		if !allowed.IsSet(cpu) {
			continue
		}
		attr := unix.PerfEventAttr{Type: 2 /* PERF_TYPE_TRACEPOINT */, Config: tid, Sample: 1, Sample_type: 1 << 10 /* PERF_SAMPLE_RAW */, Wakeup: 1}
		attr.Size = uint32(unsafe.Sizeof(attr))
		fd, err := unix.PerfEventOpen(&attr, -1, cpu, -1, unix.PERF_FLAG_FD_CLOEXEC)
		if err != nil {
			t.Logf("per-cpu attach: cpu %d: perf_event_open: %v", cpu, err)
			continue
		}
		fds = append(fds, fd)
		if err := unix.IoctlSetInt(fd, unix.PERF_EVENT_IOC_SET_BPF, prog.FD()); err != nil {
			t.Logf("per-cpu attach: cpu %d: set bpf: %v", cpu, err)
			continue
		}
		if err := unix.IoctlSetInt(fd, unix.PERF_EVENT_IOC_ENABLE, 0); err != nil {
			t.Logf("per-cpu attach: cpu %d: enable: %v", cpu, err)
			continue
		}
		t.Logf("per-cpu attach: cpu %d: vmm_openat attached", cpu)
	}
}
