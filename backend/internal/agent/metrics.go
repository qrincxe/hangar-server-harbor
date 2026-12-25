package agent

import (
	"bufio"
	"net/http"
	"os"
	"runtime"
	"strconv"
	"strings"
	"syscall"
	"time"
)

type hostMetrics struct {
	OS         string  `json:"os"`
	Version    string  `json:"agentVersion"`
	CPUCores   int     `json:"cpuCores"`
	CPUPercent float64 `json:"cpuPercent"`
	MemTotal   uint64  `json:"memTotal"`
	MemUsed    uint64  `json:"memUsed"`
	DiskTotal  uint64  `json:"diskTotal"`
	DiskUsed   uint64  `json:"diskUsed"`
	NetRx      float64 `json:"netRx"`
	NetTx      float64 `json:"netTx"`

	cpuTotal, cpuIdle uint64
	rx, tx            uint64
	at                time.Time
}

// hostPath prefers the host's /proc and /etc when they are mounted into the panel container.
func hostPath(p string) string {
	if _, err := os.Stat("/host" + p); err == nil {
		return "/host" + p
	}
	return p
}

func (a *Agent) collectHost() {
	a.mu.Lock()
	prev := a.host
	a.mu.Unlock()
	m := hostMetrics{Version: Version, CPUCores: runtime.NumCPU(), at: time.Now(), OS: prev.OS}

	if m.OS == "" {
		m.OS = "Linux"
		if f, err := os.Open(hostPath("/etc/os-release")); err == nil {
			sc := bufio.NewScanner(f)
			for sc.Scan() {
				if v, found := strings.CutPrefix(sc.Text(), "PRETTY_NAME="); found {
					m.OS = strings.Trim(v, `"`)
				}
			}
			f.Close()
		}
	}

	if raw, err := os.ReadFile(hostPath("/proc/stat")); err == nil {
		line, _, _ := strings.Cut(string(raw), "\n")
		f := strings.Fields(line)
		for i := 1; i < len(f); i++ {
			v, _ := strconv.ParseUint(f[i], 10, 64)
			m.cpuTotal += v
			if i == 4 || i == 5 {
				m.cpuIdle += v
			}
		}
		if prev.cpuTotal > 0 && m.cpuTotal > prev.cpuTotal {
			dt := float64(m.cpuTotal - prev.cpuTotal)
			m.CPUPercent = 100 * (1 - float64(m.cpuIdle-prev.cpuIdle)/dt)
		}
	}

	if raw, err := os.ReadFile(hostPath("/proc/meminfo")); err == nil {
		var avail uint64
		for _, line := range strings.Split(string(raw), "\n") {
			f := strings.Fields(line)
			if len(f) < 2 {
				continue
			}
			v, _ := strconv.ParseUint(f[1], 10, 64)
			switch f[0] {
			case "MemTotal:":
				m.MemTotal = v * 1024
			case "MemAvailable:":
				avail = v * 1024
			}
		}
		if m.MemTotal > avail {
			m.MemUsed = m.MemTotal - avail
		}
	}

	var st syscall.Statfs_t
	if syscall.Statfs(a.Root, &st) == nil {
		m.DiskTotal = st.Blocks * uint64(st.Bsize)
		m.DiskUsed = m.DiskTotal - st.Bavail*uint64(st.Bsize)
	}

	netFile := "/proc/net/dev"
	if _, err := os.Stat("/host/proc/1/net/dev"); err == nil {
		netFile = "/host/proc/1/net/dev"
	}
	if raw, err := os.ReadFile(netFile); err == nil {
		for _, line := range strings.Split(string(raw), "\n") {
			name, rest, found := strings.Cut(line, ":")
			name = strings.TrimSpace(name)
			if !found || name == "lo" || strings.HasPrefix(name, "veth") || strings.HasPrefix(name, "docker") || strings.HasPrefix(name, "br-") {
				continue
			}
			f := strings.Fields(rest)
			if len(f) < 9 {
				continue
			}
			rx, _ := strconv.ParseUint(f[0], 10, 64)
			tx, _ := strconv.ParseUint(f[8], 10, 64)
			m.rx += rx
			m.tx += tx
		}
		if secs := m.at.Sub(prev.at).Seconds(); !prev.at.IsZero() && secs > 0 && m.rx >= prev.rx && m.tx >= prev.tx {
			m.NetRx = float64(m.rx-prev.rx) / secs
			m.NetTx = float64(m.tx-prev.tx) / secs
		}
	}

	a.mu.Lock()
	a.host = m
	a.mu.Unlock()
}

func (a *Agent) handleInfo(w http.ResponseWriter, _ *http.Request) {
	a.mu.Lock()
	m := a.host
	a.mu.Unlock()
	reply(w, http.StatusOK, m)
}
