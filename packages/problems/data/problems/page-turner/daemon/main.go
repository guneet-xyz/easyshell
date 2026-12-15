package main

import (
	_ "embed"
	"encoding/json"
	"net"
	"net/http"
	"os"
)

//go:embed data.json
var dataJSON []byte

const adminSocketPath = "/run/easyshell-admin/admin.sock"

type Post struct {
	Id      int    `json:"id"`
	Author  string `json:"author"`
	Content string `json:"content"`
}

type Page struct {
	Posts []Post `json:"posts"`
	Next  *int   `json:"next"`
}

type Data struct {
	// Pages by page number. Some of them aren't linked from page 1.
	Pages map[string]Page `json:"pages"`
}

type ErrorResponse struct {
	Error string `json:"error"`
	Posts []Post `json:"posts"`
	Next  *int   `json:"next"`
}

func writeJSON(w http.ResponseWriter, status int, object interface{}) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(object); err != nil {
		panic("Error while encoding response: " + err.Error())
	}
}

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
	apiMux.HandleFunc("/posts", func(w http.ResponseWriter, req *http.Request) {
		number := req.URL.Query().Get("page")
		if number == "" {
			number = "1"
		}
		page, ok := data.Pages[number]
		if !ok {
			writeJSON(w, http.StatusNotFound, ErrorResponse{
				Error: "Page not found. Did you follow the next links?",
				Posts: []Post{},
				Next:  nil,
			})
			return
		}
		writeJSON(w, http.StatusOK, page)
	})

	adminMux := http.NewServeMux()
	adminMux.HandleFunc("/_health", func(w http.ResponseWriter, req *http.Request) {
		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	})

	serve(apiMux, adminMux)
}
