package builtin

// The VPN: a WireGuard tunnel that runs inside Reelkeeper, as a Network.
//
// It is userspace only. wireguard-go encrypts the packets and a small network
// stack (gVisor's, bundled with wireguard-go's "netstack") plays the part of
// the computer on the far side of the tunnel, so the built-in client's
// connections are made inside that stack and nothing on the computer's own
// network ever carries them. No TUN device, no routes, no extra container
// privileges: the one real socket is WireGuard's own UDP socket to the VPN
// server.
//
// THE KILL SWITCH. In VPN mode the engine is built with this Network and no
// other. There is no fallback to the computer's network anywhere; if the
// tunnel is down, there is simply nowhere else for a connection to go. On top
// of that, while the tunnel is not known to be up, every dial and lookup is
// refused, the connections already open are closed, sockets already open
// refuse to send, and the engine stops all its torrents (Gate, Engine.hold).
// Keep it that way: a "fall back to the normal network" feature must never be
// added here.

import (
	"context"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/netip"
	"strconv"
	"strings"
	"sync"
	"time"

	"golang.zx2c4.com/wireguard/conn"
	"golang.zx2c4.com/wireguard/device"
	"golang.zx2c4.com/wireguard/tun/netstack"
)

// ErrVPNDown is what every use of a VPN that isn't connected comes back with.
var ErrVPNDown = errors.New("the VPN isn't connected")

// VPNState is where the tunnel is.
type VPNState string

// The states. A tunnel starts Connecting; it is Connected while its last
// handshake is recent, and Down when it has been connected and the handshake
// has gone stale (or the tunnel failed). Only Connected carries traffic.
const (
	VPNConnecting VPNState = "connecting"
	VPNConnected  VPNState = "connected"
	VPNDown       VPNState = "down"
)

// Gate is a Network that can say it can't carry traffic right now. The engine
// stops its torrents while the gate is closed, and starts the right ones again
// when it opens.
type Gate interface {
	// Usable is true while traffic may flow.
	Usable() bool
	// OnChange registers a function to call (without holding any lock) when
	// Usable may have changed.
	OnChange(fn func())
}

// Defaults for the timing. A handshake counts for 180 seconds because that is
// how long WireGuard itself trusts a session; the tunnel is looked at every 5.
const (
	DefaultDownAfter  = 180 * time.Second
	DefaultVPNPoll    = 5 * time.Second
	DefaultNudgeEvery = 30 * time.Second
	endpointRetry     = 10 * time.Second
	// closeSettle is how long the tunnel's network gets to go quiet before it
	// is closed (see Close).
	closeSettle = 250 * time.Millisecond
)

// VPNOptions are the knobs of a VPNNetwork. Everything has a default; tests
// shorten the timing.
type VPNOptions struct {
	Logger *slog.Logger
	// ResolveEndpoint looks up the VPN server's name when the config gives a
	// name instead of an address. It is the one lookup that happens outside
	// the tunnel (there is no tunnel yet to ask through), and it is only
	// ever about the VPN server's own name. Nil means the computer's
	// resolver.
	ResolveEndpoint func(ctx context.Context, host string) ([]string, error)
	// Bind is WireGuard's UDP socket to the VPN server. Nil means the real
	// one; it is the only operating system socket VPN mode has. Tests
	// wrap it to prove that.
	Bind conn.Bind
	// DownAfter is how long a handshake counts as recent. Poll is how often
	// the tunnel is looked at. NudgeEvery is how often a tunnel that has gone
	// down is told to try a new handshake.
	DownAfter, Poll, NudgeEvery time.Duration
	// Now is the clock (tests move it).
	Now func() time.Time
}

// VPNStatus is what the tunnel looks like right now.
type VPNStatus struct {
	State VPNState
	// Since is when it got into this state.
	Since time.Time
	// LastHandshake is when the VPN server last answered (zero before the
	// first time).
	LastHandshake time.Time
	// RxBytes and TxBytes count what went through the tunnel since it
	// started.
	RxBytes, TxBytes int64
	// Leak: the tunnel is up, but the address peers see is the computer's
	// own (see SetLeak), so the state is Down.
	Leak bool
	// TunnelConnected: the tunnel itself is connected (its handshake is
	// recent), whatever Leak says.
	TunnelConnected bool
	// Generation goes up every time the tunnel becomes Connected, so anything
	// learnt about the connection (the address peers see) can be dropped when
	// it reconnects.
	Generation uint64
	// Problem says what is wrong, if the tunnel itself failed.
	Problem string
}

