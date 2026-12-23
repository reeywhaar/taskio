/**
 * Every query key, in one object, hierarchically arranged so prefix invalidation is correct by
 * construction: invalidating ["tasks"] catches the filtered list, the unfiltered one and the
 * open task without any of them knowing about the others.
 */
export const qk = {
  me: ["me"] as const,
  tasks: ["tasks"] as const,
  taskList: (search: string) => ["tasks", "list", search] as const,
  task: (id: string) => ["tasks", "one", id] as const,
  projects: ["projects"] as const,
  /** Every project's tags, for invalidating; tagsOf is one project's. */
  tags: ["tags"] as const,
  tagsOf: (project: string) => ["tags", project] as const,
  groups: ["groups"] as const,
  groupsOf: (project: string) => ["groups", project] as const,
  /** Under tasks rather than groups: it is a count of tasks, and changes whenever one does. */
  groupTodo: (project: string) => ["tasks", "groups", project] as const,
  sessions: ["sessions"] as const,
  tokens: ["tokens"] as const,
  /** Every room and what was said in each, for invalidating on a live change. */
  rooms: ["rooms"] as const,
  roomList: ["rooms", "list"] as const,
  roomMessages: (id: string) => ["rooms", "messages", id] as const,
  /** What was said before the page a room opened with. Not under rooms: it does not change, and a
   *  live change would ask for all of it again. */
  roomEarlier: (id: string, first: number) =>
    ["room-earlier", id, first] as const,
  account: ["account"] as const,
  admin: ["admin"] as const,
  adminRelay: ["admin", "relay"] as const,
  adminLimits: ["admin", "limits"] as const,
  adminUsers: ["admin", "users"] as const,
};
