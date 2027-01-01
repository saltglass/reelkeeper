package download

import (
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

// An engine that never answers counts as stuck after a minute, is reported
// once, is asked only once however often anyone looks, and is healthy again
// as soon as it answers.
func TestAStuckEngineIsNoticed(t *testing.T) {
	var (
		h        health
		asked    atomic.Int64
		reports  int
		clock    = time.Now()
		release  = make(chan struct{})
		once     sync.Once
		unfreeze = func() { once.Do(func() { close(release) }) }
	)
	defer unfreeze()
	look := func() (time.Duration, bool) {
		return h.look(func() { asked.Add(1); <-release }, func() time.Time { return clock }, 20*time.Millisecond, func(time.Duration) { reports++ })
	}

	if _, stuck := look(); stuck {
		t.Error("stuck at the first look: a slow answer isn't a stuck engine")
	}
	clock = clock.Add(stuckAfter - time.Second)
	if _, stuck := look(); stuck {
		t.Error("stuck before a minute was up")
	}
	clock = clock.Add(2 * time.Second)
	for range 3 {
		if d, stuck := look(); !stuck || d < stuckAfter {
			t.Errorf("after %s: stuck %v, want true", d, stuck)
		}
	}
	if n := asked.Load(); n != 1 {
		t.Errorf("asked %d times, want 1: each unanswered question leaves a goroutine behind", n)
	}
	if reports != 1 {
		t.Errorf("reported %d times, want 1", reports)
	}

	unfreeze()
	deadline := time.Now().Add(5 * time.Second)
	for {
		if _, stuck := look(); !stuck {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("still stuck after the engine answered")
		}
	}
}
