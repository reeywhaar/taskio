import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";

import { getProjects } from "@app/api/actions/projects";
import { qk } from "@app/api/keys";
import { href, type Location } from "@app/islands/app/route";

/**
 * The project whose list was last open, which is where / goes.
 *
 * In this browser rather than on the account: a phone and a desk are often about different projects,
 * and each comes back to its own. A slug as the URL says it, so the default project is nothing.
 */
const KEY = "taskio.project";

/** Storage can be full or turned off, and then / is the default project. */
export function lastProject(): string {
  try {
    return localStorage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
}

export function keepLastProject(slug: string) {
  try {
    if (slug) localStorage.setItem(KEY, slug);
    else localStorage.removeItem(KEY);
  } catch {
    // Nothing to do about it.
  }
}

/**
 * Turns a / somebody has just come to into the last project. Before the app reads the URL.
 *
 * Only a bare one, and only once: / is also the default project's own list, so an entry that has
 * been here already is left as it was. A reload and a step back keep the entry's state, which is
 * how one is known.
 */
export function arrive() {
  const { pathname, search, hash } = window.location;
  if (pathname !== "/" || search || hash || window.history.state) return;
  const to = href({
    route: { name: "list" },
    filters: { project: lastProject(), tags: [], view: "todo", q: "" },
  });
  window.history.replaceState({ scroll: 0 }, "", to);
}

/**
 * Remembers the project whose list is on screen, once it is known to be one.
 *
 * Not from a task's own link, which names no project and may be in any. One that was remembered and
 * is not there any more, deleted or under another slug since, is forgotten and its list is the
 * default's: otherwise / would go on opening nothing.
 */
export function useLastProject(
  location: Location,
  onReplace: (next: Location) => void,
) {
  const projects = useQuery({ queryKey: qk.projects, queryFn: getProjects });
  const here = location.filters.project;
  const onList = location.route.name === "list";
  useEffect(() => {
    if (!onList || !projects.data) return;
    const opened = projects.data.projects.find((p) =>
      here ? p.slug === here : p.default,
    );
    if (opened) keepLastProject(opened.default ? "" : opened.slug);
    else if (here && here === lastProject()) {
      keepLastProject("");
      onReplace({
        ...location,
        filters: { ...location.filters, project: "", tags: [] },
      });
    }
    // The location as it is when the project or the answer changes; a tag lit moves nothing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onList, here, projects.data]);
}
