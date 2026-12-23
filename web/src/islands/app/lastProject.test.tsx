import { waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  arrive,
  keepLastProject,
  lastProject,
  useLastProject,
} from "@app/islands/app/lastProject";
import { read, type Location } from "@app/islands/app/route";
import { mount, settle } from "@app/test/harness";

vi.mock("@app/api/actions/projects", () => ({
  getProjects: () =>
    Promise.resolve({
      projects: [
        { id: "pj_1", name: "Main", slug: "main", default: true },
        { id: "pj_2", name: "Garden", slug: "garden", default: false },
      ],
    }),
}));

/** A page load at this address, on an entry with this state: null is one never seen before. */
const load = (url: string, state: object | null = null) => {
  window.history.replaceState(state, "", url);
  arrive();
  return window.location.pathname + window.location.search;
};

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, "", "/");
});

describe("arriving at /", () => {
  it("opens the last project, and the default when there is none", () => {
    expect(load("/")).toBe("/");
    keepLastProject("garden");
    expect(load("/")).toBe("/?project=garden");
    expect(read().filters.project).toBe("garden");
  });

  it("leaves an address that says more than / alone", () => {
    keepLastProject("garden");
    for (const url of ["/?view=done", "/?project=main", "/t/8qw4tz9k"])
      expect(load(url)).toBe(url);
  });

  // / is the default project's own list too, and another tab may have opened Garden since.
  it("leaves the default project's list alone on a reload or a step back", () => {
    load("/");
    keepLastProject("garden");
    expect(load("/", window.history.state)).toBe("/");
  });

  it("is the default project where the browser refuses to remember", () => {
    keepLastProject("garden");
    const get = vi
      .spyOn(Storage.prototype, "getItem")
      .mockImplementation(() => {
        throw new Error("denied");
      });
    expect(load("/")).toBe("/");
    get.mockRestore();
  });
});

const at = (
  project: string,
  route: Location["route"] = { name: "list" },
): Location => ({
  route,
  filters: { project, tags: [], view: "todo", q: "" },
});

describe("the project remembered", () => {
  const onReplace = vi.fn();
  function On({ location }: { location: Location }) {
    useLastProject(location, onReplace);
    return null;
  }
  beforeEach(() => onReplace.mockClear());

  it("is the one whose list is open, and the default as nothing", async () => {
    const view = mount(<On location={at("garden")} />);
    await waitFor(() => expect(lastProject()).toBe("garden"));
    view.rerender(<On location={at("")} />);
    expect(lastProject()).toBe("");
    view.rerender(<On location={at("garden")} />);
    view.rerender(<On location={at("main")} />);
    expect(lastProject()).toBe("");
    expect(onReplace).not.toHaveBeenCalled();
  });

  it("stays through a task's link and the pages that are no project's", async () => {
    keepLastProject("garden");
    const view = mount(
      <On location={at("", { name: "task", id: "8qw4tz9k" })} />,
    );
    await settle();
    view.rerender(<On location={at("", { name: "settings" })} />);
    expect(lastProject()).toBe("garden");
  });

  it("is forgotten for the default once there is no such project", async () => {
    keepLastProject("shed");
    mount(<On location={at("shed")} />);
    await waitFor(() => expect(onReplace).toHaveBeenCalledWith(at("")));
    expect(lastProject()).toBe("");
  });

  // Somebody's link to a project that is gone still says so, and costs nothing remembered.
  it("is not a project that never was", async () => {
    keepLastProject("garden");
    mount(<On location={at("nope")} />);
    await settle();
    expect(lastProject()).toBe("garden");
    expect(onReplace).not.toHaveBeenCalled();
  });
});
