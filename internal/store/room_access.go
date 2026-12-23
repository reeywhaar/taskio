package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"time"

	"taskio/internal/filter"
)

// RoomAccessMax is how many projects and groups one room may be given. Far more than anybody picks,
// and it bounds the filter every request made with one of its tokens is answered through.
const RoomAccessMax = 100

// RoomAccess is one part of the tasks a room lets its agents reach: a project, or a group in one.
type RoomAccess struct {
	Project *Project
	// Group is nil for the whole of the project. As it is now rather than as it was when it was
	// picked: given other tags, or moved to another project, the access goes with it.
	Group *Group
}

// RoomAccessPick asks for one: by the id of a project, or of a group, and not both.
type RoomAccessPick struct {
	ProjectID string
	GroupID   string
}

// roomAccess reads what rooms reach, by room id: one room's, or every room's of an account when
// roomID is empty. Projects in the account's own order, each whole or its groups in theirs.
//
// One query for the groups and their tags together, so a group is never read without the tags
// something took off it in between: with none, its filter would match the whole project.
func (s *Store) roomAccess(ctx context.Context, principalID, roomID string) (map[string][]RoomAccess, error) {
	where, args := `rooms.principal_id = ?`, []any{principalID}
	if roomID != "" {
		where, args = `rooms.id = ?`, []any{roomID}
	}
	rows, err := s.reader.QueryContext(ctx,
		`SELECT room_access.room_id,
		        p.id, p.principal_id, p.name, p.slug, p.is_default, p.created_at,
		        groups.id, groups.name, groups.color, groups.created_at, group_tags.slug
		   FROM room_access
		   JOIN rooms ON rooms.id = room_access.room_id
		   LEFT JOIN groups ON groups.id = room_access.group_id
		   LEFT JOIN group_tags ON group_tags.group_id = groups.id
		   JOIN projects p ON p.id = COALESCE(room_access.project_id, groups.project_id)
		                  AND p.principal_id = rooms.principal_id
		  WHERE `+where+` AND p.deleted_at IS NULL
		  ORDER BY room_access.room_id, p.position, p.created_at, p.id,
		           groups.position, groups.created_at, groups.id, group_tags.slug`, args...)
	if err != nil {
		return nil, fmt.Errorf("room access: %w", err)
	}
	defer rows.Close()
	out := map[string][]RoomAccess{}
	for rows.Next() {
		var (
			room                       string
			p                          Project
			created                    int64
			groupID, name, color, slug sql.NullString
			groupCreated               sql.NullInt64
		)
		if err := rows.Scan(&room, &p.ID, &p.PrincipalID, &p.Name, &p.Slug, &p.Default, &created,
			&groupID, &name, &color, &groupCreated, &slug); err != nil {
			return nil, fmt.Errorf("room access: %w", err)
		}
		p.CreatedAt = time.Unix(created, 0).UTC()
		if !groupID.Valid {
			out[room] = append(out[room], RoomAccess{Project: &p})
			continue
		}
		// No group has no tags. One that did would be every task in its project, so it is none.
		if !slug.Valid {
			continue
		}
		list := out[room]
		if n := len(list); n > 0 && list[n-1].Group != nil && list[n-1].Group.ID == groupID.String {
			list[n-1].Group.Tags = append(list[n-1].Group.Tags, slug.String)
			continue
		}
		out[room] = append(list, RoomAccess{Project: &p, Group: &Group{
			ID: groupID.String, PrincipalID: p.PrincipalID, ProjectID: p.ID, Name: name.String,
			Tags: []string{slug.String}, Color: color.String, CreatedAt: time.Unix(groupCreated.Int64, 0).UTC(),
		}})
	}
	return out, rows.Err()
}

// RoomReach is what a room's token may touch of the tasks. Never nil, which would be everything the
// account has: a room given nothing reaches nothing.
func (s *Store) RoomReach(ctx context.Context, roomID string) (Reach, error) {
	access, err := s.roomAccess(ctx, "", roomID)
	if err != nil {
		return nil, err
	}
	return reachOfAccess(access[roomID]), nil
}

