package panel

import (
	"context"
	"database/sql"
	"fmt"
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"
)

type Schedule struct {
	ID      string     `json:"id"`
	Name    string     `json:"name"`
	Action  string     `json:"action"`
	Payload string     `json:"payload"`
	Cron    string     `json:"cron"`
	Keep    int        `json:"keep"`
	Enabled bool       `json:"enabled"`
	LastRun *time.Time `json:"lastRun"`
}

var scheduleActions = map[string]bool{"restart": true, "backup": true, "command": true, "start": true, "stop": true}

// cronField reports whether value matches one cron field (*, a, a-b, lists, and /step).
func cronField(field string, value, min, max int) (bool, error) {
	for _, part := range strings.Split(field, ",") {
		rng, stepStr, hasStep := strings.Cut(part, "/")
		step := 1
		if hasStep {
			n, err := strconv.Atoi(stepStr)
			if err != nil || n < 1 {
				return false, fmt.Errorf("bad step %q", part)
			}
			step = n
		}
		lo, hi := min, max
		if rng != "*" {
			a, b, isRange := strings.Cut(rng, "-")
			n, err := strconv.Atoi(a)
			if err != nil {
				return false, fmt.Errorf("bad value %q", part)
			}
			lo, hi = n, n
			if isRange {
				if hi, err = strconv.Atoi(b); err != nil {
					return false, fmt.Errorf("bad range %q", part)
				}
			} else if hasStep {
				hi = max
			}
		}
		if lo < min || hi > max || lo > hi {
			return false, fmt.Errorf("value out of range in %q", part)
		}
		if value >= lo && value <= hi && (value-lo)%step == 0 {
			return true, nil
		}
	}
	return false, nil
}

// CronMatches reports whether a 5-field cron expression fires at t (minute precision).
func CronMatches(expr string, t time.Time) (bool, error) {
	f := strings.Fields(expr)
	if len(f) != 5 {
		return false, fmt.Errorf("a schedule needs 5 fields")
	}
	checks := []struct{ value, min, max int }{
		{t.Minute(), 0, 59}, {t.Hour(), 0, 23}, {t.Day(), 1, 31}, {int(t.Month()), 1, 12}, {int(t.Weekday()), 0, 7},
	}
	all := true
	for i, c := range checks {
		field := f[i]
		value := c.value
		matched, err := cronField(field, value, c.min, c.max)
		if err != nil {
			return false, err
		}
		if i == 4 && !matched && value == 0 {
			// Sunday may be written as 7.
			matched, _ = cronField(field, 7, c.min, c.max)
		}
		all = all && matched
	}
	return all, nil
}

func (a *App) handleSchedulesList(w http.ResponseWriter, r *http.Request, u *User) {
	s, _, found := a.access(w, r, u, "schedules")
	if !found {
		return
	}
	rows, err := a.db.QueryContext(r.Context(), `SELECT id, name, action, payload, cron, keep, enabled, last_run FROM schedules WHERE server_id = $1 ORDER BY name`, s.ID)
	if err != nil {
		failErr(w, err)
		return
	}
	defer rows.Close()
	out := []Schedule{}
	for rows.Next() {
		var sc Schedule
		var last sql.NullTime
		if err := rows.Scan(&sc.ID, &sc.Name, &sc.Action, &sc.Payload, &sc.Cron, &sc.Keep, &sc.Enabled, &last); err != nil {
			failErr(w, err)
			return
		}
		if last.Valid {
			sc.LastRun = &last.Time
		}
		out = append(out, sc)
	}
	reply(w, http.StatusOK, out)
}

