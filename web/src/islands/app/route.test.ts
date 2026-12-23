import { describe, expect, it } from "vitest";

import {
  href,
  parseAnd,
  read,
  parseScope,
  printAnd,
  printScope,
  title,
  type Location,
} from "@app/islands/app/route";

/**
 * The app's parser only has to recognise one shape. Everything else is "not drawable", which is
 * what the drop rule acts on.
 */
describe("parseAnd", () => {
  it("reads what the app writes", () => {
    expect(parseAnd("and(home,chores)")).toEqual(["home", "chores"]);
    expect(parseAnd("and(home)")).toEqual(["home"]);
    expect(parseAnd("home")).toEqual(["home"]);
    expect(parseAnd("and( home , chores )")).toEqual(["home", "chores"]);
  });

  it("drops anything the pills cannot draw", () => {
    // The server accepts every one of these; this screen cannot represent them.
    expect(parseAnd("or(home,work)")).toEqual([]);
    expect(parseAnd("not(work)")).toEqual([]);
    expect(parseAnd("and(home,not(work))")).toEqual([]);
    expect(parseAnd("and(Home)")).toEqual([]);
    expect(parseAnd("")).toEqual([]);
    expect(parseAnd(null)).toEqual([]);
  });

  it("collapses a repeated tag", () => {
    expect(parseAnd("and(home,home)")).toEqual(["home"]);
  });
});

describe("href", () => {
  const filters = {
    project: "",
    tags: [] as string[],
    view: "todo" as const,
    q: "",
  };

  it("leaves defaults out of the URL", () => {
    expect(href({ route: { name: "list" }, filters })).toBe("/");
  });

  // Four choices on screen, and todo is the one the URL says nothing about.
  it("names the view it is showing, unless it is the default", () => {
    expect(
      href({
        route: { name: "list" },
        filters: { ...filters, view: "pinned" },
      }),
    ).toBe("/?view=pinned");
    expect(
      href({ route: { name: "list" }, filters: { ...filters, view: "done" } }),
    ).toBe("/?view=done");
    expect(href({ route: { name: "list" }, filters })).toBe("/");
  });

  it("carries the pills and the view", () => {
    expect(
      href({
        route: { name: "list" },
        filters: { ...filters, tags: ["home", "chores"], view: "done" },
      }),
    ).toBe("/?tags=and%28home%2Cchores%29&view=done");
  });

  it("writes the whole id into the path, never a prefix", () => {
    const url = href({ route: { name: "task", id: "8qw4tz9k" }, filters });
    expect(url).toBe("/t/8qw4tz9k");
  });

  // 8qw4tz9k#3 is a comment; its link is the task's, and the hash says which.
  it("writes a comment as the hash after the query", () => {
    expect(
      href({
        route: { name: "task", id: "8qw4tz9k", comment: 3 },
        filters: { ...filters, project: "garden" },
      }),
    ).toBe("/t/8qw4tz9k?project=garden#c3");
  });

  it("reads a comment back from the hash, and nothing from any other", () => {
    window.history.replaceState(null, "", "/t/8qw4tz9k#c3");
    expect(read().route).toEqual({ name: "task", id: "8qw4tz9k", comment: 3 });
    window.history.replaceState(null, "", "/t/8qw4tz9k#elsewhere");
    expect(read().route).toEqual({ name: "task", id: "8qw4tz9k" });
    window.history.replaceState(null, "", "/");
  });

  // The tokens' own page; /access/{code} under it is the server's, and never comes here.
  it("reads a room by its id, and the list of them, and writes both back", () => {
    const id = "rm_01kc0000000000000000000001";
    for (const [path, route] of [
      ["/rooms", { name: "rooms" }],
      [`/rooms/${id}`, { name: "room", id }],
    ] as const) {
      window.history.replaceState(null, "", path);
      const there = read();
      expect(there.route).toEqual(route);
      expect(href(there)).toBe(path);
    }
    // Not an id of ours is the list of tasks, as any unknown path is.
    window.history.replaceState(null, "", "/rooms/nope");
    expect(read().route).toEqual({ name: "list" });
    window.history.replaceState(null, "", "/");
  });

  it("reads /access as the tokens' page, and writes it back", () => {
    window.history.replaceState(null, "", "/access");
    const at = read();
    expect(at.route).toEqual({ name: "access" });
    expect(href(at)).toBe("/access");
    window.history.replaceState(null, "", "/");
  });

  // Snoozed was a view once; a link to it is a link to the list its tasks are at the end of.
  it("reads the old snoozed view, and an unknown one, as todo", () => {
    window.history.replaceState(null, "", "/?view=snoozed");
    expect(read().filters.view).toBe("todo");
    window.history.replaceState(null, "", "/?view=asleep");
    expect(read().filters.view).toBe("todo");
    window.history.replaceState(null, "", "/");
  });

  it("round-trips the canonical filter spelling", () => {
    expect(parseAnd(printAnd(["home", "chores"]))).toEqual(["home", "chores"]);
  });
});

