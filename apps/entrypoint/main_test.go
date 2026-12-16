package main

import (
	"reflect"
	"testing"
)

func TestParseVerifyShellArgs(t *testing.T) {
	tests := []struct {
		name string
		raw  string
		want []string
	}{
		{"default", "sh,-s", []string{"sh", "-s"}},
		{"single_arg", "-s", []string{"-s"}},
		{"trimmed_spaces", " sh , -s ", []string{"sh", "-s"}},
		{"empty_string", "", []string{}},
		{"whitespace_only", "   ", []string{}},
		{"trailing_comma", "sh,-s,", []string{"sh", "-s"}},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got := parseVerifyShellArgs(tc.raw)
			if !reflect.DeepEqual(got, tc.want) {
				t.Fatalf("parseVerifyShellArgs(%q) = %#v, want %#v", tc.raw, got, tc.want)
			}
		})
	}
}