// VPNNetwork is a Network (and a Gate) whose every connection goes through a
// WireGuard tunnel.
type VPNNetwork struct {
	opts   VPNOptions
	logger *slog.Logger
	dev    *device.Device
	tnet   *netstack.Net
	local  netip.Addr // the address sockets are bound to

	endpointHost string
	endpointPort int
	peerSet      string // the peer's settings, as the IPC text (secrets inside)
	keyHex       string // the server's public key (not a secret)

	stop chan struct{}
	done chan struct{}

	mu            sync.Mutex
	status        VPNStatus
	everConnected bool
	// The newest handshake the poller has seen, and when it first saw it
	// (age is measured from that moment, not from WireGuard's timestamp, so a
	// change of the computer's clock can't fake a fresh tunnel).
	hsSeen    time.Time
	hsBase    time.Duration
	rxAcc     int64
	txAcc     int64
	rxPrev    int64
	txPrev    int64
	nudgedAt  time.Time
	endpoint  string // ip:port set on the peer; empty until it is known
	live      map[io.Closer]struct{}
	ports     map[netip.AddrPort]*portListener // see Listen
	onChange  []func()
	closed    bool
	resolveAt time.Time
}

// NewVPN starts a tunnel for cfg. It returns at once: the tunnel is Connecting
// until the VPN server answers. An error means the tunnel couldn't even be set
// up (never that the server is unreachable).
func NewVPN(cfg *WireGuardConfig, opts VPNOptions) (*VPNNetwork, error) {
	if cfg == nil {
		return nil, errors.New("no VPN config")
	}
	if opts.Logger == nil {
		opts.Logger = slog.Default()
	}
	if opts.DownAfter <= 0 {
		opts.DownAfter = DefaultDownAfter
	}
	if opts.Poll <= 0 {
		opts.Poll = DefaultVPNPoll
	}
	if opts.NudgeEvery <= 0 {
		opts.NudgeEvery = DefaultNudgeEvery
	}
	if opts.Now == nil {
		opts.Now = time.Now
	}
	if opts.ResolveEndpoint == nil {
		opts.ResolveEndpoint = OSNetwork{}.LookupHost
	}
	if opts.Bind == nil {
		opts.Bind = conn.NewDefaultBind()
	}
	var addrs []netip.Addr
	for _, p := range cfg.Addresses {
		addrs = append(addrs, p.Addr())
	}
	tdev, tnet, err := netstack.CreateNetTUN(addrs, cfg.DNS, cfg.MTU)
	if err != nil {
		return nil, fmt.Errorf("can't set up the VPN's network: %w", err)
	}
	v := &VPNNetwork{
		opts: opts, logger: opts.Logger.With("component", "vpn"), tnet: tnet,
		endpointHost: cfg.EndpointHost, endpointPort: cfg.EndpointPort,
		stop: make(chan struct{}), done: make(chan struct{}), live: map[io.Closer]struct{}{},
		ports:  map[netip.AddrPort]*portListener{},
		keyHex: hex.EncodeToString(cfg.PublicKey[:]),
	}
	v.local = pickLocal(addrs)
	v.status = VPNStatus{State: VPNConnecting, Since: opts.Now()}
	v.nudgedAt = v.status.Since
	// wireguard-go's own lines: its errors at Warn, its chatter (handshakes
	// sent and received, keepalives) only when the log level is Debug
	// (Settings → General). Both are scrubbed of anything key-like, though
	// wireguard-go itself only ever names a peer by a short public-key prefix.
	wgLog := &device.Logger{
		Verbosef: func(format string, a ...any) {
			if v.logger.Enabled(context.Background(), slog.LevelDebug) {
				v.logger.Debug("wireguard: " + scrub(fmt.Sprintf(format, a...)))
			}
		},
		Errorf: func(format string, a ...any) { v.logger.Warn("wireguard: " + scrub(fmt.Sprintf(format, a...))) },
	}
	v.dev = device.NewDevice(tdev, opts.Bind, wgLog)
	var b strings.Builder
	fmt.Fprintf(&b, "private_key=%s\n", hex.EncodeToString(cfg.PrivateKey[:]))
	if err := v.dev.IpcSet(b.String()); err != nil {
		v.dev.Close()
		return nil, fmt.Errorf("can't set up the VPN: %w", errors.New(scrub(err.Error())))
	}
	v.peerSet = peerText(cfg)
	first := v.peerSet
	if a, err := netip.ParseAddr(cfg.EndpointHost); err == nil {
		// An address needs no lookup: the tunnel knows where to go from the
		// start, so its first handshake isn't wasted.
		v.endpoint = net.JoinHostPort(a.String(), strconv.Itoa(cfg.EndpointPort))
		first += "endpoint=" + v.endpoint + "\n"
	}
	if err := v.dev.IpcSet(first); err != nil {
		v.dev.Close()
		return nil, fmt.Errorf("can't set up the VPN: %w", errors.New(scrub(err.Error())))
	}
	if err := v.dev.Up(); err != nil {
		v.dev.Close()
		return nil, fmt.Errorf("can't start the VPN: %w", errors.New(scrub(err.Error())))
	}
	go v.run()
	return v, nil
}

