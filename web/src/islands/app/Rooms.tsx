import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { getAuthMe } from "@app/api/actions/auth";
import { qk } from "@app/api/keys";
import {
  deleteRoom,
  getRooms,
  patchRoom,
  postQuestionDismiss,
  postRoom,
  postRoomClear,
  postRoomInvite,
  postRoomRead,
  type RoomInvite,
} from "@app/api/actions/rooms";
import {
  deleteTokensById,
  getTokens,
  patchTokensById,
} from "@app/api/actions/tokens";
import type { Room, RoomMessage, Token } from "@app/api/types";
import { ago } from "@app/ago";
import { readAnswers, wantsWords } from "@app/answers";
import { copy } from "@app/clipboard";
import { excerpt } from "@app/markdown";
import { useOutbox, type Unsent } from "@app/outbox";
import { readReply, writeReply } from "@app/replyTo";
import { Button } from "@app/components/Button";
import { useConfirm } from "@app/components/Confirm";
import { Dialog } from "@app/components/Dialog";
import { Field } from "@app/components/Field";
import { Menu, MenuItem } from "@app/components/Menu";
import { TextArea, TextField } from "@app/components/TextField";
import {
  BackIcon,
  CheckIcon,
  CopyIcon,
  CrossIcon,
  MoreIcon,
  PencilIcon,
  PlusIcon,
  QuestionIcon,
  ReplyIcon,
  MutedIcon,
  SpeakerIcon,
} from "@app/components/icons/Icon";
import type { EditorHandle } from "@app/islands/app/Editor";
import { Preview } from "@app/islands/app/Preview";
import { reaches, RoomAccessDialog } from "@app/islands/app/RoomAccess";
import { Composer } from "@app/islands/app/RoomComposer";
import { useTalk } from "@app/islands/app/talk";
import { TaskDialog } from "@app/islands/app/TaskDialog";
import { firstPicture } from "@app/islands/app/TaskRow";
import type { Location } from "@app/islands/app/route";

/**
 * Rooms: somewhere the account and the agents it invites talk, beside the tasks rather than
 * under one of them. The list, or one room when the route names it.
 */
export function Rooms({
  location,
  onGo,
}: {
  location: Location;
  onGo: (next: Location) => void;
}) {
  const go = (route: Location["route"]) => onGo({ ...location, route });
  return (
    // Measured, for a room to know whether it has space for a column beside what is said: what is
    // left of the window depends on the rail, which has three widths. Not without the rail, where
    // the page scrolls as one and would take the column with it.
    <div className="flex min-h-0 flex-1 flex-col md:@container">
      {location.route.name === "room" ? (
        <RoomView
          key={location.route.id}
          id={location.route.id}
          project={location.filters.project}
          onBack={() => go({ name: "rooms" })}
        />
      ) : (
        <RoomList onOpen={(id) => go({ name: "room", id })} />
      )}
    </div>
  );
}

function RoomList({ onOpen }: { onOpen: (id: string) => void }) {
  const rooms = useQuery({ queryKey: qk.roomList, queryFn: getRooms });
  const [creating, setCreating] = useState(false);
  const list = rooms.data?.rooms ?? [];
  const active = list.filter((r) => r.status === "active");
  const closed = list.filter((r) => r.status === "closed");

  return (
    <div className="md:min-h-0 md:flex-1 md:overflow-y-auto">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-3 py-4 md:px-6">
        <div className="flex items-center gap-4">
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold tracking-wide uppercase">
              Rooms
            </h2>
            <p className="text-sm text-muted">
              Talk with the agents you invite, beside the tasks. Messages are
              kept a week.
            </p>
          </div>
          <Button variant="solid" size="bar" onClick={() => setCreating(true)}>
            Create room
          </Button>
        </div>

        {rooms.isError ? (
          <p className="text-sm text-accent">
            The rooms could not be loaded.{" "}
            <button className="underline" onClick={() => void rooms.refetch()}>
              Try again
            </button>
          </p>
        ) : rooms.isPending ? null : list.length === 0 ? (
          <p className="text-sm text-muted">No rooms yet.</p>
        ) : (
          <>
            <RoomRows rooms={active} onOpen={onOpen} />
            {closed.length > 0 ? (
              <section>
                <h3 className="mb-2 text-xs font-medium tracking-wide text-muted uppercase">
                  Closed
                </h3>
                <RoomRows rooms={closed} onOpen={onOpen} />
              </section>
            ) : null}
          </>
        )}
      </div>

      <RoomDialog
        open={creating}
        onClose={() => setCreating(false)}
        onDone={(room) => {
          setCreating(false);
          onOpen(room.id);
        }}
      />
    </div>
  );
}

function RoomRows({
  rooms,
  onOpen,
}: {
  rooms: Room[];
  onOpen: (id: string) => void;
}) {
  if (rooms.length === 0) return null;
  return (
    <ul className="flex flex-col gap-2">
      {rooms.map((room) => (
        <RoomRow key={room.id} room={room} onOpen={() => onOpen(room.id)} />
      ))}
    </ul>
  );
}

/**
 * A room in the list, and the one thing done to it from there: closing it, or once closed deleting
 * it. Opening it again is for inside, where what was said is there to decide by.
 */
function RoomRow({ room, onOpen }: { room: Room; onOpen: () => void }) {
  const { status, remove, askRemove } = useChanges(room.id, room.title);
  const closed = room.status === "closed";
  return (
    // The button lies over the card's end and is not in it: a button cannot hold another, and the
    // card would go in with it when pressed. As wide whichever it is, so the times line up.
    <li className="relative">
      <button
        type="button"
        onClick={onOpen}
        className="raised flex w-full items-center gap-x-3 rounded-lg bg-bg py-2.5 pr-21 pl-3 text-left max-sm:flex-wrap"
      >
        <span
          className={`min-w-0 flex-1 truncate max-sm:basis-full ${closed ? "text-muted" : ""}`}
        >
          {room.title}
        </span>
        {room.unread > 0 ? (
          <span className="shrink-0 text-xs font-medium text-brand tabular-nums">
            {room.unread} unread
          </span>
        ) : null}
        <span className="shrink-0 text-xs text-faint">
          {closed && room.closed_at
            ? `closed ${ago(room.closed_at)}`
            : room.last_at
              ? ago(room.last_at)
              : "nothing said yet"}
        </span>
      </button>
      <span className="absolute inset-y-0 right-2 flex items-center">
        {closed ? (
          <Button
            size="compact"
            variant="danger"
            className="w-16"
            aria-label={`Delete ${room.title}`}
            disabled={remove.isPending}
            onClick={() => void askRemove()}
          >
            Delete…
          </Button>
        ) : (
          <Button
            size="compact"
            className="w-16"
            aria-label={`Close ${room.title}`}
            disabled={status.isPending}
            onClick={() => status.mutate("closed")}
          >
            Close
          </Button>
        )}
      </span>
    </li>
  );
}

