import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { qk } from "@app/api/keys";
import type { Status, Task, TaskDetail } from "@app/api/types";
import { App } from "@app/islands/app/App";
import { mount, settle } from "@app/test/harness";

/** The server: two tasks, whose status and tags a test changes as an agent would. */
let tasks: Pick<Task, "id" | "title" | "status" | "tags">[];

vi.mock("@app/islands/app/Nav", () => ({ Nav: () => null }));
vi.mock("@app/api/live", () => ({ useLive: () => {} }));
vi.mock("@app/api/build", () => ({ useBehind: () => false }));
vi.mock("@app/api/actions/projects", () => ({
  getProjects: () =>
    Promise.resolve({
      projects: [{ id: "pj_1", name: "Main", slug: "main", default: true }],
    }),
}));
vi.mock("@app/api/actions/groups", () => ({
  getGroups: () => Promise.resolve({ groups: [] }),
}));
vi.mock("@app/api/actions/tags", () => ({
  getTags: () =>
    Promise.resolve({
      tags: [
        { id: "tg_1", slug: "garden" },
        { id: "tg_2", slug: "kitchen" },
      ],
    }),
}));
vi.mock("@app/api/actions/tasks", () => ({
  getTasks: ({ status, tags }: { status: Status; tags: string }) => {
    const found = tasks
      .filter((t) => t.status === status)
      .filter((t) => !tags || t.tags.some((tag) => tags.includes(tag)))
      .map(whole);
    return Promise.resolve({ tasks: found, total: found.length });
  },
  getTasksById: (id: string) => {
    const task = tasks.find((t) => t.id === id);
    return task
      ? Promise.resolve(whole(task))
      : Promise.reject(new Error("not found"));
  },
}));

const whole = (task: (typeof tasks)[number]): TaskDetail => ({
  project: "main",
  description: "",
  priority: 0,
  pinned: false,
  color: "",
  created_at: 1,
  updated_at: 1,
  poked_at: 1,
  done_at: null,
  deleted_at: null,
  snoozed_until: null,
  mentions: [],
  mentioned_by: [],
  comments: [],
  ...task,
});

globalThis.IntersectionObserver ??= class {
  observe() {}
  disconnect() {}
} as unknown as typeof IntersectionObserver;

beforeEach(() => {
  window.history.replaceState(null, "", "/?tags=and%28garden%29");
  tasks = [
    { id: "8qw4tz9k", title: "Rake", status: "todo", tags: ["garden"] },
    { id: "2m7xk3pd", title: "Weed", status: "todo", tags: ["garden"] },
  ];
});

const segments = () => screen.queryByRole("group", { name: "Which list" });
const pick = async (title: string) => {
  const row = (await screen.findByText(title)).closest("[data-task]")!;
  fireEvent.click(row.querySelector('input[type="checkbox"]')!);
};

describe("a pick whose task changes somewhere else", () => {
  it("is let go once it is finished, and picking ends with the last", async () => {
    const { client } = mount(<App />);
    await pick("Rake");
    await pick("Weed");
    expect(screen.getByText(/selected/).textContent).toContain("2");
    expect(segments()).toBeNull();

    tasks[0]!.status = "done";
    await client.invalidateQueries({ queryKey: qk.tasks });
    await waitFor(() =>
      expect(screen.getByText(/selected/).textContent).toContain("1"),
    );

    tasks[1]!.status = "done";
    await client.invalidateQueries({ queryKey: qk.tasks });
    await waitFor(() => expect(segments()).not.toBeNull());
    expect(screen.queryByText(/selected/)).toBeNull();
  });

  it("is still picked when only its tags changed", async () => {
    const { client } = mount(<App />);
    await pick("Rake");
    tasks[0]!.tags = ["kitchen"];
    await client.invalidateQueries({ queryKey: qk.tasks });
    await waitFor(() => expect(screen.queryByText("Rake")).toBeNull());
    await settle();
    expect(screen.getByText(/selected/).textContent).toContain("1");
  });
});

describe("an empty list", () => {
  it("leads to the done one while picking, which ends it", async () => {
    tasks[1] = { ...tasks[1]!, status: "done", tags: ["kitchen"] };
    mount(<App />);
    await pick("Rake");
    // On to the other tag, where everything is done.
    fireEvent.click(screen.getByRole("button", { name: /garden/ }));
    fireEvent.click(screen.getByRole("button", { name: /kitchen/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Show done" }));

    expect(await screen.findByText("Weed")).toBeTruthy();
    expect(segments()).not.toBeNull();
    expect(screen.queryByText(/selected/)).toBeNull();
  });

  it("leaves that to the segments when not picking", async () => {
    tasks = [];
    mount(<App />);
    expect(await screen.findByText(/Nothing matched/)).toBeTruthy();
    expect(segments()).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Show done" })).toBeNull();
  });
});