// reachOfAccess is the filter each project is seen through: nil for the whole of one, and otherwise
// the tasks any of its groups shows, each being every one of the group's tags.
func reachOfAccess(access []RoomAccess) Reach {
	reach := Reach{}
	whole := map[string]bool{}
	groups := map[string][]*filter.Node{}
	for _, a := range access {
		if a.Group == nil {
			whole[a.Project.ID] = true
			reach[a.Project.ID] = nil
			continue
		}
		leaves := make([]*filter.Node, len(a.Group.Tags))
		for i, slug := range a.Group.Tags {
			leaves[i] = &filter.Node{Op: filter.Leaf, Slug: slug}
		}
		if shows := filter.AndAll(leaves...); shows != nil {
			groups[a.Project.ID] = append(groups[a.Project.ID], shows)
		}
	}
	for project, shown := range groups {
		switch {
		case whole[project]:
		case len(shown) == 1:
			reach[project] = shown[0]
		default:
			reach[project] = &filter.Node{Op: filter.Or, Args: shown}
		}
	}
	return reach
}

// cleanAccess checks what a room is asked to reach: each a live project of the account's or one of
// its groups, once. A group in a project that is there whole is dropped, since it adds nothing.
func (s *Store) cleanAccess(ctx context.Context, principalID string, picks []RoomAccessPick) ([]RoomAccessPick, error) {
	if len(picks) > RoomAccessMax {
		return nil, Invalid("That is more than %d projects and groups for one room.", RoomAccessMax)
	}
	whole := map[string]bool{}
	seen := map[RoomAccessPick]bool{}
	type group struct{ id, project string }
	var groups []group
	var out []RoomAccessPick
	for _, pick := range picks {
		if (pick.ProjectID == "") == (pick.GroupID == "") {
			return nil, Invalid("Each part of what a room reaches is a project or a group.")
		}
		if seen[pick] {
			continue
		}
		seen[pick] = true
		if pick.ProjectID != "" {
			p, err := s.ProjectByID(ctx, principalID, pick.ProjectID)
			if err != nil {
				return nil, err
			}
			if p.DeletedAt != nil {
				return nil, Gone("Project %s was deleted.", p.Slug)
			}
			whole[p.ID] = true
			out = append(out, pick)
			continue
		}
		g := group{id: pick.GroupID}
		err := s.reader.QueryRowContext(ctx,
			`SELECT project_id FROM groups WHERE principal_id = ? AND id = ?`, principalID, g.id).Scan(&g.project)
		if errors.Is(err, sql.ErrNoRows) {
			return nil, NotFound("There is no such group.")
		}
		if err != nil {
			return nil, fmt.Errorf("room access: %w", err)
		}
		groups = append(groups, g)
	}
	for _, g := range groups {
		if !whole[g.project] {
			out = append(out, RoomAccessPick{GroupID: g.id})
		}
	}
	return out, nil
}

func writeAccess(ctx context.Context, tx *sql.Tx, roomID string, picks []RoomAccessPick) error {
	if _, err := tx.ExecContext(ctx, `DELETE FROM room_access WHERE room_id = ?`, roomID); err != nil {
		return fmt.Errorf("room access: %w", err)
	}
	for _, pick := range picks {
		if _, err := tx.ExecContext(ctx,
			`INSERT INTO room_access (room_id, project_id, group_id) VALUES (?, NULLIF(?, ''), NULLIF(?, ''))`,
			roomID, pick.ProjectID, pick.GroupID); err != nil {
			return fmt.Errorf("room access: %w", err)
		}
	}
	return nil
}

// TasksShow reports whether a task this reaches shows a picture, in its description or in a comment,
// which is what lets a room's agent open it.
func (s *Store) TasksShow(ctx context.Context, principalID string, reach Reach, assetID string) (bool, error) {
	rows, err := s.reader.QueryContext(ctx,
		`SELECT tasks.seq, tasks.project_id FROM task_assets
		   JOIN tasks ON tasks.seq = task_assets.task_seq
		  WHERE task_assets.asset_id = ? AND tasks.principal_id = ?`, assetID, principalID)
	if err != nil {
		return false, fmt.Errorf("tasks show: %w", err)
	}
	var in []*Task
	for rows.Next() {
		t := &Task{}
		if err := rows.Scan(&t.Seq, &t.ProjectID); err != nil {
			rows.Close()
			return false, fmt.Errorf("tasks show: %w", err)
		}
		in = append(in, t)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return false, fmt.Errorf("tasks show: %w", err)
	}
	for _, t := range in {
		if t.Tags, err = loadTags(ctx, s.reader, t.Seq); err != nil {
			return false, err
		}
		if reach.Allows(t) {
			return true, nil
		}
	}
	return false, nil
}