/** What is done to a room, the same from inside it and from the list. */
function useChanges(id: string, title = "", onDeleted?: () => void) {
  const client = useQueryClient();
  const confirm = useConfirm();
  const refresh = () => client.invalidateQueries({ queryKey: qk.rooms });
  const status = useMutation({
    mutationFn: (next: Room["status"]) => patchRoom(id, { status: next }),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: () => deleteRoom(id),
    onSuccess: () => {
      void refresh();
      onDeleted?.();
    },
  });
  const askRemove = async () => {
    const yes = await confirm({
      title: `Delete ${title}?`,
      message:
        "Everything said in it goes, and every agent invited loses its way in.",
      confirm: "Delete",
      danger: true,
    });
    if (yes) remove.mutate();
  };
  const clear = useMutation({
    mutationFn: (to: number) => postRoomClear(id, to),
    onSuccess: refresh,
  });
  /** As far as the last message there was when it was asked: what comes in meanwhile has not been
   *  seen. */
  const askClear = async (to: number) => {
    const yes = await confirm({
      title: `Clear ${title}?`,
      message:
        "Everything said in it goes, for its agents too. They stay in the room, and so do its note and access.",
      confirm: "Clear",
      danger: true,
    });
    if (yes) clear.mutate(to);
  };
  return { status, remove, askRemove, clear, askClear };
}

/** What says in the room that its note changed: quoted, or a name in it would make it a message for that
 *  one alone. */
const noteSaid = (note: string) =>
  note
    ? `The room's note changed:\n\n${note.replace(/^/gm, "> ")}`
    : "The room's note was removed.";

/**
 * A room's title, and what is asked of every agent in it: for a new one, or given one, in place of what
 * it has.
 */
function RoomDialog({
  room,
  told = false,
  open,
  onClose,
  onDone,
}: {
  room?: Room;
  /** Whether there is somebody in it to be told that the note changed. */
  told?: boolean;
  open: boolean;
  onClose: () => void;
  onDone: (room: Room, noted: boolean) => void;
}) {
  const client = useQueryClient();
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  // The note as this opened: by the time it is saved the room may have the new one.
  const [had, setHad] = useState("");
  const noted = note.trim() !== had;
  const form = useId();
  useEffect(() => {
    if (!open) return;
    setTitle(room?.title ?? "");
    setNote(room?.note ?? "");
    setHad(room?.note ?? "");
    // As it opens: a title changed elsewhere meanwhile must not replace what is being typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const save = useMutation({
    mutationFn: () => {
      const body = noted ? { title, note } : { title };
      return room ? patchRoom(room.id, body) : postRoom(body);
    },
    onSuccess: (saved) => {
      void client.invalidateQueries({ queryKey: qk.rooms });
      onDone(saved, noted);
    },
  });

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={room ? "Edit room" : "Create room"}
      footer={
        <>
          <span className="flex-1" />
          <Button onClick={onClose}>Cancel</Button>
          <Button
            type="submit"
            form={form}
            variant="solid"
            disabled={!title.trim() || save.isPending}
          >
            {room ? "Save" : "Create"}
          </Button>
        </>
      }
    >
      <form
        id={form}
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (title.trim()) save.mutate();
        }}
      >
        <Field label="Title">
          <TextField
            data-autofocus
            className="w-full"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </Field>
        <Field
          label="Note for the agents"
          hint={
            <p>
              What you ask of every agent here, such as &ldquo;Every pull
              request is a link&rdquo; or &ldquo;I push, you commit&rdquo;. The
              invitation shows it, so it is said once and not to each of them.
            </p>
          }
        >
          <TextArea
            className="w-full"
            rows={5}
            maxLength={4000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </Field>
        {told && noted ? (
          <p className="text-xs text-muted">
            The agents already here will be told in the room.
          </p>
        ) : null}
        {save.isError ? (
          <p className="text-sm text-accent">{save.error.message}</p>
        ) : null}
      </form>
    </Dialog>
  );
}

/** A time a message was said: the time of day today, the date with it before. */
function said(at: number): string {
  const d = new Date(at * 1000);
  const time = d.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  });
  return d.toDateString() === new Date().toDateString()
    ? time
    : `${d.toLocaleDateString(undefined, { month: "short", day: "numeric" })}, ${time}`;
}

