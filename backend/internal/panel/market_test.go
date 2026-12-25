package panel

import (
	"context"
	"io"
	"net/http"
	"strings"
	"testing"
)

type marketTransport func(*http.Request) (*http.Response, error)

func (f marketTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestMarketSearchOffset(t *testing.T) {
	original := marketClient
	defer func() { marketClient = original }()
	for _, source := range []string{"modrinth", "hangar"} {
		t.Run(source, func(t *testing.T) {
			marketClient = &http.Client{Transport: marketTransport(func(r *http.Request) (*http.Response, error) {
				if r.URL.Query().Get("offset") != "24" || r.URL.Query().Get("limit") != "24" {
					t.Errorf("expected second page of 24 results, got %s", r.URL.RawQuery)
				}
				return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(`{"hits":[],"result":[]}`)), Header: make(http.Header)}, nil
			})}
			a := &App{}
			var err error
			if source == "modrinth" {
				_, err = a.modrinthSearch(context.Background(), &serverRow{Software: "paper", Version: "1.21.4"}, "plugin", "", 24)
			} else {
				_, err = a.hangarSearch(context.Background(), "", 24)
			}
			if err != nil {
				t.Fatal(err)
			}
		})
	}
}
