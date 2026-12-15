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

type Data struct {
	Username string `json:"username"`
	Password string `json:"password"`
	Treasure string `json:"treasure"`
}

type VaultResponse struct {
	Treasure *string `json:"treasure"`
	Message  string  `json:"message"`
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
	apiMux.HandleFunc("/vault", func(w http.ResponseWriter, req *http.Request) {
		// BasicAuth splits the credentials at the first colon.
		username, password, ok := req.BasicAuth()
		if !ok {
			w.Header().Set("WWW-Authenticate", `Basic realm="Grandpa's Vault"`)
			writeJSON(w, http.StatusUnauthorized, VaultResponse{
				Treasure: nil,
				Message:  "Halt! Who goes there? Grandpa wants a username and a password.",
			})
			return
		}
		if username != data.Username || password != data.Password {
			w.Header().Set("WWW-Authenticate", `Basic realm="Grandpa's Vault"`)
			writeJSON(w, http.StatusUnauthorized, VaultResponse{
				Treasure: nil,
				Message:  "Wrong username or password, whippersnapper.",
			})
			return
		}

		writeJSON(w, http.StatusOK, VaultResponse{
			Treasure: &data.Treasure,
			Message:  "Welcome, family member. Don't tell your cousins.",
		})
	})

	adminMux := http.NewServeMux()
	adminMux.HandleFunc("/_health", func(w http.ResponseWriter, req *http.Request) {
		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	})

	serve(apiMux, adminMux)
}