// scrub keeps anything key-like out of an error before it is shown.
func scrub(s string) string {
	words := strings.Fields(s)
	for i, w := range words {
		if len(w) >= 40 {
			words[i] = "…"
		}
	}
	return strings.Join(words, " ")
}

// peerText is the IPC text that sets up the peer: all traffic is allowed to
// it, whatever the config's AllowedIPs said, because the built-in client's
// traffic all goes through the VPN. The endpoint is added once it is known.
func peerText(cfg *WireGuardConfig) string {
	var b strings.Builder
	fmt.Fprintf(&b, "public_key=%s\n", hex.EncodeToString(cfg.PublicKey[:]))
	if cfg.PresharedKey != nil {
		fmt.Fprintf(&b, "preshared_key=%s\n", hex.EncodeToString(cfg.PresharedKey[:]))
	}
	fmt.Fprintf(&b, "persistent_keepalive_interval=%d\nreplace_allowed_ips=true\nallowed_ip=0.0.0.0/0\nallowed_ip=::/0\n", cfg.Keepalive)
	return b.String()
}

// pickLocal is the address sockets bind to: the first IPv4 one, else the first.
func pickLocal(addrs []netip.Addr) netip.Addr {
	for _, a := range addrs {
		if a.Is4() {
			return a
		}
	}
	return addrs[0]
}

// ---- the tunnel's life

func (v *VPNNetwork) run() {
	defer close(v.done)
	if v.endpointKnown() == "" {
		if ep := v.lookupEndpoint(); ep != "" {
			v.restartPeer(ep)
		}
	}
	tick := time.NewTicker(v.opts.Poll)
	defer tick.Stop()
	for {
		select {
		case <-v.stop:
			return
		case <-tick.C:
		}
		v.poll()
	}
}

func (v *VPNNetwork) endpointKnown() string {
	v.mu.Lock()
	defer v.mu.Unlock()
	return v.endpoint
}

