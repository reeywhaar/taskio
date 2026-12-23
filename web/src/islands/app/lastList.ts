import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";

import { getGroups } from "@app/api/actions/groups";
import { getProjects } from "@app/api/actions/projects";
import { qk } from "@app/api/keys";
import { href, same, type Location } from "@app/islands/app/route";

/**
 * The project last open, and the group in it if one was, which is where / goes: kept as the URL of
 * its list.
 *
 * In this browser rather than on the account: a phone and a desk are often about different projects,
 * and each comes back to its own.
 */
const KEY = "taskio.list";

/** The default project's list, which is what / is with nothing remembered. */
const HOME = "/";

const urlOf = (project: string, tags: string[]) =>
  href({
    route: { name: "list" },
    filters: { project, tags, view: "todo", q: "" },
  });

/** Storage can be full or turned off, and then / is the default project. */
export function lastList(): string {
  try {
    return localStorage.getItem(KEY) ?? HOME;
  } catch {
    return HOME;
  }
}

export function keepLastList(url: string) {
  try {
    if (url === HOME) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, url);
  } catch {
    // Nothing to do about it.
  }
}

export const forgetLastList = () => keepLastList(HOME);

/**
 * Turns a / somebody has just come to into the last list. Before the app reads the URL.
 *
 * Only a bare one, and only once: / is also the default project's own list, so an entry that has
 * been here already is left as it was. A reload and a step back keep the entry's state, which is
 * how one is known.
 */
export function arrive() {
  const { pathname, search, hash } = window.location;
  if (pathname !== HOME || search || hash || window.history.state) return;
  window.history.replaceState({ scroll: 0 }, "", lastList());
}

/**
 * Remembers the project and the group on screen, once they are known to be ones.
 *
 * Tags lit that are no group are somebody narrowing the list, not a place, and count as the whole
 * project: so a group deleted or given other tags since is opened once more and then forgotten.
 *
 * Not from a task's own link, which names no project and may be in any. A project that was
 * remembered and is not there any more, deleted or under another slug since, is forgotten and its
 * list is the default's: otherwise / would go on opening nothing.
 */
export function useLastList(
  location: Location,
  onReplace: (next: Location) => void,
) {
  const { project: here, tags } = location.filters;
  const projects = useQuery({ queryKey: qk.projects, queryFn: getProjects });
  const groups = useQuery({
    queryKey: qk.groupsOf(here),
    queryFn: () => getGroups(here),
  });
  const onList = location.route.name === "list";
  const lit = tags.join();
  useEffect(() => {
    if (!onList || !projects.data) return;
    const opened = projects.data.projects.find((p) =>
      here ? p.slug === here : p.default,
    );
    if (opened) {
      // Its groups have not answered yet, and whether this is one is theirs to say.
      if (lit && !groups.data) return;
      const group = groups.data?.groups.find((g) => same(g.tags, tags));
      keepLastList(
        urlOf(opened.default ? "" : opened.slug, group ? group.tags : []),
      );
    } else if (here && urlOf(here, tags) === lastList()) {
      forgetLastList();
      onReplace({
        ...location,
        filters: { ...location.filters, project: "", tags: [] },
      });
    }
    // The location as it is when one of these changes; the view and the search are not a place.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onList, here, lit, projects.data, groups.data]);
}
