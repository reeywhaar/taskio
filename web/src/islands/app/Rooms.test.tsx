import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  deleteRoom,
  getRoomMessages,
  patchRoom,
  postQuestionDismiss,
  postRoom,
  postRoomClear,
  postRoomInvite,
  postRoomMessage,
  postRoomRead,
} from "@app/api/actions/rooms";
import { postAssets } from "@app/api/actions/assets";
import { deleteTokensById, patchTokensById } from "@app/api/actions/tokens";
import type { Room, RoomMessage, Token } from "@app/api/types";
import { ApiError } from "@app/api/transport";
import { Rooms } from "@app/islands/app/Rooms";
import { keepUnsentOf } from "@app/outbox";
import type { Location } from "@app/islands/app/route";
import { mount } from "@app/test/harness";

const PLANNING = "rm_01kc0000000000000000000001";
const DONE = "rm_01kc0000000000000000000002";

let rooms: Room[] = [];
let messages: RoomMessage[] = [];
let tokens: Token[] = [];

vi.mock("@app/api/actions/assets", () => ({ postAssets: vi.fn() }));
vi.mock("@app/api/actions/tags", () => ({
  getTags: () => Promise.resolve({ tags: [] }),
}));
vi.mock("@app/api/actions/tasks", () => ({
  getTasksById: (id: string) =>
    Promise.resolve({
      id,
      title: "Water the plants",
      description: "Twice a week.",
      project: "garden",
      status: "todo",
      priority: 0,
      color: "",
      tags: [],
      comments: [],
      mentions: [],
      mentioned_by: [],
      created_at: 1_800_000_000,
      updated_at: 1_800_000_000,
    }),
}));
vi.mock("@app/api/actions/auth", () => ({
  getAuthMe: () => Promise.resolve({ username: "misha" }),
}));
vi.mock("@app/api/actions/projects", () => ({
  getProjects: () =>
    Promise.resolve({
      projects: [
        { id: "p_1", name: "Main", slug: "main", default: true },
        { id: "p_2", name: "Garden", slug: "garden", default: false },
      ],
    }),
}));
vi.mock("@app/api/actions/groups", () => ({
  getGroups: (project: string) =>
    Promise.resolve({
      groups:
        project === "main"
          ? [
              { id: "g_1", name: "Kitchen", tags: ["kitchen", "repair"] },
              { id: "g_2", name: "Books", tags: ["reading"] },
            ]
          : [],
    }),
}));
vi.mock("@app/api/actions/tokens", () => ({
  getTokens: () => Promise.resolve({ tokens }),
  deleteTokensById: vi.fn(() => Promise.resolve()),
  patchTokensById: vi.fn(() => Promise.resolve({})),
}));

vi.mock("@app/api/actions/rooms", () => ({
  getRooms: () => Promise.resolve({ rooms }),
  // Ten at a time: a hundred is a long time to draw here.
  getRoomMessages: vi.fn(
    (_: string, where: { after: number } | { before: number }) => {
      if ("after" in where)
        return Promise.resolve({
          messages: messages.filter((m) => m.id > where.after),
        });
      const all = messages.filter((m) => !where.before || m.id < where.before);
      return Promise.resolve({
        messages: all.slice(-10),
        more: all.length > 10,
      });
    },
  ),
  postRoom: vi.fn(({ title }: { title: string }) =>
    Promise.resolve({ ...room(PLANNING, title), title }),
  ),
  patchRoom: vi.fn(() => Promise.resolve({})),
  deleteRoom: vi.fn(() => Promise.resolve()),
  postRoomMessage: vi.fn(),
  postRoomRead: vi.fn(() => Promise.resolve()),
  postRoomClear: vi.fn(),
  postQuestionDismiss: vi.fn(),
  postRoomInvite: vi.fn(() =>
    Promise.resolve({
      url: "https://taskio.example.com/access/xyz",
      token: "65a106afd2d3",
      expires_at: 1_800_000_300,
    }),
  ),
}));

const room = (id: string, title: string, closed = false): Room => ({
  id,
  title,
  note: "",
  status: closed ? "closed" : "active",
  created_at: 1_800_000_000,
  closed_at: closed ? 1_800_000_100 : null,
  last_at: null,
  unread: 0,
  access: [],
});

const say = (id: number, body: string): RoomMessage => ({
  id,
  author: "judge",
  agent: true,
  body,
  created_at: 1_800_000_030,
});

const at = (route: Location["route"]): Location => ({
  route,
  filters: { project: "", tags: [], view: "todo", q: "" },
});

/** An upload that lands, or fails, when the test says. */
function upload() {
  let land!: (asset: object) => void;
  let fail!: (err: Error) => void;
  vi.mocked(postAssets).mockReturnValueOnce(
    new Promise((resolve, reject) => {
      land = resolve as typeof land;
      fail = reject;
    }),
  );
  return {
    land: (asset: object) => land(asset),
    fail: (e: Error) => fail(e),
  };
}
const paste = (box: HTMLElement, name: string) =>
  fireEvent.paste(box, {
    clipboardData: { files: [new File(["x"], name, { type: "image/png" })] },
  });
/** A message the server takes: it is among the room's from then on, under its key. */
const taken = (_: string, body: string, key: string) => {
  const id = (messages.at(-1)?.id ?? 0) + 1;
  const sent = { ...say(id, body), author: "misha", agent: false, key };
  messages = [...messages, sent];
  return Promise.resolve(sent);
};
/** What was sent and to where, whatever it was called. */
const sent = () =>
  vi.mocked(postRoomMessage).mock.calls.map((call) => call.slice(0, 2));
const answer = (name: string) => screen.getByRole("button", { name });
const lit = () =>
  screen
    .queryAllByRole("button", { pressed: true })
    .map((button) => button.textContent);
/** The number of the first message drawn. */
const topmost = () =>
  document.querySelector<HTMLElement>("[data-message]")?.dataset.message;
