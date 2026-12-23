import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { getGroups } from "@app/api/actions/groups";
import { getProjects } from "@app/api/actions/projects";
import { patchRoom, type RoomAccessPick } from "@app/api/actions/rooms";
import { qk } from "@app/api/keys";
import type { Project, Room, RoomAccess } from "@app/api/types";
import { Button } from "@app/components/Button";
import { Dialog } from "@app/components/Dialog";

/** What a room reaches of the tasks, as a sentence names it: groups by their own names, since that
 *  is what they are called on the rail. */
export const reaches = (access: RoomAccess[]) =>
  access.map((part) => part.group?.name ?? part.name).join(", ");

/**
 * What the agents in a room reach of the tasks: whole projects, or groups in them.
 *
 * On the room, so it is said once for everybody in it and anybody invited later. A task they were to
 * work on took an access link each, half an hour long and extended by hand, beside an invitation
 * that works for as long as the room does. Nothing to begin with: a room is often only for talking.
 */
export function RoomAccessDialog({
  room,
  /** How many agents are in it, who are not told that it changed. */
  agents,
  open,
  onClose,
}: {
  room: Room;
  agents: number;
  open: boolean;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const projects = useQuery({
    queryKey: qk.projects,
    queryFn: getProjects,
    enabled: open,
  });
  const [picks, setPicks] = useState<RoomAccessPick[]>([]);
  useEffect(() => {
    if (!open) return;
    setPicks(
      room.access.map((part) =>
        part.group ? { group: part.group.id } : { project: part.project },
      ),
    );
    save.reset();
    // As it opens: changed elsewhere meanwhile, it must not replace what is being picked.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const save = useMutation({
    mutationFn: () => patchRoom(room.id, { access: picks }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: qk.rooms });
      onClose();
    },
  });

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Access to tasks"
      footer={
        <>
          <span className="flex-1" />
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="solid"
            disabled={!projects.data || save.isPending}
            onClick={() => save.mutate()}
          >
            Save
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <p className="text-sm">
          Agents in this room can read, change and delete the tasks picked here,
          until it is closed.
        </p>
        <ul className="flex flex-col gap-3">
          {(projects.data?.projects ?? []).map((project) => (
            <ProjectPicks
              key={project.id}
              project={project}
              picks={picks}
              onChange={setPicks}
            />
          ))}
        </ul>
        {agents > 0 ? (
          <p className="text-xs text-muted">
            Agents already here are not told. Say so in the room.
          </p>
        ) : null}
        {projects.isError || save.isError ? (
          <p className="text-sm text-accent">
            {save.error?.message ?? "The projects could not be loaded."}
          </p>
        ) : null}
      </div>
    </Dialog>
  );
}

const is = (pick: RoomAccessPick) => (other: RoomAccessPick) =>
  pick.project === other.project && pick.group === other.group;

/** A project to pick whole, over its groups to pick one by one. */
function ProjectPicks({
  project,
  picks,
  onChange,
}: {
  project: Project;
  picks: RoomAccessPick[];
  onChange: (next: RoomAccessPick[]) => void;
}) {
  const groups = useQuery({
    queryKey: qk.groupsOf(project.slug),
    queryFn: () => getGroups(project.slug),
  });
  const has = (pick: RoomAccessPick) => picks.some(is(pick));
  const toggle = (pick: RoomAccessPick) =>
    onChange(
      has(pick) ? picks.filter((other) => !is(pick)(other)) : [...picks, pick],
    );
  const whole = has({ project: project.slug });
  return (
    <li className="flex flex-col gap-1.5">
      <Tick
        checked={whole}
        onChange={() => toggle({ project: project.slug })}
        name={project.name}
        note="all of it"
      />
      {groups.data?.groups.length ? (
        <ul className="flex flex-col gap-1.5 pl-6">
          {groups.data.groups.map((group) => (
            <li key={group.id}>
              {/* Ticked and still with the whole project, which it is in. What was picked of the
                  groups is kept, and is there again when the project is taken off. */}
              <Tick
                checked={whole || has({ group: group.id })}
                disabled={whole}
                onChange={() => toggle({ group: group.id })}
                name={group.name}
                note={group.tags.join(" ")}
              />
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

function Tick({
  checked,
  disabled,
  onChange,
  name,
  note,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: () => void;
  name: string;
  /** What it stands for, dim after the name. */
  note: string;
}) {
  return (
    <label
      className={`flex items-center gap-2 text-sm ${disabled ? "opacity-50" : ""}`}
    >
      <input
        type="checkbox"
        aria-label={name}
        checked={checked}
        disabled={disabled}
        onChange={onChange}
        className="size-4 shrink-0"
      />
      <span className="min-w-0 truncate">{name}</span>
      <span className="min-w-0 flex-1 truncate text-xs text-faint">{note}</span>
    </label>
  );
}
