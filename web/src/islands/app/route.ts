import { useEffect, useState } from "react";

/**
 * The URL is the application's state, not a decoration on it.
 *
 * Three routes, one parameter, and a query string no router manages anyway — about sixty lines
 * against a dependency wanting configuration of the same size. The trigger for revisiting is
 * the first route needing a nested layout or a segment worth loading lazily.
 */
export type Route =
  | { name: "list" }
  /** comment is one of its comments by number, from a link to 8qw4tz9k#3: /t/8qw4tz9k#c3. */
  | { name: "task"; id: string; comment?: number }
  | { name: "settings" }
  /** The tokens: how anything that is not a browser gets in. */
  | { name: "access" }
  /** Where the account and the agents it invites talk. */
  | { name: "rooms" }
  | { name: "room"; id: string };

/**
 * Which list is on screen.
 *
 * Not quite the API's status: pinned is a property a todo may have, so that choice is a view
 * over the todo list rather than a state a task can be in.
 */
export type View = "pinned" | "todo" | "done";

export type Filters = {
  /**
   * The project's slug, or empty for the default — the same rule as the server's, so a URL
   * with no project in it means one place whoever reads it. All but a bare / somebody has just
   * come to, which is the list they last had open: see arrive.
   */
  project: string;
  /** A flat and() of slugs. Anything richer came from outside and is dropped. */
  tags: string[];
  view: View;
  q: string;
};

export type Location = { route: Route; filters: Filters };

/** Marks the entries this island pushed, so back can be told from a deep link. */
const MARK = "taskio";

export function read(): Location {
  const url = new URL(window.location.href);
  return {
    route: readRoute(url.pathname, url.hash),
    filters: readFilters(url.searchParams),
  };
}

