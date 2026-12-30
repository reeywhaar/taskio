import type { ImageSize } from "@app/api/images";

/** What the API returns. Field names are the server's, unchanged. */

/** deleted is a kind of done: it leaves the todo list and turns up among the finished.
 *  snoozed is a todo that is away until snoozed_until, and a todo again after. */
export type Status = "todo" | "snoozed" | "done" | "deleted";

export type Task = {
  id: string;
  /** The slug of the project it is in. */
  project: string;
  title: string;
  description: string;
  tags: string[];
  status: Status;
  priority: number;
  pinned: boolean;
  /** #rrggbb, or empty for none. */
  color: string;
  created_at: number;
  updated_at: number;
  /** When somebody last said it still stands, which is what its age counts from. Only a poke
   *  moves it. */
  poked_at: number;
  done_at: number | null;
  /** Set on a task somebody threw away, which also carries done_at. */
  deleted_at: number | null;
  /** When a snoozed task comes back; null for one on the list. */
  snoozed_until: number | null;
};

/** A mention: enough to draw a link with a title on it. */
export type TaskStub = {
  id: string;
  title: string;
  /** Where it is, which can be another project: a mention is by id. */
  project: string;
  status: Status;
};

export type TaskDetail = Task & {
  mentions: TaskStub[];
  mentioned_by: TaskStub[];
  /** Oldest first. */
  comments: Comment[];
  /** The size each picture in the description and comments is meant to be drawn at, by asset
   *  id. */
  images?: Record<string, ImageSize>;
};

/** One entry in a task's timeline. */
export type Comment = {
  id: string;
  /** Its number within the task, from 1. */
  n: number;
  /** The name to mention it by: 8qw4tz9k#3. */
  ref: string;
  body: string;
  /** The account that wrote it. */
  author: string;
  /** The label of the token that wrote it, or empty when it came from a session. */
  token: string;
  created_at: number;
  /** When its words were last replaced, or null for never. */
  edited_at: number | null;
};

export type TaskPage = {
  tasks: Task[];
  total: number;
  next_cursor?: string;
};

export type Tag = { id: string; slug: string };

/** A hard separation of an account's tasks, each with its own tags and groups. */
export type Project = {
  id: string;
  name: string;
  /** What the URL says. Changes only when somebody changes it, never with the name. */
  slug: string;
  /** Where a URL with no project goes. It can be renamed, and cannot be deleted. */
  default: boolean;
  created_at: number;
};

/** A named set of tags. Its tags need not be tags anything carries. */
export type Group = {
  id: string;
  name: string;
  tags: string[];
  /** #rrggbb, or empty for the brand color. */
  color: string;
  created_at: number;
};

/** A group's tasks still to do, by how long since each was poked: under a week, under a
 *  month, and longer. */
export type GroupTodo = { fresh: number; week: number; month: number };

export type Me = {
  id: string;
  username: string;
  role: "admin" | "user";
  created_at: number;
};

export type Session = {
  id: string;
  current: boolean;
  created_at: number;
  last_seen_at: number;
  expires_at: number;
  device: string;
  user_agent: string;
  /** Where it was last used from. Empty for one not used since this was recorded. */
  last_ip: string;
};

/** One project a token reaches, and what confines it there. */
export type TokenRow = {
  project: string;
  name: string;
  /** A flat or() or and() of the project's tags, or empty for all of it. */
  scope: string;
  /** A project since deleted, which the token still names and is refused on. */
  deleted?: boolean;
};

export type Token = {
  id: string;
  label: string;
  hint: string;
  /** Its one row's scope, for a token reaching one project; empty for one reaching several. */
  scope: string;
  projects: TokenRow[];
  created_at: number;
  expires_at: number | null;
  last_used_at: number | null;
  revoked_at: number | null;
  /** When it was last given a new secret. Null for one never rotated. */
  rotated_at: number | null;
  /** Where it was last used from. Empty until it has been used once. */
  last_ip: string;
  last_agent: string;
  /** Seconds of disuse before it stops working. 0 is never. */
  idle_seconds: number;
  /** An agent access token: half an hour, extendable, and gone an hour after it stops. */
  temporary?: boolean;
  /** The room a room invitation's token reaches. What it reaches of the tasks is the room's to say. */
  room?: string;
  /** What an agent in a room says it is doing, and when it said so. */
  status?: string;
  status_at?: number | null;
  /** Since when an agent in a room is muted: it says nothing and is told nothing. */
  muted_at?: number | null;
};

export type Asset = {
  id: string;
  url: string;
  content_type: string;
  size: number;
  /** Whether a description should embed it or link to it. The server decides, because it is
   *  the one that settled on the type. */
  image: boolean;
  /** The size it is meant to be drawn at: its pixels over the density its file says. Absent for
   *  what is not an image the server could read. */
  width?: number;
  height?: number;
};

/** Somewhere the account and the agents it invites talk, beside the tasks. Times are unix seconds. */
export type Room = {
  id: string;
  title: string;
  /** What the account asks of every agent in it. Empty when there is none. */
  note: string;
  /** Closed is read-only, and deleted a week after closing. */
  status: "active" | "closed";
  created_at: number;
  closed_at: number | null;
  /** When the last message still kept was said. */
  last_at: number | null;
  /** How many things agents have said since it was last read. None once it is closed. */
  unread: number;
  /** What agents asked and nobody answered yet, by message number and oldest first. Left out when
   *  there is none, and only in the list of rooms. */
  questions?: number[];
  /** What its agents reach of the tasks. Empty is none of them. */
  access: RoomAccess[];
  /** The last message that went when it was last cleared. Left out when it never was. */
  cleared_to?: number;
};

/** One project a room's agents reach, or one group in it. */
export type RoomAccess = {
  /** The project's slug, and its name. */
  project: string;
  name: string;
  /** Null for the whole of the project. */
  group: { id: string; name: string; tags: string[] } | null;
};

/** One thing said in a room. The body is markdown. */
export type RoomMessage = {
  id: number;
  author: string;
  /** An invited agent said it, rather than the account. */
  agent: boolean;
  body: string;
  created_at: number;
  /** What this account called it when it was sent. Absent on anybody else's. */
  key?: string;
  /** Who it is for, by name. Absent when that is everybody. */
  for?: string[];
};
