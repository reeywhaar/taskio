import { describe, expect, it } from "vitest";

import { readReply, writeReply } from "@app/replyTo";

describe("reply-to", () => {
  it("reads which message is answered, and what is said to it", () => {
    expect(readReply("[[reply-to: @42]]\nYep")).toEqual({
      to: 42,
      text: "Yep",
    });
    expect(readReply("[[ Reply-To:@42 ]] \n\n- one\n- two")).toEqual({
      to: 42,
      text: "- one\n- two",
    });
    expect(readReply("[[reply-to: @42]]")).toEqual({ to: 42, text: "" });
  });

  // Anywhere else it is somebody talking about it, and a task is not a message.
  it("counts on the first line, alone on it, and only with a number", () => {
    for (const body of [
      "Type this:\n[[reply-to: @42]]",
      "[[reply-to: @42]] is the shortcode",
      "[[reply-to: @8qw4tz9k]]\nYep",
      "`[[reply-to: @42]]`",
      "reply-to: @42\nYep",
    ])
      expect(readReply(body)).toEqual({ text: body });
  });

  it("answers one message at a time, and keeps what was typed", () => {
    expect(writeReply(42, "")).toBe("[[reply-to: @42]]\n");
    expect(writeReply(43, writeReply(42, "Yep"))).toBe(
      "[[reply-to: @43]]\nYep",
    );
  });
});
