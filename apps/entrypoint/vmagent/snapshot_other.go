//go:build !linux

package vmagent

import (
	"entrypoint/submission"
	"os"
	"path/filepath"
)

func snapshotDirSafe(root string, maxBytes int64) (map[string]string, int64, error) {
	cleanRoot := filepath.Clean(root)
	info, err := os.Lstat(cleanRoot)
	if err != nil {
		if os.IsNotExist(err) {
			return map[string]string{}, 0, nil
		}
		return nil, 0, err
	}
	if info.Mode()&os.ModeSymlink != 0 || !info.IsDir() {
		return map[string]string{}, 0, nil
	}
	fsMap, err := submission.SnapshotDir(cleanRoot, maxBytes)
	if err != nil {
		return nil, 0, err
	}
	var total int64
	for _, v := range fsMap {
		total += int64(len(v))
	}
	return fsMap, total, nil
}
