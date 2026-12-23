import { beforeEach, describe, expect, it, vi } from "vitest";

import { keepDraft, keepDraftsOf, readDraft } from "@app/roomDrafts";
import { track } from "@app/uploads";

const refuse = () => {
  throw new Error("denied");
};

describe("a room's draft", () => {
  beforeEach(() => localStorage.clear());

  it("is kept as typed, and gone once there is nothing in it", () => {
    keepDraft("rm_1", "[[reply-to: @4]]\n  Half ");
    expect(readDraft("rm_1")).toBe("[[reply-to: @4]]\n  Half ");
    expect(readDraft("rm_2")).toBe("");
    keepDraft("rm_1", " \n");
    expect(localStorage.length).toBe(0);
  });

  it("goes with its room, and leaves alone what is not a draft", () => {
    keepDraft("rm_1", "One");
    keepDraft("rm_2", "Two");
    localStorage.setItem("other", "x");
    keepDraftsOf(["rm_2"]);
    expect(readDraft("rm_1")).toBe("");
    expect(readDraft("rm_2")).toBe("Two");
    expect(localStorage.getItem("other")).toBe("x");
  });

  // The page a reload ended took its uploads with it, and what stood for one says nothing.
  it("drops an upload that is not coming, and keeps one that is", () => {
    keepDraft("rm_1", "Look: ![hat.png](uploading-ab12cd) there");
    expect(readDraft("rm_1")).toBe("Look:  there");
    track("![cap.png](uploading-xy34zw)", Promise.resolve("![cap.png](/a)"));
    keepDraft("rm_1", "![cap.png](uploading-xy34zw)");
    expect(readDraft("rm_1")).toBe("![cap.png](uploading-xy34zw)");
  });

  it("is only not kept where the browser refuses to", () => {
    const set = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(refuse);
    const get = vi
      .spyOn(Storage.prototype, "getItem")
      .mockImplementation(refuse);
    expect(() => keepDraft("rm_1", "One")).not.toThrow();
    expect(readDraft("rm_1")).toBe("");
    set.mockRestore();
    get.mockRestore();
  });
});