// lookupEndpoint finds the VPN server's address when the config gives it as a
// name, and remembers it. A name that can't be looked up gives "" and is tried
// again later.
func (v *VPNNetwork) lookupEndpoint() string {
	host := v.endpointHost
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	ips, err := v.opts.ResolveEndpoint(ctx, host)
	cancel()
	v.mu.Lock()
	v.resolveAt = v.opts.Now()
	v.mu.Unlock()
	if err != nil || len(ips) == 0 {
		v.logger.Warn("can't look up the VPN server's address; will try again", "host", host, "error", err)
		return ""
	}
	ip := ips[0]
	for _, c := range ips { // an IPv4 address first: more tunnels can use it
		if a, err := netip.ParseAddr(c); err == nil && a.Is4() {
			ip = c
			break
		}
	}
	ep := net.JoinHostPort(ip, strconv.Itoa(v.endpointPort))
	v.mu.Lock()
	old := v.endpoint
	v.endpoint = ep
	v.mu.Unlock()
	// Whether a name points somewhere new after a drop is one of the two
	// things these lines are for (the other is the handshake rhythm, in poll).
	switch {
	case old == "":
		v.logger.Info("looked up the VPN server's address", "host", host, "address", ep)
	case old != ep:
		v.logger.Info("the VPN server's name now points elsewhere", "host", host, "address", ep, "previous", old)
	default:
		v.logger.Info("looked up the VPN server's address again; it hasn't changed", "host", host, "address", ep)
	}
	return ep
}

// restartPeer gives the tunnel its peer afresh, with the server's address:
// WireGuard forgets any old session and starts a handshake at once.
func (v *VPNNetwork) restartPeer(ep string) {
	if err := v.dev.IpcSet(fmt.Sprintf("public_key=%s\nremove=true\n", v.keyHex)); err != nil {
		return
	}
	text := v.peerSet
	if ep != "" {
		text += "endpoint=" + ep + "\n"
	}
	if err := v.dev.IpcSet(text); err != nil {
		v.logger.Warn("couldn't restart the VPN's handshake", "error", scrub(err.Error()))
	}
}

// poll reads the tunnel's handshake and counters and works out the state.
func (v *VPNNetwork) poll() {
	v.mu.Lock()
	needResolve := v.endpoint == "" && v.opts.Now().Sub(v.resolveAt) >= endpointRetry
	v.mu.Unlock()
	if needResolve {
		if ep := v.lookupEndpoint(); ep != "" {
			v.restartPeer(ep)
		}
	}
	out, err := v.dev.IpcGet()
	var hs time.Time
	var rx, tx int64
	if err == nil {
		hs, rx, tx = readStats(out)
	}
	v.mu.Lock()
	now := v.opts.Now()
	if err != nil {
		v.mu.Unlock()
		v.setState(VPNDown, "the VPN stopped working")
		return
	}
	if rx < v.rxPrev { // the peer was reset (nudge): carry the old count
		v.rxAcc += v.rxPrev
	}
	if tx < v.txPrev {
		v.txAcc += v.txPrev
	}
	v.rxPrev, v.txPrev = rx, tx
	v.status.RxBytes, v.status.TxBytes = v.rxAcc+rx, v.txAcc+tx
	var prevHS time.Time
	renewed := !hs.IsZero() && !hs.Equal(v.status.LastHandshake)
	if renewed {
		prevHS = v.status.LastHandshake
		v.status.LastHandshake = hs
		v.hsSeen = now
		v.hsBase = max(time.Since(hs), 0)
	}
	state := v.stateAt(now)
	gen := v.status.Generation
	v.mu.Unlock()
	if renewed {
		v.logHandshake(hs, prevHS, gen)
	}
	v.setState(state, "")
	v.nudge(state)
}

// logHandshake records a new handshake with the time since the one before,
// measured on WireGuard's own timestamps. WireGuard renews a session about
// every two minutes and gives up on it at three, so gaps near 120 s are the
// normal rhythm, and a gap close to (or past) 180 s is a renewal that nearly
// (or did) fail. gen is the connection the handshake belongs to (Generation,
// before any change of state the handshake brings, which is logged next).
func (v *VPNNetwork) logHandshake(hs, prev time.Time, gen uint64) {
	if prev.IsZero() {
		v.logger.Info("the VPN's first handshake")
		return
	}
	gap := hs.Sub(prev).Round(time.Second)
	v.logger.Info(fmt.Sprintf("the VPN's handshake renewed, %d s after the last", int64(gap/time.Second)),
		"gap", gap.String(), "generation", gen)
}

// handshakeAgeLocked is how old the newest handshake is, as stateAt measures
// it, for the log ("never" before the first). The caller holds the lock.
func (v *VPNNetwork) handshakeAgeLocked(now time.Time) string {
	if v.status.LastHandshake.IsZero() {
		return "never"
	}
	return (v.hsBase + now.Sub(v.hsSeen)).Round(time.Second).String()
}

