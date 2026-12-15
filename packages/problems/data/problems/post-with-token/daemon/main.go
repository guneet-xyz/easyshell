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

type Data struct {
	Id      int    `json:"id"`
	Content string `json:"content"`
	Author  string `json:"author"`
	Token   string `json:"token"`
}

type Post struct {
	Id      int    `json:"id"`
	Content string `json:"content"`
	Author  string `json:"author"`
}

type PostInput struct {
	Content string `json:"content"`
}

type ErrorResponse struct {
	Status  string `json:"status"`
	Message string `json:"message"`
}

type SuccessResponse struct {
	Status  string `json:"status"`
	Message string `json:"message"`
	PostId  int    `json:"post_id"`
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
	data            Data
	posts           []Post
	authorizedPosts int
	mu              sync.Mutex
)

func writeResponse(w http.ResponseWriter, status int, object interface{}) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(object); err != nil {
		panic("Error while encoding response: " + err.Error())
	}
}

func isAuthorized(w http.ResponseWriter, req *http.Request) bool {
	tokenHeader := req.Header.Get("Authorization")
	if !strings.HasPrefix(tokenHeader, "Bearer ") {
		writeResponse(w, http.StatusUnauthorized, ErrorResponse{
			Status:  "error",
			Message: "Unauthorized",
		})
		return false
	}

	token := strings.TrimPrefix(tokenHeader, "Bearer ")
	if token != data.Token {
		writeResponse(w, http.StatusUnauthorized, ErrorResponse{
			Status:  "error",
			Message: "Unauthorized",
		})
		return false
	}
	return true
}

func newPost(w http.ResponseWriter, req *http.Request) {
	if req.Method != http.MethodPost {
		writeResponse(w, http.StatusMethodNotAllowed, ErrorResponse{
			Status:  "error",
			Message: "Method not allowed",
		})
		return
	}

	if !isAuthorized(w, req) {
		return
	}

	var post PostInput
	if err := json.NewDecoder(req.Body).Decode(&post); err != nil {
		writeResponse(w, http.StatusBadRequest, ErrorResponse{
			Status:  "error",
			Message: "Invalid request body",
		})
		return
	}

	mu.Lock()
	lastPostId := posts[len(posts)-1].Id
	created := Post{
		Id:      lastPostId + 1,
		Content: post.Content,
		Author:  "easyshell-user",
	}
	posts = append(posts, created)
	authorizedPosts++
	mu.Unlock()

	writeResponse(w, http.StatusCreated, SuccessResponse{
		Status:  "success",
		Message: "Post created successfully",
		PostId:  created.Id,
	})
}

func mostRecentPost(w http.ResponseWriter, req *http.Request) {
	if req.Method != http.MethodGet {
		writeResponse(w, http.StatusMethodNotAllowed, ErrorResponse{
			Status:  "error",
			Message: "Method not allowed",
		})
		return
	}

	if !isAuthorized(w, req) {
		return
	}

	mu.Lock()
	lastPost := posts[len(posts)-1]
	mu.Unlock()
	writeResponse(w, http.StatusOK, lastPost)
}

func handleVerify(w http.ResponseWriter, req *http.Request) {
	if req.Method != http.MethodGet {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}

	mu.Lock()
	snapshot := append([]Post(nil), posts...)
	authCount := authorizedPosts
	mu.Unlock()

	createdCount := len(snapshot) - 1
	c1Passed := authCount == 1 && createdCount == 1
	c1Msg := "Exactly one authorized POST /new-post request succeeded."
	if authCount == 0 {
		c1Msg = "No authorized POST /new-post request was received."
	} else if createdCount > 1 {
		c1Msg = fmt.Sprintf("Expected exactly 1 new post, but %d posts were created.", createdCount)
	}

	c2Passed := false
	c2Msg := "No created post available to validate content."
	if len(snapshot) >= 2 {
		if strings.TrimSpace(snapshot[1].Content) != "" {
			c2Passed = true
			c2Msg = "Created post includes non-empty content."
		} else {
			c2Msg = "Created post must include non-empty content."
		}
	}

	c3Passed := len(snapshot) >= 2 &&
		snapshot[0].Id == data.Id &&
		snapshot[0].Content == data.Content &&
		snapshot[1].Id == data.Id+1 &&
		snapshot[1].Author == "easyshell-user"
	c3Msg := fmt.Sprintf("Original post #%d preserved and new post assigned ID %d.", data.Id, data.Id+1)
	if !c3Passed {
		c3Msg = fmt.Sprintf("Expected new post ID %d following original post #%d.", data.Id+1, data.Id)
	}

	checks := []VerifyCheck{
		{Name: "Authorized post created via POST /new-post", Passed: c1Passed, Weight: 40, Message: c1Msg},
		{Name: "Post has non-empty content", Passed: c2Passed, Weight: 30, Message: c2Msg},
		{Name: "Original post preserved and ID incremented", Passed: c3Passed, Weight: 30, Message: c3Msg},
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

	writeResponse(w, http.StatusOK, VerifyResult{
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
	if err := json.Unmarshal(dataJSON, &data); err != nil {
		panic("Error while decoding data.json: " + err.Error())
	}
	posts = []Post{
		{
			Id:      data.Id,
			Content: data.Content,
			Author:  data.Author,
		},
	}

	apiMux := http.NewServeMux()
	apiMux.HandleFunc("/new-post", newPost)
	apiMux.HandleFunc("/most-recent-post", mostRecentPost)

	adminMux := http.NewServeMux()
	adminMux.HandleFunc("/_health", func(w http.ResponseWriter, req *http.Request) {
		writeResponse(w, http.StatusOK, map[string]string{"status": "ok"})
	})
	adminMux.HandleFunc("/_verify", handleVerify)

	serve(apiMux, adminMux)
}