func (a *App) handleSchedulesCreate(w http.ResponseWriter, r *http.Request, u *User) {
	s, _, found := a.access(w, r, u, "schedules")
	if !found {
		return
	}
	var in Schedule
	if !decode(w, r, &in) {
		return
	}
	in.Name, in.Payload = strings.TrimSpace(in.Name), strings.TrimSpace(in.Payload)
	if in.Name == "" || len(in.Name) > 60 || !scheduleActions[in.Action] {
		fail(w, http.StatusBadRequest, "Give the schedule a name and choose what it does")
		return
	}
	if _, err := CronMatches(in.Cron, time.Now()); err != nil {
		fail(w, http.StatusBadRequest, "That timing isn't valid: "+err.Error())
		return
	}
	if in.Action == "command" && (in.Payload == "" || len(in.Payload) > 1000 || strings.ContainsAny(in.Payload, "\n\r")) {
		fail(w, http.StatusBadRequest, "Enter the command to run")
		return
	}
	if in.Keep < 0 || in.Keep > 500 {
		in.Keep = 0
	}
	if err := a.db.QueryRowContext(r.Context(), `INSERT INTO schedules (server_id, name, action, payload, cron, keep, enabled)
		VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`, s.ID, in.Name, in.Action, in.Payload, strings.Join(strings.Fields(in.Cron), " "), in.Keep, in.Enabled).Scan(&in.ID); err != nil {
		failErr(w, err)
		return
	}
	reply(w, http.StatusOK, in)
}

func (a *App) handleSchedulesUpdate(w http.ResponseWriter, r *http.Request, u *User) {
	s, _, found := a.access(w, r, u, "schedules")
	if !found {
		return
	}
	var in struct {
		Enabled *bool `json:"enabled"`
	}
	if !decode(w, r, &in) {
		return
	}
	if in.Enabled != nil {
		if _, err := a.db.ExecContext(r.Context(), `UPDATE schedules SET enabled = $1 WHERE id::text = $2 AND server_id = $3`, *in.Enabled, r.PathValue("sid"), s.ID); err != nil {
			failErr(w, err)
			return
		}
	}
	okJSON(w)
}

func (a *App) handleSchedulesDelete(w http.ResponseWriter, r *http.Request, u *User) {
	s, _, found := a.access(w, r, u, "schedules")
	if !found {
		return
	}
	if _, err := a.db.ExecContext(r.Context(), `DELETE FROM schedules WHERE id::text = $1 AND server_id = $2`, r.PathValue("sid"), s.ID); err != nil {
		failErr(w, err)
		return
	}
	okJSON(w)
}

// runSchedules fires every enabled schedule whose time has come, at most once per minute.
func (a *App) runSchedules() {
	now := time.Now().Truncate(time.Minute)
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	rows, err := a.db.QueryContext(ctx, `SELECT id, server_id, name, action, payload, cron, keep FROM schedules
		WHERE enabled AND (last_run IS NULL OR last_run < $1)`, now)
	if err != nil {
		return
	}
	type due struct {
		Schedule
		serverID string
	}
	var list []due
	for rows.Next() {
		var d due
		if rows.Scan(&d.ID, &d.serverID, &d.Name, &d.Action, &d.Payload, &d.Cron, &d.Keep) == nil {
			if matched, merr := CronMatches(d.Cron, now); merr == nil && matched {
				list = append(list, d)
			}
		}
	}
	rows.Close()
	for _, d := range list {
		// Claim the run first so a slow task is never started twice.
		res, err := a.db.ExecContext(ctx, `UPDATE schedules SET last_run = $1 WHERE id = $2 AND (last_run IS NULL OR last_run < $1)`, now, d.ID)
		if err != nil {
			continue
		}
		if n, _ := res.RowsAffected(); n == 0 {
			continue
		}
		go a.runSchedule(d.serverID, d.Schedule)
	}
}

func (a *App) runSchedule(serverID string, sc Schedule) {
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Hour)
	defer cancel()
	s, err := a.loadServer(ctx, serverID)
	if err != nil {
		return
	}
	n, err := a.loadNode(ctx, s.NodeID)
	if err != nil {
		return
	}
	base := "/v1/servers/" + s.ID
	switch sc.Action {
	case "restart", "start", "stop":
		err = a.agentCall(ctx, n, "POST", base+"/power", map[string]string{"action": sc.Action}, nil)
	case "backup":
		err = a.agentCall(ctx, n, "POST", base+"/backups?keep="+strconv.Itoa(sc.Keep), nil, nil)
	case "command":
		err = a.agentCall(ctx, n, "POST", base+"/command", map[string]string{"command": sc.Payload}, nil)
	}
	detail := sc.Name
	if err != nil {
		detail += " failed: " + err.Error()
		log.Printf("panel: schedule %q on %s: %v", sc.Name, s.Name, err)
	}
	a.audit("system", "schedule.run", s.Name, detail, "")
}
