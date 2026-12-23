import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { getGroups } from "@app/api/actions/groups";
import { patchRoom, type RoomAccessPick } from "@app/api/actions/rooms";
import { qk } from "@app/api/keys";
import type { Room, RoomAccess } from "@app/api/types";
import { Button } from "@app/components/Button";
import { Dialog } from "@app/components/Dialog";
import { Pill } from "@app/islands/app/TagCloud";
import { list, ProjectCards } from "@app/islands/app/TokenFields";

/** What a room reaches of the tasks, as a sentence names it: groups by their own names, since that
 *  is what they are called on the rail. */
export const reaches = (access: RoomAccess[]) =>
  access.map((part) => part.group?.name ?? part.name).join(", ");

/** One project a room reaches: the groups picked in it, by id, or none for the whole of it. */
type Card = { project: string; groups: string[] };

/** A card for each project, from a list with a line for each group. */
function cardsOf(access: RoomAccess[]): Card[] {
  const cards: Card[] = [];
  for (const { project, group } of access) {
    let card = cards.find((c) => c.project === project);
    if (!card) cards.push((card = { project, groups: [] }));
    if (group) card.groups.push(group.id);
  }
  return cards;
}

/**
 * What the agents in a room reach of the tasks: whole projects, or groups in them.
 *
 * On the room, so it is said once for everybody in it and anybody invited later. A task they were to
 * work on took an access link each, half an hour long and extended by hand, beside an invitation
 * that works for as long as the room does. Nothing to begin with: a room is often only for talking.
 *
 * The cards are the ones Agent access has, with groups on them for tags.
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
  const [cards, setCards] = useState<Card[]>([]);
  useEffect(() => {
    if (!open) return;
    setCards(cardsOf(room.access));
    save.reset();
    // As it opens: changed elsewhere meanwhile, it must not replace what is being picked.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const save = useMutation({
    mutationFn: () =>
      patchRoom(room.id, {
        access: cards.flatMap(({ project, groups }): RoomAccessPick[] =>
          groups.length ? groups.map((group) => ({ group })) : [{ project }],
        ),
      }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: qk.rooms });
      onClose();
    },
  });

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Room's access to tasks"
      footer={
        <>
          <span className="flex-1" />
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="solid"
            disabled={save.isPending}
            onClick={() => save.mutate()}
          >
            Save
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <p className="text-sm">
          What this room has access to. Every agent in it can read, change and
          delete these tasks, until the room is closed.
        </p>
        <ProjectCards
          value={cards}
          onChange={setCards}
          hint="No tasks until a project is added, and then only the ones listed. With no groups picked it is the whole project; with several, the tasks in any of them."
          none="No tasks."
          blank={(project): Card => ({ project, groups: [] })}
        >
          {(card, put) => <CardGroups card={card} onChange={put} />}
        </ProjectCards>
        {agents > 0 ? (
          <p className="text-xs text-muted">
            Agents already here get it too, but are not told. Say so in the
            room.
          </p>
        ) : null}
        {save.isError ? (
          <p className="text-sm text-accent">{save.error.message}</p>
        ) : null}
      </div>
    </Dialog>
  );
}

function CardGroups({
  card,
  onChange,
}: {
  card: Card;
  onChange: (next: Card) => void;
}) {
  const groups = useQuery({
    queryKey: qk.groupsOf(card.project),
    queryFn: () => getGroups(card.project),
  });
  const all = groups.data?.groups ?? [];
  const picked = all.filter((group) => card.groups.includes(group.id));
  return (
    <>
      {all.length ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {all.map((group) => (
            <Pill
              key={group.id}
              slug={group.id}
              name={group.name}
              state={card.groups.includes(group.id) ? "on" : "off"}
              onToggle={() =>
                onChange({
                  ...card,
                  groups: card.groups.includes(group.id)
                    ? card.groups.filter((id) => id !== group.id)
                    : [...card.groups, group.id],
                })
              }
            />
          ))}
        </div>
      ) : null}
      {/* Not before the groups are here, or a card with some picked says it is all of it. */}
      {groups.isPending ? null : (
        <p className="text-xs text-muted">
          {picked.length
            ? `Only the tasks in ${list(
                picked.map((group) => group.name),
                "or",
              )}.`
            : "The whole project."}
        </p>
      )}
    </>
  );
}
