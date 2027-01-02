package builtin

// Answer returns once the engine has had a moment to spare: its lock could
// be taken, as every question about its torrents needs. While the engine is
// stuck it never returns, so only ask from a goroutine that may be left
// behind (download.BuiltinHost.Stuck does).
//
// The heartbeat (run.go) holds this lock while it asks anacrolix about each
// running torrent, so anacrolix being stuck shows here too. A download
// folder that hangs doesn't: disks are read outside the lock.
func (e *Engine) Answer() {
	e.mu.Lock()
	defer e.mu.Unlock()
}
