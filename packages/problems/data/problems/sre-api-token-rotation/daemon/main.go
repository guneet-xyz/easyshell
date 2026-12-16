package main

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"os"
	"strings"
	"sync"
)

//go:embed data.json
var dataJSON []byte

const adminSocketPath = "/run/easyshell-admin/admin.sock"

type InventoryItem struct {
	SKU   string `json:"sku"`
	Count int    `json:"count"`
}

type SyncPayload struct {
	Host   string          `json:"host"`
	Region string          `json:"region"`
	Items  []InventoryItem `json:"items"`
}

type ConfigData struct {
	ActiveToken    string          `json:"active_token"`
	ExpectedHost   string          `json:"expected_host"`
	ExpectedRegion string          `json:"expected_region"`
	ExpectedSKUs   []InventoryItem `json:"expected_skus"`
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
	cfg                ConfigData
	mu                 sync.Mutex
	authSyncHits       int
	validPayloadHits   int
	unauthorizedCounts int
)

func writeJSON(w http.ResponseWriter, status int, v interface{}) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(v); err != nil {
		panic("failed to encode JSON: " + err.Error())
	}
}

func isExpectedPayload(p SyncPayload) bool {
	if p.Host != cfg.ExpectedHost || p.Region != cfg.ExpectedRegion {
		return false
	}
	if len(p.Items) != len(cfg.ExpectedSKUs) {
		return false
	}
	got := make(map[string]int, len(p.Items))
	for _, it := range p.Items {
		got[it.SKU] = it.Count
	}
	for _, want := range cfg.ExpectedSKUs {
		if got[want.SKU] != want.Count {
			return false
		}
	}
	return true
}

func handleSync(w http.ResponseWriter, req *http.Request) {
	if req.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method not allowed"})
		return
	}

	auth := req.Header.Get("Authorization")
	if !strings.HasPrefix(auth, "Bearer ") || strings.TrimPrefix(auth, "Bearer ") != cfg.ActiveToken {
		mu.Lock()
		unauthorizedCounts++
		mu.Unlock()
		writeJSON(w, http.StatusUnauthorized, map[string]string{
			"error":   "unauthorized",
			"message": "API token expired or invalid; update API_TOKEN to rotated credential",
		})
		return
	}

	var payload SyncPayload
	if err := json.NewDecoder(req.Body).Decode(&payload); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{
			"error":   "invalid_json",
			"message": "Unable to parse inventory payload JSON",
		})
		return
	}

	payloadOK := isExpectedPayload(payload)

	mu.Lock()
	authSyncHits++
	syncNum := authSyncHits
	if payloadOK {
		validPayloadHits++
	}
	mu.Unlock()

	if !payloadOK {
		writeJSON(w, http.StatusUnprocessableEntity, map[string]string{
			"error":   "payload_mismatch",
			"message": "Inventory payload does not match expected host, region, or SKU counts",
		})
		return
	}

	writeJSON(w, http.StatusOK, map[string]interface{}{
		"status":       "synced",
		"host":         payload.Host,
		"region":       payload.Region,
		"items_synced": len(payload.Items),
		"sync_id":      fmt.Sprintf("sync-%04d", syncNum),
	})
}

func handleVerify(w http.ResponseWriter, req *http.Request) {
	if req.Method != http.MethodGet {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}

	mu.Lock()
	aHits := authSyncHits
	pHits := validPayloadHits
	mu.Unlock()

	c1Passed := aHits >= 1
	c1Msg := fmt.Sprintf("Inventory API received %d authenticated POST /v1/sync call(s) with the rotated token.", aHits)
	if !c1Passed {
		c1Msg = "Inventory API at api:4000 has not received an authenticated POST /v1/sync call with the rotated token."
	}

	c2Passed := pHits >= 1
	c2Msg := fmt.Sprintf("Inventory API accepted %d valid inventory payload(s) for %s (%s).", pHits, cfg.ExpectedHost, cfg.ExpectedRegion)
	if !c2Passed {
		c2Msg = "Inventory API has not received a valid POST /v1/sync payload matching /etc/inventory/payload.json."
	}

	checks := []VerifyCheck{
		{Name: "Sidecar received authenticated POST /v1/sync", Passed: c1Passed, Weight: 20, Message: c1Msg},
		{Name: "Synced inventory payload matches host and SKUs", Passed: c2Passed, Weight: 20, Message: c2Msg},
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
	apiLn, err := net.Listen("tcp", ":4000")
	if err != nil {
		panic("failed to bind :4000: " + err.Error())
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
	if err := json.Unmarshal(dataJSON, &cfg); err != nil {
		panic("failed to decode data.json: " + err.Error())
	}

	apiMux := http.NewServeMux()
	apiMux.HandleFunc("/v1/health", func(w http.ResponseWriter, req *http.Request) {
		writeJSON(w, http.StatusOK, map[string]string{"status": "ok", "service": "inventory-api"})
	})
	apiMux.HandleFunc("/v1/sync", handleSync)

	adminMux := http.NewServeMux()
	adminMux.HandleFunc("/_health", func(w http.ResponseWriter, req *http.Request) {
		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	})
	adminMux.HandleFunc("/_verify", handleVerify)

	serve(apiMux, adminMux)
}