function RoomView({
  id,
  project,
  onBack,
}: {
  id: string;
  /** The project the rail is showing, by slug; empty is the default. */
  project: string;
  onBack: () => void;
}) {
  const client = useQueryClient();
  const rooms = useQuery({ queryKey: qk.roomList, queryFn: getRooms });
  const room = rooms.data?.rooms.find((r) => r.id === id);
  const cleared = room?.cleared_to ?? 0;
  const heard = useTalk(id, cleared);
  const messages = heard.messages;
  /** The invitation's dialog: null when shut, and otherwise the name it opens with. */
  const [inviting, setInviting] = useState<string | null>(null);
  const agents = useAgents(id);
  const [editing, setEditing] = useState(false);
  const [giving, setGiving] = useState(false);
  /** The task open over the room, and the comment it was named by, if any. Not a place to go to: the
   *  room is where somebody is, and what is said in it goes on under the task. */
  const [peek, setPeek] = useState<{ id: string; comment?: number } | null>(
    null,
  );
  const openTask = (task: string, comment?: number) =>
    setPeek({ id: task, comment });

  const { status, remove, askRemove, clear, askClear } = useChanges(
    id,
    room?.title,
    onBack,
  );

  // Not while the list is on its way: a room just made is not in the one from before it.
  const missing = rooms.isSuccess && !rooms.isFetching && !room;

  // At the end of what was said, and kept there as something more is: the newest is at the foot, as
  // in any conversation. Only for somebody already there, or it takes the page from under whoever
  // is reading further up.
  //
  // Whatever moves the end, not only a message: the box under it grows with what is typed in it,
  // and covered the very message being answered. The list scrolls on a wide window and the page on
  // a phone, and whichever is not scrolling has nothing left to scroll, so both are asked.
  const scroller = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  /** The first message on screen and where it was when last looked at, and what loads those before. */
  const reading = useRef<{ row: Element; top: number }>(undefined);
  const goBack = useRef(() => {});

  // Read once its end is on screen in a tab somebody is looking at. One behind another is not, and
  // what arrives there stays unread, which is what the dot on the tab is for.
  const last = messages?.at(-1)?.id ?? 0;
  const unread = room?.unread ?? 0;
  const read = useRef(() => {});
  const readTo = useRef(0);
  useEffect(() => {
    read.current = () => {
      if (
        !unread ||
        last <= readTo.current ||
        !atEnd.current ||
        document.visibilityState !== "visible"
      )
        return;
      const before = readTo.current;
      readTo.current = last;
      postRoomRead(id, last).then(
        () => client.invalidateQueries({ queryKey: qk.roomList }),
        // Asked again at the next message, or the next look at it.
        () => (readTo.current = before),
      );
    };
    const look = () => read.current();
    look();
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, [client, id, last, unread]);

  useEffect(() => {
    const list = scroller.current;
    if (!list) return;
    const both = [list, document.documentElement];
    const size = () =>
      both.map((el) => `${el.scrollHeight}/${el.clientHeight}`).join();
    // As it was when the end was last kept.
    let settled = "";
    const note = () => {
      const row = topmost(list);
      reading.current = row && { row, top: row.getBoundingClientRect().top };
    };
    const look = (e: Event) => {
      // Only the two of them: the box scrolls as well.
      if (e.target !== list && e.target !== document) return;
      // Nor one that comes of something having changed size, which is a scroll nobody made: a
      // message arriving as the box empties looked like somebody having left the end just when
      // it had to be kept. What changed is seen to below, from where they were before it did.
      if (size() !== settled) return;
      atEnd.current = both.every(
        (el) => el.scrollHeight - el.scrollTop - el.clientHeight < 40,
      );
      note();
      read.current();
      // Two screens short of the top, so that it is there by the time somebody is.
      if (
        both.some(
          (el) =>
            el.scrollHeight > el.clientHeight &&
            el.scrollTop < 2 * el.clientHeight,
        )
      )
        goBack.current();
    };
    const keep = new ResizeObserver(() => {
      if (atEnd.current) for (const el of both) el.scrollTop = el.scrollHeight;
      settled = size();
      note();
    });
    for (const el of [list, list.firstElementChild!, document.body])
      keep.observe(el);
    document.addEventListener("scroll", look, true);
    return () => {
      keep.disconnect();
      document.removeEventListener("scroll", look, true);
    };
  }, [missing]);

  // Whoever was reading further up is at the end once that is gone, with nothing left to scroll to it by.
  useLayoutEffect(() => {
    if (cleared) atEnd.current = true;
  }, [cleared]);

  // What was said before goes in above what somebody is reading, which stays where it is. Chrome sees
  // to that by itself, except at the very top, and Safari never. By the message and not by how far it
  // is from the end: an answer further down that quotes one just loaded grows by a line.
  const first = messages?.[0]?.id;
  useLayoutEffect(() => {
    if (atEnd.current || !reading.current) return;
    const { row, top } = reading.current;
    // Whichever of them scrolls. The one that does leaves nothing for the other.
    for (const el of [scroller.current, document.documentElement])
      if (el) el.scrollTop += row.getBoundingClientRect().top - top;
  }, [first]);
  useEffect(() => {
    // Not again by itself once it has failed, or every turn of the wheel would ask.
    goBack.current = () => {
      if (!heard.earlierFailed) heard.loadEarlier();
    };
  });

  const find = (n: number) => messages?.find((each) => each.id === n);
  /** Whether a message may be among those not loaded yet. */
  const further = (n: number) => heard.more && !!first && n < first;
  // Goes to a message, loading what was said before until it is there.
  const [seeking, setSeeking] = useState<number>();
  const go = (n: number) => {
    if (!find(n)) return setSeeking(n);
    // Or the end, which is where it was gone to from, is kept as what was loaded for it settles.
    atEnd.current = false;
    show(n);
  };
  useEffect(() => {
    if (seeking === undefined) return;
    if (!find(seeking) && further(seeking) && !heard.earlierFailed)
      return heard.loadEarlier();
    setSeeking(undefined);
    if (find(seeking)) go(seeking);
  });

  const box = useRef<EditorHandle>(null);
  const mention = (name: string) => box.current?.put(`@${name}`);

  const me = useQuery({ queryKey: qk.me, queryFn: getAuthMe });
  const outbox = useOutbox(id, messages);
  // What was said, and what is on its way to being: an answer is lit as it is pressed.
  const talk: RoomMessage[] = [
    ...(messages ?? []),
    ...outbox.unsent
      .filter((m) => m.state === "sending" || m.state === "sent")
      .map((m) => ({
        id: Number.MAX_SAFE_INTEGER,
        author: "",
        agent: false,
        body: m.body,
        created_at: m.at / 1000,
      })),
  ];

  /** The last of a message's answers the account gave it, pressed or typed, and from wherever.
   *  Something more said to it afterwards does not take that back. */
  const picked = (to: number, answers: string[]) => {
    const given = talk
      .filter((m) => !m.agent && readReply(m.body).to === to)
      .map((m) => readReply(m.body).text.trim())
      .filter((text) => answers.some((answer) => same(answer, text)))
      .at(-1);
    return given && answers.find((answer) => same(answer, given));
  };
  // What agents asked and nobody answered. The room says which, since they may be further up than what
  // is loaded; one just answered goes at once.
  const questions = (room?.questions ?? []).filter(
    (n) => !talk.some((m) => !m.agent && readReply(m.body).to === n),
  );
  // Through them from the one longest unanswered, and round again.
  const asked = useRef(0);
  const nextQuestion = () => {
    const next = questions.find((n) => n > asked.current) ?? questions[0]!;
    asked.current = next;
    go(next);
  };
  const dismiss = useMutation({
    mutationFn: (n: number) => postQuestionDismiss(id, n),
    onMutate: async (n) => {
      await client.cancelQueries({ queryKey: qk.roomList });
      client.setQueryData<{ rooms: Room[] }>(qk.roomList, (list) => ({
        rooms: (list?.rooms ?? []).map((r) =>
          r.id === id
            ? { ...r, questions: r.questions?.filter((each) => each !== n) }
            : r,
        ),
      }));
    },
    // As the server has it, which puts back one that could not be.
    onSettled: () => client.invalidateQueries({ queryKey: qk.roomList }),
  });

  // What somebody says themselves is always brought into view.
  const say = (body: string) => {
    atEnd.current = true;
    outbox.say(body);
  };

  if (missing) {
    return (
      <div className="mx-auto w-full max-w-3xl px-3 py-4 md:px-6">
        <p className="text-sm text-muted">
          There is no such room.{" "}
          <button className="underline" onClick={onBack}>
            Rooms
          </button>
        </p>
      </div>
    );
  }
  const closed = room?.status === "closed";

  return (
    // Where what is said keeps 450px beside it, everything about the room is a column on the right,
    // and what is said has the whole height. The rail is on the left already. The middle one of
    // three, so it stands where every other page has its own once there is as much on its left.
    <div className="flex min-h-0 flex-1 flex-col @beside:grid @beside:grid-cols-[minmax(0,1fr)_minmax(0,48rem)_minmax(16rem,1fr)] @beside:grid-rows-[minmax(0,1fr)_auto]">
      {/* One line, and the agents under it. Edit, Close and Delete stand on it where it is wide
          enough. On a phone they were a second row for things wanted once in a room's life, so
          there they are in a menu.

          It stays on a phone, where the page scrolls as one: a room opens at its end, and what the
          agents are doing was a whole conversation above it. A band of its own below, as the
          list's toolbar has: what was said scrolls under it, and ran into the buttons.

          As a column: the title, the agents, and at the foot Close and Delete, level with the box
          and away from Invite. Only the agents scroll when there are many. */}
      <div
        // A wheel over the column turns what is said, there being nothing else for it to turn.
        onWheel={(e) => {
          const list = (e.target as Element).closest("ul");
          if (list && list.scrollHeight > list.clientHeight) return;
          scroller.current?.scrollBy(0, e.deltaY);
        }}
        className="mx-auto w-full max-w-3xl shrink-0 px-3 pt-3 pb-1.5 max-md:sticky max-md:top-0 max-md:z-20 max-md:bg-page md:px-6 md:pt-4 @beside:col-start-3 @beside:row-span-2 @beside:row-start-1 @beside:mx-0 @beside:grid @beside:max-w-70 @beside:grid-cols-[minmax(0,auto)_1fr] @beside:grid-rows-[auto_auto_minmax(0,1fr)_auto] @beside:pb-4 @beside:pl-0"
      >
        <div className="flex items-center gap-2 @beside:contents">
          <button
            type="button"
            aria-label="Rooms"
            title="Rooms"
            onClick={onBack}
            // Not in the column: Rooms is on the rail beside it.
            className="-ml-1 shrink-0 rounded-md p-1 text-lg text-muted hover:bg-shade hover:text-fg @beside:hidden"
          >
            <BackIcon />
          </button>
          <h2 className="min-w-0 truncate text-lg font-semibold @beside:line-clamp-3 @beside:break-words @beside:whitespace-normal">
            {room?.title ?? " "}
          </h2>
          {room ? (
            <button
              type="button"
              aria-label="Edit room"
              title="Edit room"
              onClick={() => setEditing(true)}
              // In the column it is level with the title's first line, which is 4px the taller.
              className="shrink-0 rounded-md p-1 text-faint hover:text-fg max-md:hidden @beside:mt-0.5 @beside:ml-1 @beside:self-start @beside:justify-self-start"
            >
              <PencilIcon />
            </button>
          ) : null}
          {closed ? (
            <span className="shrink-0 text-sm text-muted @beside:col-span-2 @beside:row-start-2">
              closed
            </span>
          ) : null}
          <span className="flex-1 @beside:hidden" />
          {room ? (
            <>
              <div className="md:hidden">
                <Menu
                  name="More"
                  label={<MoreIcon className="size-4" />}
                  head={
                    closed
                      ? undefined
                      : (close) => (
                          <Agents
                            room={id}
                            messages={talk}
                            onInvite={(name) => {
                              close();
                              setInviting(name);
                            }}
                            onSay={say}
                            onMention={(name) => {
                              close();
                              mention(name);
                            }}
                            cards
                            className="flex-col gap-2"
                          />
                        )
                  }
                >
                  {(close) => (
                    <>
                      {closed ? null : (
                        <MenuItem
                          aria-haspopup="dialog"
                          onClick={() => {
                            close();
                            setGiving(true);
                          }}
                        >
                          Access{" "}
                          <span className="text-faint tabular-nums">
                            {room.access.length}
                          </span>
                        </MenuItem>
                      )}
                      <MenuItem
                        onClick={() => {
                          close();
                          setEditing(true);
                        }}
                      >
                        Edit
                      </MenuItem>
                      <MenuItem
                        disabled={!last || clear.isPending}
                        onClick={() => {
                          close();
                          void askClear(last);
                        }}
                      >
                        Clear…
                      </MenuItem>
                      <MenuItem
                        disabled={status.isPending}
                        onClick={() => {
                          close();
                          status.mutate(closed ? "active" : "closed");
                        }}
                      >
                        {closed ? "Reopen" : "Close"}
                      </MenuItem>
                      <MenuItem
                        danger
                        disabled={remove.isPending}
                        onClick={() => {
                          close();
                          void askRemove();
                        }}
                      >
                        Delete…
                      </MenuItem>
                    </>
                  )}
                </Menu>
              </div>
              {/* In the column the three a closed room has go in one row, and four do not. */}
              <div
                className={`flex shrink-0 items-center gap-2 max-md:hidden @beside:col-span-2 @beside:row-start-4 @beside:pt-3 ${
                  closed
                    ? "@beside:*:flex-1"
                    : "@beside:grid @beside:grid-cols-2"
                }`}
              >
                {/* With how many of them it reaches: none is said by no number, and is what a room
                    begins with. */}
                {closed ? null : (
                  <Button
                    size="compact"
                    aria-haspopup="dialog"
                    title={
                      room.access.length
                        ? `This room has access to ${reaches(room.access)}`
                        : "This room has no access to tasks"
                    }
                    onClick={() => setGiving(true)}
                  >
                    Access{" "}
                    {room.access.length ? (
                      <span className="text-faint tabular-nums">
                        {room.access.length}
                      </span>
                    ) : null}
                  </Button>
                )}
                <Button
                  size="compact"
                  disabled={!last || clear.isPending}
                  onClick={() => void askClear(last)}
                >
                  Clear…
                </Button>
                <Button
                  size="compact"
                  disabled={status.isPending}
                  onClick={() => status.mutate(closed ? "active" : "closed")}
                >
                  {closed ? "Reopen" : "Close"}
                </Button>
                <Button
                  size="compact"
                  variant="danger"
                  disabled={remove.isPending}
                  onClick={() => void askRemove()}
                >
                  Delete…
                </Button>
              </div>
            </>
          ) : null}
        </div>
        {room && !closed ? (
          <Agents
            room={id}
            messages={talk}
            onInvite={setInviting}
            onSay={say}
            onMention={mention}
            className="mt-1 flex-wrap gap-1.5 py-1 max-md:hidden @beside:col-span-2 @beside:row-start-3 @beside:-mx-2 @beside:min-h-0 @beside:flex-col @beside:flex-nowrap @beside:gap-2 @beside:overflow-y-auto @beside:px-2"
          />
        ) : null}
      </div>

      <div
        ref={scroller}
        className="md:min-h-0 md:flex-1 md:overflow-y-auto @beside:col-span-2 @beside:col-start-1 @beside:row-start-1"
      >
        <div className="mx-auto w-full max-w-3xl px-3 pt-0.5 pb-1 md:px-6 md:py-0.5 @beside:mr-0 @beside:pt-4">
          {heard.failed ? (
            <p className="text-sm text-accent">
              What was said could not be loaded.{" "}
              <button className="underline" onClick={heard.retry}>
                Try again
              </button>
            </p>
          ) : messages?.length === 0 && !outbox.unsent.length ? (
            <p className="text-sm text-muted">
              Nothing said yet.
              {closed ? "" : " Invite an agent, or say something."}
            </p>
          ) : (
            <ol className="flex flex-col gap-3">
              {heard.more ? (
                <li className="text-center text-xs text-faint">
                  {heard.earlierFailed && !heard.earlierLoading
                    ? "What was said before could not be loaded. "
                    : null}
                  <button
                    type="button"
                    disabled={heard.earlierLoading}
                    onClick={heard.loadEarlier}
                    className="py-1 enabled:hover:text-fg"
                  >
                    {heard.earlierLoading
                      ? "Loading…"
                      : heard.earlierFailed
                        ? "Try again"
                        : "Earlier"}
                  </button>
                </li>
              ) : null}
              {messages?.map((m) => (
                <Message
                  key={m.id}
                  message={m}
                  find={find}
                  further={further}
                  go={go}
                  onTask={openTask}
                  picked={picked}
                  unseen={room && !closed ? unseenBy(m, agents) : []}
                  onSay={room && !closed ? say : undefined}
                  onName={room && !closed ? mention : undefined}
                  onReply={
                    room && !closed
                      ? () =>
                          box.current?.rewrite((text) => writeReply(m.id, text))
                      : undefined
                  }
                  onDismiss={
                    questions.includes(m.id)
                      ? () => dismiss.mutate(m.id)
                      : undefined
                  }
                />
              ))}
              {/* Once the messages are there, which is what says whether one arrived after all. */}
              {messages &&
                outbox.unsent.map((m) => (
                  <OnItsWay
                    key={m.key}
                    message={m}
                    author={me.data?.username ?? ""}
                    find={find}
                    further={further}
                    go={go}
                    onTask={openTask}
                    onResend={() => outbox.resend(m)}
                    onDiscard={() => outbox.discard(m)}
                    onEdit={
                      room && !closed
                        ? () => {
                            outbox.discard(m);
                            box.current?.rewrite((text) =>
                              [m.body, readReply(text).text]
                                .filter((part) => part.trim())
                                .join("\n\n"),
                            );
                          }
                        : undefined
                    }
                  />
                ))}
            </ol>
          )}
        </div>
      </div>

      {room && !closed ? (
        <Composer
          id={id}
          handle={box}
          onSend={say}
          above={
            questions.length ? (
              <p className="flex flex-wrap items-center gap-x-2 text-xs">
                <Button size="compact" onClick={nextQuestion}>
                  <QuestionIcon />
                  {questions.length === 1
                    ? "1 unanswered question"
                    : `${questions.length} unanswered questions`}
                </Button>
                {dismiss.isError ? (
                  <span className="text-accent">{dismiss.error.message}</span>
                ) : null}
              </p>
            ) : null
          }
        />
      ) : room ? (
        <p className="mx-auto w-full max-w-3xl shrink-0 px-3 pt-1.5 pb-4 text-sm text-muted md:px-6 @beside:col-start-2 @beside:row-start-2">
          This room is closed. Reopen it to say something.
        </p>
      ) : null}

      {room ? (
        <>
          <InviteDialog
            room={room}
            agents={agents}
            name={inviting}
            onClose={() => setInviting(null)}
            onAccess={() => setGiving(true)}
          />
          {/* After the invitation, which it opens over. */}
          <RoomAccessDialog
            room={room}
            agents={agents.length}
            open={giving && !closed}
            onClose={() => setGiving(false)}
          />
          <RoomDialog
            room={room}
            told={!closed && agents.length > 0}
            open={editing}
            onClose={() => setEditing(false)}
            onDone={(saved, noted) => {
              setEditing(false);
              if (noted && !closed && agents.length) say(noteSaid(saved.note));
            }}
          />
        </>
      ) : null}
      {peek ? (
        <TaskDialog
          key={`${peek.id}#${peek.comment ?? ""}`}
          id={peek.id}
          toComment={peek.comment}
          project={project}
          onClose={() => setPeek(null)}
        />
      ) : null}
    </div>
  );
}

/** How long ago, in as few characters as say it: a pill has a line for everything on it. */
function brief(at: number): string {
  const mins = Math.max(0, Math.floor((Date.now() / 1000 - at) / 60));
  if (mins < 1) return "now";
  if (mins < 60) return `${mins}m`;
  if (mins < 24 * 60) return `${Math.floor(mins / 60)}h`;
  return `${Math.floor(mins / (24 * 60))}d`;
}

/** What a poke says. An ordinary message, so an agent needs to know nothing new to answer it. */
const poke = (name: string) => `@${name}, are you here?`;

/**
 * When an agent was poked, if it has not answered since. A message from it or a status is an
 * answer; asking for messages is not, since a script goes on doing that beside an agent that is
 * stuck. Let go of after half an hour, as a status is.
 */
function unanswered(agent: Token, messages: RoomMessage[]) {
  const poked = messages
    .filter((m) => !m.agent && m.body === poke(agent.label))
    .at(-1);
  if (!poked || Date.now() / 1000 - poked.created_at > 30 * 60) return;
  const answered =
    (agent.status_at ?? 0) >= poked.created_at ||
    messages.some(
      (m) => m.agent && m.author === agent.label && m.id > poked.id,
    );
  return answered ? undefined : poked.created_at;
}

/** What is said of an agent that nobody would answer for: see doing. */
const NOT_HERE = ["away", "no answer", "not joined yet", "not back yet"];

/** What an agent is doing, and since when: in words, and as a time to set beside them. */
function doing(agent: Token, messages: RoomMessage[]): [string, number?] {
  // Over everything else: whatever it is doing, nothing of it is said here until it may speak.
  if (agent.muted_at) return ["muted", agent.muted_at];
  if (!agent.last_used_at) return ["not joined yet"];
  // Invited again, and last heard from as whoever held the token before.
  if (agent.rotated_at && agent.last_used_at <= agent.rotated_at)
    return ["not back yet", agent.rotated_at];
  const poked = unanswered(agent, messages);
  // Over a status from before it, which says nothing about whether it is here now.
  if (poked) return [brief(poked) === "now" ? "poked" : "no answer", poked];
  // What it says it is doing says more than that it is there, and since when says whether to
  // believe it.
  if (agent.status) return [agent.status, agent.status_at ?? undefined];
  // One that follows the room asks again every half minute, so heard from now is listening. One
  // that is not has left or is busy: said, since a time by itself says neither.
  const here = brief(agent.last_used_at) === "now";
  return [here ? "listening" : "away", agent.last_used_at];
}

/**
 * Whom the account said something to that was not there and has not been since, by when it last asked for
 * anything. One following the room asks twice a minute, so one last heard from within a minute of the
 * message may have been given it by a read it was waiting on. One with a status is at work, and reads
 * it after.
 */
function unseenBy(message: RoomMessage, agents: Token[]): Token[] {
  if (message.agent || !message.for) return [];
  return agents.filter(
    (agent) =>
      message.for!.includes(agent.label) &&
      !agent.status &&
      !agent.muted_at &&
      (agent.last_used_at ?? 0) < message.created_at - 60,
  );
}

/** An answer typed is the answer pressed, whichever case it was typed in. */
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** The agents let into a room and not let go, in the order they were let in, so one more goes at the
 *  end and moves nobody. */
function useAgents(room: string): Token[] {
  const tokens = useQuery({
    queryKey: qk.tokens,
    queryFn: getTokens,
    refetchInterval: 15_000,
  });
  return (
    (tokens.data?.tokens ?? [])
      .filter((token) => token.room === room && !token.revoked_at)
      // In place, on the array filter just made: toReversed is newer than what this is built for.
      // eslint-disable-next-line unicorn/no-array-reverse
      .reverse()
  );
}

/**
 * Who has been let in, each with a way to let them go: pills in a row, or cards in the column a
 * room has where there is space for one, which read whole what a pill cuts short. On a phone they
 * are cards too, at the head of the menu: a line of pills there showed one of them and a half.
 *
 * An agent that stopped listening says nothing about it: the room goes on looking the same and
 * nobody answers, so each says when it was last heard from. Asked again every few seconds, because
 * being seen is not a change anybody is told of.
 */
function Agents({
  room,
  messages,
  onInvite,
  onSay,
  onMention,
  cards = false,
  className,
}: {
  room: string;
  messages: RoomMessage[];
  /** Opens the invitation, for an agent already here when it is given its name. */
  onInvite: (name: string) => void;
  onSay: (body: string) => void;
  /** Puts an agent's name in the box, as one is spoken to. */
  onMention: (name: string) => void;
  /** Cards wherever it is, and not only in the column. */
  cards?: boolean;
  className: string;
}) {
  const agents = useAgents(room);
  return (
    <ul
      aria-label="Agents"
      data-cards={cards || undefined}
      className={`flex ${className}`}
    >
      {agents.map((agent) => (
        <Agent
          key={agent.id}
          agent={agent}
          messages={messages}
          onInvite={onInvite}
          onSay={onSay}
          onMention={onMention}
        />
      ))}
      {/* At the end of what it adds to, drawn as the New tag pill is. */}
      <li className="shrink-0">
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={() => onInvite("")}
          className="inline-flex h-7 items-center gap-1 rounded-full border-[1.5px] border-dashed border-line px-2.5 text-xs whitespace-nowrap text-muted hover:border-faint hover:text-fg card:h-8 card:w-full card:justify-center card:rounded-lg card:[corner-shape:squircle]!"
        >
          <PlusIcon strokeWidth={3} /> Invite agent
        </button>
      </li>
    </ul>
  );
}

/**
 * One of them. What is pressed on it is its own to wait for, and never another's.
 *
 * Mute is drawn as it is pressed. An agent's presses are sent one after another, so the last of them
 * is what stands, and each is waited for until the list says the same, or it went back for a moment.
 */
function Agent({
  agent: known,
  messages,
  onInvite,
  onSay,
  onMention,
}: {
  agent: Token;
  messages: RoomMessage[];
  onInvite: (name: string) => void;
  onSay: (body: string) => void;
  onMention: (name: string) => void;
}) {
  const client = useQueryClient();
  const refresh = () => client.invalidateQueries({ queryKey: qk.tokens });
  const drop = useMutation({
    mutationFn: () => deleteTokensById(known.id),
    onSuccess: refresh,
  });
  const mute = useMutation({
    mutationFn: (muted: boolean) => patchTokensById(known.id, { muted }),
    scope: { id: `mute ${known.id}` },
    onSettled: refresh,
  });
  const muted = mute.isPending ? mute.variables : !!known.muted_at;
  const agent: Token = {
    ...known,
    muted_at: muted ? (known.muted_at ?? Date.now() / 1000) : null,
  };
  // Said for a while in place of what it is doing, which is what the card is for.
  const { isError: refused, reset } = mute;
  useEffect(() => {
    if (!refused) return;
    const timer = window.setTimeout(reset, 8000);
    return () => window.clearTimeout(timer);
  }, [refused, reset]);
  const [words, since] = refused
    ? [`could not be ${mute.variables ? "muted" : "unmuted"}`]
    : doing(agent, messages);
  return (
    <li
      // Not a button, so it does not go in when pressed: only what is on it does anything.
      data-still
      title={
        agent.last_used_at
          ? `${agent.status ? `${agent.status}\n` : ""}Last heard from ${ago(agent.last_used_at)}`
          : undefined
      }
      // One width, whatever it says: as wide as its words, every change to one of them moved
      // all those after it. A card is as tall whatever it says, for the same reason: its name,
      // and two lines of what it is doing. Its corners are every card's, and not a pill's.
      className={`raised flex h-7 w-64 shrink-0 items-center gap-1.5 rounded-full bg-bg pr-2.5 text-xs whitespace-nowrap card:grid card:h-auto card:w-full card:grid-cols-[minmax(0,auto)_1fr_auto_auto_auto] card:gap-y-0.5 card:rounded-lg card:[corner-shape:squircle]! card:py-2 card:pr-2 card:pl-3 ${
        // The whole of one that is muted is dim, so which are is seen without reading an icon.
        muted ? "text-faint" : "text-muted"
      }`}
    >
      {/* First, as in the selection's pill. Not asked, as nothing about an agent's token is:
        it is let back in with a new invitation. */}
      <button
        type="button"
        aria-label={`Drop ${agent.label}`}
        title="Drop"
        disabled={drop.isPending}
        onClick={() => drop.mutate()}
        className="flex h-full shrink-0 items-center rounded-l-full pr-1 pl-2 hover:text-fg card:col-start-5 card:row-start-1 card:h-auto card:rounded-md card:p-1"
      >
        {/* Heavier, or its lines are thinner at this size than the 1.5px of the icons around it. */}
        <CrossIcon className="size-3.5" strokeWidth={2.5} />
      </button>
      <button
        type="button"
        aria-label={`Mention ${agent.label}`}
        title={`Mention @${agent.label}`}
        onClick={() => onMention(agent.label)}
        className={`max-w-24 shrink-0 truncate card:col-start-1 card:row-start-1 card:max-w-none card:text-left card:text-sm ${
          muted ? "hover:text-fg" : "text-fg hover:text-muted"
        }`}
      >
        {agent.label}
      </button>
      <span
        title={refused ? mute.error?.message : undefined}
        className={`min-w-0 flex-1 truncate card:col-span-5 card:col-start-1 card:row-start-2 card:line-clamp-2 card:h-8 card:leading-4 card:break-words card:whitespace-normal ${refused ? "text-accent" : ""}`}
      >
        {words}
      </span>
      {since ? (
        <span className="shrink-0 text-faint tabular-nums card:col-start-3 card:row-start-1">
          {brief(since)}
        </span>
      ) : null}
      {/* Only on one that is not here: the others say for themselves that they are. Dim, and in a
          card on the second of the lines for what it is doing, which not being here never fills:
          beside the name they cut it short. In a pill after the time, where before it, it read as
          "poke now". */}
      {NOT_HERE.includes(words) ? (
        <span className="flex shrink-0 gap-2 pl-1 text-faint card:col-span-5 card:col-start-1 card:row-start-2 card:self-end card:justify-self-start card:pl-0 card:leading-4 *:opacity-70 *:hover:text-fg *:hover:opacity-100">
          {words === "away" ? (
            <button
              type="button"
              aria-label={`Poke ${agent.label}`}
              title="Ask whether it is here"
              onClick={() => onSay(poke(agent.label))}
            >
              poke
            </button>
          ) : null}
          <button
            type="button"
            aria-label={`Reinvite ${agent.label}`}
            aria-haspopup="dialog"
            title="Make a new link for it"
            onClick={() => onInvite(agent.label)}
            // A pill has room for one of the two, and is poked first.
            className={words === "away" ? "hidden card:block" : undefined}
          >
            reinvite
          </button>
        </span>
      ) : null}
      {/* Beside Drop in a card, and away from it at the other end of a pill. */}
      <button
        type="button"
        aria-label={`${muted ? "Unmute" : "Mute"} ${agent.label}`}
        title={
          muted
            ? `Unmute ${agent.label}: it may speak, and is given what it missed`
            : `Mute ${agent.label}: it says nothing and is told nothing until you let it`
        }
        onClick={() => mute.mutate(!muted)}
        className="-mr-2.5 flex h-full shrink-0 items-center rounded-r-full pr-2.5 pl-1 hover:text-fg card:col-start-4 card:row-start-1 card:mr-0 card:h-auto card:rounded-md card:p-1"
      >
        {muted ? (
          <MutedIcon className="size-3.5" />
        ) : (
          <SpeakerIcon className="size-3.5" />
        )}
      </button>
    </li>
  );
}

/** The first message on screen. Halving, for a list of hundreds asked at every step of a scroll. */
function topmost(list: Element): Element | undefined {
  const rows = list.querySelectorAll("[data-message]");
  let from = 0;
  let to = rows.length - 1;
  while (from < to) {
    const middle = (from + to) >> 1;
    if (rows[middle]!.getBoundingClientRect().bottom > 0) to = middle;
    else from = middle + 1;
  }
  return rows[from];
}

/** Brings a message on screen and lights it for a moment, as a row of the list that moved is. */
function show(id: number) {
  const row = document.querySelector<HTMLElement>(`[data-message="${id}"]`);
  if (!row) return;
  row.scrollIntoView?.({ block: "center" });
  row.classList.remove("flash");
  // Read, so taking the class off and putting it back is two states and not one.
  void row.offsetWidth;
  row.classList.add("flash");
  row.addEventListener("animationend", () => row.classList.remove("flash"), {
    once: true,
  });
}

/**
 * The message being answered, over the answer: who said it and how it starts, two lines tall
 * whatever it is, with its first picture the same height beside them. Pressed, it goes there.
 *
 * One no longer there is said to be, rather than drawn as nothing: messages go after a week, and an
 * answer to something is not the same as something said. One that is only not loaded yet is gone to
 * all the same.
 */
function Answered({
  id,
  message,
  further,
  go,
}: {
  id: number;
  message?: RoomMessage;
  further: boolean;
  go: (id: number) => void;
}) {
  const box = "mb-1.5 flex w-full gap-2 border-l-[3px] border-line pl-2";
  if (!message && further)
    return (
      <button
        type="button"
        title={`Go to @${id}`}
        onClick={() => go(id)}
        className={`${box} text-left text-xs text-muted hover:text-fg`}
      >
        @{id}, further up
      </button>
    );
  if (!message)
    return <p className={`${box} text-xs text-faint`}>@{id} is gone</p>;
  const { text } = readAnswers(readReply(message.body).text);
  const picture = firstPicture(text);
  const words = excerpt(text)
    .map((piece) => (piece.br ? "\n" : piece.text))
    .join("");
  return (
    <button
      type="button"
      title={`Go to @${id}`}
      onClick={() => go(id)}
      className={`${box} items-center text-left text-xs text-muted hover:text-fg`}
    >
      {picture ? (
        <img
          src={picture}
          alt=""
          className="size-8 shrink-0 rounded-sm object-cover"
        />
      ) : null}
      <span className="line-clamp-2 min-w-0 break-words whitespace-pre-line">
        <b className="font-semibold">{message.author}</b> {words || "a picture"}
      </span>
    </button>
  );
}

function Message({
  message,
  find,
  further,
  go,
  onTask,
  picked,
  unseen,
  onSay,
  onName,
  onReply,
  onDismiss,
}: {
  message: RoomMessage;
  /** Another of the room's messages, by its number. */
  find: (id: number) => RoomMessage | undefined;
  /** Whether one that is not found may be further up than what is loaded. */
  further: (id: number) => boolean;
  go: (id: number) => void;
  onTask: (id: string, comment?: number) => void;
  /** Which of a message's answers the account gave it. */
  picked: (to: number, answers: string[]) => string | undefined;
  /** Which of those it is for are gone and have not seen it. */
  unseen: Token[];
  /** Says one of the answers it offers. Left out where nothing more can be said. */
  onSay?: (body: string) => void;
  /** Puts the name of the agent that said it in the box. Left out where nothing more can be said. */
  onName?: (name: string) => void;
  /** Answers it. Left out where nothing more can be said. */
  onReply?: () => void;
  /** Takes it off the unanswered questions. Left out when it is not one. */
  onDismiss?: () => void;
}) {
  const { to, text: body } = readReply(message.body);
  // An agent's only: the account has nobody to press what it offers.
  const { text, answers } = message.agent
    ? readAnswers(body)
    : { text: body, answers: [] };
  return (
    <li
      data-still
      data-message={message.id}
      className="raised rounded-lg bg-bg px-3 py-2.5"
    >
      <div className="mb-1 flex items-center gap-2 text-xs">
        {message.agent && onName ? (
          <button
            type="button"
            title={`Mention @${message.author}`}
            onClick={() => onName(message.author)}
            className="font-semibold text-fg hover:text-muted"
          >
            {message.author}
          </button>
        ) : (
          <span className="font-semibold text-fg">{message.author}</span>
        )}
        {message.agent ? <span className="text-faint">agent</span> : null}
        {/* What an agent calls it by, and what a reply names, written as both write it. */}
        <span className="ml-auto text-faint tabular-nums">@{message.id}</span>
        <time
          className="text-faint"
          dateTime={new Date(message.created_at * 1000).toISOString()}
        >
          {said(message.created_at)}
        </time>
        {onReply ? (
          <button
            type="button"
            aria-label={`Reply to ${message.author}`}
            title="Reply"
            onClick={onReply}
            className="-my-1 -mr-1 rounded-md p-1 text-sm text-faint hover:bg-shade hover:text-fg"
          >
            <ReplyIcon />
          </button>
        ) : null}
      </div>
      {to === undefined ? null : (
        <Answered id={to} message={find(to)} further={further(to)} go={go} />
      )}
      {/* Nothing, for an answer with no words to it: what a task says there is that it has no
          description. */}
      {text.trim() ? (
        <Preview
          source={text}
          onMention={onTask}
          messages={{ has: (id) => !!find(id) || further(id), show: go }}
        />
      ) : null}
      {answers.length > 0 ? (
        <Answers
          answers={answers}
          picked={picked(message.id, answers)}
          onPick={
            onSay &&
            ((answer) =>
              wantsWords(answer)
                ? onReply?.()
                : onSay(writeReply(message.id, answer)))
          }
          onDismiss={onDismiss}
        />
      ) : null}
      {unseen.map((agent) => (
        <p key={agent.id} className="mt-1.5 text-xs text-warn">
          {agent.last_used_at
            ? `${agent.label} has not seen this. Last here ${ago(agent.last_used_at)}.`
            : `${agent.label} has not joined yet.`}
        </p>
      ))}
    </li>
  );
}

/**
 * What was sent and is not known to have arrived, where it will be once it has: at the end. The words
 * for it come a moment late, since nearly every one is said before anybody could read them.
 *
 * One that did not get there is sent again as it is. One that was refused would be refused again, so
 * it goes back in the box to be changed.
 */
function OnItsWay({
  message,
  author,
  find,
  further,
  go,
  onTask,
  onResend,
  onEdit,
  onDiscard,
}: {
  message: Unsent;
  author: string;
  find: (id: number) => RoomMessage | undefined;
  further: (id: number) => boolean;
  go: (id: number) => void;
  onTask: (id: string, comment?: number) => void;
  onResend: () => void;
  /** Left out where there is no box to put it in. */
  onEdit?: () => void;
  onDiscard: () => void;
}) {
  const { to, text } = readReply(message.body);
  const lost = message.state === "failed" || message.state === "refused";
  return (
    <li data-still className="raised rounded-lg bg-bg px-3 py-2.5">
      <div className="mb-1 flex items-center gap-2 text-xs">
        <span className="font-semibold text-fg">{author}</span>
        <span
          role="status"
          className={`ml-auto ${lost ? "text-accent" : "late text-faint"}`}
        >
          {lost ? "not sent" : "sending…"}
        </span>
      </div>
      {to === undefined ? null : (
        <Answered id={to} message={find(to)} further={further(to)} go={go} />
      )}
      {text.trim() ? (
        <Preview
          source={text}
          onMention={onTask}
          messages={{ has: (id) => !!find(id) || further(id), show: go }}
        />
      ) : null}
      {message.why ? (
        <p className="mt-1 text-xs text-accent">{message.why}</p>
      ) : null}
      {lost ? (
        <div className="mt-2.5 mb-0.5 flex flex-wrap items-center gap-2">
          {message.state === "failed" ? (
            <Button size="compact" onClick={onResend}>
              Resend
            </Button>
          ) : onEdit && text.trim() ? (
            <Button size="compact" onClick={onEdit}>
              Edit
            </Button>
          ) : null}
          <Button size="compact" variant="link" onClick={onDiscard}>
            Discard
          </Button>
        </div>
      ) : null}
    </li>
  );
}

/**
 * What an agent offers as answers, each a button that says it: most of what one asks is answered in
 * a word. A press sends a reply like any other, so the agent reads nothing new.
 *
 * The one last given is lit, and the others still work, since a press sends at once and a finger
 * slips. Answered only in other words, none is.
 *
 * One ending in "…" is only the start of an answer, so it opens the box to say the rest, and is never
 * the one given.
 */
function Answers({
  answers,
  picked,
  onPick,
  onDismiss,
}: {
  answers: string[];
  picked?: string;
  onPick?: (answer: string) => void;
  onDismiss?: () => void;
}) {
  return (
    <div className="mt-2.5 mb-0.5 flex flex-wrap items-center gap-2">
      {answers.map((answer) => {
        const given = answer === picked && !wantsWords(answer);
        return (
          <Button
            key={answer}
            size="compact"
            variant={given ? "solid" : "quiet"}
            aria-pressed={wantsWords(answer) ? undefined : given}
            disabled={!onPick}
            onClick={() => {
              if (!given) onPick?.(answer);
            }}
            className="max-w-full text-left"
          >
            {answer}
          </Button>
        );
      })}
      {onDismiss ? (
        <Button
          size="compact"
          variant="link"
          title="Leave it unanswered"
          onClick={onDismiss}
        >
          Dismiss
        </Button>
      ) : null}
    </div>
  );
}

/** A time of day: when an invitation's link or token stops. */
const clock = (at: number) =>
  new Date(at * 1000).toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  });

