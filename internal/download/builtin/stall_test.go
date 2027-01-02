package builtin

import (
	"testing"
	"time"

	"github.com/anacrolix/torrent"
	"golang.org/x/time/rate"
)

func isStale(e *Engine, hash string) bool {
	e.mu.Lock()
	defer e.mu.Unlock()
	return e.stale[hash]
}

func lastNudge(e *Engine, hash string) time.Time {
	e.mu.Lock()
	defer e.mu.Unlock()
	return e.ents[hash].lastNudge
}

// A peer that has every piece and, after at most one chunk, sends nothing
// (what a lost request looks like): the engine closes the connection after
// the wait, and the download finishes once a working seeder is around.
func TestStalledDownloadIsReconnected(t *testing.T) {
	c := makeContent(t, "Stuck.2024", contentOpts{big: 1 << 20})
	mcfg := newSeederConfig(false)
	// Connects and says it has everything, but its upload allowance is one
	// chunk, then effectively nothing.
	mcfg.UploadRateLimiter = rate.NewLimiter(rate.Limit(1e-9), 16<<10)
	mute := newSeederFrom(t, mcfg)
	mute.add(t, c)
	e, cfg := openEngine(t, &loopbackNet{}, engineOpts{cfg: func(c *Config) { c.ReconnectStalledAfter = time.Second }})
	hash, err := e.Add(AddRequest{Torrent: c.torrent, Category: cat})
	if err != nil {
		t.Fatal(err)
	}
	eventually(t, "the torrent to run", func() bool { return engineTorrent(e, hash)() != nil })
	tt := engineTorrent(e, hash)()
	tt.AddPeers([]torrent.PeerInfo{mute.peerInfo()})
	eventually(t, "a connection to the mute peer", func() bool { return len(tt.PeerConns()) == 1 })

	eventually(t, "the stall to be noticed", func() bool { return !lastNudge(e, hash).IsZero() })
	if st := status(t, e, hash); st.Have > 64<<10 {
		t.Fatalf("the mute peer sent more than a chunk: %+v", st)
	}
	if !isRunning(e, hash) || isStale(e, hash) {
		t.Error("the torrent was dropped instead of reconnected")
	}

	// A working seeder turns up; the download finishes. It's offered again
	// every half second, as a tracker would keep announcing it: on a busy
	// machine anacrolix on loopback can lose a request from it too (see
	// unstick), the safeguard then rightly closes that connection, and with
	// no tracker here nothing else would hand the seeder back (Intel CI,
	// 2026-11-05, and the Mac, 2026-11-09: stuck at 0 peers near 45%).
	s := startSeeder(t, seederOpts{}, c)
	stop := make(chan struct{})
	defer close(stop)
	go func() {
		for {
			tt.AddPeers([]torrent.PeerInfo{s.peerInfo()})
			select {
			case <-stop:
				return
			case <-time.After(500 * time.Millisecond):
			}
		}
	}()
	waitFor(t, e, hash, "finishing from the working seeder", 30*time.Second, func(s Status) bool { return s.Progress >= 1 })
	sameFiles(t, cfg.Folder, c)
}

// The safeguard dials the same peers again after closing a stalled
// download's connections: anacrolix forgets a peer once its connection
// closes, and a private torrent's one seeder would otherwise be gone until
// its tracker's next announce (half an hour or more; never sooner than a
// minute). Here nobody hands the peer back: the one seeder goes quiet, the
// safeguard reconnects, the seeder sends again, and the download finishes.
func TestAStalledDownloadDialsItsOnlyPeerAgain(t *testing.T) {
	c := makeContent(t, "Stuck.Then.Not.2024", contentOpts{big: 1 << 20})
	mcfg := newSeederConfig(false)
	quiet := rate.NewLimiter(rate.Limit(1e-9), 16<<10)
	mcfg.UploadRateLimiter = quiet
	s := newSeederFrom(t, mcfg)
	s.add(t, c)
	e, cfg := openEngine(t, &loopbackNet{}, engineOpts{cfg: func(c *Config) { c.ReconnectStalledAfter = time.Second }})
	hash, err := e.Add(AddRequest{Torrent: c.torrent, Category: cat})
	if err != nil {
		t.Fatal(err)
	}
	eventually(t, "the torrent to run", func() bool { return engineTorrent(e, hash)() != nil })
	tt := engineTorrent(e, hash)()
	tt.AddPeers([]torrent.PeerInfo{s.peerInfo()})
	eventually(t, "a connection to the seeder", func() bool { return len(tt.PeerConns()) == 1 })
	eventually(t, "the stall to be noticed", func() bool { return !lastNudge(e, hash).IsZero() })

	quiet.SetBurst(1 << 20)
	quiet.SetLimit(rate.Limit(100 << 20))
	waitFor(t, e, hash, "finishing from the same seeder, dialed again", 30*time.Second, func(s Status) bool { return s.Progress >= 1 })
	sameFiles(t, cfg.Folder, c)
}

