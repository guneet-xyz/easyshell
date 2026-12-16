//go:build linux

package vmagent

import (
	"entrypoint/submission"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"golang.org/x/sys/unix"
)

const maxSnapshotDepth = 128

// snapshotDirSafe walks root using openat(O_NOFOLLOW) and fstat so symlinks
// (including a symlinked root directory) and TOCTOU symlink swaps can never
// escape root or read non-regular files (FIFOs, device nodes, sockets).
func snapshotDirSafe(root string, maxBytes int64) (map[string]string, int64, error) {
	fsMap := make(map[string]string)
	cleanRoot := filepath.Clean(root)

	rootFD, err := unix.Open(cleanRoot, unix.O_RDONLY|unix.O_DIRECTORY|unix.O_NOFOLLOW|unix.O_CLOEXEC, 0)
	if err != nil {
		if errors.Is(err, unix.ENOENT) || errors.Is(err, unix.ELOOP) || errors.Is(err, unix.ENOTDIR) {
			return fsMap, 0, nil
		}
		return nil, 0, err
	}

	var totalBytes int64
	if err := walkSnapshotDirFD(rootFD, "", 0, maxBytes, &totalBytes, fsMap); err != nil {
		return nil, 0, err
	}
	return fsMap, totalBytes, nil
}

func walkSnapshotDirFD(
	dirFD int,
	relPrefix string,
	depth int,
	maxBytes int64,
	totalBytes *int64,
	fsMap map[string]string,
) error {
	dirFile := os.NewFile(uintptr(dirFD), relPrefix)
	if dirFile == nil {
		_ = unix.Close(dirFD)
		return errors.New("os.NewFile returned nil for snapshot directory fd")
	}
	defer dirFile.Close()

	if depth > maxSnapshotDepth {
		return fmt.Errorf("snapshot directory nesting exceeds maximum depth (%d)", maxSnapshotDepth)
	}

	entries, err := dirFile.ReadDir(-1)
	if err != nil {
		return err
	}
	sort.Slice(entries, func(i, j int) bool {
		return entries[i].Name() < entries[j].Name()
	})

	for _, entry := range entries {
		name := entry.Name()
		if name == "" || name == "." || name == ".." || strings.ContainsAny(name, "/\x00") {
			continue
		}

		mode := entry.Type()
		if mode&os.ModeSymlink != 0 {
			continue
		}

		isDir := mode.IsDir()
		isReg := mode.IsRegular()
		if mode == 0 {
			// Handle filesystems returning DT_UNKNOWN by checking lstat without following symlinks.
			var st unix.Stat_t
			if err := unix.Fstatat(dirFD, name, &st, unix.AT_SYMLINK_NOFOLLOW); err != nil {
				if errors.Is(err, unix.ENOENT) {
					continue
				}
				return err
			}
			switch st.Mode & unix.S_IFMT {
			case unix.S_IFDIR:
				isDir = true
			case unix.S_IFREG:
				isReg = true
			default:
				continue
			}
		}

		relPath := name
		if relPrefix != "" {
			relPath = relPrefix + "/" + name
		}

		if isDir {
			childFD, err := unix.Openat(dirFD, name, unix.O_RDONLY|unix.O_DIRECTORY|unix.O_NOFOLLOW|unix.O_CLOEXEC, 0)
			if err != nil {
				if errors.Is(err, unix.ENOENT) || errors.Is(err, unix.ELOOP) || errors.Is(err, unix.ENOTDIR) {
					continue
				}
				return err
			}
			if err := walkSnapshotDirFD(childFD, relPath, depth+1, maxBytes, totalBytes, fsMap); err != nil {
				return err
			}
			continue
		}

		if !isReg {
			continue
		}

		if err := readSnapshotFileAt(dirFD, name, relPath, maxBytes, totalBytes, fsMap); err != nil {
			return err
		}
	}

	return nil
}

func readSnapshotFileAt(
	dirFD int,
	name string,
	relPath string,
	maxBytes int64,
	totalBytes *int64,
	fsMap map[string]string,
) error {
	fileFD, err := unix.Openat(dirFD, name, unix.O_RDONLY|unix.O_NOFOLLOW|unix.O_NONBLOCK|unix.O_CLOEXEC, 0)
	if err != nil {
		if errors.Is(err, unix.ENOENT) ||
			errors.Is(err, unix.ELOOP) ||
			errors.Is(err, unix.EISDIR) ||
			errors.Is(err, unix.ENXIO) {
			return nil
		}
		return err
	}

	var st unix.Stat_t
	if err := unix.Fstat(fileFD, &st); err != nil {
		_ = unix.Close(fileFD)
		return err
	}
	if (st.Mode & unix.S_IFMT) != unix.S_IFREG {
		_ = unix.Close(fileFD)
		return nil
	}
	if maxBytes > 0 && st.Size > maxBytes-*totalBytes {
		_ = unix.Close(fileFD)
		return submission.ErrSnapshotTooLarge
	}

	f := os.NewFile(uintptr(fileFD), relPath)
	if f == nil {
		_ = unix.Close(fileFD)
		return errors.New("os.NewFile returned nil for snapshot file fd")
	}

	var content []byte
	if maxBytes > 0 {
		remaining := maxBytes - *totalBytes
		content, err = io.ReadAll(io.LimitReader(f, remaining+1))
	} else {
		content, err = io.ReadAll(f)
	}
	closeErr := f.Close()
	if err != nil {
		return err
	}
	if closeErr != nil {
		return closeErr
	}

	*totalBytes += int64(len(content))
	if maxBytes > 0 && *totalBytes > maxBytes {
		return submission.ErrSnapshotTooLarge
	}

	fsMap[relPath] = string(content)
	return nil
}
