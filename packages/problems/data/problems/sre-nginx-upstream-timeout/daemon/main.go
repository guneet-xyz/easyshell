package main

import (
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"os"
	"sync"
	"time"
)

const (
	adminSocketPath = "/run/easyshell-admin/admin.sock"
	reportLatency   = 2200 * time.Millisecond
)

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
	mu                   sync.Mutex
	completedReports     int
	lastRequestCompleted bool
	lastCompletedProbeID string
)

func writeJSON(w http.ResponseWriter, status int, v interface{}) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(v); err != nil {
		panic("failed to encode JSON: " + err.Error())
	}
}

func handleHealthz(w http.ResponseWriter, req *http.Request) {
	if req.Method != http.MethodGet {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method not allowed"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{
		"status":  "ok",
		"service": "reports-engine",
	})
}

func handleDailyReport(w http.ResponseWriter, req *http.Request) {
	if req.Method != http.MethodGet {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method not allowed"})
		return
	}

	probeID := req.Header.Get("X-Probe-Id")

	timer := time.NewTimer(reportLatency)
	defer timer.Stop()

	select {
	case <-timer.C:
		mu.Lock()
		completedReports++
		lastRequestCompleted = true
		if probeID != "" {
			lastCompletedProbeID = probeID
		}
		mu.Unlock()

		resp := map[string]interface{}{
			"service":     "reports-engine",
			"report":      "daily-summary",
			"rows":        14820,
			"duration_ms": int(reportLatency / time.Millisecond),
		}
		if probeID != "" {
			resp["probe_id"] = probeID
		}
		writeJSON(w, http.StatusOK, resp)
	case <-req.Context().Done():
		mu.Lock()
		lastRequestCompleted = false
		mu.Unlock()
	}
}

func handleVerify(w http.ResponseWriter, req *http.Request) {
	if req.Method != http.MethodGet {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}

	mu.Lock()
	done := completedReports
	lastOK := lastRequestCompleted
	lastProbe := lastCompletedProbeID
	mu.Unlock()

	c1Passed := done >= 1
	c1Msg := fmt.Sprintf("Upstream reports:8080 completed %d full /api/reports/daily response(s).", done)
	if !c1Passed {
		c1Msg = "Upstream reports:8080 has not completed any /api/reports/daily response without client timeout."
	}

	c2Passed := lastOK && lastProbe != ""
	c2Msg := "Most recent proxied report request completed cleanly without premature disconnect."
	if !c2Passed {
		c2Msg = "Most recent /api/reports/daily request disconnected early or did not arrive via live proxy verification."
	}

	checks := []VerifyCheck{
		{Name: "Upstream sidecar completed slow report response", Passed: c1Passed, Weight: 25, Message: c1Msg},
		{Name: "Latest proxied report finished without timeout", Passed: c2Passed, Weight: 15, Message: c2Msg},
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
	apiMux.HandleFunc("/healthz", handleHealthz)
	apiMux.HandleFunc("/api/reports/daily", handleDailyReport)

	adminMux := http.NewServeMux()
	adminMux.HandleFunc("/_health", func(w http.ResponseWriter, req *http.Request) {
		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	})
	adminMux.HandleFunc("/_verify", handleVerify)

	serve(apiMux, adminMux)
}