// stateAt works out the state from what the poller has seen. The caller holds
// the lock.
func (v *VPNNetwork) stateAt(now time.Time) VPNState {
	if !v.status.LastHandshake.IsZero() && v.hsBase+now.Sub(v.hsSeen) < v.opts.DownAfter {
		return VPNConnected
	}
	if v.everConnected {
		return VPNDown
	}
	return VPNConnecting
}

// setState records a change of state, closes what must not outlive a working
// tunnel, and tells whoever is listening.
func (v *VPNNetwork) setState(s VPNState, problem string) {
	v.mu.Lock()
	if v.closed || (v.status.State == s && v.status.Problem == problem) {
		v.mu.Unlock()
		return
	}
	now := v.opts.Now()
	from, lasted := v.status.State, now.Sub(v.status.Since).Round(time.Second)
	age, leak := v.handshakeAgeLocked(now), v.status.Leak
	if v.status.State != s {
		v.status.State = s
		v.status.Since = now
		v.nudgedAt = v.status.Since // a new handshake is tried a while after this
		if s == VPNConnected {
			v.everConnected = true
			v.status.Generation++
		}
	}
	v.status.Problem = problem
	var toClose []io.Closer
	if !v.usableLocked() {
		toClose = v.takeLiveLocked()
	}
	gen := v.status.Generation
	cbs := append([]func(){}, v.onChange...)
	v.mu.Unlock()
	for _, c := range toClose {
		_ = c.Close()
	}
	// Every change is logged, with what is needed to tell why: a handshake
	// age near DownAfter means WireGuard stopped renewing the session, a
	// problem means the tunnel itself failed, leak means the IP check.
	v.logger.Info("the VPN's state changed", "state", string(s), "from", string(from), "lasted", lasted.String(),
		"handshake_age", age, "leak", leak, "problem", problem, "generation", gen,
		"connections_closed", len(toClose))
	for _, f := range cbs {
		f()
	}
}

func (v *VPNNetwork) usableLocked() bool { return v.status.State == VPNConnected && !v.status.Leak }

// nudge asks a tunnel that isn't connected to try for a new handshake: it is
// given its peer afresh, which makes WireGuard forget the old session and start
// a handshake at once, instead of waiting for the old session to wear out (or,
// for a tunnel whose server didn't answer at first, instead of giving up after
// its first minute and a half of tries: nothing else would ever send it a
// packet to try again with, because nothing is allowed through). A server name
// is looked up again then too (the server may have moved).
func (v *VPNNetwork) nudge(s VPNState) {
	if s == VPNConnected {
		return
	}
	v.mu.Lock()
	if v.opts.Now().Sub(v.nudgedAt) < v.opts.NudgeEvery {
		v.mu.Unlock()
		return
	}
	v.nudgedAt = v.opts.Now()
	ep := v.endpoint
	age := v.handshakeAgeLocked(v.nudgedAt)
	v.mu.Unlock()
	v.logger.Info("nudging the VPN to try a new handshake", "state", string(s), "handshake_age", age, "endpoint", ep)
	if _, err := netip.ParseAddr(v.endpointHost); err != nil {
		if n := v.lookupEndpoint(); n != "" {
			ep = n
		}
	}
	v.restartPeer(ep)
}

// readStats pulls the handshake time and byte counts out of the tunnel's
// status text. That text also holds the private key; nothing else is read
// from it and none of it is ever logged.
func readStats(text string) (hs time.Time, rx, tx int64) {
	var sec, nsec int64
	for _, line := range strings.Split(text, "\n") {
		k, val, ok := strings.Cut(line, "=")
		if !ok {
			continue
		}
		n, err := strconv.ParseInt(val, 10, 64)
		if err != nil {
			continue
		}
		switch k {
		case "last_handshake_time_sec":
			sec = n
		case "last_handshake_time_nsec":
			nsec = n
		case "rx_bytes":
			rx = n
		case "tx_bytes":
			tx = n
		}
	}
	if sec > 0 {
		hs = time.Unix(sec, nsec)
	}
	return hs, rx, tx
}

