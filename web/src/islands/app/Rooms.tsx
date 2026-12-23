import { useEffect, useId, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { qk } from "@app/api/keys";
import {
  deleteRoom,
  getAllRoomMessages,
  getRooms,
  patchRoom,
  postRoom,
  postRoomInvite,
  postRoomMessage,
} from "@app/api/actions/rooms";
import type { AccessLink } from "@app/api/actions/access";
import type { Room, RoomMessage } from "@app/api/types";
import { ago } from "@app/ago";
import { copy } from "@app/clipboard";
import { Button } from "@app/components/Button";
import { useConfirm } from "@app/components/Confirm";
import { Dialog } from "@app/components/Dialog";
import { Field } from "@app/components/Field";
import { TextField } from "@app/components/TextField";
import { CheckIcon, CopyIcon } from "@app/components/icons/Icon";
import { Preview } from "@app/islands/app/Preview";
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
    <div className="flex min-h-0 flex-1 flex-col">
      {location.route.name === "room" ? (
        <RoomView
          id={location.route.id}
          onBack={() => go({ name: "rooms" })}
          onTask={(id) => go({ name: "task", id })}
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

      <CreateRoomDialog
        open={creating}
        onClose={() => setCreating(false)}
        onMade={(room) => {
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
        <li key={room.id}>
          <button
            type="button"
            onClick={() => onOpen(room.id)}
            className="raised flex w-full items-baseline gap-3 rounded-lg bg-bg px-3 py-2.5 text-left"
          >
            <span
              className={`min-w-0 flex-1 truncate ${room.status === "closed" ? "text-muted" : ""}`}
            >
              {room.title}
            </span>
            <span className="shrink-0 text-xs text-faint">
              {room.status === "closed" && room.closed_at
                ? `closed ${ago(room.closed_at)}`
                : room.last_at
                  ? ago(room.last_at)
                  : "nothing said yet"}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function CreateRoomDialog({
  open,
  onClose,
  onMade,
}: {
  open: boolean;
  onClose: () => void;
  onMade: (room: Room) => void;
}) {
  const client = useQueryClient();
  const [title, setTitle] = useState("");
  const form = useId();
  useEffect(() => {
    if (open) setTitle("");
  }, [open]);
  const make = useMutation({
    mutationFn: () => postRoom(title),
    onSuccess: (room) => {
      void client.invalidateQueries({ queryKey: qk.rooms });
      onMade(room);
    },
  });

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Create room"
      footer={
        <>
          <span className="flex-1" />
          <Button onClick={onClose}>Cancel</Button>
          <Button
            type="submit"
            form={form}
            variant="solid"
            disabled={!title.trim() || make.isPending}
          >
            Create
          </Button>
        </>
      }
    >
      <form
        id={form}
        onSubmit={(e) => {
          e.preventDefault();
          if (title.trim()) make.mutate();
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
        {make.isError ? (
          <p className="mt-2 text-sm text-accent">{make.error.message}</p>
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
  onBack,
  onTask,
}: {
  id: string;
  onBack: () => void;
  onTask: (id: string) => void;
}) {
  const client = useQueryClient();
  const confirm = useConfirm();
  const rooms = useQuery({ queryKey: qk.roomList, queryFn: getRooms });
  const room = rooms.data?.rooms.find((r) => r.id === id);
  const messages = useQuery({
    queryKey: qk.roomMessages(id),
    queryFn: () => getAllRoomMessages(id),
  });
  const [inviting, setInviting] = useState(false);

  const refresh = () => client.invalidateQueries({ queryKey: qk.rooms });
  const status = useMutation({
    mutationFn: (next: Room["status"]) => patchRoom(id, { status: next }),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: () => deleteRoom(id),
    onSuccess: () => {
      void refresh();
      onBack();
    },
  });

  // To the end of what was said, when something more is: the newest is at the foot, as in any
  // conversation. Only for somebody already there, or it takes the page from under whoever is
  // reading further up. Watched as it scrolls, since by the time a message is drawn the end has
  // moved; caught on the way down, because it is the list that scrolls on a wide window and the
  // page on a phone.
  const end = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  useEffect(() => {
    const look = () => {
      const top = end.current?.getBoundingClientRect().top;
      if (top !== undefined) atEnd.current = top < window.innerHeight + 40;
    };
    document.addEventListener("scroll", look, true);
    return () => document.removeEventListener("scroll", look, true);
  }, []);
  const count = messages.data?.length ?? 0;
  useEffect(() => {
    if (atEnd.current) end.current?.scrollIntoView?.({ block: "end" });
    // And once the room itself has arrived, which brings the box with it: until then the page is
    // too short to scroll the last message clear of where the box will stand.
  }, [count, room?.status]);

  if (rooms.isSuccess && !room) {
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
    <>
      <div className="mx-auto w-full max-w-3xl shrink-0 px-3 pt-4 md:px-6">
        <button
          type="button"
          onClick={onBack}
          className="text-xs text-muted hover:text-fg"
        >
          ← Rooms
        </button>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          {/* A line of its own on a phone, where three buttons leave it a word. */}
          <h2 className="min-w-0 flex-1 basis-full truncate text-lg font-semibold sm:basis-0">
            {room?.title ?? " "}
            {closed ? (
              <span className="ml-2 text-sm font-normal text-muted">
                closed
              </span>
            ) : null}
          </h2>
          {room ? (
            <>
              {closed ? null : (
                <Button size="bar" onClick={() => setInviting(true)}>
                  Invite agent
                </Button>
              )}
              <Button
                size="bar"
                disabled={status.isPending}
                onClick={() => status.mutate(closed ? "active" : "closed")}
              >
                {closed ? "Reopen" : "Close"}
              </Button>
              <Button
                size="bar"
                variant="danger"
                disabled={remove.isPending}
                onClick={async () => {
                  const yes = await confirm({
                    title: `Delete ${room.title}?`,
                    message:
                      "Everything said in it goes, and every agent invited loses its way in.",
                    confirm: "Delete",
                    danger: true,
                  });
                  if (yes) remove.mutate();
                }}
              >
                Delete…
              </Button>
            </>
          ) : null}
        </div>
      </div>

      <div className="md:min-h-0 md:flex-1 md:overflow-y-auto">
        <div className="mx-auto w-full max-w-3xl px-3 py-4 md:px-6">
          {messages.isError ? (
            <p className="text-sm text-accent">
              What was said could not be loaded.{" "}
              <button
                className="underline"
                onClick={() => void messages.refetch()}
              >
                Try again
              </button>
            </p>
          ) : messages.data?.length === 0 ? (
            <p className="text-sm text-muted">
              Nothing said yet.
              {closed ? "" : " Invite an agent, or say something."}
            </p>
          ) : (
            <ol className="flex flex-col gap-3">
              {messages.data?.map((m) => (
                <Message key={m.id} message={m} onTask={onTask} />
              ))}
            </ol>
          )}
          {/* Clear of the box, which stands over the foot of the page on a phone. */}
          <div ref={end} className="max-md:scroll-mb-44" />
        </div>
      </div>

      {room && !closed ? (
        <Composer
          id={id}
          // What somebody says themselves is always brought into view.
          onSent={() => {
            atEnd.current = true;
          }}
        />
      ) : room ? (
        <p className="mx-auto w-full max-w-3xl shrink-0 px-3 pb-4 text-sm text-muted md:px-6">
          This room is closed. Reopen it to say something.
        </p>
      ) : null}

      {room ? (
        <InviteDialog
          room={room}
          open={inviting}
          onClose={() => setInviting(false)}
        />
      ) : null}
    </>
  );
}

function Message({
  message,
  onTask,
}: {
  message: RoomMessage;
  onTask: (id: string) => void;
}) {
  return (
    <li className="raised rounded-lg bg-bg px-3 py-2.5">
      <p className="mb-1 flex items-baseline gap-2 text-xs">
        <span className="font-semibold text-fg">{message.author}</span>
        {message.agent ? <span className="text-faint">agent</span> : null}
        <time
          className="ml-auto text-faint"
          dateTime={new Date(message.created_at * 1000).toISOString()}
        >
          {said(message.created_at)}
        </time>
      </p>
      <Preview source={message.body} onMention={(id) => onTask(id)} />
    </li>
  );
}

function Composer({ id, onSent }: { id: string; onSent: () => void }) {
  const client = useQueryClient();
  const [body, setBody] = useState("");
  const send = useMutation({
    mutationFn: () => postRoomMessage(id, body),
    onSuccess: () => {
      setBody("");
      onSent();
      void client.invalidateQueries({ queryKey: qk.rooms });
    },
  });
  const ready = body.trim() !== "" && !send.isPending;

  return (
    <form
      // Stays at the foot on a phone, where the page scrolls as one and took it away with it.
      className="mx-auto flex w-full max-w-3xl shrink-0 flex-col gap-2 px-3 pb-4 max-md:sticky max-md:bottom-0 max-md:bg-page max-md:pt-2 md:px-6"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) send.mutate();
      }}
    >
      <textarea
        aria-label="Message"
        rows={3}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        onKeyDown={(e) => {
          // Cmd or Ctrl and Enter sends, as a comment does; Enter alone is a new line.
          if (e.key !== "Enter" || !(e.metaKey || e.ctrlKey)) return;
          if (e.nativeEvent.isComposing) return;
          e.preventDefault();
          if (ready) send.mutate();
        }}
        placeholder="Message, in markdown"
        className="sunken w-full resize-none rounded-lg bg-bg p-3 text-base text-fg focus:outline-none"
      />
      <div className="flex items-center gap-2">
        {send.isError ? (
          <p className="min-w-0 flex-1 text-sm text-accent">
            {send.error.message}
          </p>
        ) : (
          <span className="flex-1" />
        )}
        <Button type="submit" variant="solid" size="bar" disabled={!ready}>
          Send
        </Button>
      </div>
    </form>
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
 * this room and nothing else. Five minutes to open the link, half an hour of token, extended from
 * Access like any agent's.
 */
function InviteDialog({
  room,
  open,
  onClose,
}: {
  room: Room;
  open: boolean;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const [name, setName] = useState("");
  const [link, setLink] = useState<AccessLink | null>(null);
  const [copied, setCopied] = useState(false);
  const form = useId();
  useEffect(() => {
    if (!open) return;
    setName("");
    setLink(null);
    setCopied(false);
  }, [open]);
  const make = useMutation({
    mutationFn: () => postRoomInvite(room.id, name),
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
              Invite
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
            <b className="text-fg">{room.title}</b> until{" "}
            {clock(link.token_expires_at)}, and can be extended from Access.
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
              data-autofocus
              className="w-full"
              value={name}
              maxLength={64}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          {make.isError ? (
            <p className="mt-2 text-sm text-accent">{make.error.message}</p>
          ) : null}
        </form>
      )}
    </Dialog>
  );
}