/** The tab for a list with these tags lit and nothing else going on. */
const at = (tags: string[], names = {}) =>
  title(
    {
      route: { name: "list" },
      filters: { project: "", tags, view: "todo", q: "" },
    },
    names,
  );

describe("title", () => {
  it("is the name alone before the projects have answered", () => {
    expect(at([])).toBe("taskio");
  });

  it("names the project when nothing is lit", () => {
    expect(at([], { project: "Main" })).toBe("Main :: taskio");
  });

  /** The most particular first, because a tab strip cuts from the end. */
  it("puts the lit tags before the project, with commas", () => {
    expect(at(["garden"], { project: "Main" })).toBe("garden • Main :: taskio");
    expect(at(["garden", "reading"], { project: "Main" })).toBe(
      "garden, reading • Main :: taskio",
    );
  });

  it("names the group when the lit tags are one", () => {
    expect(
      at(["garden", "reading"], { project: "Main", group: "Weekend" }),
    ).toBe("Weekend • Main :: taskio");
  });

  // The view and the search box are what somebody is doing, not where they have parked.
  it("says nothing about the view or the search", () => {
    expect(
      title(
        {
          route: { name: "list" },
          filters: { project: "", tags: ["garden"], view: "done", q: "plumb" },
        },
        { project: "Main" },
      ),
    ).toBe("garden • Main :: taskio");
  });

  it("names Settings on Settings", () => {
    expect(
      title({
        route: { name: "settings" },
        filters: { project: "", tags: [], view: "todo", q: "" },
      }),
    ).toBe("Settings :: taskio");
  });

  it("names the room before Rooms", () => {
    const room: Location = {
      route: { name: "room", id: "rm_01" },
      filters: { project: "", tags: [], view: "todo", q: "" },
    };
    expect(title(room, { room: "Planning" })).toBe(
      "Planning • Rooms :: taskio",
    );
    expect(title(room)).toBe("Rooms :: taskio");
  });
});

describe("a token's scope", () => {
  it("reads or() as any and and() as all", () => {
    expect(parseScope("or(garden,reading)")).toEqual({
      tags: ["garden", "reading"],
      any: true,
    });
    expect(parseScope("and(garden,reading)")).toEqual({
      tags: ["garden", "reading"],
      any: false,
    });
  });

  /** One tag is the same scope either way, and the server stores it bare. */
  it("reads a single tag as any", () => {
    expect(parseScope("work")).toEqual({ tags: ["work"], any: true });
    expect(parseScope("")).toEqual({ tags: [], any: true });
  });

  it("prints what it read", () => {
    expect(printScope(["garden", "reading"], true)).toBe("or(garden,reading)");
    expect(printScope(["garden", "reading"], false)).toBe(
      "and(garden,reading)",
    );
    expect(printScope(["work"], true)).toBe("and(work)");
    expect(printScope([], true)).toBe("");
  });
});
