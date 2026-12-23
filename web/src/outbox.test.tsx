import { act, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { postRoomMessage } from "@app/api/actions/rooms";
import type { RoomMessage } from "@app/api/types";
import type * as Outbox from "@app/outbox";
import { mount } from "@app/test/harness";

vi.mock("@app/api/actions/rooms", () => ({ postRoomMessage: vi.fn() }));

const ROOM = "rm_1";
const post = vi.mocked(postRoomMessage);
const offline = () => Promise.reject(new TypeError("Failed to fetch"));
const keys = () => new Set(post.mock.calls.map(([, , key]) => key));

/** A page of its own each time, as a reload is: what it knows is what was stored. */
async function page(messages: RoomMessage[] = []) {
  vi.resetModules();
  const { useOutbox, keepUnsentOf } =
    (await import("@app/outbox")) as typeof Outbox;
  // Of the same page, or it is another class of the same name.
  const { ApiError } = await import("@app/api/transport");
  let box!: ReturnType<typeof useOutbox>;
  function Room({ said }: { said: RoomMessage[] }) {
    box = useOutbox(ROOM, said);
    return (
      <ul>
        {box.unsent.map((m) => (
          <li key={m.key}>{`${m.body}: ${m.state}`}</li>
        ))}
      </ul>
    );
  }
  const view = mount(<Room said={messages} />);
  return {
    say: (body: string) => act(async () => box.say(body)),
    resend: () => act(async () => box.resend(box.unsent[0]!)),
    has: (said: RoomMessage[]) => view.rerender(<Room said={said} />),
    leave: view.unmount,
    keepUnsentOf,
    ApiError,
  };
}
const shown = () =>
  screen.queryAllByRole("listitem").map((item) => item.textContent);
const pass = (seconds: number) =>
  act(() => vi.advanceTimersByTimeAsync(seconds * 1000));
const said = (key: string): RoomMessage => ({
  id: 1,
  author: "misha",
  agent: false,
  body: "Hello",
  created_at: 1,
  key,
});

describe("the outbox", () => {
  beforeEach(() => {
    localStorage.clear();
    post.mockReset();
    vi.useFakeTimers();
  });
  afterEach(() => void vi.useRealTimers());

  it("waits out a short cut, and sends the one message under one key", async () => {
    post.mockImplementationOnce(offline).mockImplementationOnce(offline);
    post.mockResolvedValue({} as RoomMessage);
    const { say, has } = await page();
    await say("Hello");
    expect(shown()).toEqual(["Hello: sending"]);
    await pass(4);
    expect(post).toHaveBeenCalledTimes(3);
    expect(keys().size).toBe(1);
    // Drawn until the room has it, and then there is one of it.
    expect(shown()).toEqual(["Hello: sent"]);
    has([said([...keys()][0]!)]);
    expect(shown()).toEqual([]);
    expect(localStorage.length).toBe(0);
  });

  it("gives up after half a minute, and is sent again under the same key", async () => {
    post.mockImplementation(offline);
    const { say, resend } = await page();
    await say("Hello");
    await pass(40);
    expect(shown()).toEqual(["Hello: failed"]);
    const tries = post.mock.calls.length;
    await pass(600);
    expect(post).toHaveBeenCalledTimes(tries);

    post.mockResolvedValue({} as RoomMessage);
    await resend();
    await pass(1);
    expect(shown()).toEqual(["Hello: sent"]);
    expect(keys().size).toBe(1);
  });

  it("gives up on a try nobody answers", async () => {
    post.mockImplementation(
      (_room, _body, _key, signal) =>
        new Promise((_, reject) =>
          signal!.addEventListener("abort", () => reject(new Error("aborted"))),
        ),
    );
    const { say } = await page();
    await say("Hello");
    await pass(9);
    expect(post).toHaveBeenCalledOnce();
    await pass(60);
    expect(post.mock.calls.length).toBeGreaterThan(1);
    expect(shown()).toEqual(["Hello: failed"]);
  });

  it("does not go on with what the server refused", async () => {
    const { say, ApiError } = await page();
    post.mockRejectedValue(new ApiError(410, "room_closed", "It is closed."));
    await say("Hello");
    await pass(60);
    expect(post).toHaveBeenCalledOnce();
    expect(shown()).toEqual(["Hello: refused"]);
  });

  it("is there after a reload, unless it arrived after all", async () => {
    post.mockImplementation(offline);
    const first = await page();
    await first.say("Hello");
    first.leave();
    const second = await page();
    expect(shown()).toEqual(["Hello: failed"]);
    second.leave();
    // The answer was what got lost, and the room has the message.
    await page([said([...keys()][0]!)]);
    expect(shown()).toEqual([]);
    expect(localStorage.length).toBe(0);
  });

  it("goes with its room", async () => {
    post.mockImplementation(offline);
    const { say, keepUnsentOf } = await page();
    await say("Hello");
    act(() => keepUnsentOf([ROOM]));
    expect(shown()).toEqual(["Hello: sending"]);
    act(() => keepUnsentOf([]));
    expect(shown()).toEqual([]);
    expect(localStorage.length).toBe(0);
  });
});
