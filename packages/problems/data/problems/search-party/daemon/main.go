package main

import (
	_ "embed"
	"encoding/json"
	"net"
	"net/http"
	"os"
	"strings"
)

//go:embed data.json
var dataJSON []byte

const adminSocketPath = "/run/easyshell-admin/admin.sock"

type Post struct {
	Id      int    `json:"id"`
	Author  string `json:"author"`
	Content string `json:"content"`
}

type Data struct {
	Posts []Post `json:"posts"`
}

type ErrorResponse struct {
	Error string `json:"error"`
}

type SearchResponse struct {
	Query   string `json:"query"`
	Count   int    `json:"count"`
	Results []Post `json:"results"`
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
	apiMux.HandleFunc("/search", func(w http.ResponseWriter, req *http.Request) {
		if req.Method != http.MethodGet {
			writeJSON(w, http.StatusMethodNotAllowed, ErrorResponse{
				Error: "Method not allowed. Searching is a GET thing.",
			})
			return
		}

		// Malformed escapes like a lone "%" make the whole parameter invalid.
		query := req.URL.Query().Get("q")
		if query == "" {
			writeJSON(w, http.StatusBadRequest, ErrorResponse{
				Error: "Missing or empty query parameter q. What are we even searching for?",
			})
			return
		}

		results := []Post{}
		for _, post := range data.Posts {
			if strings.Contains(post.Content, query) {
				results = append(results, post)
			}
		}

		writeJSON(w, http.StatusOK, SearchResponse{
			Query:   query,
			Count:   len(results),
			Results: results,
		})
	})

	adminMux := http.NewServeMux()
	adminMux.HandleFunc("/_health", func(w http.ResponseWriter, req *http.Request) {
		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	})

	serve(apiMux, adminMux)
}