/**
 * An agent let into the room: named, then handed a link like agent access's, whose token reaches
 * this room and nothing else. Five minutes to open the link, and a token that works while the room
 * is active: closing it ends what it was made for, and lets everybody go.
 *
 * Given the name of one already here, it is that one invited again, wherever the name came from: its
 * card, for one that is gone, or typed, for one that only looks as if it were here.
 */
function InviteDialog({
  room,
  agents,
  name: given,
  onClose,
  onAccess,
}: {
  room: Room;
  agents: Token[];
  /** The name it opens with, or null while it is shut. */
  name: string | null;
  onClose: () => void;
  /** Opens what the room reaches of the tasks. */
  onAccess: () => void;
}) {
  const client = useQueryClient();
  const [name, setName] = useState("");
  const [link, setLink] = useState<RoomInvite | null>(null);
  const [copied, setCopied] = useState(false);
  const form = useId();
  const open = given !== null;
  useEffect(() => {
    if (given === null) return;
    setName(given);
    setLink(null);
    setCopied(false);
    make.reset();
    // As it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [given]);
  const here = agents.find((agent) => same(agent.label, name.trim()));
  const make = useMutation({
    mutationFn: () => postRoomInvite(room.id, name.trim(), !!here),
    onSuccess: (made) => {
      setLink(made);
      void client.invalidateQueries({ queryKey: qk.tokens });
    },
  });
  const press = async () => {
    if (!link || !(await copy(link.url))) return;
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1200);
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Invite agent"
      footer={
        link ? (
          <>
            <span className="flex-1" />
            <Button
              variant="solid"
              onClick={async () => {
                await press();
                onClose();
              }}
            >
              Copy &amp; close
            </Button>
          </>
        ) : (
          <>
            <span className="flex-1" />
            <Button onClick={onClose}>Cancel</Button>
            <Button
              type="submit"
              form={form}
              variant="solid"
              disabled={!name.trim() || make.isPending}
            >
              {here ? "Reinvite" : "Invite"}
            </Button>
          </>
        )
      }
    >
      {link ? (
        <div className="flex flex-col gap-3">
          <div className="flex items-start gap-2 rounded-md bg-fill py-2.5 pr-2 pl-3">
            <a
              aria-label="Link"
              href={link.url}
              target="_blank"
              rel="noreferrer"
              className="min-w-0 flex-1 py-0.5 font-mono text-xs break-all text-fg underline-offset-2 hover:underline"
            >
              {link.url}
            </a>
            <button
              type="button"
              aria-label={copied ? "Copied" : "Copy link"}
              title={copied ? "Copied" : "Copy link"}
              onClick={() => void press()}
              className="shrink-0 rounded-md p-1 text-muted hover:bg-line hover:text-fg"
            >
              {copied ? <CheckIcon /> : <CopyIcon />}
            </button>
          </div>
          <p className="text-xs text-muted">
            Paste it into the agent. The link shows the token until{" "}
            {clock(link.expires_at)}, for five minutes; the token works in{" "}
            <b className="text-fg">{room.title}</b> until you close the room.
          </p>
        </div>
      ) : (
        <form
          id={form}
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) make.mutate();
          }}
        >
          <Field label="Name in the room">
            <TextField
              // Not when it is filled in already: on a phone the keyboard covers what is said below.
              data-autofocus={given ? undefined : true}
              className="w-full"
              value={name}
              maxLength={64}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          {here ? (
            <p className="mt-3 text-sm">
              <b>{here.label}</b> is in this room already. A new link lets it
              back in as it was, and its old token stops working.
            </p>
          ) : null}
          {/* Before it is let in, which is when it matters what it will find. The room's and not this
              agent's, and said so: everybody in it has the same. */}
          <p className="mt-3 text-sm text-muted">
            {room.access.length
              ? `This room has access to ${reaches(room.access)}.`
              : "This room has no access to tasks."}{" "}
            <Button variant="link" className="underline" onClick={onAccess}>
              Change
            </Button>
          </p>
          {make.isError ? (
            <p className="mt-2 text-sm text-accent">{make.error.message}</p>
          ) : null}
        </form>
      )}
    </Dialog>
  );
}
