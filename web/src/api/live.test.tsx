import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";

import { qk } from "@app/api/keys";
import { useLive } from "@app/api/live";
import { mount } from "@app/test/harness";

/** The streams opened so far. jsdom has no EventSource. */
let streams: Stream[] = [];
class Stream extends EventTarget {
  closed = false;
  constructor(readonly url: string) {
    super();
    streams.push(this);
  }
  close() {
    this.closed = true;
  }
}
const open = () => streams.filter((s) => !s.closed);

/** jsdom has no PageTransitionEvent either. */
const page = (type: "pagehide" | "pageshow", persisted: boolean) =>
  window.dispatchEvent(Object.assign(new Event(type), { persisted }));

function Live() {
  useLive();
  return null;
}

beforeEach(() => {
  streams = [];
  vi.stubGlobal("EventSource", Stream);
});
afterEach(() => vi.unstubAllGlobals());

describe("the live stream", () => {
  it("asks again when something changed", () => {
    const { client } = mount(<Live />);
    const asked = vi.spyOn(client, "invalidateQueries");
    open()[0]!.dispatchEvent(new Event("changed"));
    expect(asked).toHaveBeenCalledWith({ queryKey: qk.tasks });
  });

  // Six pages kept for the way back, each with its stream, and the next one never loads.
  it("is let go when the page is left, and is back with it, asking what it missed", () => {
    const { client } = mount(<Live />);
    page("pagehide", true);
    expect(open()).toHaveLength(0);
    page("pageshow", true);
    expect(open()).toHaveLength(1);
    const asked = vi.spyOn(client, "invalidateQueries");
    open()[0]!.dispatchEvent(new Event("open"));
    expect(asked).toHaveBeenCalledWith({ queryKey: qk.tasks });
  });

  it("is one through a first load, and none once the app is gone", () => {
    const view = mount(<Live />);
    page("pageshow", false);
    expect(streams).toHaveLength(1);
    view.unmount();
    page("pageshow", true);
    expect(open()).toHaveLength(0);
  });
});
