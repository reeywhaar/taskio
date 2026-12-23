import { waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  arrive,
  forgetLastList,
  keepLastList,
  lastList,
  useLastList,
} from "@app/islands/app/lastList";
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
/** Main has Errands and Garden has Beds, which is two tags. */
vi.mock("@app/api/actions/groups", () => ({
  getGroups: (project: string) =>
    Promise.resolve({
      groups:
        project === "garden"
          ? [{ id: "gr_2", name: "Beds", tags: ["beds", "seeds"] }]
          : [{ id: "gr_1", name: "Errands", tags: ["errands"] }],
    }),
}));

const BEDS = "/?project=garden&tags=and%28beds%2Cseeds%29";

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
  it("opens the last list, and the default project when there is none", () => {
    expect(load("/")).toBe("/");
    keepLastList(BEDS);
    expect(load("/")).toBe(BEDS);
    expect(read().filters).toMatchObject({
      project: "garden",
      tags: ["beds", "seeds"],
    });
    forgetLastList();
    expect(load("/")).toBe("/");
  });

  it("leaves an address that says more than / alone", () => {
    keepLastList(BEDS);
    for (const url of ["/?view=done", "/?project=main", "/t/8qw4tz9k"])
      expect(load(url)).toBe(url);
  });

  // / is the default project's own list too, and another tab may have opened Garden since.
  it("leaves the default project's list alone on a reload or a step back", () => {
    load("/");
    keepLastList(BEDS);
    expect(load("/", window.history.state)).toBe("/");
  });

  it("is the default project where the browser refuses to remember", () => {
    keepLastList(BEDS);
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
  tags: string[] = [],
  route: Location["route"] = { name: "list" },
): Location => ({ route, filters: { project, tags, view: "todo", q: "" } });

describe("the list remembered", () => {
  const onReplace = vi.fn();
  function On({ location }: { location: Location }) {
    useLastList(location, onReplace);
    return null;
  }
  beforeEach(() => onReplace.mockClear());

  it("is the project open, and the default as nothing", async () => {
    const view = mount(<On location={at("garden")} />);
    await waitFor(() => expect(lastList()).toBe("/?project=garden"));
    view.rerender(<On location={at("")} />);
    expect(lastList()).toBe("/");
    view.rerender(<On location={at("garden")} />);
    view.rerender(<On location={at("main")} />);
    expect(lastList()).toBe("/");
    expect(onReplace).not.toHaveBeenCalled();
  });

  it("is the group open in it, in any project, whatever order its tags are in", async () => {
    const view = mount(<On location={at("garden", ["seeds", "beds"])} />);
    await waitFor(() => expect(lastList()).toBe(BEDS));
    view.rerender(<On location={at("", ["errands"])} />);
    await waitFor(() => expect(lastList()).toBe("/?tags=and%28errands%29"));
    // Pressing the project itself is leaving the group.
    view.rerender(<On location={at("")} />);
    expect(lastList()).toBe("/");
  });

  it("is the whole project when the tags lit are no group", async () => {
    keepLastList("/?project=garden&tags=and%28beds%29");
    mount(<On location={at("garden", ["beds"])} />);
    await waitFor(() => expect(lastList()).toBe("/?project=garden"));
    expect(onReplace).not.toHaveBeenCalled();
  });

  it("stays through a task's link and the pages that are no project's", async () => {
    keepLastList(BEDS);
    const view = mount(
      <On location={at("", [], { name: "task", id: "8qw4tz9k" })} />,
    );
    await settle();
    view.rerender(<On location={at("", [], { name: "settings" })} />);
    expect(lastList()).toBe(BEDS);
  });

  it("is forgotten for the default once there is no such project", async () => {
    keepLastList("/?project=shed&tags=and%28tools%29");
    mount(<On location={at("shed", ["tools"])} />);
    await waitFor(() => expect(onReplace).toHaveBeenCalledWith(at("")));
    expect(lastList()).toBe("/");
  });

  // Somebody's link to a project that is gone still says so, and costs nothing remembered.
  it("is not a project that never was", async () => {
    keepLastList(BEDS);
    mount(<On location={at("nope")} />);
    await settle();
    expect(lastList()).toBe(BEDS);
    expect(onReplace).not.toHaveBeenCalled();
  });
});
