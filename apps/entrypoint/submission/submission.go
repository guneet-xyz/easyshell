package submission

import (
	"bytes"
	"context"
	"encoding/json"
	"entrypoint/daemon"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"time"
)

// DefaultMaxSnapshotBytes caps both raw file bytes read and the JSON output
// emitted by `-mode snapshot`, matching the runner's 1 MiB output limit.
const DefaultMaxSnapshotBytes int64 = 1024 * 1024

// SnapshotTooLargeExitCode distinguishes an oversized `/home` snapshot (user
// output limit exceeded) from infrastructure failures (exit 1).
const SnapshotTooLargeExitCode = 2

// ErrSnapshotTooLarge is returned when regular files under the snapshot root
// (or their JSON encoding) exceed the configured byte limit.
var ErrSnapshotTooLarge = errors.New("filesystem snapshot exceeds maximum size")

type outputResponse struct {
	Stdout   string            `json:"stdout"`
	Stderr   string            `json:"stderr"`
	ExitCode int               `json:"exit_code"`
	Fs       map[string]string `json:"fs"`
}

// SnapshotDir walks root and returns a map of relative slash-separated file
// paths to UTF-8/raw file contents for every regular file under root.
// Symlinks, directories, FIFOs, sockets, and device nodes are skipped.
func SnapshotDir(root string, maxBytes int64) (map[string]string, error) {
	fsMap := make(map[string]string)
	if _, err := os.Stat(root); err != nil {
		if os.IsNotExist(err) {
			return fsMap, nil
		}
		return nil, err
	}

	var totalBytes int64
	err := filepath.Walk(root, func(path string, info os.FileInfo, walkErr error) error {
		if walkErr != nil {
			fmt.Fprintf(os.Stderr, "snapshot: error accessing %q: %v\n", path, walkErr)
			return walkErr
		}
		if !info.Mode().IsRegular() {
			return nil
		}
		if maxBytes > 0 && info.Size() > maxBytes-totalBytes {
			return ErrSnapshotTooLarge
		}

		file, err := os.Open(path)
		if err != nil {
			fmt.Fprintf(os.Stderr, "snapshot: error opening %q: %v\n", path, err)
			return err
		}

		var content []byte
		if maxBytes > 0 {
			remaining := maxBytes - totalBytes
			content, err = io.ReadAll(io.LimitReader(file, remaining+1))
		} else {
			content, err = io.ReadAll(file)
		}
		closeErr := file.Close()
		if err != nil {
			fmt.Fprintf(os.Stderr, "snapshot: error reading %q: %v\n", path, err)
			return err
		}
		if closeErr != nil {
			fmt.Fprintf(os.Stderr, "snapshot: error closing %q: %v\n", path, closeErr)
			return closeErr
		}

		totalBytes += int64(len(content))
		if maxBytes > 0 && totalBytes > maxBytes {
			return ErrSnapshotTooLarge
		}

		rel, err := filepath.Rel(root, path)
		if err != nil {
			return err
		}
		fsMap[filepath.ToSlash(rel)] = string(content)
		return nil
	})
	if err != nil {
		return nil, err
	}
	return fsMap, nil
}

// Snapshot serializes regular files under root as a single JSON object to w,
// enforcing DefaultMaxSnapshotBytes on both raw bytes and the JSON payload.
func Snapshot(root string, w io.Writer) error {
	return SnapshotWithLimit(root, w, DefaultMaxSnapshotBytes)
}

// SnapshotWithLimit is the parameterized form of Snapshot for unit testing.
func SnapshotWithLimit(root string, w io.Writer, maxBytes int64) error {
	fsMap, err := SnapshotDir(root, maxBytes)
	if err != nil {
		return err
	}
	encoded, err := json.Marshal(fsMap)
	if err != nil {
		return err
	}
	if maxBytes > 0 && int64(len(encoded)) > maxBytes {
		return ErrSnapshotTooLarge
	}
	if _, err := w.Write(encoded); err != nil {
		return err
	}
	_, err = w.Write([]byte("\n"))
	return err
}

// Hold starts the optional problem `/daemon` and blocks until SIGTERM/SIGINT,
// allowing the runner to execute the learner script, snapshot `/home`, and
// optionally pipe a host-side verifier over stdin via `docker exec`.
func Hold() {
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM, syscall.SIGINT)
	defer stop()
	HoldContext(ctx, daemon.Run)
}

// HoldContext is the testable core of Hold.
func HoldContext(ctx context.Context, startDaemon func()) {
	if startDaemon != nil {
		go startDaemon()
	}
	<-ctx.Done()
}

func getFs() map[string]string {
	fs := make(map[string]string)
	err := filepath.Walk("/home", func(path string, info os.FileInfo, err error) error {
		if err != nil {
			fmt.Printf("prevent panic by handling failure accessing a path %q: %v\n", path, err)
			return err
		}
		fmt.Printf("visited file or dir: %q\n", path)
		if info.Mode().IsRegular() {
			file, err := os.Open(path)
			if err != nil {
				fmt.Printf("error opening file: %v\n", err)
				return err
			}
			content, err := io.ReadAll(file)
			if err != nil {
				fmt.Printf("error reading file: %v\n", err)
				return err
			}
			err = file.Close()
			if err != nil {
				fmt.Printf("error closing file: %v\n", err)
				return err
			}
			pathWithoutPrefix := strings.TrimPrefix(path, "/home/")
			fs[pathWithoutPrefix] = string(content)
		}
		return nil
	})
	if err != nil {
		fmt.Printf("error walking the path")
	}
	return fs
}

func Main() {

	go daemon.Run()

	time.Sleep(2 * time.Second)

	cmd := exec.Command("sh", "/input.sh")
	cmd.Dir = "/home"

	var stdoutBytes, stderrBytes bytes.Buffer
	cmd.Stdout = &stdoutBytes
	cmd.Stderr = &stderrBytes

	_ = cmd.Run()

	exitCode := cmd.ProcessState.ExitCode()

	stdout := stdoutBytes.String()
	stderr := stderrBytes.String()

	fs := getFs()

	output := outputResponse{
		Stdout:   stdout,
		Stderr:   stderr,
		ExitCode: exitCode,
		Fs:       fs,
	}

	f, err := os.Create("/output.json")
	if err != nil {
		panic(err)
	}
	defer f.Close()

	err = json.NewEncoder(f).Encode(output)
	if err != nil {
		panic(err)
	}
}