// Status is the tunnel as it is now.
func (v *VPNNetwork) Status() VPNStatus {
	v.mu.Lock()
	defer v.mu.Unlock()
	st := v.status
	st.TunnelConnected = st.State == VPNConnected
	if st.Leak && st.State == VPNConnected {
		// Up, but not hiding anything: reads as down.
		st.State = VPNDown
	}
	return st
}

// Refresh looks at the tunnel now instead of at the next beat.
func (v *VPNNetwork) Refresh() { v.poll() }

// SetLeak says the address peers would see is the computer's own, which the
// IP check found out. The tunnel then counts as down until a later check says
// otherwise (or it is restarted).
func (v *VPNNetwork) SetLeak(leak bool) {
	v.mu.Lock()
	if v.closed || v.status.Leak == leak {
		v.mu.Unlock()
		return
	}
	v.status.Leak = leak
	var toClose []io.Closer
	if !v.usableLocked() {
		toClose = v.takeLiveLocked()
	}
	state, age := v.status.State, v.handshakeAgeLocked(v.opts.Now())
	cbs := append([]func(){}, v.onChange...)
	v.mu.Unlock()
	for _, c := range toClose {
		_ = c.Close()
	}
	if leak {
		v.logger.Warn("the IP check says the VPN shows the computer's own address; holding downloads",
			"state", string(state), "handshake_age", age, "connections_closed", len(toClose))
	} else {
		v.logger.Info("the IP check says the VPN hides the computer's address again",
			"state", string(state), "handshake_age", age)
	}
	for _, f := range cbs {
		f()
	}
}

// Usable implements Gate: true only while the tunnel is connected and not
// leaking.
func (v *VPNNetwork) Usable() bool {
	v.mu.Lock()
	defer v.mu.Unlock()
	return !v.closed && v.usableLocked()
}

// OnChange implements Gate.
func (v *VPNNetwork) OnChange(fn func()) {
	v.mu.Lock()
	v.onChange = append(v.onChange, fn)
	v.mu.Unlock()
}

// Close takes the tunnel down.
func (v *VPNNetwork) Close() error {
	v.mu.Lock()
	if v.closed {
		v.mu.Unlock()
		return nil
	}
	v.closed = true
	toClose := v.takeLiveLocked()
	for _, p := range v.ports {
		toClose = append(toClose, p.l)
	}
	v.ports = map[netip.AddrPort]*portListener{}
	close(v.stop)
	v.mu.Unlock()
	for _, c := range toClose {
		_ = c.Close()
	}
	<-v.done
	// wireguard-go's userspace network closes a channel its stack may still be
	// sending on, which is a crash (a panic in a goroutine of the library) if
	// anything is still arriving or leaving. So: stop receiving first (Down
	// closes the UDP socket), then give the stack a moment to send what the
	// closed sockets just made (their FINs, and resets for stragglers), and only
	// then close it.
	_ = v.dev.Down()
	time.Sleep(closeSettle)
	v.dev.Close()
	return nil
}

// ---- live connections

func (v *VPNNetwork) track(c io.Closer) {
	v.mu.Lock()
	v.live[c] = struct{}{}
	v.mu.Unlock()
}

func (v *VPNNetwork) untrack(c io.Closer) {
	v.mu.Lock()
	delete(v.live, c)
	v.mu.Unlock()
}

func (v *VPNNetwork) takeLiveLocked() []io.Closer {
	out := make([]io.Closer, 0, len(v.live))
	for c := range v.live {
		out = append(out, c)
	}
	v.live = map[io.Closer]struct{}{}
	return out
}

// ---- the Network

// Dial implements Network.
func (v *VPNNetwork) Dial(ctx context.Context, network, addr string) (net.Conn, error) {
	if !v.Usable() {
		return nil, ErrVPNDown
	}
	c, err := v.tnet.DialContext(ctx, network, addr)
	if err != nil {
		return nil, err
	}
	w, ok := v.wrapConn(c)
	if !ok {
		return nil, fmt.Errorf("dial %s %s: the connection closed as it opened", network, addr)
	}
	return w, nil
}

