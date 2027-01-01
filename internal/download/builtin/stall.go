package builtin

import (
	"time"

	"github.com/anacrolix/torrent"
)

// The stall safeguard. anacrolix now and then loses a request: the
// connection stays open, the peer has the pieces, and nothing arrives ever
// again. With many peers that goes unnoticed; with one seeder (common on
// private trackers) the download hangs for good. So when a running,
// unfinished torrent is connected to peers that have pieces and has received
// nothing for ReconnectStalledAfter, its connections are closed and the same
// peers dialed again (redialLocked): anacrolix forgets a peer once its
// connection closes, and its trackers hand them out again only at their next
// announce (no tracker is asked more than once a minute, and real ones ask
// for half an hour or more), so a private torrent's one seeder would be gone.
//
// The torrent itself is never dropped (that would make it tracker-blind, see
// stopRunning), and there is no setting for it.
//
// How soon it may be done again depends on whether the last reconnect
// helped:
//   - Data arrived after it: it helped, and a later stall is a new one,
//     handled like the first (after ReconnectStalledAfter with nothing).
//     Waiting minutes here left a download stuck after a second lost
//     request (TestStalledDownloadIsReconnected, on a slow Intel VM).
//   - Nothing arrived since: it didn't help. Try once more after
//     stallRetrySoon, then only every reconnectStalledEvery, so a swarm that
//     really has nothing to give isn't churned.

const (
	defaultReconnectStalledAfter = 2 * time.Minute
	// stallRetrySoon is the wait before trying again after a reconnect that
	// brought nothing.
	stallRetrySoon = time.Minute
	// reconnectStalledEvery spaces out later tries while nothing arrives.
	reconnectStalledEvery = 5 * time.Minute
)

// stallTryDue reports whether a running download that wants data may have
// its connections made anew now: nothing received for after, and long
// enough since its last reconnect (see above). It looks only at the
// entry's times, so it is tested on its own.
func stallTryDue(en *entry, now time.Time, after time.Duration) bool {
	if now.Sub(latest(en.lastRecv, en.started)) < after {
		return false
	}
	switch {
	case en.lastNudge.IsZero() || en.lastRecv.After(en.lastNudge):
		return true // the first stall, or a new one after a reconnect that helped
	case en.stallRetries == 0:
		return now.Sub(en.lastNudge) >= stallRetrySoon
	}
	return now.Sub(en.lastNudge) >= reconnectStalledEvery
}

// noteStallTry records a reconnect made at now: one more in a row that
// brought nothing, or the first of a new stall.
func noteStallTry(en *entry, now time.Time) {
	if en.lastNudge.IsZero() || en.lastRecv.After(en.lastNudge) {
		en.stallRetries = 0
	} else {
		en.stallRetries++
	}
	en.lastNudge = now
}

// redial is the peers a torrent knew when the stall safeguard closed its
// connections, to be dialed again once those connections are gone.
type redial struct {
	peers  []torrent.PeerInfo
	closed []*torrent.PeerConn
	at     time.Time
}

// redialWait is the longest the peers are kept back for connections that
// don't go.
const redialWait = 10 * time.Second

// redialLocked gives a torrent back the peers the stall safeguard took, once
// the connections it closed have gone: closing one only marks it, and a peer
// added back while its connection is still listed is skipped (and forgotten
// again) when anacrolix dials. After redialWait they're given back anyway.
func (e *Engine) redialLocked(en *entry, now time.Time) {
	r := en.redial
	if r == nil || en.t == nil {
		return
	}
	if now.Sub(r.at) < redialWait {
		open := map[*torrent.PeerConn]bool{}
		for _, pc := range en.t.PeerConns() {
			open[pc] = true
		}
		for _, pc := range r.closed {
			if open[pc] {
				return
			}
		}
	}
	en.redial = nil
	en.t.AddPeers(r.peers)
}

// reconnectStalledLocked applies the safeguard. Called from the heartbeat.
func (e *Engine) reconnectStalledLocked(now time.Time) {
	after := e.settings().ReconnectStalledAfter
	for _, en := range e.ents {
		e.redialLocked(en, now)
		// Only a running torrent with its details that still wants data;
		// paused, queued, held, checked and moved ones aren't running.
		if !en.running() || en.info == nil || en.done() || en.verifying || en.busy != "" {
			continue
		}
		if !stallTryDue(en, now, after) {
			continue
		}
		conns := en.t.PeerConns()
		withPieces := 0
		for _, pc := range conns {
			if pc.Stats().RemotePieceCount > 0 {
				withPieces++
			}
		}
		if withPieces == 0 {
			continue // nobody to get data from: waiting for peers, not stalled
		}
		noteStallTry(en, now)
		en.redial = &redial{peers: e.dialablePeers(en.t), closed: conns, at: now}
		for _, pc := range conns {
			_ = pc.Close()
		}
		e.logger.Info("a download had stopped receiving data from its peers; reconnected them",
			"torrent", en.rec.Name, "peers", len(conns), "retry", en.stallRetries)
	}
}
