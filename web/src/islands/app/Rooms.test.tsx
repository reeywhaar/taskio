import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  patchRoom,
  postRoom,
  postRoomInvite,
  postRoomMessage,
} from "@app/api/actions/rooms";
import type { Room, RoomMessage } from "@app/api/types";
import { Rooms } from "@app/islands/app/Rooms";
import type { Location } from "@app/islands/app/route";
import { mount } from "@app/test/harness";

const PLANNING = "rm_01kc0000000000000000000001";
const DONE = "rm_01kc0000000000000000000002";

let rooms: Room[] = [];
let messages: RoomMessage[] = [];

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

const at = (route: Location["route"]): Location => ({
  route,
  filters: { project: "", tags: [], view: "todo", q: "" },
});

describe("Rooms", () => {
  beforeEach(() => {
    rooms = [room(PLANNING, "Planning"), room(DONE, "Done with", true)];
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

  it("reads a closed room and takes nothing more in it", async () => {
    mount(<Rooms location={at({ name: "room", id: DONE })} onGo={vi.fn()} />);
    expect(await screen.findByText(/This room is closed/)).toBeDefined();
    expect(screen.queryByRole("textbox", { name: "Message" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Invite agent" })).toBeNull();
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
