package download

import (
	"sync"
	"time"
)

// stuckAfter is how long the engine may take to answer before it counts as
// stuck. It answers in well under a second; a busy computer, or the engine
// starting again after a VPN change, can take a few. A minute without an
// answer means it never will: every torrent has stopped, while the web page
// and the VPN still look fine.
const stuckAfter = time.Minute

// answerWait is how long one question waits for its answer: enough that a
// working engine nearly always answers in time, well within the
// healthcheck's own 4 seconds.
const answerWait = time.Second

// health asks the engine for an answer, one question at a time: while one
// is unanswered no other is asked, so a stuck engine leaves one goroutine
// behind, however often anyone looks.
type health struct {
	mu       sync.Mutex
	asked    time.Time     // when the unanswered question was asked
	answered chan struct{} // closed by its answer; nil: none is waiting
	reported bool          // the log has been told about this question
}

// Stuck reports whether the built-in client has stopped answering, and for
// how long it has been asked. One that isn't running (another client is in
// use, the VPN can't start, the port is taken) isn't stuck: the page says
// why, and restarting Reelkeeper wouldn't help.
//
// A question is only asked when somebody looks (the healthcheck, every 30
// seconds), so being stuck shows on the third look or so.
func (h *BuiltinHost) Stuck() (time.Duration, bool) {
	return h.health.look(func() {
		// The host's lock is asked for here too: a stuck engine also holds it
		// up when the settings change.
		h.mu.Lock()
		e := h.eng
		h.mu.Unlock()
		if e != nil {
			e.Answer()
		}
	}, time.Now, answerWait, func(d time.Duration) {
		h.logger.Error("the built-in download client has stopped answering; restart Reelkeeper", "waited", d.Round(time.Second))
	})
}

func (h *health) look(ask func(), now func() time.Time, wait time.Duration, report func(time.Duration)) (time.Duration, bool) {
	h.mu.Lock()
	if h.answered == nil {
		answered := make(chan struct{})
		h.asked, h.answered, h.reported = now(), answered, false
		go func() {
			ask()
			h.mu.Lock()
			h.answered = nil
			h.mu.Unlock()
			close(answered)
		}()
	}
	answered, asked := h.answered, h.asked
	h.mu.Unlock()

	t := time.NewTimer(wait)
	defer t.Stop()
	select {
	case <-answered:
		return 0, false
	case <-t.C:
	}
	d := now().Sub(asked)
	if d < stuckAfter {
		return d, false
	}
	h.mu.Lock()
	first := h.answered == answered && !h.reported
	h.reported = h.reported || first
	h.mu.Unlock()
	if first {
		report(d)
	}
	return d, true
}
