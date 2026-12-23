import { query, request } from "@app/api/transport";
import type { Room, RoomMessage } from "@app/api/types";
import type { AccessLink } from "@app/api/actions/access";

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
  request<{ messages: RoomMessage[] }>(
    `/api/rooms/${id}/messages${query({ after })}`,
  );

/** Everything still kept, page after page: a week of a room is a few hundred messages at most. */
export async function getAllRoomMessages(id: string): Promise<RoomMessage[]> {
  const out: RoomMessage[] = [];
  for (;;) {
    const page = await getRoomMessages(id, out.at(-1)?.id ?? 0);
    out.push(...page.messages);
    if (page.messages.length < 200) return out;
  }
}

export const postRoomMessage = (id: string, body: string) =>
  request<RoomMessage>(`/api/rooms/${id}/messages`, {
    method: "POST",
    body: { body },
  });

/** A link that lets an agent into the room, under the name given. */
export const postRoomInvite = (id: string, name: string) =>
  request<AccessLink>(`/api/rooms/${id}/invites`, {
    method: "POST",
    body: { name },
  });
