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

type Order struct {
	ID     string `json:"id"`
	Status string `json:"status"`
}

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
	mu         sync.Mutex
	healthHits int
	ordersHits int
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
	probeID := req.Header.Get("X-Probe-Id")

	mu.Lock()
	healthHits++
	mu.Unlock()

	resp := map[string]interface{}{
		"status":  "ok",
		"service": "checkout-backend",
		"version": "2.4.1",
	}
	if probeID != "" {
		resp["probe_id"] = probeID
	}
	writeJSON(w, http.StatusOK, resp)
}

func handleOrders(w http.ResponseWriter, req *http.Request) {
	if req.Method != http.MethodGet {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method not allowed"})
		return
	}
	probeID := req.Header.Get("X-Probe-Id")

	mu.Lock()
	ordersHits++
	mu.Unlock()

	resp := map[string]interface{}{
		"service": "checkout-backend",
		"orders": []Order{
			{ID: "ord-1001", Status: "paid"},
			{ID: "ord-1002", Status: "shipped"},
		},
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
	hHits := healthHits
	oHits := ordersHits
	mu.Unlock()

	c1Passed := hHits >= 1
	c1Msg := fmt.Sprintf("Upstream backend:8080 received %d /healthz request(s).", hHits)
	if !c1Passed {
		c1Msg = "Upstream backend:8080 has not received any /healthz requests."
	}

	c2Passed := oHits >= 1
	c2Msg := fmt.Sprintf("Upstream backend:8080 received %d /api/orders request(s).", oHits)
	if !c2Passed {
		c2Msg = "Upstream backend:8080 has not received any /api/orders requests."
	}

	checks := []VerifyCheck{
		{Name: "Upstream sidecar received /healthz traffic", Passed: c1Passed, Weight: 20, Message: c1Msg},
		{Name: "Upstream sidecar received /api/orders traffic", Passed: c2Passed, Weight: 20, Message: c2Msg},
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
	apiMux.HandleFunc("/api/orders", handleOrders)

	adminMux := http.NewServeMux()
	adminMux.HandleFunc("/_health", func(w http.ResponseWriter, req *http.Request) {
		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	})
	adminMux.HandleFunc("/_verify", handleVerify)

	serve(apiMux, adminMux)
}