const pill = (name: string) => screen.findByRole("button", { name });
/** Gives the room a note in place of the one it has. */
const writeNote = async (note: string) => {
  fireEvent.click(screen.getByRole("button", { name: "Edit room" }));
  const box = screen.getByLabelText(
    "Note for the agents",
  ) as HTMLTextAreaElement;
  expect(box.value).toBe("Link it.");
  fireEvent.change(box, { target: { value: note } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
};
/** The number of the message that was gone to. */
const wentTo = () =>
  document.querySelector<HTMLElement>(".flash")?.dataset.message;
const dismiss = async () =>
  fireEvent.click(await screen.findByRole("button", { name: "Dismiss" }));
const oneQuestion = () =>
  screen.queryByRole("button", { name: "1 unanswered question" });
const pressSend = () =>
  fireEvent.click(screen.getByRole("button", { name: "Send" }));

describe("Rooms", () => {
  beforeEach(() => {
    localStorage.clear();
    keepUnsentOf([]);
    vi.mocked(postRoomMessage).mockReset().mockImplementation(taken);
    rooms = [room(PLANNING, "Planning"), room(DONE, "Done with", true)];
    tokens = [];
    messages = [
      {
        id: 1,
        author: "misha",
        agent: false,
        body: "Where are we?",
        created_at: 1_800_000_010,
      },
      {
        id: 2,
        author: "builder",
        agent: true,
        body: "Tests pass. **Ready** for a look.",
        created_at: 1_800_000_020,
      },
    ];
  });

  it("lists the open rooms, and the closed apart", async () => {
    const onGo = vi.fn();
    mount(<Rooms location={at({ name: "rooms" })} onGo={onGo} />);
    fireEvent.click(await screen.findByRole("button", { name: /^Planning/ }));
    expect(onGo).toHaveBeenCalledWith(at({ name: "room", id: PLANNING }));
    expect(screen.getByRole("heading", { name: "Closed" })).toBeDefined();
    expect(screen.getByRole("button", { name: /^Done with/ })).toBeDefined();
  });

  it("closes an open room from the list, and deletes a closed one once asked", async () => {
    const onGo = vi.fn();
    mount(<Rooms location={at({ name: "rooms" })} onGo={onGo} />);
    fireEvent.click(
      await screen.findByRole("button", { name: "Close Planning" }),
    );
    await waitFor(() =>
      expect(patchRoom).toHaveBeenCalledWith(PLANNING, { status: "closed" }),
    );
    expect(
      screen.queryByRole("button", { name: "Delete Planning" }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Close Done with" }),
    ).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Delete Done with" }));
    const dialog = await screen.findByRole("dialog");
    expect(deleteRoom).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(deleteRoom).toHaveBeenCalledWith(DONE));
    // Neither opens the room it is on.
    expect(onGo).not.toHaveBeenCalled();
  });

  it("makes a room by its title and opens it", async () => {
    const onGo = vi.fn();
    mount(<Rooms location={at({ name: "rooms" })} onGo={onGo} />);
    fireEvent.click(await screen.findByRole("button", { name: "Create room" }));
    const create = screen.getByRole("button", { name: "Create" });
    expect((create as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Release" },
    });
    fireEvent.click(create);
    await waitFor(() =>
      expect(postRoom).toHaveBeenCalledWith({ title: "Release" }),
    );
    await waitFor(() =>
      expect(onGo).toHaveBeenCalledWith(at({ name: "room", id: PLANNING })),
    );
  });

  it("reads a room, and says something in it", async () => {
    mount(
      <Rooms location={at({ name: "room", id: PLANNING })} onGo={vi.fn()} />,
    );
    // Markdown, as a comment is, signed, and said by an agent or not.
    expect((await screen.findByText("Ready")).tagName).toBe("STRONG");
    expect(screen.getByText("builder")).toBeDefined();
    expect(screen.getAllByText("agent")).toHaveLength(1);

    const box = screen.getByRole("textbox", { name: "Message" });
    fireEvent.change(box, { target: { value: "On it." } });
    fireEvent.keyDown(box, { key: "Enter", metaKey: true });
    await waitFor(() =>
      expect(
        screen.getByText("On it.").closest("[data-message]"),
      ).not.toBeNull(),
    );
    expect(sent()).toEqual([[PLANNING, "On it."]]);
    expect((box as HTMLTextAreaElement).value).toBe("");
    expect(screen.queryByText("sending…")).toBeNull();
  });

  it("lists who is in the room and what each is doing or when it was heard from, and drops one", async () => {
    const now = Date.now() / 1000;
    const agent = (id: string, more: Partial<Token>) =>
      ({ id, label: id, room: PLANNING, revoked_at: null, ...more }) as Token;
    tokens = [
      agent("builder", { last_used_at: now - 20 }),
      agent("judge", { last_used_at: now - 300 }),
      agent("taskio", {
        last_used_at: now - 5,
        status: "fixing the tests",
        status_at: now - 240,
      }),
      agent("late", { last_used_at: null }),
      agent("elsewhere", { room: DONE, last_used_at: now }),
      agent("let go", { revoked_at: now, last_used_at: now }),
    ];
    mount(
      <Rooms location={at({ name: "room", id: PLANNING })} onGo={vi.fn()} />,
    );
    await screen.findByRole("button", { name: "Drop builder" });
    const list = screen.getByRole("list", { name: "Agents" });
    expect(
      within(list)
        .getAllByRole("listitem")
        .map((item) => item.textContent.trim()),
    ).toEqual([
      "latenot joined yetreinvite",
      "taskiofixing the tests4m",
      "judgeaway5mpokereinvite",
      "builderlisteningnow",
      "Invite agent",
    ]);

    fireEvent.click(within(list).getByRole("button", { name: "Drop judge" }));
    await waitFor(() => expect(deleteTokensById).toHaveBeenCalled());
    expect(vi.mocked(deleteTokensById).mock.calls[0]![0]).toBe("judge");
  });

  it("pokes an agent, and says when it has not answered", async () => {
    const now = Math.floor(Date.now() / 1000);
    const agent = (id: string, more: Partial<Token>) =>
      ({
        id,
        label: id,
        room: PLANNING,
        revoked_at: null,
        last_used_at: now,
        ...more,
      }) as Token;
    const asked = (id: number, name: string, before: number): RoomMessage => ({
      id,
      author: "misha",
      agent: false,
      body: `@${name}, are you here?`,
      created_at: now - before,
    });
    tokens = [
      agent("silent", { last_used_at: now - 4000 }),
      agent("stuck", { status: "fixing the tests", status_at: now - 900 }),
      agent("judge", {}),
      agent("gone", { last_used_at: now - 4000 }),
      agent("busy", { status: "reading", status_at: now - 100 }),
      agent("fresh", {}),
      agent("long ago", {}),
    ];
    messages = [
      asked(11, "long ago", 4000),
      asked(12, "silent", 200),
      asked(13, "stuck", 200),
      asked(14, "judge", 200),
      asked(15, "busy", 200),
      say(16, "Here."),
      asked(17, "fresh", 5),
    ];
    mount(
      <Rooms location={at({ name: "room", id: PLANNING })} onGo={vi.fn()} />,
    );
    await screen.findByRole("button", { name: "Drop silent" });
    const list = screen.getByRole("list", { name: "Agents" });
    await waitFor(() =>
      expect(
        within(list)
          .getAllByRole("listitem")
          .map((item) => item.textContent.trim()),
      ).toEqual([
        "long agolisteningnow",
        "freshpokednow",
        "busyreading1m",
        "goneaway1hpokereinvite",
        "judgelisteningnow",
        "stuckno answer3mreinvite",
        "silentno answer3mreinvite",
        "Invite agent",
      ]),
    );

    fireEvent.click(within(list).getByRole("button", { name: "Poke gone" }));
    await waitFor(() =>
      expect(sent()).toEqual([[PLANNING, "@gone, are you here?"]]),
    );
  });

  it("renames a room from the title it has", async () => {
    mount(
      <Rooms location={at({ name: "room", id: PLANNING })} onGo={vi.fn()} />,
    );
    // On a phone, from the menu: the same three as stand on the line of a wide window, and the
    // agents, which stand there too.
    fireEvent.click(await screen.findByRole("button", { name: "More" }));
    expect(
      screen.getAllByRole("menuitem").map((item) => item.textContent),
    ).toEqual(["Access 0", "Edit", "Clear…", "Close", "Delete…"]);
    fireEvent.click(screen.getByRole("menuitem", { name: "Edit" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    fireEvent.click(screen.getByRole("button", { name: "Edit room" }));
    const title = screen.getByLabelText("Title") as HTMLInputElement;
    expect(title.value).toBe("Planning");
    fireEvent.change(title, { target: { value: "Planning, spring" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(patchRoom).toHaveBeenCalledWith(PLANNING, {
        title: "Planning, spring",
      }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("keeps a note for the agents, and says in the room that it changed", async () => {
    const agent = (id: string, label: string) =>
      ({ id, label, room: PLANNING, revoked_at: null }) as Token;
    tokens = [agent("65a106afd2d3", "judge")];
    rooms = [{ ...room(PLANNING, "Planning"), note: "Link it." }];
    vi.mocked(patchRoom).mockImplementation((id, body) =>
      Promise.resolve({ ...rooms[0]!, id, note: body.note?.trim() ?? "" }),
    );
    mount(
      <Rooms location={at({ name: "room", id: PLANNING })} onGo={vi.fn()} />,
    );
    await pill("Drop judge");
    await writeNote("Link it.\n@judge pushes. ");
    expect(patchRoom).toHaveBeenLastCalledWith(PLANNING, {
      title: "Planning",
      note: "Link it.\n@judge pushes. ",
    });
    await waitFor(() =>
      expect(sent()).toEqual([
        [PLANNING, "The room's note changed:\n\n> Link it.\n> @judge pushes."],
      ]),
    );
    // Taken away, that is said too; left as it was, nothing is.
    await writeNote("");
    await waitFor(() =>
      expect(sent().at(-1)?.[1]).toBe("The room's note was removed."),
    );
    await writeNote("Link it.");
    expect(patchRoom).toHaveBeenLastCalledWith(PLANNING, { title: "Planning" });
    expect(sent()).toHaveLength(2);
  });

  it("says under a message which of those it is for have not seen it", async () => {
    const now = Math.floor(Date.now() / 1000);
    const seen = (label: string, ago: number | null, more = {}) =>
      ({
        id: label,
        label,
        room: PLANNING,
        revoked_at: null,
        last_used_at: ago === null ? null : now - ago,
        ...more,
      }) as Token;
    tokens = [
      seen("gone", 2 * 86400),
      seen("new", null),
      seen("busy", 3600, { status: "building", status_at: now - 900 }),
      seen("back", 5),
      seen("near", 630),
    ];
    messages = [
      {
        ...say(1, "@gone @new @busy @back @near, look"),
        author: "misha",
        agent: false,
        created_at: now - 600,
        for: ["gone", "new", "busy", "back", "near"],
      },
      { ...say(2, "Anybody?"), author: "misha", agent: false, created_at: now },
      { ...say(3, "@gone, and you?"), created_at: now, for: ["gone"] },
    ];
    mount(
      <Rooms location={at({ name: "room", id: PLANNING })} onGo={vi.fn()} />,
    );
    await screen.findByText("gone has not seen this. Last here 2 days ago.");
    // As they were let in, which is the other way round from the list of tokens.
    expect(screen.getAllByText(/has not/).map((p) => p.textContent)).toEqual([
      "new has not joined yet.",
      "gone has not seen this. Last here 2 days ago.",
    ]);
  });

  it("puts a picture in the text, as a task does, and sends it once it is up", async () => {
    const shot = upload();
    mount(
      <Rooms location={at({ name: "room", id: PLANNING })} onGo={vi.fn()} />,
    );
    const box = (await screen.findByRole("textbox", {
      name: "Message",
    })) as HTMLTextAreaElement;
    paste(box, "shot.png");
    await waitFor(() => expect(box.value).toContain("uploading-"));
    pressSend();
    // Out of the box, and in the conversation without waiting for it.
    expect(await screen.findByText(/Uploading shot.png/)).toBeDefined();
    expect(postRoomMessage).not.toHaveBeenCalled();

    shot.land({ url: "/api/assets/a_1", image: true });
    await waitFor(() =>
      expect(sent()).toEqual([[PLANNING, "![shot.png](/api/assets/a_1)"]]),
    );
    expect(box.value).toBe("");
  });

  it("sends nothing when the picture was all there was and it failed", async () => {
    const shot = upload();
    mount(
      <Rooms location={at({ name: "room", id: PLANNING })} onGo={vi.fn()} />,
    );
    const box = await screen.findByRole("textbox", { name: "Message" });
    paste(box, "shot.png");
    await waitFor(() =>
      expect((box as HTMLTextAreaElement).value).toContain("uploading-"),
    );
    pressSend();
    shot.fail(new Error("Out of storage."));
    expect(await screen.findByText(/nothing else to send/)).toBeDefined();
    expect(postRoomMessage).not.toHaveBeenCalled();
    // There is nothing in it to send again or to change.
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(screen.queryByText("not sent")).toBeNull();
    expect(screen.queryByRole("button", { name: "Resend" })).toBeNull();
  });

  it("answers a message by its number, one at a time, keeping what is typed", async () => {
    mount(
      <Rooms location={at({ name: "room", id: PLANNING })} onGo={vi.fn()} />,
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "Reply to builder" }),
    );
    const box = screen.getByRole("textbox", {
      name: "Message",
    }) as HTMLTextAreaElement;
    await waitFor(() => expect(box.value).toBe("[[reply-to: @2]]\n"));
    expect(document.activeElement).toBe(box);
    // There is nothing said yet.
    const send = screen.getByRole("button", { name: "Send" });
    expect((send as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(box, { target: { value: "[[reply-to: @2]]\nLooking." } });
    expect((send as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Reply to misha" }));
    await waitFor(() => expect(box.value).toBe("[[reply-to: @1]]\nLooking."));
  });

  it("puts an agent's name in the box when it is pressed, where the caret is", async () => {
    tokens = [
      {
        id: "judge",
        label: "judge",
        room: PLANNING,
        revoked_at: null,
        last_used_at: Date.now() / 1000,
      } as Token,
    ];
    mount(
      <Rooms location={at({ name: "room", id: PLANNING })} onGo={vi.fn()} />,
    );
    const name = await screen.findByRole("button", { name: "Mention judge" });
    const box = screen.getByRole("textbox", {
      name: "Message",
    }) as HTMLTextAreaElement;
    fireEvent.click(name);
    await waitFor(() => expect(box.value).toBe("@judge "));
    expect(document.activeElement).toBe(box);

    // Between words, and apart from them. The name on what an agent said does the same.
    fireEvent.change(box, { target: { value: "Ask about it" } });
    box.setSelectionRange(3, 3);
    fireEvent.click(await screen.findByRole("button", { name: "builder" }));
    await waitFor(() => expect(box.value).toBe("Ask @builder about it"));

    // From the menu on a phone as well, which shuts for it.
    const more = screen.getByRole("button", { name: "More" });
    fireEvent.click(more);
    box.setSelectionRange(box.value.length, box.value.length);
    fireEvent.click(
      within(more.parentElement!).getByRole("button", {
        name: "Mention judge",
      }),
    );
    await waitFor(() =>
      expect(box.value).toBe("Ask @builder about it @judge "),
    );
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(box);
  });

  it("draws what a message answers, and says when it is gone", async () => {
    messages = [
      ...messages,
      say(3, "[[reply-to: @2]]\nLooking."),
      say(4, "[[reply-to: @3]]\nAnd?"),
      say(5, "[[reply-to: @99]]\nWhat was that?"),
      say(6, "[[reply-to: @1]]"),
    ];
    mount(
      <Rooms location={at({ name: "room", id: PLANNING })} onGo={vi.fn()} />,
    );
    const first = await screen.findByTitle("Go to @2");
    expect(first.textContent).toBe("builder Tests pass. Ready for a look.");
    // What that one answered is not part of what it says.
    expect(screen.getByTitle("Go to @3").textContent).toBe("judge Looking.");
    expect(screen.getByText("@99 is gone")).toBeDefined();
    // An answer with no words says nothing of its own, and not that it lacks a description.
    expect(screen.getByTitle("Go to @1")).toBeDefined();
    expect(screen.queryByText(/No description/)).toBeNull();
    // The shortcode is drawn, and not shown as well.
    expect(screen.queryByText(/reply-to/)).toBeNull();
  });

  it("keeps what was typed for when the room is opened again", async () => {
    const open = async (id: string) => {
      const { unmount } = mount(
        <Rooms location={at({ name: "room", id })} onGo={vi.fn()} />,
      );
      const box = await screen.findByRole("textbox", { name: "Message" });
      return { box: box as HTMLTextAreaElement, unmount };
    };
    rooms = [room(PLANNING, "Planning"), room(DONE, "Garden")];
    const first = await open(PLANNING);
    fireEvent.change(first.box, { target: { value: "Half a thought" } });
    first.unmount();
    // Each room its own.
    const other = await open(DONE);
    expect(other.box.value).toBe("");
    other.unmount();

    const again = await open(PLANNING);
    expect(again.box.value).toBe("Half a thought");
    // Sent, it is not half a thought, though the room was left while it was on its way.
    pressSend();
    again.unmount();
    await waitFor(() => expect(postRoomMessage).toHaveBeenCalledOnce());
    expect((await open(PLANNING)).box.value).toBe("");
  });

  it("does not offer again what was sent with a picture on its way", async () => {
    const shot = upload();
    let answered!: () => void;
    vi.mocked(postRoomMessage).mockReturnValueOnce(
      new Promise((resolve) => {
        answered = () => resolve({} as RoomMessage);
      }),
    );
    const view = async () => {
      const { unmount } = mount(
        <Rooms location={at({ name: "room", id: PLANNING })} onGo={vi.fn()} />,
      );
      const box = await screen.findByRole("textbox", { name: "Message" });
      return { box: box as HTMLTextAreaElement, unmount };
    };
    const first = await view();
    paste(first.box, "hat.png");
    await waitFor(() => expect(first.box.value).toContain("uploading-"));
    pressSend();
    // It lands, and the room is left before the message is answered.
    shot.land({ url: "/api/assets/a_hat", image: true });
    await waitFor(() => expect(postRoomMessage).toHaveBeenCalled());
    first.unmount();
    answered();
    await waitFor(() => expect(localStorage.length).toBe(0));
    expect((await view()).box.value).toBe("");
  });

  it("finishes a picture that lands after the room was left", async () => {
    const shot = upload();
    const view = () =>
      mount(
        <Rooms location={at({ name: "room", id: PLANNING })} onGo={vi.fn()} />,
      );
    const { unmount } = view();
    paste(await screen.findByRole("textbox", { name: "Message" }), "hat.png");
    unmount();
    view();
    const box = (await screen.findByRole("textbox", {
      name: "Message",
    })) as HTMLTextAreaElement;
    expect(box.value).toContain("uploading-");
    shot.land({ url: "/api/assets/a_hat", image: true });
    await waitFor(() =>
      expect(box.value).toBe("![hat.png](/api/assets/a_hat)"),
    );
  });

  it("sends the answer pressed, and lights the last one sent", async () => {
    const asked = "Keep the old one?\n[[answer: Yes]]\n[[answer: No]]";
    // The account's own offers nothing: nobody is there to press it.
    messages = [say(7, asked), { ...say(8, asked), agent: false }];
    mount(
      <Rooms location={at({ name: "room", id: PLANNING })} onGo={vi.fn()} />,
    );
    await screen.findByRole("button", { name: "Yes" });
    expect(answer("Yes").getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(answer("Yes"));
    // As it is pressed, and not once it has arrived.
    expect(lit()).toEqual(["Yes"]);
    await waitFor(() =>
      expect(sent()).toEqual([[PLANNING, "[[reply-to: @7]]\nYes"]]),
    );
    // Again is the same answer, and another takes its place.
    fireEvent.click(answer("Yes"));
    fireEvent.click(answer("No"));
    await waitFor(() => expect(lit()).toEqual(["No"]));
    await waitFor(() => expect(postRoomMessage).toHaveBeenCalledTimes(2));
  });

  it("counts the unanswered questions, and a press goes through them", async () => {
    // Twenty, of which the last ten are loaded: the first question is further up.
    messages = Array.from({ length: 20 }, (_, i) =>
      say(
        i + 1,
        [3, 12, 18].includes(i + 1)
          ? `Question ${i + 1}?\n[[answer: Yes ${i + 1}]]\n[[answer: No]]`
          : `Message ${i + 1}`,
      ),
    );
    rooms = [{ ...room(PLANNING, "Planning"), questions: [3, 12, 18] }];
    mount(
      <Rooms location={at({ name: "room", id: PLANNING })} onGo={vi.fn()} />,
    );
    const count = await screen.findByRole("button", {
      name: "3 unanswered questions",
    });
    for (const n of ["3", "12", "18", "3"]) {
      document
        .querySelectorAll(".flash")
        .forEach((row) => row.classList.remove("flash"));
      fireEvent.click(count);
      await waitFor(() => expect(wentTo()).toBe(n));
    }
    // Answered, it is one fewer at once, whenever the server says so.
    vi.mocked(postRoomMessage).mockReturnValue(new Promise(() => {}));
    fireEvent.click(answer("Yes 12"));
    expect(
      await screen.findByRole("button", { name: "2 unanswered questions" }),
    ).toBeDefined();
  });

  it("dismisses a question without a word, and puts it back when it could not", async () => {
    messages = [
      say(1, "Merge it?\n[[answer: Yes]]\n[[answer: No]]"),
      say(2, "Close it?\n[[answer: Do]]\n[[answer: Do not]]"),
    ];
    // The second one was answered.
    rooms = [{ ...room(PLANNING, "Planning"), questions: [1] }];
    let done!: () => void;
    let fail!: (why: Error) => void;
    vi.mocked(postQuestionDismiss).mockImplementation(
      () =>
        new Promise((resolve, reject) => {
          done = resolve;
          fail = reject;
        }),
    );
    mount(
      <Rooms location={at({ name: "room", id: PLANNING })} onGo={vi.fn()} />,
    );

    await dismiss();
    await waitFor(() => expect(oneQuestion()).toBeNull());
    expect(postQuestionDismiss).toHaveBeenLastCalledWith(PLANNING, 1);
    fail(new Error("No connection."));
    await waitFor(() => expect(oneQuestion()).not.toBeNull());
    expect(screen.getByText("No connection.")).toBeDefined();

    await dismiss();
    await waitFor(() => expect(oneQuestion()).toBeNull());
    rooms = [room(PLANNING, "Planning")];
    done();
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Dismiss" })).toBeNull(),
    );
    expect(oneQuestion()).toBeNull();
    // Still there to be answered, and nothing was said.
    expect(answer("Yes")).toBeDefined();
    expect(postRoomMessage).not.toHaveBeenCalled();
  });

  it("opens the box for an answer that needs words, and sends nothing", async () => {
    messages = [say(7, "Merge?\n[[answer: Yes]]\n[[answer: Change it…]]")];
    mount(
      <Rooms location={at({ name: "room", id: PLANNING })} onGo={vi.fn()} />,
    );
    const box = (await screen.findByLabelText(
      "Message",
    )) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "The title" } });
    fireEvent.click(await screen.findByRole("button", { name: "Change it…" }));
    expect(box.value).toBe("[[reply-to: @7]]\nThe title");
    expect(document.activeElement).toBe(box);
    expect(postRoomMessage).not.toHaveBeenCalled();
    expect(lit()).toEqual([]);
  });

  it("opens with the last page, and goes back for what is further up", async () => {
    messages = Array.from({ length: 25 }, (_, i) =>
      say(i + 1, `Message ${i + 1}`),
    );
    messages.push(say(26, "[[reply-to: @9]]\nAs I said, and in @4."));
    messages.push(say(27, "[[reply-to: @900]]\nWhat?"));
    const { client } = mount(
      <Rooms location={at({ name: "room", id: PLANNING })} onGo={vi.fn()} />,
    );
    await screen.findByText("Message 25");
    expect(topmost()).toBe("18");
    expect(screen.getByText("@900 is gone")).toBeDefined();
    expect(screen.getByTitle("Go to @9").textContent).toBe("@9, further up");

    fireEvent.click(screen.getByRole("button", { name: "Earlier" }));
    await waitFor(() => expect(topmost()).toBe("8"));
    expect(screen.getByTitle("Go to @9").textContent).toBe("judge Message 9");

    // Loaded to be gone to.
    fireEvent.click(screen.getByRole("button", { name: "@4" }));
    await waitFor(() =>
      expect(
        document
          .querySelector('[data-message="4"]')
          ?.classList.contains("flash"),
      ).toBe(true),
    );
    expect(topmost()).toBe("1");
    expect(screen.queryByRole("button", { name: "Earlier" })).toBeNull();

    // What is said next is asked for by itself, and what is here stays.
    vi.mocked(getRoomMessages).mockClear();
    messages.push(say(28, "And this."));
    await client.invalidateQueries({ queryKey: ["rooms"] });
    await screen.findByText("And this.");
    expect(topmost()).toBe("1");
    expect(
      vi.mocked(getRoomMessages).mock.calls.map(([, where]) => where),
    ).toEqual([{ after: 27 }, { after: 28 }]);
  });

  it("clears what was said as far as was seen when asked, and goes on from there", async () => {
    messages = Array.from({ length: 25 }, (_, i) =>
      say(i + 1, `Message ${i + 1}`),
    );
    vi.mocked(postRoomClear).mockImplementation((_, to) => {
      messages = messages.filter((m) => m.id > to);
      rooms = [{ ...room(PLANNING, "Planning"), cleared_to: to }];
      return Promise.resolve();
    });
    const { client } = mount(
      <Rooms location={at({ name: "room", id: PLANNING })} onGo={vi.fn()} />,
    );
    await screen.findByText("Message 25");
    fireEvent.click(screen.getByRole("button", { name: "Earlier" }));
    await waitFor(() => expect(topmost()).toBe("6"));

    fireEvent.click(screen.getByRole("button", { name: "Clear…" }));
    const dialog = within(await screen.findByRole("dialog"));
    // Said while it is asked, and not seen by whoever is asked.
    messages.push(say(26, "Wait for me."));
    await client.invalidateQueries({ queryKey: ["rooms"] });
    expect(postRoomClear).not.toHaveBeenCalled();
    fireEvent.click(dialog.getByRole("button", { name: "Clear" }));
    await waitFor(() => expect(topmost()).toBe("26"));
    expect(postRoomClear).toHaveBeenCalledExactlyOnceWith(PLANNING, 25);
    expect(screen.queryByText("Message 25")).toBeNull();
    expect(screen.queryByRole("button", { name: "Earlier" })).toBeNull();

    // Cleared of the rest from another tab, it is empty, with nothing to clear, and hears what is next.
    messages = [];
    rooms = [{ ...room(PLANNING, "Planning"), cleared_to: 26 }];
    await client.invalidateQueries({ queryKey: ["rooms"] });
    await screen.findByText(/^Nothing said yet/);
    expect(
      (screen.getByRole("button", { name: "Clear…" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    messages = [say(27, "A new start.")];
    await client.invalidateQueries({ queryKey: ["rooms"] });
    await screen.findByText("A new start.");
  });

  it("keeps what is there when what is new cannot be loaded", async () => {
    const { client } = mount(
      <Rooms location={at({ name: "room", id: PLANNING })} onGo={vi.fn()} />,
    );
    await screen.findByText("Where are we?");
    vi.mocked(getRoomMessages).mockRejectedValueOnce(new Error("No network"));
    await client.invalidateQueries({ queryKey: ["rooms"] });
    expect(screen.getByText("Where are we?")).toBeDefined();
    expect(screen.queryByText(/could not be loaded/)).toBeNull();
  });

  it("gives back what was refused, with the reason, over what was typed since", async () => {
    vi.mocked(postRoomMessage).mockRejectedValueOnce(
      new ApiError(400, "invalid", "That message is longer than 20000 bytes."),
    );
    mount(
      <Rooms location={at({ name: "room", id: PLANNING })} onGo={vi.fn()} />,
    );
    const box = (await screen.findByRole("textbox", {
      name: "Message",
    })) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "Too long." } });
    pressSend();
    expect(await screen.findByText(/longer than 20000 bytes/)).toBeDefined();
    expect(screen.getByText("not sent")).toBeDefined();
    expect(screen.queryByRole("button", { name: "Resend" })).toBeNull();
    fireEvent.change(box, { target: { value: "And this." } });
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    await waitFor(() => expect(box.value).toBe("Too long.\n\nAnd this."));
    expect(screen.queryByText("not sent")).toBeNull();
    expect(postRoomMessage).toHaveBeenCalledOnce();
  });

  it("keeps an answer lit when more is said to it, from wherever it was given", async () => {
    messages = [
      say(7, "Keep the old one?\n[[answer: Yes]]\n[[answer: No]]"),
      { ...say(8, "[[reply-to: @7]]\nyes"), agent: false },
      { ...say(9, "[[reply-to: @7]]\nAnd paint it"), agent: false },
      // Another agent saying the word is not the account giving the answer.
      say(10, "[[reply-to: @7]]\nNo"),
    ];
    mount(
      <Rooms location={at({ name: "room", id: PLANNING })} onGo={vi.fn()} />,
    );
    await screen.findByRole("button", { name: "Yes" });
    expect(lit()).toEqual(["Yes"]);
  });

  it("goes to a message by its number in the text", async () => {
    messages = [say(7, "The plan."), say(8, "See @7, and not @99.")];
    mount(
      <Rooms location={at({ name: "room", id: PLANNING })} onGo={vi.fn()} />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "@7" }));
    expect(
      document.querySelector('[data-message="7"]')?.classList.contains("flash"),
    ).toBe(true);
    expect(screen.queryByRole("button", { name: "@99" })).toBeNull();
  });

  it("mutes an agent and lets it speak again, and does not poke one that is muted", async () => {
    const agent = (label: string, muted_at: number | null) =>
      ({
        id: label,
        label,
        room: PLANNING,
        revoked_at: null,
        last_used_at: Date.now() / 1000 - 600,
        status: "painting",
        status_at: Date.now() / 1000 - 60,
        muted_at,
      }) as Token;
    tokens = [agent("judge", null), agent("late", Date.now() / 1000 - 300)];
    mount(
      <Rooms location={at({ name: "room", id: PLANNING })} onGo={vi.fn()} />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Mute judge" }));
    await waitFor(() =>
      expect(patchTokensById).toHaveBeenLastCalledWith("judge", {
        muted: true,
      }),
    );
    expect(screen.getByText("muted")).toBeDefined();
    expect(screen.queryByRole("button", { name: "Poke late" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Unmute late" }));
    await waitFor(() =>
      expect(patchTokensById).toHaveBeenLastCalledWith("late", {
        muted: false,
      }),
    );
  });

  it("shows a press on mute at once, whatever another agent's waits for, and goes back if it fails", async () => {
    const agent = (label: string) =>
      ({
        id: label,
        label,
        room: PLANNING,
        revoked_at: null,
        last_used_at: Date.now() / 1000,
        muted_at: null,
      }) as Token;
    tokens = [agent("judge"), agent("late")];
    const asked: { id: string; muted?: boolean; end: (ok: boolean) => void }[] =
      [];
    vi.mocked(patchTokensById).mockImplementation(
      (id, { muted }) =>
        new Promise((resolve, reject) => {
          const end = (ok: boolean) => {
            if (!ok) return reject(new Error("No such token."));
            tokens = tokens.map((t) =>
              t.id === id ? { ...t, muted_at: muted ? 1 : null } : t,
            );
            resolve({} as Token);
          };
          asked.push({ id, muted, end });
        }),
    );
    const calls = () => asked.map(({ id, muted }) => [id, muted]);
    mount(
      <Rooms location={at({ name: "room", id: PLANNING })} onGo={vi.fn()} />,
    );
    // Both, with neither answered yet.
    fireEvent.click(await pill("Mute judge"));
    await pill("Unmute judge");
    fireEvent.click(answer("Mute late"));
    fireEvent.click(await pill("Unmute late"));
    await pill("Mute late");
    // One agent's go one at a time.
    expect(calls()).toEqual([
      ["judge", true],
      ["late", true],
    ]);
    asked[1]!.end(true);
    await waitFor(() => expect(calls()[2]).toEqual(["late", false]));
    expect(answer("Mute late")).toBeDefined();
    expect(answer("Unmute judge")).toBeDefined();
    asked[2]!.end(true);

    asked[0]!.end(false);
    expect(await screen.findByText("could not be muted")).toBeDefined();
    expect(answer("Mute judge")).toBeDefined();
    expect(answer("Mute late")).toBeDefined();
    vi.mocked(patchTokensById).mockImplementation(() =>
      Promise.resolve({} as Token),
    );
  });

  it("lists the agents in the menu, over what is done to the room", async () => {
    tokens = [
      {
        id: "judge",
        label: "judge",
        room: PLANNING,
        revoked_at: null,
        last_used_at: Date.now() / 1000,
      } as Token,
    ];
    mount(
      <Rooms location={at({ name: "room", id: PLANNING })} onGo={vi.fn()} />,
    );
    await screen.findByRole("button", { name: "Drop judge" });
    const more = screen.getByRole("button", { name: "More" });
    fireEvent.click(more);
    const menu = within(more.parentElement!);
    expect(menu.getByText("listening")).toBeDefined();
    // Not among the items, which are what is done to the room.
    expect(
      menu.getAllByRole("menuitem").map((item) => item.textContent),
    ).toEqual(["Access 0", "Edit", "Clear…", "Close", "Delete…"]);
    fireEvent.click(menu.getByRole("button", { name: /Invite/ }));
    expect(await screen.findByRole("dialog")).toBeDefined();
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("lights none when it was answered only in other words", async () => {
    messages = [
      say(7, "Keep the old one?\n[[answer: Yes]]\n[[answer: No]]"),
      { ...say(8, "[[reply-to: @7]]\nMaybe"), agent: false },
      { ...say(9, "[[reply-to: @7]]\nAsk me tomorrow"), agent: false },
    ];
    mount(
      <Rooms location={at({ name: "room", id: PLANNING })} onGo={vi.fn()} />,
    );
    await screen.findByRole("button", { name: "Yes" });
    expect(lit()).toEqual([]);
    // How the question starts, above each answer to it, without the lines of its buttons.
    expect(
      screen.getAllByTitle("Go to @7").map((quote) => quote.textContent),
    ).toEqual(["judge Keep the old one?", "judge Keep the old one?"]);
  });

  it("is read in a tab somebody is looking at, and not in one behind", async () => {
    vi.mocked(postRoomRead).mockClear();
    rooms = [{ ...room(PLANNING, "Planning"), unread: 2 }];
    messages = [say(7, "One"), say(8, "Two")];
    const seen = vi
      .spyOn(document, "visibilityState", "get")
      .mockReturnValue("hidden");
    mount(
      <Rooms location={at({ name: "room", id: PLANNING })} onGo={vi.fn()} />,
    );
    await screen.findByText("Two");
    expect(postRoomRead).not.toHaveBeenCalled();

    seen.mockReturnValue("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    await waitFor(() => expect(postRoomRead).toHaveBeenCalledWith(PLANNING, 8));
    document.dispatchEvent(new Event("visibilitychange"));
    expect(postRoomRead).toHaveBeenCalledTimes(1);
    seen.mockRestore();
  });

  it("says how much is unread in each room", async () => {
    rooms = [{ ...room(PLANNING, "Planning"), unread: 3 }, room(DONE, "Quiet")];
    mount(<Rooms location={at({ name: "rooms" })} onGo={vi.fn()} />);
    const row = await screen.findByRole("button", { name: /^Planning/ });
    expect(row.textContent).toContain("3 unread");
    expect(
      screen.getByRole("button", { name: /^Quiet/ }).textContent,
    ).not.toContain("unread");
  });

  it("reads a closed room and takes nothing more in it", async () => {
    messages.push(say(9, "Keep it?\n[[answer: Yes]]\n[[answer: No]]"));
    mount(<Rooms location={at({ name: "room", id: DONE })} onGo={vi.fn()} />);
    expect(await screen.findByText(/This room is closed/)).toBeDefined();
    const offered = screen.getByRole("button", { name: "Yes" });
    expect((offered as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole("textbox", { name: "Message" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Invite agent" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Reply/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    expect(screen.getByRole("menuitem", { name: "Reopen" })).toBeDefined();
    vi.mocked(patchRoom).mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Reopen" }));
    await waitFor(() =>
      expect(patchRoom).toHaveBeenCalledWith(DONE, { status: "active" }),
    );
  });

  it("clears a closed room, which stays closed", async () => {
    vi.mocked(postRoomClear).mockImplementation((_, to) => {
      messages = [];
      rooms = [{ ...room(DONE, "Done with", true), cleared_to: to }];
      return Promise.resolve();
    });
    mount(<Rooms location={at({ name: "room", id: DONE })} onGo={vi.fn()} />);
    await screen.findByText("Where are we?");
    fireEvent.click(screen.getByRole("button", { name: "Clear…" }));
    fireEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: "Clear",
      }),
    );
    expect(await screen.findByText("Nothing said yet.")).toBeDefined();
    expect(postRoomClear).toHaveBeenLastCalledWith(DONE, 2);
    expect(screen.getByRole("button", { name: "Reopen" })).toBeDefined();
  });

  it("invites an agent by name, and shows the link to paste", async () => {
    mount(
      <Rooms location={at({ name: "room", id: PLANNING })} onGo={vi.fn()} />,
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "Invite agent" }),
    );
    fireEvent.change(screen.getByLabelText("Name in the room"), {
      target: { value: "builder" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Invite" }));
    await waitFor(() =>
      expect(postRoomInvite).toHaveBeenCalledWith(PLANNING, "builder", false),
    );
    expect((await screen.findByLabelText("Link")).textContent).toBe(
      "https://taskio.example.com/access/xyz",
    );
  });

  it("invites one that is gone again, from its card or by its name", async () => {
    const now = Math.floor(Date.now() / 1000);
    const agent = (id: string, more: Partial<Token>) =>
      ({ id, label: id, room: PLANNING, revoked_at: null, ...more }) as Token;
    tokens = [
      agent("judge", { last_used_at: now - 7200 }),
      agent("builder", { last_used_at: now }),
      agent("back", { last_used_at: now - 7200, rotated_at: now - 120 }),
      agent("here", { last_used_at: now, rotated_at: now - 120 }),
    ];
    mount(
      <Rooms location={at({ name: "room", id: PLANNING })} onGo={vi.fn()} />,
    );
    fireEvent.click(await pill("Reinvite judge"));
    expect(screen.queryByRole("button", { name: "Reinvite builder" })).toBe(
      null,
    );
    expect(screen.queryByRole("button", { name: "Reinvite here" })).toBe(null);
    expect(
      screen.getByText("back").closest("li")!.textContent!.replace(/\s/g, ""),
    ).toBe("backnotbackyet2mreinvite");

    const name = screen.getByLabelText<HTMLInputElement>("Name in the room");
    expect(name.value).toBe("judge");
    expect(screen.getByText(/its old token stops working/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reinvite" }));
    await waitFor(() =>
      expect(postRoomInvite).toHaveBeenLastCalledWith(PLANNING, "judge", true),
    );
    expect(await screen.findByLabelText("Link")).toBeTruthy();
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Close" }),
    );

    // One that looks as if it were here has no button, and is known by its name.
    fireEvent.click(screen.getByRole("button", { name: "Invite agent" }));
    const typed = screen.getByLabelText<HTMLInputElement>("Name in the room");
    expect(typed.value).toBe("");
    fireEvent.change(typed, { target: { value: "build" } });
    expect(screen.getByRole("button", { name: "Invite" })).toBeTruthy();
    fireEvent.change(typed, { target: { value: "Builder " } });
    fireEvent.click(screen.getByRole("button", { name: "Reinvite" }));
    await waitFor(() =>
      expect(postRoomInvite).toHaveBeenLastCalledWith(
        PLANNING,
        "Builder",
        true,
      ),
    );
  });

  it("opens a task over the room, and stays in it", async () => {
    messages[1]!.body = "Done: @kr20fj8m";
    const onGo = vi.fn();
    mount(<Rooms location={at({ name: "room", id: PLANNING })} onGo={onGo} />);
    fireEvent.click(await screen.findByRole("link", { name: "@kr20fj8m" }));
    expect(await screen.findByText("Water the plants")).toBeTruthy();
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Close" }),
    );
    await waitFor(() =>
      expect(screen.queryByText("Water the plants")).toBe(null),
    );
    expect(onGo).not.toHaveBeenCalled();
  });

  it("lets a room's agents reach a project or some of its groups", async () => {
    rooms[0]!.access = [
      {
        project: "main",
        name: "Main",
        group: { id: "g_1", name: "Kitchen", tags: ["kitchen", "repair"] },
      },
    ];
    mount(
      <Rooms location={at({ name: "room", id: PLANNING })} onGo={vi.fn()} />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Access 1" }));
    expect((await pill("Kitchen")).ariaPressed).toBe("true");
    expect((await pill("Books")).ariaPressed).toBe("false");
    expect(screen.getByText("Only the tasks in Kitchen.")).toBeTruthy();

    // None picked is the whole of it, and it says which it is.
    fireEvent.click(await pill("Kitchen"));
    expect(screen.getByText("The whole project.")).toBeTruthy();
    fireEvent.click(await pill("Kitchen"));
    fireEvent.click(await pill("Books"));
    expect(
      screen.getByText("Only the tasks in Kitchen or Books."),
    ).toBeTruthy();

    fireEvent.click(await pill("+ Add project…"));
    fireEvent.click(await pill("Garden"));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(patchRoom).toHaveBeenCalledWith(PLANNING, {
        access: [{ group: "g_1" }, { group: "g_2" }, { project: "garden" }],
      }),
    );
  });

  it("takes away what a room's agents reach", async () => {
    rooms[0]!.access = [{ project: "garden", name: "Garden", group: null }];
    mount(
      <Rooms location={at({ name: "room", id: PLANNING })} onGo={vi.fn()} />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Access 1" }));
    expect(await screen.findByText("The whole project.")).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "Remove this project" }),
    );
    // None at all is no tasks, where for a token it is every one of them.
    expect(screen.getByText("No tasks.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(patchRoom).toHaveBeenCalledWith(PLANNING, { access: [] }),
    );
  });

  it("says before an agent is invited what it will reach", async () => {
    mount(
      <Rooms location={at({ name: "room", id: PLANNING })} onGo={vi.fn()} />,
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "Invite agent" }),
    );
    expect(screen.getByText(/This room has no access to tasks/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    expect(
      await screen.findByRole("button", { name: "+ Add project…" }),
    ).toBeTruthy();
  });
});
