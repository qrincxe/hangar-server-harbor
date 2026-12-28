package panel

import "net/http"

// New users receive only explicitly selected servers and known permissions.
// Global roles already have access to every server; do not persist hidden grants.
func newUserAccess(role string, input []ServerAccess) ([]ServerAccess, error) {
	out := []ServerAccess{}
	if role != "user" {
		return out, nil
	}
	indices := map[string]int{}
	for _, sa := range input {
		if sa.ServerID == "" {
			return nil, errf(http.StatusBadRequest, "Choose a valid server")
		}
		for _, p := range sa.Permissions {
			known := false
			for _, permission := range allPermissions {
				known = known || p == permission
			}
			if !known {
				return nil, errf(http.StatusBadRequest, "Unknown server permission")
			}
		}
		if len(sa.Permissions) == 0 {
			continue
		}
		i, exists := indices[sa.ServerID]
		if !exists {
			i = len(out)
			indices[sa.ServerID] = i
			out = append(out, ServerAccess{ServerID: sa.ServerID, Permissions: []string{}})
		}
		for _, p := range sa.Permissions {
			duplicate := false
			for _, existing := range out[i].Permissions {
				duplicate = duplicate || existing == p
			}
			if !duplicate {
				out[i].Permissions = append(out[i].Permissions, p)
			}
		}
	}
	return out, nil
}
