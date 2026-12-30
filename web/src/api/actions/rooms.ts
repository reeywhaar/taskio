import { rememberSizes, type ImageSize } from "@app/api/images";
import { request } from "@app/api/transport";
import type { Room, RoomMessage } from "@app/api/types";

export const getRooms = () => request<{ rooms: Room[] }>("/api/rooms");

export const getRoom = (id: string) => request<Room>(`/api/rooms/${id}`);

export const postRoom = (body: { title: string; note?: string }) =>
  request<Room>("/api/rooms", { method: "POST", body });

/** One thing for a room to reach: a project by its slug, or a group by its id. */
export type RoomAccessPick = { project?: string; group?: string };

export const patchRoom = (
  id: string,
  body: {
    title?: string;
    note?: string;
    status?: Room["status"];
    /** All of what its agents are to reach of the tasks. */
    access?: RoomAccessPick[];
  },
) => request<Room>(`/api/rooms/${id}`, { method: "PATCH", body });

export const deleteRoom = (id: string) =>
  request<void>(`/api/rooms/${id}`, { method: "DELETE" });

/** What one read of a room gives, oldest first. */
export type Talk = {
  messages: RoomMessage[];
  /** Whether there is more before these, for a read going back. */
  more?: boolean;
};

/**
 * What was said in a room: after a message, up to 200 of it; or the hundred before one, which before
 * 0 is the last there is.
 */
export const getRoomMessages = (
  id: string,
  where: { after: number } | { before: number },
) =>
  request<Talk & { images?: Record<string, ImageSize> }>(
    `/api/rooms/${id}/messages?${
      "after" in where ? `after=${where.after}` : `before=${where.before || ""}`
    }`,
  ).then(({ images, ...talk }): Talk => {
    // Before anything renders from them, as a task's are.
    rememberSizes(images);
    return talk;
  });

/** Says something, once for each key however many times it is sent. */
export const postRoomMessage = (
  id: string,
  body: string,
  key: string,
  signal?: AbortSignal,
) =>
  request<RoomMessage>(`/api/rooms/${id}/messages`, {
    method: "POST",
    body: { body, key },
    signal,
  });

/** Says the room has been read as far as this message. */
export const postRoomRead = (id: string, to: number) =>
  request<void>(`/api/rooms/${id}/read`, { method: "POST", body: { to } });

/** Deletes what was said in the room as far as this message, for everybody in it. */
export const postRoomClear = (id: string, to: number) =>
  request<void>(`/api/rooms/${id}/clear`, { method: "POST", body: { to } });

/** Takes a question off the unanswered ones without answering it. */
export const postQuestionDismiss = (id: string, message: number) =>
  request<void>(`/api/rooms/${id}/messages/${message}/dismiss`, {
    method: "POST",
  });

/** A link that shows an agent a token for one room, which works while the room is active. */
export type RoomInvite = {
  url: string;
  /** The token's id. */
  token: string;
  /** When the link stops showing the token: five minutes. Unix seconds. */
  expires_at: number;
};

/**
 * A link that lets an agent into the room, under the name given. One of that name there already has it
 * again, in place of the token it has, which stops working.
 */
export const postRoomInvite = (id: string, name: string, again = false) =>
  request<RoomInvite>(`/api/rooms/${id}/invites`, {
    method: "POST",
    body: { name, again },
  });
