package panel

import "net/http"

func (a *App) handleDashboard(w http.ResponseWriter, r *http.Request, u *User) {
	ctx := r.Context()
	servers, nodes, err := a.visibleServers(ctx, u)
	if err != nil {
		failErr(w, err)
		return
	}
	var total, running, players int
	var allocated uint64
	names := []string{}
	for _, s := range servers {
		total++
		names = append(names, s.Name)
		allocated += uint64(s.RamMB) * 1024 * 1024
		if st, found := a.liveNode(s.NodeID).servers[s.ID]; found {
			if st.Status == "running" || st.Status == "starting" {
				running++
			}
			players += st.PlayersOnline
		}
	}
	var online, offline int
	var memTotal, memUsed, diskTotal, diskUsed uint64
	var cpu, rx, tx float64
	for id := range nodes {
		l := a.liveNode(id)
		if !l.online {
			offline++
			continue
		}
		online++
		cpu += l.info.CPUPercent
		rx += l.info.NetRx
		tx += l.info.NetTx
		memTotal += l.info.MemTotal
		memUsed += l.info.MemUsed
		diskTotal += l.info.DiskTotal
		diskUsed += l.info.DiskUsed
	}
	if online > 0 {
		cpu /= float64(online)
	}
	a.mu.RLock()
	history := append([]MetricPoint{}, a.history...)
	a.mu.RUnlock()

	// Server users only see activity about their own servers.
	var filter []string
	if u.Role == "user" {
		filter = names
	}
	activity, err := a.auditList(ctx, 200, filter)
	if err != nil {
		failErr(w, err)
		return
	}
	if len(activity) > 8 {
		activity = activity[:8]
	}
	reply(w, http.StatusOK, map[string]any{
		"servers":    map[string]int{"total": total, "running": running, "stopped": total - running},
		"nodes":      map[string]int{"total": len(nodes), "online": online, "offline": offline},
		"ram":        map[string]uint64{"allocated": allocated, "total": memTotal, "used": memUsed},
		"cpuPercent": cpu,
		"disk":       map[string]uint64{"used": diskUsed, "total": diskTotal},
		"net":        map[string]float64{"rx": rx, "tx": tx},
		"players":    players,
		"history":    history,
		"activity":   activity,
	})
}
