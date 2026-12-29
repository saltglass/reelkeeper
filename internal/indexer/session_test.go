package indexer

import (
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/saltglass/reelkeeper/internal/indexer/cardigann"
	"github.com/saltglass/reelkeeper/internal/indexer/catalog"
	"github.com/saltglass/reelkeeper/internal/indexer/solver"
)

// An old Cloudflare clearance must never go back to the solver: TRAWL takes
// it for a new one and gives up, so the indexer keeps failing.
func TestSolverCookies(t *testing.T) {
	for _, tc := range []struct {
		name  string
		login bool
		want  []string // cookies sent with the second request
	}{
		{"public tracker", false, nil},
		{"tracker with a login", true, []string{"session"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var sent [][]string
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				var cmd struct {
					URL     string `json:"url"`
					Cookies []struct {
						Name string `json:"name"`
					} `json:"cookies"`
				}
				if err := json.NewDecoder(r.Body).Decode(&cmd); err != nil {
					t.Error(err)
				}
				var names []string
				for _, c := range cmd.Cookies {
					names = append(names, c.Name)
				}
				sent = append(sent, names)
				var cookies []map[string]string
				for _, n := range []string{"cf_clearance", "__cf_bm", "_cfuvid", "cf_chl_rc_i", "session"} {
					cookies = append(cookies, map[string]string{"name": n, "value": "x", "path": "/"})
				}
				_ = json.NewEncoder(w).Encode(map[string]any{"status": "ok", "solution": map[string]any{
					"url": cmd.URL, "status": 200, "response": "<html></html>", "cookies": cookies,
				}})
			}))
			defer srv.Close()

			s := newSession(0, "test", &solver.Client{URL: srv.URL})
			s.login = tc.login
			for range 2 {
				req, _ := http.NewRequest(http.MethodGet, "https://tracker.example/browse", nil)
				resp, err := s.Do(req, true)
				if err != nil {
					t.Fatal(err)
				}
				_ = resp.Body.Close()
			}
			if u, _ := url.Parse("https://tracker.example/"); len(s.Cookies(u)) != 5 {
				t.Fatalf("the session should hold the solver's cookies, has %v", s.Cookies(u))
			}
			if len(sent) != 2 || len(sent[0]) != 0 || !slices.Equal(sent[1], tc.want) {
				t.Errorf("cookies sent = %v, want none, then %v", sent, tc.want)
			}
		})
	}
}

// A tracker's definition decides whether its session keeps a login.
func TestSessionLoginFromDefinition(t *testing.T) {
	dir := t.TempDir()
	custom := filepath.Join(dir, "definitions", "custom")
	if err := os.MkdirAll(custom, 0o750); err != nil {
		t.Fatal(err)
	}
	withLogin := strings.Replace(testDef, "id: faketracker", "id: withlogin", 1) + "login: {path: login.php, method: post}\n"
	for file, def := range map[string]string{"public.yml": testDef, "login.yml": withLogin} {
		if err := os.WriteFile(filepath.Join(custom, file), []byte(def), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	cat, err := catalog.New(dir, slog.New(slog.DiscardHandler))
	if err != nil {
		t.Fatal(err)
	}
	svc := New(nil, nil, cat, nil, slog.New(slog.DiscardHandler))
	for id, want := range map[string]bool{"faketracker": false, "withlogin": true} {
		c, err := svc.build(&Indexer{Kind: KindCardigann, Definition: id}, map[string]string{})
		if err != nil {
			t.Fatal(err)
		}
		if got := c.(*cardigann.Engine).HTTP.(*session).login; got != want {
			t.Errorf("%s: login = %v, want %v", id, got, want)
		}
	}
}
