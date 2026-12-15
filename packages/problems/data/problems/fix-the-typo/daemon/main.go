package main

import (
	"crypto/sha256"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync"
)

//go:embed data.json
var dataJSON []byte

const adminSocketPath = "/run/easyshell-admin/admin.sock"

type StoredPost struct {
	Id       int    `json:"id"`
	Author   string `json:"author"`
	Content  string `json:"content"`
	Revision int    `json:"revision"`
}

type Data struct {
	Token           string        `json:"token"`
	Salt            string        `json:"salt"`
	TargetId        int           `json:"target_id"`
	ExpectedContent string        `json:"expected_content"`
	Posts           []*StoredPost `json:"posts"`
}

type Post struct {
	Id       int    `json:"id"`
	Author   string `json:"author"`
	Content  string `json:"content"`
	Revision string `json:"revision"`
}

type PostInput struct {
	Content *string `json:"content"`
}

type ErrorResponse struct {
	Status  string `json:"status"`
	Message string `json:"message"`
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
	data                 Data
	initialPosts         map[int]StoredPost
	authorizedTargetPuts int
	mu                   sync.Mutex
)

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

// Revisions look like CouchDB's: "<number of edits>-<hash of the content>".
func revision(post *StoredPost) string {
	hash := sha256.Sum256([]byte(data.Salt + post.Content))
	return fmt.Sprintf("%d-%s", post.Revision, hex.EncodeToString(hash[:])[:8])
}

func view(post *StoredPost) Post {
	return Post{
		Id:       post.Id,
		Author:   post.Author,
		Content:  post.Content,
		Revision: revision(post),
	}
}

func isAuthorized(req *http.Request) bool {
	header := req.Header.Get("Authorization")
	return strings.HasPrefix(header, "Bearer ") &&
		strings.TrimPrefix(header, "Bearer ") == data.Token
}

func handlePost(w http.ResponseWriter, req *http.Request) {
	id, err := strconv.Atoi(req.PathValue("id"))
	if err != nil {
		writeError(w, http.StatusBadRequest, "Post IDs are numbers.")
		return
	}

	mu.Lock()
	defer mu.Unlock()

	var post *StoredPost
	for _, candidate := range data.Posts {
		if candidate.Id == id {
			post = candidate
		}
	}

	switch req.Method {
	case http.MethodGet:
		if post == nil {
			writeError(w, http.StatusNotFound, "Post not found.")
			return
		}
		writeJSON(w, http.StatusOK, view(post))
	case http.MethodPut:
		if !isAuthorized(req) {
			writeError(w, http.StatusUnauthorized, "Unauthorized. Where's your bearer token?")
			return
		}
		if post == nil {
			writeError(w, http.StatusNotFound, "Post not found.")
			return
		}
		var input PostInput
		if err := json.NewDecoder(req.Body).Decode(&input); err != nil {
			writeError(w, http.StatusBadRequest, "Invalid JSON body: "+err.Error())
			return
		}
		if input.Content == nil {
			writeError(w, http.StatusBadRequest, `The JSON body needs a "content" field.`)
			return
		}
		post.Content = *input.Content
		post.Revision++
		if post.Id == data.TargetId {
			authorizedTargetPuts++
		}
		writeJSON(w, http.StatusOK, view(post))
	default:
		w.Header().Set("Allow", "GET, PUT")
		writeError(w, http.StatusMethodNotAllowed, "Method not allowed. Posts can be read (GET) or replaced (PUT).")
	}
}

func handleVerify(w http.ResponseWriter, req *http.Request) {
	if req.Method != http.MethodGet {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}

	mu.Lock()
	defer mu.Unlock()

	var target *StoredPost
	othersIntact := true
	modifiedOtherId := 0
	for _, p := range data.Posts {
		if p.Id == data.TargetId {
			target = p
			continue
		}
		orig, ok := initialPosts[p.Id]
		if !ok || p.Content != orig.Content || p.Revision != orig.Revision || p.Author != orig.Author {
			othersIntact = false
			modifiedOtherId = p.Id
		}
	}

	origTarget := initialPosts[data.TargetId]
	c1Passed := target != nil && authorizedTargetPuts > 0 && target.Revision > origTarget.Revision
	c1Msg := fmt.Sprintf("Post #%d updated via authorized PUT request.", data.TargetId)
	if !c1Passed {
		c1Msg = fmt.Sprintf("No authorized PUT request updated post #%d.", data.TargetId)
	}

	c2Passed := target != nil && target.Content == data.ExpectedContent
	c2Msg := fmt.Sprintf("Post #%d content matches fix.json exactly.", data.TargetId)
	if !c2Passed {
		c2Msg = fmt.Sprintf("Post #%d content does not match the corrected content in fix.json.", data.TargetId)
	}

	c3Passed := othersIntact
	c3Msg := "All other posts remain untouched."
	if !c3Passed {
		c3Msg = fmt.Sprintf("Post #%d was unexpectedly modified.", modifiedOtherId)
	}

	checks := []VerifyCheck{
		{Name: "Authorized PUT sent to target post", Passed: c1Passed, Weight: 35, Message: c1Msg},
		{Name: "Target post content matches fix.json", Passed: c2Passed, Weight: 40, Message: c2Msg},
		{Name: "Other posts remain unmodified", Passed: c3Passed, Weight: 25, Message: c3Msg},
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
	if err := json.Unmarshal(dataJSON, &data); err != nil {
		panic("Error while decoding data.json: " + err.Error())
	}
	initialPosts = make(map[int]StoredPost, len(data.Posts))
	for _, p := range data.Posts {
		initialPosts[p.Id] = *p
	}

	apiMux := http.NewServeMux()
	apiMux.HandleFunc("/posts", func(w http.ResponseWriter, req *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		posts := []Post{}
		for _, post := range data.Posts {
			posts = append(posts, view(post))
		}
		writeJSON(w, http.StatusOK, posts)
	})
	apiMux.HandleFunc("/posts/{id}", handlePost)

	adminMux := http.NewServeMux()
	adminMux.HandleFunc("/_health", func(w http.ResponseWriter, req *http.Request) {
		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	})
	adminMux.HandleFunc("/_verify", handleVerify)

	serve(apiMux, adminMux)
}