function readRoute(path: string, hash = ""): Route {
  if (path === "/settings") return { name: "settings" };
  // Bare: /access/{code} is the server's, an agent's link, and never reaches the app.
  if (path === "/access") return { name: "access" };
  if (path === "/rooms") return { name: "rooms" };
  const room = /^\/rooms\/(rm_[0-9a-z]{26})$/.exec(path);
  if (room?.[1]) return { name: "room", id: room[1] };
  const task = /^\/t\/([0-9a-zA-Z]{4,8})$/.exec(path);
  if (task?.[1]) {
    const comment = Number(/^#c(\d+)$/.exec(hash)?.[1]) || undefined;
    return {
      name: "task",
      id: task[1].toLowerCase(),
      ...(comment ? { comment } : {}),
    };
  }
  return { name: "list" };
}

/** The task a link names, when it is a link to one of this instance's. */
export function taskAt(link: HTMLAnchorElement) {
  if (link.origin !== window.location.origin) return;
  const route = readRoute(link.pathname, link.hash);
  return route.name === "task" ? route : undefined;
}

function readFilters(params: URLSearchParams): Filters {
  const view = params.get("view");
  return {
    project: params.get("project") ?? "",
    tags: parseAnd(params.get("tags")),
    // Snoozed was a view once, and its tasks are at the end of the todo list now.
    view: view === "done" || view === "pinned" ? view : "todo",
    q: params.get("q") ?? "",
  };
}

/**
 * The app never writes anything but an unnested and() into the URL, so a value that is not that
 * shape can only have come from outside — typed into the address bar, or pasted from something
 * an agent wrote. It is dropped, and the URL rewritten, so the address bar never shows a filter
 * that is not in effect.
 *
 * Much smaller than the server's parser, and deliberately: porting the whole grammar would mean
 * two implementations of or, not and nesting that have to agree forever, to support a screen
 * that cannot draw any of it.
 */
export function parseAnd(raw: string | null): string[] {
  if (!raw) return [];
  const slug = /^[a-z0-9_-]{1,40}$/;
  const inner = /^and\((.*)\)$/s.exec(raw.trim());
  const parts = (inner?.[1] ?? raw.trim()).split(",").map((s) => s.trim());
  if (parts.some((p) => !slug.test(p))) return [];
  return [...new Set(parts)];
}

/**
 * A token's scope: its tags, and whether a task needs any of them or all of them. A single tag
 * is both, and reads as any.
 */
export function parseScope(raw: string | null): {
  tags: string[];
  any: boolean;
} {
  const trimmed = (raw ?? "").trim();
  const or = /^or\((.*)\)$/s.exec(trimmed);
  if (or) return { tags: parseAnd(or[1]!), any: true };
  const tags = parseAnd(trimmed);
  return { tags, any: tags.length <= 1 };
}

/** A scope in the grammar the server takes: or() for any, and() for all. */
export function printScope(tags: string[], any: boolean): string {
  if (tags.length === 0) return "";
  return any && tags.length > 1 ? `or(${tags.join(",")})` : printAnd(tags);
}

/** The canonical spelling, which is what goes back into the URL. */
export function printAnd(tags: string[]): string {
  if (tags.length === 0) return "";
  return tags.length === 1 ? `and(${tags[0]})` : `and(${tags.join(",")})`;
}

/** Two sets of tags, compared as sets: the order they were lit in is not part of the filter. */
export function same(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const inA = new Set(a);
  return b.every((slug) => inA.has(slug));
}

/** What the tab is called with nothing lit. */
const NAME = "taskio";

/**
 * What the tab says: the lit group or tags, then the project, then the app.
 *
 * A tab is worth naming when it is one of several, and what makes one different from another is
 * where it is — the view and the search box are things somebody is doing right now rather than a
 * place they have parked. The most particular first, because a tab strip cuts from the end.
 *
 * Names rather than slugs, which the URL has and the page does not: the rail passes them, having
 * asked for the projects and groups already.
 *
 * Commas between tags rather than "and", which is what the filter means but costs four
 * characters a tag in a strip that is already cut off at about twenty.
 */
export function title(
  location: Location,
  names: { project?: string; group?: string; room?: string } = {},
): string {
  if (location.route.name === "settings") return `Settings :: ${NAME}`;
  if (location.route.name === "access") return `Access :: ${NAME}`;
  if (location.route.name === "rooms" || location.route.name === "room")
    return `${names.room ? `${names.room} • ` : ""}Rooms :: ${NAME}`;
  const { tags } = location.filters;
  const lit = names.group ?? tags.join(", ");
  const where = [lit, names.project].filter(Boolean).join(" • ");
  return where ? `${where} :: ${NAME}` : NAME;
}

export function href(location: Location): string {
  const path =
    location.route.name === "task"
      ? `/t/${location.route.id}`
      : location.route.name === "settings"
        ? "/settings"
        : location.route.name === "access"
          ? "/access"
          : location.route.name === "rooms"
            ? "/rooms"
            : location.route.name === "room"
              ? `/rooms/${location.route.id}`
              : "/";

  const params = new URLSearchParams();
  // First, because it is the widest thing the URL says: everything after it is inside it.
  if (location.filters.project) params.set("project", location.filters.project);
  const tags = printAnd(location.filters.tags);
  if (tags) params.set("tags", tags);
  if (location.filters.view !== "todo")
    params.set("view", location.filters.view);
  if (location.filters.q) params.set("q", location.filters.q);

  const search = params.toString();
  const hash =
    location.route.name === "task" && location.route.comment
      ? `#c${location.route.comment}`
      : "";
  return (search ? `${path}?${search}` : path) + hash;
}

/**
 * useLocation keeps the URL and the screen in step.
 *
 * go pushes; replace does not. Typing into the search box replaces, so a five-letter query is
 * one entry to press back through rather than five.
 */
/**
 * The element the list scrolls inside, once it has one.
 *
 * Above the breakpoint the page does not scroll: the rail and the controls stay put and only
 * the list moves, which means window.scrollY is always 0 and is no longer where somebody is.
 * Below it the page scrolls as it always did, so both are read and whichever is not zero is
 * the answer — there is only ever one of them scrolling.
 */
let scroller: HTMLElement | null = null;

export function setScroller(el: HTMLElement | null) {
  scroller = el;
}

function scrollOffset(): number {
  return scroller?.scrollTop || window.scrollY;
}

/** Puts a list back where it was. Both, because which one moves depends on the width. */
export function scrollToOffset(offset: number) {
  scroller?.scrollTo(0, offset);
  window.scrollTo(0, offset);
}

export function useLocation() {
  const [location, setLocation] = useState<Location>(read);

  useEffect(() => {
    const onPop = () => setLocation(read());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const go = (next: Location) => {
    const scroll = scrollOffset();
    // Written into the entry we are leaving, so coming back can restore it: the browser does
    // this for free on a real navigation and not at all for a pushState one.
    window.history.replaceState({ ...window.history.state, scroll }, "");
    window.history.pushState({ mark: MARK, scroll: 0 }, "", href(next));
    setLocation(next);
  };

  const replace = (next: Location) => {
    window.history.replaceState(
      { ...window.history.state, mark: MARK },
      "",
      href(next),
    );
    setLocation(next);
  };

  /**
   * Returning to a screen we pushed from calls back(), not push. Without it, opening and
   * closing four tasks leaves eight entries for the system gesture to walk through before it
   * can leave the app.
   *
   * A deep link straight to a task has nothing behind it, so that case pushes the list rather
   * than reversing out of taskio entirely.
   */
  const close = (fallback: Location) => {
    if (window.history.state?.mark === MARK) window.history.back();
    else go(fallback);
  };

  return { location, go, replace, close };
}

/** The scroll offset stored on the entry being returned to. */
export function storedScroll(): number {
  const value = window.history.state?.scroll;
  return typeof value === "number" ? value : 0;
}
