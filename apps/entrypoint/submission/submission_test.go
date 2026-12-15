package submission

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestSnapshotDir_EmptyAndMissing(t *testing.T) {
	emptyDir := t.TempDir()
	got, err := SnapshotDir(emptyDir, DefaultMaxSnapshotBytes)
	if err != nil {
		t.Fatalf("SnapshotDir(empty) unexpected error: %v", err)
	}
	if len(got) != 0 {
		t.Fatalf("expected empty map, got %v", got)
	}

	missingDir := filepath.Join(emptyDir, "does-not-exist")
	gotMissing, err := SnapshotDir(missingDir, DefaultMaxSnapshotBytes)
	if err != nil {
		t.Fatalf("SnapshotDir(missing) unexpected error: %v", err)
	}
	if len(gotMissing) != 0 {
		t.Fatalf("expected empty map for missing root, got %v", gotMissing)
	}
}

func TestSnapshotWithLimit_RegularFilesAndSkipsSymlinks(t *testing.T) {
	root := t.TempDir()
	nestedDir := filepath.Join(root, "sub", "dir")
	if err := os.MkdirAll(nestedDir, 0o755); err != nil {
		t.Fatalf("mkdir: %v", err)
	}
	if err := os.WriteFile(filepath.Join(root, "hello.txt"), []byte("world\n"), 0o644); err != nil {
		t.Fatalf("write hello.txt: %v", err)
	}
	if err := os.WriteFile(filepath.Join(nestedDir, "data.txt"), []byte("nested"), 0o644); err != nil {
		t.Fatalf("write data.txt: %v", err)
	}

	// Create a file outside root and a symlink inside root pointing to it.
	// Snapshot must skip symlinks so untrusted scripts cannot exfiltrate host/system files.
	outside := filepath.Join(t.TempDir(), "secret.txt")
	if err := os.WriteFile(outside, []byte("top-secret"), 0o600); err != nil {
		t.Fatalf("write outside: %v", err)
	}
	if err := os.Symlink(outside, filepath.Join(root, "leak.txt")); err != nil {
		t.Fatalf("symlink: %v", err)
	}

	var buf bytes.Buffer
	if err := SnapshotWithLimit(root, &buf, DefaultMaxSnapshotBytes); err != nil {
		t.Fatalf("SnapshotWithLimit failed: %v", err)
	}

	var decoded map[string]string
	if err := json.Unmarshal(buf.Bytes(), &decoded); err != nil {
		t.Fatalf("invalid JSON output %q: %v", buf.String(), err)
	}

	if len(decoded) != 2 {
		t.Fatalf("expected 2 regular files, got %d: %v", len(decoded), decoded)
	}
	if decoded["hello.txt"] != "world\n" {
		t.Errorf("hello.txt = %q, want %q", decoded["hello.txt"], "world\n")
	}
	if decoded["sub/dir/data.txt"] != "nested" {
		t.Errorf("sub/dir/data.txt = %q, want %q", decoded["sub/dir/data.txt"], "nested")
	}
	if _, leaked := decoded["leak.txt"]; leaked {
		t.Errorf("symlink leak.txt should not have been snapshotted")
	}
}

func TestSnapshotWithLimit_EnforcesRawAndEncodedSizeCaps(t *testing.T) {
	root := t.TempDir()
	if err := os.WriteFile(filepath.Join(root, "a.txt"), []byte(strings.Repeat("a", 64)), 0o644); err != nil {
		t.Fatalf("write a.txt: %v", err)
	}
	if err := os.WriteFile(filepath.Join(root, "b.txt"), []byte(strings.Repeat("b", 64)), 0o644); err != nil {
		t.Fatalf("write b.txt: %v", err)
	}

	// Combined raw bytes = 128 > 100 → ErrSnapshotTooLarge.
	var buf bytes.Buffer
	err := SnapshotWithLimit(root, &buf, 100)
	if !errors.Is(err, ErrSnapshotTooLarge) {
		t.Fatalf("expected ErrSnapshotTooLarge for raw size cap, got %v", err)
	}
	if buf.Len() != 0 {
		t.Fatalf("expected no partial JSON written on error, got %q", buf.String())
	}

	// Combined raw bytes = 128 <= 130, but JSON encoding adds keys/quotes/braces (>130) → ErrSnapshotTooLarge.
	buf.Reset()
	err = SnapshotWithLimit(root, &buf, 130)
	if !errors.Is(err, ErrSnapshotTooLarge) {
		t.Fatalf("expected ErrSnapshotTooLarge for JSON size cap, got %v", err)
	}
}

func TestHoldContext_StartsDaemonAndBlocksUntilCancelled(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	daemonStarted := make(chan struct{})
	done := make(chan struct{})

	go func() {
		HoldContext(ctx, func() {
			close(daemonStarted)
		})
		close(done)
	}()

	select {
	case <-daemonStarted:
	case <-time.After(2 * time.Second):
		t.Fatal("daemon was not started")
	}

	// HoldContext must remain blocked while ctx is active.
	select {
	case <-done:
		t.Fatal("HoldContext returned before context cancellation")
	case <-time.After(30 * time.Millisecond):
	}

	cancel()

	select {
	case <-done:
	case <-time.After(2 * time.Second):
		t.Fatal("HoldContext did not return after context cancellation")
	}
}

func TestHoldContext_NilDaemon(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	cancel()

	done := make(chan struct{})
	go func() {
		HoldContext(ctx, nil)
		close(done)
	}()

	select {
	case <-done:
	case <-time.After(2 * time.Second):
		t.Fatal("HoldContext(nil) did not return on cancelled context")
	}
}