// Probe dials through the tunnel for checking what address the world sees. It
// works whenever the tunnel itself is connected, even when the leak check has
// closed the gate (the check is how a leak gets noticed and cleared). The
// engine never uses it.
func (v *VPNNetwork) Probe(ctx context.Context, network, addr string) (net.Conn, error) {
	v.mu.Lock()
	up := !v.closed && v.status.State == VPNConnected
	v.mu.Unlock()
	if !up {
		return nil, ErrVPNDown
	}
	return v.tnet.DialContext(ctx, network, addr)
}

// Listen implements Network. Peers can only reach a listener if the VPN
// provider forwards a port to this one, which is why asking for port 0 (the
// provider forwards nothing) gets no listener at all, only a stand-in that
// never accepts.
//
// The tunnel listens on each port once, for as long as it lives, and what
// this returns is a handle on it. gVisor keeps a port in use for about a
// minute after its listener closes if a peer was connected to it, so a client
// made anew (engine.resume) couldn't listen again, and no torrent ran until
// it could.
func (v *VPNNetwork) Listen(_ context.Context, network, addr string) (net.Listener, error) {
	if !v.Usable() {
		return nil, ErrVPNDown
	}
	ap, err := v.bindAddr(addr)
	if err != nil {
		return nil, err
	}
	if ap.Port() == 0 {
		return &idleListener{addr: &net.TCPAddr{IP: ap.Addr().AsSlice()}, closed: make(chan struct{})}, nil
	}
	v.mu.Lock()
	defer v.mu.Unlock()
	if v.closed {
		return nil, ErrVPNDown
	}
	p := v.ports[ap]
	if p == nil {
		l, err := v.tnet.ListenTCPAddrPort(ap)
		if err != nil {
			return nil, err
		}
		p = &portListener{l: l, v: v}
		v.ports[ap] = p
		go p.serve()
	}
	return p.handle()
}

// ListenPacket implements Network: the UDP socket uTP, the DHT and UDP
// trackers use. It sends nothing while the tunnel is down.
func (v *VPNNetwork) ListenPacket(_ context.Context, network, addr string) (net.PacketConn, error) {
	if !v.Usable() {
		return nil, ErrVPNDown
	}
	ap, err := v.bindAddr(addr)
	if err != nil {
		return nil, err
	}
	pc, err := v.tnet.ListenUDPAddrPort(ap)
	if err != nil {
		return nil, err
	}
	return &vpnPacketConn{PacketConn: pc, v: v}, nil
}

// LookupHost implements Network: a name is looked up through the tunnel, by
// the DNS servers the config names.
func (v *VPNNetwork) LookupHost(ctx context.Context, host string) ([]string, error) {
	if !v.Usable() {
		return nil, ErrVPNDown
	}
	return v.tnet.LookupContextHost(ctx, host)
}

// bindAddr turns host:port into the tunnel address to bind to; the engine
// asks for "any address", which in the tunnel means its own.
func (v *VPNNetwork) bindAddr(addr string) (netip.AddrPort, error) {
	host, port, err := net.SplitHostPort(addr)
	if err != nil {
		return netip.AddrPort{}, err
	}
	p, err := strconv.Atoi(port)
	if err != nil || p < 0 || p > 65535 {
		return netip.AddrPort{}, fmt.Errorf("%q isn't a port", port)
	}
	ip := v.local
	if host != "" && host != "0.0.0.0" && host != "::" {
		if ip, err = netip.ParseAddr(host); err != nil {
			return netip.AddrPort{}, fmt.Errorf("%q isn't an address", host)
		}
	}
	return netip.AddrPortFrom(ip, uint16(p)), nil
}

