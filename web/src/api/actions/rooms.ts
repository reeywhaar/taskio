import { rememberSizes, type ImageSize } from "@app/api/images";
import { query, request } from "@app/api/transport";
import type { Room, RoomMessage } from "@app/api/types";

export const getRooms = () => request<{ rooms: Room[] }>("/api/rooms");

export const getRoom = (id: string) => request<Room>(`/api/rooms/${id}`);

export const postRoom = (title: string) =>
  request<Room>("/api/rooms", { method: "POST", body: { title } });

export const patchRoom = (
  id: string,
  body: { title?: string; status?: Room["status"] },
) => request<Room>(`/api/rooms/${id}`, { method: "PATCH", body });

export const deleteRoom = (id: string) =>
  request<void>(`/api/rooms/${id}`, { method: "DELETE" });

/** A page of what was said after the message numbered after, oldest first. */
export const getRoomMessages = (id: string, after = 0) =>
  request<{ messages: RoomMessage[]; images?: Record<string, ImageSize> }>(
    `/api/rooms/${id}/messages${query({ after })}`,
  ).then((page) => {
    // Before anything renders from them, as a task's are.
    rememberSizes(page.images);
    return page;
  });

/** Everything still kept, page after page: a week of a room is a few hundred messages at most. */
export async function getAllRoomMessages(id: string): Promise<RoomMessage[]> {
  const out: RoomMessage[] = [];
  for (;;) {
    const page = await getRoomMessages(id, out.at(-1)?.id ?? 0);
    out.push(...page.messages);
    if (page.messages.length < 200) return out;
  }
}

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

/** A link that shows an agent a token for one room, which works while the room is active. */
export type RoomInvite = {
  url: string;
  /** The token's id. */
  token: string;
  /** When the link stops showing the token: five minutes. Unix seconds. */
  expires_at: number;
};

/** A link that lets an agent into the room, under the name given. */
export const postRoomInvite = (id: string, name: string) =>
  request<RoomInvite>(`/api/rooms/${id}/invites`, {
    method: "POST",
    body: { name },
  });
