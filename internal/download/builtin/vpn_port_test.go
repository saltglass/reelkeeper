package builtin

import (
	"context"
	"io"
	"net"
	"strconv"
	"testing"
	"time"

	"github.com/saltglass/reelkeeper/internal/download/builtin/vpntest"
)

// dialIn connects to the client's tunnel address from the server's side, as
// a peer coming in on the forwarded port would. The connection is left open,
// as a peer's is.
func dialIn(t *testing.T, w *tunnelWorld, port int) net.Conn {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	c, err := w.server.Net().DialContext(ctx, "tcp", vpntest.ClientIP+":"+strconv.Itoa(port))
	if err != nil {
		t.Fatalf("a peer couldn't reach port %d: %v", port, err)
	}
	t.Cleanup(func() { _ = c.Close() })
	return c
}

// A forwarded port can be listened on again once a peer has connected to it
// and everything was closed, as when the engine makes a new client. Found on
// a real server: the userspace network kept the port for minutes ("port is in
// use"), and nothing ran until a restart.
func TestVPNPortCanBeListenedOnAgainAfterAPeerConnected(t *testing.T) {
	w := newTunnelWorld(t)
	rig := newVPNRig(t, w.config(), nil)
	waitState(t, rig.vpn, VPNConnected, 15*time.Second)
	const port = 51998
	addr := ":" + strconv.Itoa(port)
	l, err := rig.vpn.Listen(context.Background(), "tcp", addr)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := rig.vpn.Listen(context.Background(), "tcp", addr); err == nil {
		t.Error("a second listener on the same port while the first is open")
	}
	dialIn(t, w, port)
	c, err := l.Accept()
	if err != nil {
		t.Fatal(err)
	}
	_ = c.Close()
	_ = l.Close()
	if _, err := l.Accept(); err == nil {
		t.Error("a closed listener accepted")
	}

	l2, err := rig.vpn.Listen(context.Background(), "tcp", addr)
	if err != nil {
		t.Fatalf("listening again: %v", err)
	}
	defer l2.Close()
	peer := dialIn(t, w, port)
	c2, err := l2.Accept()
	if err != nil {
		t.Fatalf("the new listener: %v", err)
	}
	defer c2.Close()
	// The connection works both ways.
	if _, err := peer.Write([]byte("hello")); err != nil {
		t.Fatal(err)
	}
	b := make([]byte, 5)
	_ = c2.SetReadDeadline(time.Now().Add(3 * time.Second))
	if _, err := io.ReadFull(c2, b); err != nil || string(b) != "hello" {
		t.Fatalf("read %q, %v", b, err)
	}
}

// The kill switch with a forwarded port and a peer connected to it: when the
// tunnel comes back, the engine listens on the port again and runs, at once.
func TestVPNKillSwitchWithAPeerOnTheForwardedPort(t *testing.T) {
	w := newTunnelWorld(t)
	rig := newVPNRig(t, w.config(), nil)
	waitState(t, rig.vpn, VPNConnected, 15*time.Second)
	const port = 51997
	e, _ := engineOverVPN(t, rig, engineOpts{cfg: func(c *Config) { c.ListenPort = port }})
	eventually(t, "the engine to listen on the forwarded port", func() bool { return e.Port() == port })
	dialIn(t, w, port)

	w.server.Stop()
	rig.jump(200 * time.Second)
	waitState(t, rig.vpn, VPNDown, 10*time.Second)
	eventuallyWithin(t, 10*time.Second, "the engine to close its sockets", func() bool { return e.Port() == 0 })

	w.server.Start()
	waitState(t, rig.vpn, VPNConnected, 20*time.Second)
	eventuallyWithin(t, 15*time.Second, "the engine on the forwarded port again", func() bool { return e.Port() == port })
	dialIn(t, w, port)
}

// The same with the tunnel up all along: the client is made anew whenever a
// torrent it dropped is started again (reconcile), and every torrent waits
// for it.
func TestVPNPortIsBackAtOnceWhenTheClientIsMadeAnew(t *testing.T) {
	w := newTunnelWorld(t)
	rig := newVPNRig(t, w.config(), nil)
	waitState(t, rig.vpn, VPNConnected, 15*time.Second)
	const port = 51996
	e, _ := engineOverVPN(t, rig, engineOpts{cfg: func(c *Config) { c.ListenPort = port }})
	eventually(t, "the engine to listen on the forwarded port", func() bool { return e.Port() == port })
	dialIn(t, w, port)
	e.SetHold(true)
	e.SetHold(false)
	eventuallyWithin(t, 15*time.Second, "the engine on the forwarded port again", func() bool { return e.Port() == port })
	dialIn(t, w, port)
}