// wrapConn wraps a tunnel connection, noting its addresses now: gVisor's
// connections answer nil once they are reset or closed, and anacrolix asks a
// connection it has just closed for its address (an incoming peer it turns
// away), which crashed the app. ok is false for a connection that was already
// gone (it is closed).
func (v *VPNNetwork) wrapConn(c net.Conn) (_ net.Conn, ok bool) {
	local, remote := c.LocalAddr(), c.RemoteAddr()
	if local == nil || remote == nil {
		_ = c.Close()
		return nil, false
	}
	w := &vpnConn{Conn: c, v: v, local: local, remote: remote}
	v.track(w)
	return w, true
}

// vpnConn refuses to send while the tunnel isn't up, and is closed when it
// goes down. Its addresses are the ones it opened with, so they never turn
// nil.
type vpnConn struct {
	net.Conn
	v             *VPNNetwork
	local, remote net.Addr
}

func (c *vpnConn) LocalAddr() net.Addr  { return c.local }
func (c *vpnConn) RemoteAddr() net.Addr { return c.remote }

func (c *vpnConn) Write(b []byte) (int, error) {
	if !c.v.Usable() {
		return 0, ErrVPNDown
	}
	return c.Conn.Write(b)
}

func (c *vpnConn) Close() error {
	c.v.untrack(c)
	return c.Conn.Close()
}

// portListener is the tunnel's one listener on a port (see Listen). It
// passes each connection to the handle in use, and closes those that arrive
// while the tunnel isn't up or no handle is open.
type portListener struct {
	l   net.Listener
	v   *VPNNetwork
	mu  sync.Mutex
	cur *vpnListener // the open handle, or nil
}

// handle opens a handle on the port; one at a time, as with a real socket.
func (p *portListener) handle() (*vpnListener, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.cur != nil {
		return nil, fmt.Errorf("listen tcp %s: port is in use", p.l.Addr())
	}
	p.cur = &vpnListener{p: p, conns: make(chan net.Conn), closed: make(chan struct{})}
	return p.cur, nil
}

func (p *portListener) serve() {
	for {
		c, err := p.l.Accept()
		if err != nil { // the tunnel was closed
			p.mu.Lock()
			h := p.cur
			p.mu.Unlock()
			if h != nil {
				_ = h.Close()
			}
			return
		}
		p.mu.Lock()
		h := p.cur
		p.mu.Unlock()
		if h == nil || !p.v.Usable() {
			_ = c.Close()
			continue
		}
		select {
		case h.conns <- c:
		case <-h.closed:
			_ = c.Close()
		}
	}
}

// vpnListener is a handle on a tunnel port (see Listen). Closing it closes
// only the handle; the port stays open for the next one.
type vpnListener struct {
	p      *portListener
	conns  chan net.Conn
	closed chan struct{}
	once   sync.Once
}

func (l *vpnListener) Accept() (net.Conn, error) {
	for {
		select {
		case c := <-l.conns:
			if w, ok := l.p.v.wrapConn(c); ok {
				return w, nil
			}
		case <-l.closed:
			return nil, net.ErrClosed
		}
	}
}

func (l *vpnListener) Close() error {
	l.once.Do(func() {
		close(l.closed)
		l.p.mu.Lock()
		if l.p.cur == l {
			l.p.cur = nil
		}
		l.p.mu.Unlock()
	})
	return nil
}

func (l *vpnListener) Addr() net.Addr { return l.p.l.Addr() }

// idleListener is the listener for "no port is forwarded": it has an address
// and never accepts anything.
type idleListener struct {
	addr   net.Addr
	once   sync.Once
	closed chan struct{}
}

func (l *idleListener) Accept() (net.Conn, error) {
	<-l.closed
	return nil, net.ErrClosed
}

func (l *idleListener) Close() error {
	l.once.Do(func() { close(l.closed) })
	return nil
}

func (l *idleListener) Addr() net.Addr { return l.addr }

// vpnPacketConn refuses to send while the tunnel isn't up.
type vpnPacketConn struct {
	net.PacketConn
	v *VPNNetwork
}

func (p *vpnPacketConn) WriteTo(b []byte, a net.Addr) (int, error) {
	if !p.v.Usable() {
		return 0, ErrVPNDown
	}
	return p.PacketConn.WriteTo(b, a)
}

var (
	_ Network = (*VPNNetwork)(nil)
	_ Gate    = (*VPNNetwork)(nil)
)
