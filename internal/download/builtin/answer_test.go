package builtin

import (
	"testing"
	"time"
)

// Answer returns while the engine works and not while its lock is held, as
// when something in it is stuck.
func TestAnswerWaitsForTheEnginesLock(t *testing.T) {
	e, _ := openEngine(t, &loopbackNet{}, engineOpts{})
	e.Answer()

	e.mu.Lock()
	answered := make(chan struct{})
	go func() { e.Answer(); close(answered) }()
	select {
	case <-answered:
		t.Error("answered while the engine was stuck")
	case <-time.After(50 * time.Millisecond):
	}
	e.mu.Unlock()
	select {
	case <-answered:
	case <-time.After(10 * time.Second):
		t.Error("no answer once the engine was free")
	}
}
