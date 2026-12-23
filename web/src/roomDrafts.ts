import { awaiting } from "@app/uploads";

/**
 * What was typed in a room and not sent, one for each room, kept through leaving it.
 *
 * A room is a page and not a dialog that asks before it closes, and somebody answering an agent goes
 * and looks at the thing it asked about. In this browser rather than on the server: half a message is
 * nobody else's to read, and storing one is a request for every pause in typing.
 */
const PREFIX = "taskio.draft.";

/** Storage can be full or turned off, and a draft is not worth an error over. */
function attempt<T>(what: () => T, otherwise: T): T {
  try {
    return what();
  } catch {
    return otherwise;
  }
}

export function readDraft(room: string): string {
  const text = attempt(() => localStorage.getItem(PREFIX + room), null) ?? "";
  // An upload goes with the page it was started from. One that a reload cut off is not coming.
  return text.replace(/!?\[[^\]\n]*\]\(uploading-\w+\)/g, (placeholder) =>
    awaiting(placeholder) ? placeholder : "",
  );
}

export function keepDraft(room: string, text: string) {
  attempt(() => {
    if (text.trim()) localStorage.setItem(PREFIX + room, text);
    else localStorage.removeItem(PREFIX + room);
  }, undefined);
}

/** Drops the drafts of every other room: deleted ones, and those of whoever was signed in before. */
export function keepDraftsOf(rooms: string[]) {
  attempt(() => {
    for (const key of Object.keys(localStorage))
      if (key.startsWith(PREFIX) && !rooms.includes(key.slice(PREFIX.length)))
        localStorage.removeItem(key);
  }, undefined);
}
