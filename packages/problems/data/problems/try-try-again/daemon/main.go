package main

import (
	_ "embed"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"os"
	"sync"
)

//go:embed data.json
var dataJSON []byte

const adminSocketPath = "/run/easyshell-admin/admin.sock"

type Data struct {
	// Number of requests that fail before the server wakes up.
	Failures int `json:"failures"`
	// Bodies of the failed responses, used in turn.
	Errors  []string `json:"errors"`
	Fortune string   `json:"fortune"`
}

var (
	requests = 0
	mu       sync.Mutex
)

func serve(apiMux, adminMux *http.ServeMux) {
	apiLn, err := net.Listen("tcp", ":4000")
	if err != nil {
		panic("Error while binding :4000: " + err.Error())
	}

	_ = os.Remove(adminSocketPath)
	adminLn, err := net.Listen("unix", adminSocketPath)
	if err != nil {
		panic("Error while binding admin.sock: " + err.Error())
	}
	if err := os.Chmod(adminSocketPath, 0o666); err != nil {
		panic("Error while setting admin.sock permissions: " + err.Error())
	}

	errCh := make(chan error, 2)
	go func() {
		errCh <- (&http.Server{Handler: adminMux}).Serve(adminLn)
	}()
	go func() {
		errCh <- (&http.Server{Handler: apiMux}).Serve(apiLn)
	}()

	if err := <-errCh; err != nil {
		panic("Error while serving: " + err.Error())
	}
}

func main() {
	var data Data
	if err := json.Unmarshal(dataJSON, &data); err != nil {
		panic("Error while decoding data.json: " + err.Error())
	}

	apiMux := http.NewServeMux()
	apiMux.HandleFunc("/fortune", func(w http.ResponseWriter, req *http.Request) {
		mu.Lock()
		requests++
		attempt := requests
		mu.Unlock()

		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		if attempt <= data.Failures {
			w.WriteHeader(http.StatusServiceUnavailable)
			_, _ = io.WriteString(w, data.Errors[(attempt-1)%len(data.Errors)])
			return
		}
		w.WriteHeader(http.StatusOK)
		_, _ = io.WriteString(w, data.Fortune)
	})

	adminMux := http.NewServeMux()
	adminMux.HandleFunc("/_health", func(w http.ResponseWriter, req *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]string{"status": "ok"})
	})

	serve(apiMux, adminMux)
}
