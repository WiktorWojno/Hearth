package main

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestDevicePairing(t *testing.T) {
	h := host{dir: t.TempDir(), local: "127.0.0.1:8767", endpoint: "https://192.168.1.2:8768", fingerprint: strings.Repeat("a", 64)}
	call := func(local bool, action, auth string, body request, want int) result {
		t.Helper()
		data, _ := json.Marshal(body)
		r := httptest.NewRequest("POST", "http://"+h.local+"/sync/"+action, bytes.NewReader(data))
		r.RemoteAddr = "192.168.1.5:3030"
		r.Header.Set("Content-Type", "application/json")
		r.Header.Set("Authorization", "Bearer "+auth)
		if local {
			r.Header.Set("Origin", "http://"+h.local)
		}
		w := httptest.NewRecorder()
		h.api(w, r, local)
		if w.Code != want {
			t.Fatalf("%s: status %d, expected %d: %s", action, w.Code, want, w.Body.String())
		}
		out := result{}
		if want == 200 {
			if e := json.Unmarshal(w.Body.Bytes(), &out); e != nil {
				t.Fatal(e)
			}
		}
		return out
	}
	created := call(true, "create", "", request{}, 200)
	desktop := created["token"].(string)
	data, e := base64.RawURLEncoding.DecodeString(strings.TrimPrefix(created["link"].(string), "hearth1."))
	if e != nil {
		t.Fatal(e)
	}
	var q request
	if e = json.Unmarshal(data, &q); e != nil {
		t.Fatal(e)
	}
	phone := call(false, "join", "", q, 200)["token"].(string)
	call(false, "join", "", q, 403)
	q.Invite = ""
	call(false, "read", "", q, 403)
	call(false, "status", desktop, q, 403)
	q.Payload = `{"name":"first"}`
	first := call(false, "write", phone, q, 200)
	if first["rev"] != float64(1) {
		t.Fatal("unexpected initial revision")
	}
	repeat := call(false, "write", phone, q, 200)
	if repeat["rev"] != first["rev"] {
		t.Fatal("duplicate upload advanced revision")
	}
	q.Payload = `{"name":"second"}`
	call(true, "write", desktop, q, 409)
	if got := call(true, "read", desktop, q, 200)["payload"]; got != `{"name":"first"}` {
		t.Fatalf("conflicting write changed account: %v", got)
	}
	q.Base = 1
	call(true, "write", desktop, q, 200)
	if got := call(false, "read", phone, q, 200)["payload"]; got != q.Payload {
		t.Fatal("reverse update not visible")
	}
	call(true, "leave", desktop, q, 200)
	call(false, "read", phone, q, 403)
}
