package main

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"os"
	"strconv"
	"sync"
)

//go:embed data.json
var dataJSON []byte

const (
	target          = "Melon Usk"
	adminSocketPath = "/run/easyshell-admin/admin.sock"
)

type Post struct {
	Id      int    `json:"id"`
	Author  string `json:"author"`
	Content string `json:"content"`
}

type Data struct {
	Posts       []Post `json:"posts"`
	Certificate string `json:"certificate"`
}

type ErrorResponse struct {
	Status  string `json:"status"`
	Message string `json:"message"`
}

type DeleteResponse struct {
	Status string `json:"status"`
	Id     int    `json:"id"`
}

type ClearanceResponse struct {
	Cleared        bool    `json:"cleared"`
	RemainingPosts int     `json:"remaining_posts"`
	Certificate    *string `json:"certificate"`
	Message        string  `json:"message"`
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
	data dataState
	mu   sync.Mutex
)

type dataState struct {
	raw               Data
	posts             []Post
	innocentDeleted   int
	listedPosts       bool
	expectedRemaining int
}

func writeJSON(w http.ResponseWriter, status int, object interface{}) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(object); err != nil {
		panic("Error while encoding response: " + err.Error())
	}
}

func writeError(w http.ResponseWriter, status int, message string) {
	writeJSON(w, status, ErrorResponse{Status: "error", Message: message})
}

func listPosts(w http.ResponseWriter, req *http.Request) {
	mu.Lock()
	defer mu.Unlock()
	if req.Method == http.MethodGet {
		data.listedPosts = true
	}
	writeJSON(w, http.StatusOK, data.posts)
}

func handlePost(w http.ResponseWriter, req *http.Request) {
	id, err := strconv.Atoi(req.PathValue("id"))
	if err != nil {
		writeError(w, http.StatusBadRequest, "Post IDs are numbers.")
		return
	}

	mu.Lock()
	defer mu.Unlock()

	index := -1
	for i, post := range data.posts {
		if post.Id == id {
			index = i
		}
	}

	switch req.Method {
	case http.MethodGet:
		if index == -1 {
			writeError(w, http.StatusNotFound, "Post not found.")
			return
		}
		writeJSON(w, http.StatusOK, data.posts[index])
	case http.MethodDelete:
		if index == -1 {
			writeError(w, http.StatusNotFound, "Post not found. Already deleted?")
			return
		}
		if data.posts[index].Author != target {
			data.innocentDeleted++
		}
		data.posts = append(data.posts[:index], data.posts[index+1:]...)
		writeJSON(w, http.StatusOK, DeleteResponse{Status: "deleted", Id: id})
	default:
		w.Header().Set("Allow", "GET, DELETE")
		writeError(w, http.StatusMethodNotAllowed, "Method not allowed. Posts can be read (GET) or deleted (DELETE).")
	}
}

func clearance(w http.ResponseWriter, req *http.Request) {
	mu.Lock()
	defer mu.Unlock()

	left := 0
	for _, post := range data.posts {
		if post.Author == target {
			left++
		}
	}

	response := ClearanceResponse{
		Cleared:        false,
		RemainingPosts: len(data.posts),
		Certificate:    nil,
	}
	switch {
	case data.innocentDeleted > 0:
		response.Message = fmt.Sprintf("You deleted %d post(s) that were not by %s. Legal is now preparing a lawsuit against you.", data.innocentDeleted, target)
	case left > 0:
		response.Message = fmt.Sprintf("%d post(s) by %s are still up. Legal is hyperventilating.", left, target)
	default:
		response.Cleared = true
		response.Certificate = &data.raw.Certificate
		response.Message = "All clear. Legal can finally go to sleep."
	}
	writeJSON(w, http.StatusOK, response)
}

func handleVerify(w http.ResponseWriter, req *http.Request) {
	if req.Method != http.MethodGet {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}

	mu.Lock()
	defer mu.Unlock()

	left := 0
	for _, post := range data.posts {
		if post.Author == target {
			left++
		}
	}

	c1Passed := data.listedPosts
	c1Msg := "Queried GET /posts to inspect posts before deleting."
	if !c1Passed {
		c1Msg = "GET /posts was never queried to inspect the posts."
	}

	c2Passed := left == 0
	c2Msg := fmt.Sprintf("All posts by %s have been deleted.", target)
	if !c2Passed {
		c2Msg = fmt.Sprintf("%d post(s) by %s are still present.", left, target)
	}

	c3Passed := data.innocentDeleted == 0 && len(data.posts)-left == data.expectedRemaining
	c3Msg := fmt.Sprintf("All %d innocent post(s) remain intact.", data.expectedRemaining)
	if !c3Passed {
		c3Msg = fmt.Sprintf("%d innocent post(s) not by %s were deleted.", data.innocentDeleted, target)
	}

	checks := []VerifyCheck{
		{Name: "Inspected posts via GET /posts", Passed: c1Passed, Weight: 20, Message: c1Msg},
		{Name: "All Melon Usk posts deleted", Passed: c2Passed, Weight: 40, Message: c2Msg},
		{Name: "No innocent posts deleted", Passed: c3Passed, Weight: 40, Message: c3Msg},
	}

	passed := true
	score := 0
	maxScore := 0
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
	if err := json.Unmarshal(dataJSON, &data.raw); err != nil {
		panic("Error while decoding data.json: " + err.Error())
	}
	data.posts = append([]Post{}, data.raw.Posts...)
	for _, post := range data.raw.Posts {
		if post.Author != target {
			data.expectedRemaining++
		}
	}

	apiMux := http.NewServeMux()
	apiMux.HandleFunc("/posts", listPosts)
	apiMux.HandleFunc("/posts/{id}", handlePost)
	apiMux.HandleFunc("/legal/clearance", clearance)

	adminMux := http.NewServeMux()
	adminMux.HandleFunc("/_health", func(w http.ResponseWriter, req *http.Request) {
		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	})
	adminMux.HandleFunc("/_verify", handleVerify)

	serve(apiMux, adminMux)
}
