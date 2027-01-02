package builtin

import (
	"context"
	"fmt"
	"log/slog"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/anacrolix/torrent/tracker"
)

// trackerLog remembers what each tracker last said to each torrent. anacrolix
// doesn't offer that (it keeps the last announce's error to itself), but it
// logs every announce with its address, info hash and error, so the engine
// reads them from its log (capture).
type trackerLog struct {
	mu sync.Mutex
	// msg is the last failure per torrent and tracker; a later good announce
	// clears it.
	msg map[string]map[string]string
	// seeders is the seed count the last good announce reported.
	seeders map[string]map[string]int
	// names maps a tracker address the engine looked up back to the name.
	names map[string]string
}

func newTrackerLog() *trackerLog {
	return &trackerLog{msg: map[string]map[string]string{}, seeders: map[string]map[string]int{}, names: map[string]string{}}
}

func (l *trackerLog) alias(addr, name string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.names[addr] = name
}

func (l *trackerLog) record(hash, url string, resp *tracker.AnnounceResponse, err error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if n, ok := l.names[url]; ok {
		url = n
	}
	if err != nil {
		if l.msg[hash] == nil {
			l.msg[hash] = map[string]string{}
		}
		l.msg[hash][url] = failureText(err)
		return
	}
	delete(l.msg[hash], url)
	if resp != nil {
		if l.seeders[hash] == nil {
			l.seeders[hash] = map[string]int{}
		}
		l.seeders[hash][url] = int(resp.Seeders)
	}
}

// failureText is what a tracker said, without anacrolix's wrapping:
// `tracker gave failure reason: "Unregistered torrent"` becomes
// `Unregistered torrent`.
func failureText(err error) string {
	s := err.Error()
	if rest, ok := strings.CutPrefix(s, "tracker gave failure reason: "); ok {
		if u, uerr := strconv.Unquote(rest); uerr == nil {
			return u
		}
		return rest
	}
	return s
}

func (l *trackerLog) messages(hash string) []string {
	l.mu.Lock()
	defer l.mu.Unlock()
	var out []string
	for _, m := range l.msg[hash] {
		out = append(out, m)
	}
	sort.Strings(out)
	return out
}

func (l *trackerLog) swarmSeeds(hash string) int {
	l.mu.Lock()
	defer l.mu.Unlock()
	n := 0
	for _, s := range l.seeders[hash] {
		n = max(n, s)
	}
	return n
}

func (l *trackerLog) forget(hash string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	delete(l.msg, hash)
	delete(l.seeders, hash)
}

// askedLog notes which torrents one anacrolix client has started asking a
// tracker about (by info hash). Each client gets its own, so a dropped
// client's last "stopped" announces don't count for the next one.
type askedLog struct {
	mu    sync.Mutex
	asked map[string]bool
}

func (l *askedLog) note(hash string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.asked == nil {
		l.asked = map[string]bool{}
	}
	l.asked[hash] = true
}

func (l *askedLog) has(hash string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.asked[hash]
}

// firstAnnounceWithin is how long the client may take to ask a running
// torrent's trackers for the first time before it is told to.
const firstAnnounceWithin = 5 * time.Second

// wakeTrackers makes sure a running torrent's trackers are asked at all.
// anacrolix (1.66.2) can lose the wake-up of its announce timer when a torrent
// is added just as the timer's function returns, which is what happens right
// after a client is made: every announce then waits, overdue, until something
// else moves the timer. With few torrents nothing does, so a download never
// learns of a peer and a seed is never heard of by its tracker. Reannounce
// moves the timer. It asks once at most: the client forgets the request when
// the announce is made, and this isn't called again after that.
func (e *Engine) wakeTrackers(en *entry, now time.Time) {
	if len(en.rec.Trackers) == 0 || now.Sub(latest(en.started, en.wokeTrackers)) < firstAnnounceWithin || e.asked.has(en.rec.Hash) {
		return
	}
	en.wokeTrackers = now
	en.t.Reannounce()
}

// capture is the log handler given to anacrolix. It notes which torrents it
// asks trackers about, picks the "announced" lines out for the trackerLog, and passes warnings on at debug level (the
// library is chatty and most of it is normal peer-to-peer weather).
type capture struct {
	trk   *trackerLog
	asked *askedLog
	out   *slog.Logger
	attrs []slog.Attr
}

func (c *capture) Enabled(context.Context, slog.Level) bool { return true }

func (c *capture) Handle(ctx context.Context, r slog.Record) error {
	if r.Message == "announcing" || r.Message == "announced" {
		var hash, url string
		var resp *tracker.AnnounceResponse
		var err error
		visit := func(a slog.Attr) bool {
			switch a.Key {
			case "short infohash":
				hash = strings.ToLower(fmt.Sprint(a.Value.Any()))
			case "url":
				url = fmt.Sprint(a.Value.Any())
			case "resp":
				switch v := a.Value.Any().(type) {
				case tracker.AnnounceResponse:
					resp = &v
				case *tracker.AnnounceResponse:
					resp = v
				}
			case "err":
				if e, ok := a.Value.Any().(error); ok {
					err = e
				}
			}
			return true
		}
		for _, a := range c.attrs {
			visit(a)
		}
		r.Attrs(visit)
		if hash != "" {
			c.asked.note(hash)
		}
		if r.Message == "announced" && hash != "" && url != "" {
			c.trk.record(hash, url, resp, err)
		}
		return nil
	}
	if r.Level >= slog.LevelWarn {
		c.out.Log(ctx, slog.LevelDebug, r.Message, "component", "anacrolix")
	}
	return nil
}

func (c *capture) WithAttrs(attrs []slog.Attr) slog.Handler {
	n := *c
	n.attrs = append(append([]slog.Attr(nil), c.attrs...), attrs...)
	return &n
}

func (c *capture) WithGroup(string) slog.Handler { return c }
