import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  patchRoom,
  postRoom,
  postRoomInvite,
  postRoomMessage,
} from "@app/api/actions/rooms";
import { postAssets } from "@app/api/actions/assets";
import { deleteTokensById } from "@app/api/actions/tokens";
import type { Room, RoomMessage, Token } from "@app/api/types";
import { Rooms } from "@app/islands/app/Rooms";
import type { Location } from "@app/islands/app/route";
import { mount } from "@app/test/harness";

const PLANNING = "rm_01kc0000000000000000000001";
const DONE = "rm_01kc0000000000000000000002";

let rooms: Room[] = [];
let messages: RoomMessage[] = [];
let tokens: Token[] = [];

vi.mock("@app/api/actions/assets", () => ({ postAssets: vi.fn() }));
vi.mock("@app/api/actions/tokens", () => ({
  getTokens: () => Promise.resolve({ tokens }),
  deleteTokensById: vi.fn(() => Promise.resolve()),
}));

vi.mock("@app/api/actions/rooms", () => ({
  getRooms: () => Promise.resolve({ rooms }),
  getAllRoomMessages: () => Promise.resolve(messages),
  postRoom: vi.fn((title: string) =>
    Promise.resolve({ ...room(PLANNING, title), title }),
  ),
  patchRoom: vi.fn(() => Promise.resolve({})),
  deleteRoom: vi.fn(() => Promise.resolve()),
  postRoomMessage: vi.fn(() => Promise.resolve({})),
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
  status: closed ? "closed" : "active",
  created_at: 1_800_000_000,
  closed_at: closed ? 1_800_000_100 : null,
  last_at: null,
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

describe("Rooms", () => {
  beforeEach(() => {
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
    fireEvent.click(await screen.findByRole("button", { name: /Planning/ }));
    expect(onGo).toHaveBeenCalledWith(at({ name: "room", id: PLANNING }));
    expect(screen.getByRole("heading", { name: "Closed" })).toBeDefined();
    expect(screen.getByRole("button", { name: /Done with/ })).toBeDefined();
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
    await waitFor(() => expect(postRoom).toHaveBeenCalledWith("Release"));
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
      expect(postRoomMessage).toHaveBeenCalledWith(PLANNING, "On it."),
    );
  });

  it("lists who is in the room and when each was last heard from, and drops one", async () => {
    const now = Date.now() / 1000;
    const agent = (id: string, more: Partial<Token>) =>
      ({ id, label: id, room: PLANNING, revoked_at: null, ...more }) as Token;
    tokens = [
      agent("builder", { last_used_at: now - 20 }),
      agent("judge", { last_used_at: now - 300 }),
      agent("late", { last_used_at: null }),
      agent("elsewhere", { room: DONE, last_used_at: now }),
      agent("let go", { revoked_at: now, last_used_at: now }),
    ];
    mount(
      <Rooms location={at({ name: "room", id: PLANNING })} onGo={vi.fn()} />,
    );
    const list = await screen.findByRole("list", { name: "Agents" });
    expect(
      within(list)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(["builderjust now", "judge5 mins ago", "latenot joined yet"]);

    fireEvent.click(within(list).getByRole("button", { name: "Drop judge" }));
    await waitFor(() => expect(deleteTokensById).toHaveBeenCalled());
    expect(vi.mocked(deleteTokensById).mock.calls[0]![0]).toBe("judge");
  });

  it("renames a room from the title it has", async () => {
    mount(
      <Rooms location={at({ name: "room", id: PLANNING })} onGo={vi.fn()} />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Rename" }));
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

  it("sends a picture once it has uploaded, and not its placeholder", async () => {
    let land!: (asset: object) => void;
    vi.mocked(postAssets).mockReturnValue(
      new Promise((resolve) => {
        land = resolve as typeof land;
      }),
    );
    vi.mocked(postRoomMessage).mockClear();
    mount(
      <Rooms location={at({ name: "room", id: PLANNING })} onGo={vi.fn()} />,
    );
    const box = (await screen.findByRole("textbox", {
      name: "Message",
    })) as HTMLTextAreaElement;
    const file = new File(["x"], "shot.png", { type: "image/png" });
    fireEvent.paste(box, { clipboardData: { files: [file] } });
    await waitFor(() => expect(box.value).toContain("uploading-"));
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await new Promise((r) => setTimeout(r, 20));
    expect(postRoomMessage).not.toHaveBeenCalled();

    land({ url: "/api/assets/a_1", image: true });
    await waitFor(() =>
      expect(postRoomMessage).toHaveBeenCalledWith(
        PLANNING,
        "![shot.png](/api/assets/a_1)",
      ),
    );
    await waitFor(() => expect(box.value).toBe(""));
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
    await waitFor(() => expect(box.value).toBe("reply-to: @2\n"));
    expect(document.activeElement).toBe(box);
    // There is nothing said yet.
    const send = screen.getByRole("button", { name: "Send" });
    expect((send as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(box, { target: { value: "reply-to: @2\nLooking." } });
    expect((send as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Reply to misha" }));
    await waitFor(() => expect(box.value).toBe("reply-to: @1\nLooking."));
  });

  it("draws what a message answers, and says when it is gone", async () => {
    messages = [
      ...messages,
      say(3, "reply-to: @2\nLooking."),
      say(4, "reply-to: @3\nAnd?"),
      say(5, "reply-to: @99\nWhat was that?"),
    ];
    mount(
      <Rooms location={at({ name: "room", id: PLANNING })} onGo={vi.fn()} />,
    );
    const first = await screen.findByTitle("Go to #2");
    expect(first.textContent).toBe("builder Tests pass. Ready for a look.");
    // What that one answered is not part of what it says.
    expect(screen.getByTitle("Go to #3").textContent).toBe("judge Looking.");
    expect(screen.getByText("#99 is gone")).toBeDefined();
    // The shortcode is drawn, and not shown as well.
    expect(screen.queryByText(/reply-to/)).toBeNull();
  });

  it("reads a closed room and takes nothing more in it", async () => {
    mount(<Rooms location={at({ name: "room", id: DONE })} onGo={vi.fn()} />);
    expect(await screen.findByText(/This room is closed/)).toBeDefined();
    expect(screen.queryByRole("textbox", { name: "Message" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Invite agent" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Reply/ })).toBeNull();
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
      expect(postRoomInvite).toHaveBeenCalledWith(PLANNING, "builder"),
    );
    expect((await screen.findByLabelText("Link")).textContent).toBe(
      "https://taskio.example.com/access/xyz",
    );
  });
});
