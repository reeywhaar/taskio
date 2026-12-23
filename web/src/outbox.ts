import { useEffect, useSyncExternalStore } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";

import { postRoomMessage } from "@app/api/actions/rooms";
import { qk } from "@app/api/keys";
import { ApiError } from "@app/api/transport";
import type { RoomMessage } from "@app/api/types";
import { readReply } from "@app/replyTo";
import { whole, withoutLost } from "@app/uploads";

/**
 * What was sent to a room and is not known to have arrived.
 *
 * Kept in this browser from the press of Send, and drawn in the conversation from then on: over a
 * connection that had gone, a message left the box and was nowhere, neither said nor said not to be.
 * Each has a key made here, and the server takes a message once for each, so trying again is safe
 * when it is the answer that got lost and not the message.
 */
export type Unsent = {
  key: string;
  room: string;
  body: string;
  /** When Send was pressed, which is the order they are drawn in. */
  at: number;
  /**
   * On its way; or arrived, and drawn until the room's messages have it; or given up on, to be sent
   * again; or refused, with the server's reason, which sending it again as it is does not change.
   */
  state: "sending" | "sent" | "failed" | "refused";
  why?: string;
};

const PREFIX = "taskio.unsent.";

/** How long one is tried before it is said not to be sent: longer than a deploy or a lift. */
const PATIENCE = 30_000;
/** How long one try waits to be answered. A connection that is gone can take minutes to say so. */
const ANSWER = 10_000;

/** Storage can be full or turned off. Then it is kept in this page and no further. */
function attempt(what: () => void) {
  try {
    what();
  } catch {
    // Nothing to do about it.
  }
}

const nameOf = (m: Unsent) => `${PREFIX}${m.room}.${m.key}`;

const store = (m: Unsent) =>
  attempt(() =>
    localStorage.setItem(nameOf(m), JSON.stringify({ body: m.body, at: m.at })),
  );

const unstore = (m: Unsent) =>
  attempt(() => localStorage.removeItem(nameOf(m)));

// Undefined until it is first asked for.
let list: Unsent[] | undefined;
const listeners = new Set<() => void>();

function read(): Unsent[] {
  if (list) return list;
  const found: Unsent[] = [];
  attempt(() => {
    for (const name of Object.keys(localStorage)) {
      if (!name.startsWith(PREFIX)) continue;
      const [room = "", key = ""] = name.slice(PREFIX.length).split(".");
      const { body, at } = JSON.parse(localStorage.getItem(name) ?? "") as {
        body: string;
        at: number;
      };
      // Whatever was sending it went with its page, and so did an upload in it.
      const text = withoutLost(body);
      if (text.trim())
        found.push({ key, room, body: text, at, state: "failed" });
    }
  });
  // In place, on the array just made: toSorted is newer than what this is built for.
  // eslint-disable-next-line unicorn/no-array-sort
  return (list = found.sort((a, b) => a.at - b.at));
}

function change(next: Unsent[]) {
  list = next;
  for (const listener of listeners) listener();
}

/** Only one still here: what the room was found to have meanwhile does not come back. */
function update(key: string, to: Partial<Unsent>) {
  change(read().map((m) => (m.key === key ? { ...m, ...to } : m)));
}

function forget(gone: (m: Unsent) => boolean) {
  const going = read().filter(gone);
  if (!going.length) return;
  going.forEach(unstore);
  change(read().filter((m) => !gone(m)));
}

/** One try, given up on when it is not answered in time. */
async function post({ room, body, key }: Unsent) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), ANSWER);
  try {
    await postRoomMessage(room, body, key, stop.signal);
  } finally {
    clearTimeout(timer);
  }
}

/** Sends one until it arrives, is refused, or has been tried for long enough. */
async function deliver(client: QueryClient, m: Unsent) {
  update(m.key, { state: "sending", why: undefined });
  const going = { ...m, body: await whole(m.body) };
  if (!readReply(going.body).text.trim())
    return update(m.key, {
      state: "refused",
      body: "",
      why: "The picture could not be uploaded, and there was nothing else to send.",
    });
  if (going.body !== m.body) {
    update(m.key, { body: going.body });
    store(going);
  }
  const until = Date.now() + PATIENCE;
  for (let pause = 1000; ; pause *= 2) {
    try {
      await post(going);
      break;
    } catch (err) {
      const refused = err instanceof ApiError && err.status < 500;
      // Signed out: asking for the room again goes to the page that signs in, and it waits here.
      if (refused && err.status === 401) {
        update(m.key, { state: "failed" });
        return client.invalidateQueries({ queryKey: qk.rooms });
      }
      if (refused && err.status !== 429)
        return update(m.key, { state: "refused", why: err.message });
      if (Date.now() + pause > until) return update(m.key, { state: "failed" });
      await new Promise((resolve) => setTimeout(resolve, pause));
    }
  }
  update(m.key, { state: "sent" });
  unstore(going);
  return client.invalidateQueries({ queryKey: qk.rooms });
}

/** 128 random bits in hex. Not randomUUID, which a page on plain HTTP does not have. */
const newKey = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");

/**
 * Drops what was meant for any other room: deleted ones, and those of whoever was signed in before.
 */
export function keepUnsentOf(rooms: string[]) {
  forget((m) => !rooms.includes(m.room));
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** A room's, with the messages it has: what is among them has arrived, whatever was heard of it. */
export function useOutbox(room: string, messages?: RoomMessage[]) {
  const client = useQueryClient();
  const has = (m: Unsent) => !!messages?.some((said) => said.key === m.key);
  const all = useSyncExternalStore(subscribe, read);
  const mine = all.filter((m) => m.room === room);
  useEffect(() => {
    if (mine.some(has)) forget((m) => m.room === room && has(m));
  });
  return {
    unsent: mine.filter((m) => !has(m)),
    say: (body: string) => {
      const m: Unsent = {
        key: newKey(),
        room,
        body,
        at: Date.now(),
        state: "sending",
      };
      change([...read(), m]);
      store(m);
      void deliver(client, m);
    },
    resend: (m: Unsent) => void deliver(client, m),
    discard: (m: Unsent) => forget((each) => each.key === m.key),
  };
}
