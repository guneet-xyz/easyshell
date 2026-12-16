package main

import (
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"os"
	"sync"
)

const adminSocketPath = "/run/easyshell-admin/admin.sock"

type VerifyCheck struct {
	Name    string `json:"name"`
	Passed  bool   `json:"passed"`
	Weight  int    `json:"weight"`
	Message string `json:"message,omitempty"`
}

type VerifyResult struct {
	Passed   bool          `json:"passed"`
	Score    int           `json:"score"`
	MaxScore int           `json:"max_score"`
	Checks   []VerifyCheck `json:"checks"`
}

var (
	mu           sync.Mutex
	itemsHits    int
	uniqueProbes = map[string]struct{}{}
)

func writeJSON(w http.ResponseWriter, status int, v interface{}) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(v); err != nil {
		panic("failed to encode JSON: " + err.Error())
	}
}

func handleItems(w http.ResponseWriter, req *http.Request) {
	if req.Method != http.MethodGet {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method not allowed"})
		return
	}
	probeID := req.Header.Get("X-Probe-Id")

	mu.Lock()
	itemsHits++
	hitNum := itemsHits
	if probeID != "" {
		uniqueProbes[probeID] = struct{}{}
	}
	mu.Unlock()

	resp := map[string]interface{}{
		"service":     "catalog-api",
		"items":       []string{"widget-alpha", "widget-beta", "widget-gamma"},
		"request_num": hitNum,
	}
	if probeID != "" {
		resp["probe_id"] = probeID
	}
	writeJSON(w, http.StatusOK, resp)
}

func handleVerify(w http.ResponseWriter, req *http.Request) {
	if req.Method != http.MethodGet {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}

	mu.Lock()
	hits := itemsHits
	probes := len(uniqueProbes)
	mu.Unlock()

	c1Passed := probes >= 5
	c1Msg := fmt.Sprintf("Upstream api:8080 received %d distinct burst probe requests.", probes)
	if !c1Passed {
		c1Msg = fmt.Sprintf("Expected at least 5 distinct burst probe requests at api:8080, got %d.", probes)
	}

	c2Passed := hits >= 5
	c2Msg := fmt.Sprintf("Upstream api:8080 served %d total /api/items request(s) cleanly.", hits)
	if !c2Passed {
		c2Msg = fmt.Sprintf("Upstream api:8080 served only %d /api/items request(s) (expected >= 5).", hits)
	}

	checks := []VerifyCheck{
		{Name: "Upstream sidecar received full 5-request burst", Passed: c1Passed, Weight: 25, Message: c1Msg},
		{Name: "Upstream /api/items served healthy traffic", Passed: c2Passed, Weight: 15, Message: c2Msg},
	}

	score := 0
	maxScore := 0
	passed := true
	for _, c := range checks {
		maxScore += c.Weight
		if c.Passed {
			score += c.Weight
		} else {
			passed = false
		}
	}

	writeJSON(w, http.StatusOK, VerifyResult{
		Passed:   passed,
		Score:    score,
		MaxScore: maxScore,
		Checks:   checks,
	})
}

func serve(apiMux, adminMux *http.ServeMux) {
	apiLn, err := net.Listen("tcp", ":8080")
	if err != nil {
		panic("failed to bind :8080: " + err.Error())
	}

	_ = os.Remove(adminSocketPath)
	adminLn, err := net.Listen("unix", adminSocketPath)
	if err != nil {
		panic("failed to bind admin.sock: " + err.Error())
	}
	if err := os.Chmod(adminSocketPath, 0o666); err != nil {
		panic("failed to chmod admin.sock: " + err.Error())
	}

	errCh := make(chan error, 2)
	go func() {
		errCh <- (&http.Server{Handler: adminMux}).Serve(adminLn)
	}()
	go func() {
		errCh <- (&http.Server{Handler: apiMux}).Serve(apiLn)
	}()

	if err := <-errCh; err != nil {
		panic("server error: " + err.Error())
	}
}

func main() {
	apiMux := http.NewServeMux()
	apiMux.HandleFunc("/api/items", handleItems)

	adminMux := http.NewServeMux()
	adminMux.HandleFunc("/_health", func(w http.ResponseWriter, req *http.Request) {
		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	})
	adminMux.HandleFunc("/_verify", handleVerify)

	serve(apiMux, adminMux)
}
