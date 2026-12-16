package main

import (
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"os"
	"strings"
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
	mu               sync.Mutex
	validProfileHits int
	chainedXFFHits   int
	lastHost         string
	lastRealIP       string
	lastProto        string
)

func writeJSON(w http.ResponseWriter, status int, v interface{}) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(v); err != nil {
		panic("failed to encode JSON: " + err.Error())
	}
}

func isValidIP(raw string) bool {
	return net.ParseIP(strings.TrimSpace(raw)) != nil
}

func handleProfile(w http.ResponseWriter, req *http.Request) {
	if req.Method != http.MethodGet {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method not allowed"})
		return
	}

	host := strings.TrimSpace(req.Host)
	xRealIP := strings.TrimSpace(req.Header.Get("X-Real-IP"))
	xff := strings.TrimSpace(req.Header.Get("X-Forwarded-For"))
	proto := strings.ToLower(strings.TrimSpace(req.Header.Get("X-Forwarded-Proto")))

	var problems []string
	if host != "portal.internal" {
		problems = append(problems, fmt.Sprintf("Host must be portal.internal (got %q)", host))
	}
	if !isValidIP(xRealIP) {
		problems = append(problems, "X-Real-IP header is missing or not a valid IP")
	}
	if xff == "" {
		problems = append(problems, "X-Forwarded-For header is missing")
	}
	if proto != "http" && proto != "https" {
		problems = append(problems, fmt.Sprintf("X-Forwarded-Proto must be http or https (got %q)", proto))
	}

	if len(problems) > 0 {
		writeJSON(w, http.StatusForbidden, map[string]interface{}{
			"error":              "invalid_proxy_headers",
			"missing_or_invalid": problems,
		})
		return
	}

	mu.Lock()
	validProfileHits++
	lastHost = host
	lastRealIP = xRealIP
	lastProto = proto
	if strings.Contains(xff, "203.0.113.10") && strings.Contains(xff, "127.0.0.1") {
		chainedXFFHits++
	}
	mu.Unlock()

	resp := map[string]interface{}{
		"service":       "portal-api",
		"user":          "oncall-sre",
		"host":          host,
		"client_ip":     xRealIP,
		"forwarded_for": xff,
		"proto":         proto,
	}
	if probeID := req.Header.Get("X-Probe-Id"); probeID != "" {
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
	vHits := validProfileHits
	cHits := chainedXFFHits
	h := lastHost
	ip := lastRealIP
	pr := lastProto
	mu.Unlock()

	c1Passed := vHits >= 1 && h == "portal.internal" && isValidIP(ip)
	c1Msg := fmt.Sprintf("Upstream app:8080 received %d valid request(s) with Host=%s and X-Real-IP=%s.", vHits, h, ip)
	if !c1Passed {
		c1Msg = "Upstream app:8080 has not received a valid request with Host=portal.internal and X-Real-IP."
	}

	c2Passed := cHits >= 1 && (pr == "http" || pr == "https")
	c2Msg := fmt.Sprintf("Upstream app:8080 confirmed appended X-Forwarded-For chain and X-Forwarded-Proto=%s.", pr)
	if !c2Passed {
		c2Msg = "Upstream app:8080 did not observe an appended X-Forwarded-For chain (use $proxy_add_x_forwarded_for) and valid X-Forwarded-Proto."
	}

	checks := []VerifyCheck{
		{Name: "Sidecar verified Host and X-Real-IP headers", Passed: c1Passed, Weight: 20, Message: c1Msg},
		{Name: "Sidecar verified X-Forwarded-For chain and X-Forwarded-Proto", Passed: c2Passed, Weight: 20, Message: c2Msg},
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
	apiMux.HandleFunc("/api/profile", handleProfile)

	adminMux := http.NewServeMux()
	adminMux.HandleFunc("/_health", func(w http.ResponseWriter, req *http.Request) {
		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	})
	adminMux.HandleFunc("/_verify", handleVerify)

	serve(apiMux, adminMux)
}
