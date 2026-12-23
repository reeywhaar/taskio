import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { putGroupsOrder } from "@app/api/actions/groups";

import { Nav } from "@app/islands/app/Nav";
import type { Location } from "@app/islands/app/route";
import { mount } from "@app/test/harness";

vi.mock("@app/api/actions/groups", () => ({
  getGroups: () =>
    Promise.resolve({
      groups: [
        {
          id: "gr_1",
          name: "Deep work",
          tags: ["work", "proxio"],
          created_at: 1,
        },
        { id: "gr_2", name: "Errands", tags: ["errands"], created_at: 2 },
      ],
    }),
  patchGroupsById: (id: string, body: object) =>
    Promise.resolve({ id, created_at: 2, ...body }),
  putGroupsOrder: vi.fn(() => Promise.resolve({ groups: [] })),
  getGroupsTodo: () =>
    Promise.resolve({ todo: { gr_2: { fresh: 2, week: 0, month: 12 } } }),
}));
/** Two agents let in, one of them to a room; one whose half hour is up, one revoked, and a token
 *  of one's own. */
vi.mock("@app/api/actions/tokens", () => {
  const now = Date.now() / 1000;
  const token = (id: string, more: object) => ({
    id,
    label: id,
    hint: "",
    created_at: now - 600,
    expires_at: null,
    last_used_at: null,
    revoked_at: null,
    ...more,
  });
  return {
    getTokens: () =>
      Promise.resolve({
        tokens: [
          token("tk_live", { temporary: true, expires_at: now + 1200 }),
          token("tk_room", { temporary: true, room: "rm_1" }),
          token("tk_up", { temporary: true, expires_at: now - 60 }),
          token("tk_gone", {
            temporary: true,
            expires_at: now + 1200,
            revoked_at: now - 30,
          }),
          token("tk_mine", {}),
        ],
      }),
  };
});
let unread = [0, 0];
vi.mock("@app/api/actions/rooms", () => ({
  getRooms: () =>
    Promise.resolve({
      rooms: [
        { id: "rm_1", title: "Planning", status: "active", unread: unread[0] },
        { id: "rm_2", title: "Garden", status: "active", unread: unread[1] },
      ],
    }),
}));
vi.mock("@app/api/actions/tags", () => ({
  getTags: () => Promise.resolve({ tags: [] }),
}));
vi.mock("@app/api/actions/projects", () => ({
  getProjects: () =>
    Promise.resolve({
      projects: [
        {
          id: "pj_1",
          name: "Main",
          slug: "main",
          default: true,
          created_at: 1,
        },
        {
          id: "pj_2",
          name: "Garden",
          slug: "garden",
          default: false,
          created_at: 2,
        },
      ],
    }),
  putProjectsOrder: vi.fn(),
}));

const at = (tags: string[], project = ""): Location => ({
  route: { name: "list" },
  filters: { project, tags, view: "todo", q: "" },
});

const rail = () => screen.getAllByRole("navigation")[0]!;

/** The phone's bar, found by everything it says at once. */
const header = (text: string) =>
  screen.findByText(
    (_, el) =>
      el?.tagName === "SPAN" && el.textContent === text && !el.closest("nav"),
  );

/** A row's name, without the counts beside it. */
const named = (a: Element) =>
  a.querySelector("span")?.textContent ?? a.textContent;

const lit = () =>
  [...rail().querySelectorAll("a")]
    .filter((b) => b.getAttribute("aria-current") === "page")
    .map(named);