// When the safeguard may act again: a reconnect that
// brought nothing is tried again after a minute, then only every 5
// minutes; one that brought data makes the next stall a new one, acted on
// as soon as it is a stall. (TestStalledDownloadIsReconnected does the
// second end to end: a silent peer, then a working one.)
func TestWhenTheStallSafeguardMayActAgain(t *testing.T) {
	const after = 2 * time.Minute
	t0 := time.Date(2026, 11, 5, 12, 0, 0, 0, time.UTC)
	en := &entry{started: t0}
	at := func(d time.Duration) time.Time { return t0.Add(d) }
	// try is the heartbeat looking at d: true if it reconnects.
	try := func(d time.Duration) bool {
		if !stallTryDue(en, at(d), after) {
			return false
		}
		noteStallTry(en, at(d))
		return true
	}
	steps := []struct {
		d    time.Duration
		recv bool // data arrives at d (before the look)
		want bool
		why  string
	}{
		{time.Minute, false, false, "nothing for a minute isn't a stall yet"},
		{2 * time.Minute, false, true, "nothing for 2 minutes: the first reconnect"},
		{2*time.Minute + 59*time.Second, false, false, "under a minute after a reconnect that brought nothing"},
		{3 * time.Minute, false, true, "a minute after it: one quick retry"},
		{7*time.Minute + 59*time.Second, false, false, "under 5 minutes after the retry"},
		{8 * time.Minute, false, true, "5 minutes after the retry"},
		{12 * time.Minute, false, false, "still spaced out"},
		{13 * time.Minute, false, true, "every 5 minutes while nothing comes"},
		// Data arrives: that reconnect helped.
		{13*time.Minute + 30*time.Second, true, false, "data arriving isn't a stall"},
		{15*time.Minute + 29*time.Second, false, false, "under 2 minutes since the data"},
		{15*time.Minute + 30*time.Second, false, true, "a new stall, acted on at once (not 5 minutes after the last)"},
		{16*time.Minute + 30*time.Second, false, true, "and its own quick retry"},
	}
	for _, s := range steps {
		if s.recv {
			en.lastRecv = at(s.d)
		}
		if got := try(s.d); got != s.want {
			t.Fatalf("+%s, %s: reconnected %v, want %v (retries %d)", s.d, s.why, got, s.want, en.stallRetries)
		}
	}
}

// Slow but steady is not stalled, and a torrent that has no peers with
// pieces is waiting for peers, not stalled.
//
// The peerless one must never be touched. For the slow one the test checks
// what the safeguard goes by: its last-received time keeps moving on, beat
// after beat, so stallTryDue (TestWhenTheStallSafeguardMayActAgain) never
// finds ReconnectStalledAfter without data. It doesn't insist on no
// reconnect at all: on loopback anacrolix can lose a request and really
// stall it for a moment (see unstick), and then reconnecting is right. That
// made this test fail now and then on a busy machine.
func TestSlowOrPeerlessDownloadsAreLeftAlone(t *testing.T) {
	c := makeContent(t, "Slow.2024", contentOpts{big: 4 << 20})
	s := startSeeder(t, seederOpts{}, c)
	lonely := makeContent(t, "Lonely.2024", contentOpts{})
	e, _ := openEngine(t, &loopbackNet{}, engineOpts{cfg: func(c *Config) {
		c.ReconnectStalledAfter = 2 * time.Second
		c.DownloadLimitKBs = 64
	}})
	hash, _ := e.Add(AddRequest{Torrent: c.torrent, Category: cat})
	alone, _ := e.Add(AddRequest{Torrent: lonely.torrent, Category: cat})
	feed(t, e, hash, s)
	waitFor(t, e, hash, "data arriving", 15*time.Second, func(s Status) bool { return s.Have > 0 })
	// Five seconds at 64 KiB/s: data on nearly every beat.
	seen := map[time.Time]bool{}
	for end := time.Now().Add(5 * time.Second); time.Now().Before(end); time.Sleep(100 * time.Millisecond) {
		e.mu.Lock()
		seen[e.ents[hash].lastRecv] = true
		e.mu.Unlock()
	}
	if len(seen) < 3 {
		t.Errorf("a slow but steady download's last-received time moved %d times in 5 s; the safeguard would think it stalled", len(seen)-1)
	}
	if !lastNudge(e, alone).IsZero() {
		t.Error("a download with no peers was treated as stalled")
	}
}