describe("Nav", () => {
  /** The project row is the whole project, which is what All used to be. */
  /** Only the agents let in right now: not a token of one's own, a stopped one or a revoked one. */
  it("counts the agents let in beside Access", async () => {
    mount(<Nav location={at([])} onGo={vi.fn()} />);
    // The rail and the phone's sheet both have it.
    const counts = await screen.findAllByTitle("2 active agent accesses");
    const links = screen.getAllByRole("link", { name: "Access" });
    expect(counts.length).toBe(links.length);
    counts.forEach((count, i) => {
      expect(count.textContent).toBe("2");
      expect(links[i]!.contains(count)).toBe(true);
    });
  });

  it("counts what is unread beside Rooms, with a dot on the tab", async () => {
    const icon = document.createElement("link");
    icon.rel = "icon";
    icon.type = "image/svg+xml";
    document.head.append(icon);
    unread = [2, 1];
    const { unmount } = mount(<Nav location={at([])} onGo={vi.fn()} />);
    const counts = await screen.findAllByTitle("3 unread");
    const links = screen.getAllByRole("link", { name: "Rooms" });
    expect(counts.length).toBe(links.length);
    expect(links[0]!.contains(counts[0]!)).toBe(true);
    expect(decodeURIComponent(icon.href)).toContain("<circle");
    unmount();

    unread = [0, 0];
    mount(<Nav location={at([])} onGo={vi.fn()} />);
    await screen.findAllByTitle("2 active agent accesses");
    await waitFor(() => expect(icon.href).toMatch(/\/favicon\.svg$/));
    expect(screen.queryByTitle(/unread/)).toBeNull();
    icon.remove();
  });

  it("names the room in the tab's title", async () => {
    mount(
      <Nav
        location={{ ...at([]), route: { name: "room", id: "rm_2" } }}
        onGo={vi.fn()}
      />,
    );
    await waitFor(() =>
      expect(document.title).toBe("Garden • Rooms :: taskio"),
    );
  });

  it("lights the open project when nothing is filtered", async () => {
    mount(<Nav location={at([])} onGo={vi.fn()} />);
    await waitFor(() => screen.getAllByRole("link", { name: "Errands" }));
    expect(lit()).toEqual(["Main"]);
  });

  it("opens a project with nothing of the last one's lit", async () => {
    const onGo = vi.fn();
    mount(<Nav location={at(["home"])} onGo={onGo} />);
    await waitFor(() => screen.getAllByRole("link", { name: "Garden" }));
    fireEvent.click(screen.getAllByRole("link", { name: "Garden" })[0]!);
    expect(onGo).toHaveBeenCalledWith({
      route: { name: "list" },
      filters: { project: "garden", tags: [], view: "todo", q: "" },
    });
  });

  /** Only the open project's groups, a step in from it: a group is a view of one project. */
  it("draws the groups under the open project and no other", async () => {
    mount(<Nav location={at([], "garden")} onGo={vi.fn()} />);
    await waitFor(() => screen.getAllByRole("link", { name: "Errands" }));
    const rows = [...rail().querySelectorAll("a")].map(named);
    expect(rows.indexOf("Errands")).toBeGreaterThan(rows.indexOf("Garden"));
    expect(rows.indexOf("Main")).toBeLessThan(rows.indexOf("Garden"));
    expect(lit()).toEqual(["Garden"]);
  });

  /** The tags are the state, so a group is lit by what the list is filtered by. */
  it("lights the group whose tags are the ones lit, whatever order they were lit in", async () => {
    mount(<Nav location={at(["proxio", "work"])} onGo={vi.fn()} />);
    await waitFor(() => screen.getAllByRole("link", { name: "Deep work" }));
    expect(lit()).toEqual(["Deep work"]);
  });

  it("lights nothing when the filter is no group", async () => {
    mount(<Nav location={at(["work"])} onGo={vi.fn()} />);
    await waitFor(() => screen.getAllByRole("link", { name: "Deep work" }));
    expect(lit()).toEqual([]);
  });

  /** Links, so a new tab or Copy link works on a row; a plain press stays in the page. */
  it("makes every row a link to its own address", async () => {
    const onGo = vi.fn();
    mount(<Nav location={at(["home"])} onGo={onGo} />);
    await waitFor(() => screen.getAllByRole("link", { name: "Errands" }));
    expect(
      screen.getAllByRole("link", { name: "Garden" })[0]!.getAttribute("href"),
    ).toBe("/?project=garden");
    const errands = screen.getAllByRole("link", { name: "Errands" })[0]!;
    expect(errands.getAttribute("href")).toBe("/?tags=and%28errands%29");
    expect(
      screen
        .getAllByRole("link", { name: "Settings" })[0]!
        .getAttribute("href"),
    ).toBe("/settings?tags=and%28home%29");
    // A new tab is the link's own business, and the page stays where it is.
    fireEvent.click(errands, { metaKey: true });
    expect(onGo).not.toHaveBeenCalled();
  });

  it("pressing a group asks for its tags and nothing else", async () => {
    const onGo = vi.fn();
    mount(<Nav location={at(["home"])} onGo={onGo} />);
    await waitFor(() => screen.getAllByRole("link", { name: "Errands" }));
    fireEvent.click(screen.getAllByRole("link", { name: "Errands" })[0]!);
    expect(onGo).toHaveBeenCalledWith({
      route: { name: "list" },
      filters: { project: "", tags: ["errands"], view: "todo", q: "" },
    });
  });

  /**
   * The lit ground is the row's, not the name's. On the name it stopped short of the pencil,
   * which then sat outside the thing it edits with a strip of rail between them.
   */
  it("lights the whole row, pencil included", async () => {
    mount(<Nav location={at(["work", "proxio"])} onGo={vi.fn()} />);
    await screen.findAllByRole("link", { name: "Deep work" });
    // The rail's own, not the sheet's copy of it.
    const name = [...rail().querySelectorAll("a")].find(
      (b) => b.textContent === "Deep work",
    )!;
    const row = name.parentElement!;

    expect(row.className).toContain("bg-shade");
    expect(name.className).not.toContain("bg-shade");
    expect(
      row.querySelector('button[aria-label="Edit Deep work"]'),
    ).not.toBeNull();
  });

  /** What it was showing went with it, so the list goes too; one not on screen moves alone. */
  it("follows a group moved while it is the one on screen", async () => {
    const move = async (tags: string[]) => {
      const onGo = vi.fn();
      const view = mount(<Nav location={at(tags)} onGo={onGo} />);
      fireEvent.click(
        (await screen.findAllByRole("button", { name: "Edit Errands" }))[0]!,
      );
      fireEvent.click(await screen.findByRole("button", { name: "Move" }));
      // The picker's pill, not the rail's row of the same name.
      const pill = screen
        .getAllByRole("button", { name: "Garden" })
        .find((b) => b.hasAttribute("aria-pressed"))!;
      fireEvent.click(pill);
      // Moved, and the dialog shut behind it.
      await waitFor(() =>
        expect(screen.queryByRole("button", { name: "Move" })).toBeNull(),
      );
      view.unmount();
      return onGo;
    };

    expect(await move(["errands"])).toHaveBeenCalledWith({
      route: { name: "list" },
      filters: { project: "garden", tags: ["errands"], view: "todo", q: "" },
    });
    expect(await move([])).not.toHaveBeenCalled();
  });

  /** On a phone the rail is folded away, so the bar above the list says where it is. */
  it("names the project, and the group when one is lit, in the phone's bar", async () => {
    const first = mount(<Nav location={at(["errands"])} onGo={vi.fn()} />);
    expect(await header("Main • Errands")).toBeDefined();
    first.unmount();

    mount(<Nav location={at([], "garden")} onGo={vi.fn()} />);
    expect(await header("Garden")).toBeDefined();
  });

  /** The live in the rail's text color, the stale faded, a zero left out, and past nine just "9+". */
  it("counts what each group holds still to do", async () => {
    mount(<Nav location={at([])} onGo={vi.fn()} />);
    const [errands] = await screen.findAllByRole("link", { name: "Errands" });
    await waitFor(() => expect(errands!.textContent).toBe("Errands29+"));
    const counts = errands!.querySelector("[title]")!;
    expect(counts.getAttribute("title")).toBe("2 fresh, 12 over a month old");
    expect(
      [...counts.children].map((n) => [n.textContent, n.className]),
    ).toEqual([
      ["2", "text-muted"],
      ["9+", "text-accent/60"],
    ]);
    const [deep] = screen.getAllByRole("link", { name: "Deep work" });
    expect(deep!.textContent).toBe("Deep work");
  });

  /** A phone sends the release's click to the row under the finger, not the one carried. */
  it("opens nothing when a group is dropped on another", async () => {
    Element.prototype.setPointerCapture = vi.fn();
    const onGo = vi.fn();
    mount(<Nav location={at([])} onGo={onGo} />);
    const [carried] = await screen.findAllByRole("link", { name: "Deep work" });
    const [under] = screen.getAllByRole("link", { name: "Errands" });
    const was = document.elementFromPoint;
    document.elementFromPoint = () => under!;

    fireEvent.pointerDown(carried!, { clientX: 0, clientY: 0, pointerId: 1 });
    fireEvent.pointerMove(carried!, { clientX: 0, clientY: 40, pointerId: 1 });
    fireEvent.pointerUp(carried!, { pointerId: 1 });
    fireEvent.click(under!);
    document.elementFromPoint = was;

    expect(onGo).not.toHaveBeenCalled();
    // And the next press is a press again.
    fireEvent.pointerDown(under!, { clientX: 0, clientY: 0, pointerId: 2 });
    fireEvent.click(under!);
    expect(onGo).toHaveBeenCalledTimes(1);
  });

  /** On a phone, opening the project closed the sheet, and the group was a second trip. */
  it("unfolds another project's groups without opening it", async () => {
    const onGo = vi.fn();
    mount(<Nav location={at([])} onGo={onGo} />);
    await within(rail()).findAllByRole("link", { name: "Errands" });
    fireEvent.click(
      within(rail()).getByRole("button", { name: "Show Garden's groups" }),
    );
    const errands = await waitFor(() => {
      const found = within(rail()).getAllByRole("link", { name: "Errands" });
      expect(found).toHaveLength(2);
      return found;
    });
    expect(onGo).not.toHaveBeenCalled();
    // The second is Garden's, and it opens Garden with its tags lit.
    fireEvent.click(errands[1]!);
    expect(onGo).toHaveBeenCalledWith({
      route: { name: "list" },
      filters: { project: "garden", tags: ["errands"], view: "todo", q: "" },
    });
    // Lit only in the project on screen, which Garden is not yet.
    expect(errands[1]!.getAttribute("aria-current")).toBeNull();
  });

  it("folds the open project's groups away", async () => {
    mount(<Nav location={at([])} onGo={vi.fn()} />);
    await within(rail()).findAllByRole("link", { name: "Errands" });
    const fold = within(rail()).getByRole("button", {
      name: "Hide Main's groups",
    });
    expect(fold.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(fold);
    expect(within(rail()).queryByRole("link", { name: "Errands" })).toBeNull();
    expect(
      within(rail())
        .getByRole("button", { name: "Show Main's groups" })
        .getAttribute("aria-expanded"),
    ).toBe("false");
  });

  /** A row that carried on the first move was a rail a finger could not scroll. */
  it("lets a finger scroll the rail, and carries a row it holds", async () => {
    Element.prototype.setPointerCapture = vi.fn();
    mount(<Nav location={at([])} onGo={vi.fn()} />);
    const [carried] = await within(rail()).findAllByRole("link", {
      name: "Deep work",
    });
    const [under] = within(rail()).getAllByRole("link", { name: "Errands" });
    const was = document.elementFromPoint;
    document.elementFromPoint = () => under!;
    const row = carried!.parentElement!;
    const finger = { pointerType: "touch", pointerId: 1 };
    vi.useFakeTimers();
    try {
      // Moved at once: a scroll, so nothing is carried, now or when the hold would be up.
      fireEvent.pointerDown(carried!, { ...finger, clientX: 0, clientY: 0 });
      fireEvent.pointerMove(carried!, { ...finger, clientX: 0, clientY: 40 });
      act(() => vi.advanceTimersByTime(500));
      expect(row.className).not.toContain("opacity-40");
      expect(fireEvent.touchMove(carried!, { cancelable: true })).toBe(true);
      fireEvent.pointerCancel(carried!, finger);

      // Held, it carries without moving; Android's long-press menu does not get it.
      fireEvent.pointerDown(carried!, { ...finger, clientX: 0, clientY: 0 });
      expect(fireEvent.contextMenu(carried!)).toBe(false);
      act(() => vi.advanceTimersByTime(400));
      expect(row.className).toContain("opacity-40");
      // And the rail holds still under it: the row's own listener, there from the start.
      expect(fireEvent.touchMove(carried!, { cancelable: true })).toBe(false);
      fireEvent.pointerMove(carried!, { ...finger, clientX: 0, clientY: 40 });
      fireEvent.pointerUp(carried!, finger);
    } finally {
      vi.useRealTimers();
      document.elementFromPoint = was;
    }
    await waitFor(() =>
      expect(vi.mocked(putGroupsOrder)).toHaveBeenCalledWith("", {
        ids: ["gr_2", "gr_1"],
      }),
    );
    // A mouse's right click is still the link's menu.
    fireEvent.pointerDown(carried!, { pointerType: "mouse", pointerId: 2 });
    expect(fireEvent.contextMenu(carried!)).toBe(true);
  });

  /** On a touch screen a pencil on every row was a rail about editing: Edit, then the row. */
  it("opens a row's editor rather than its list in Edit", async () => {
    const onGo = vi.fn();
    mount(<Nav location={at([])} onGo={onGo} />);
    const errands = () => within(rail()).getByRole("link", { name: "Errands" });
    await within(rail()).findByRole("link", { name: "Errands" });
    // No pencils where there is no pointer, and no Edit where there is one.
    expect(
      within(rail()).getByRole("button", { name: "Edit Errands" }).className,
    ).toContain("pointer-coarse:hidden");
    const edit = within(rail()).getByRole("button", { name: "Edit" });
    expect(edit.className).toContain("pointer-fine:hidden");

    expect(errands().querySelector("svg")).toBeNull();
    fireEvent.click(edit);
    expect(errands().getAttribute("aria-haspopup")).toBe("dialog");
    // A pencil before the name says what a press does now.
    expect(errands().firstElementChild?.tagName).toBe("svg");
    fireEvent.click(errands());
    expect(await screen.findByRole("heading", { name: "Group" })).toBeDefined();
    expect(onGo).not.toHaveBeenCalled();
    fireEvent.click(within(rail()).getByRole("link", { name: "Garden" }));
    expect(
      await screen.findByRole("heading", { name: "Edit project" }),
    ).toBeDefined();
    expect(onGo).not.toHaveBeenCalled();

    // Done, and a press is a way to the list again.
    fireEvent.click(within(rail()).getByRole("button", { name: "Done" }));
    fireEvent.click(errands());
    expect(onGo).toHaveBeenCalledTimes(1);
  });

  /** The tokens' page, at the foot beside Settings rather than a section inside it. */
  it("has Access at the foot, above Settings", async () => {
    mount(<Nav location={at([])} onGo={vi.fn()} />);
    const access = await within(rail()).findByRole("link", { name: "Access" });
    expect(access.getAttribute("href")).toBe("/access");
    const links = within(rail())
      .getAllByRole("link")
      .map((a) => a.textContent);
    expect(links.indexOf("Access")).toBe(links.indexOf("Settings") - 1);
  });

  it("gives projects a pencil, and has no All", async () => {
    mount(<Nav location={at([])} onGo={vi.fn()} />);
    await waitFor(() => screen.getAllByRole("button", { name: "Edit Main" }));
    expect(
      screen.getAllByRole("button", { name: "Edit Garden" }),
    ).toBeDefined();
    expect(screen.queryByRole("button", { name: "All" })).toBeNull();
  });
});
