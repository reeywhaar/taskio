import { describe, expect, it } from "vitest";

import { readAnswers, wantsWords } from "@app/answers";

const asked = (body: string) => readAnswers(body).answers;
const offer = (...answers: string[]) =>
  answers.map((answer) => `[[answer: ${answer}]]`).join("\n");

describe("answers", () => {
  it("reads them off the end, in order, apart from what is asked", () => {
    expect(
      readAnswers(
        "Keep the old one?\n\n[[answer: Yes]]\n[[ Answer:  No, drop it ]] \n",
      ),
    ).toEqual({ text: "Keep the old one?", answers: ["Yes", "No, drop it"] });
    expect(asked("Q?\n[[answer: a | b]]\n\n[[answer: c: d]]")).toEqual([
      "a | b",
      "c: d",
    ]);
    expect(asked("Q?\n[[answer: Yes]] [[answer: No]]")).toEqual(["Yes", "No"]);
    expect(asked(`Q?\n${offer("rows[0]", "[none]")}`)).toEqual([
      "rows[0]",
      "[none]",
    ]);
  });

  // Without the brackets it is something somebody wrote.
  it("reads none that are not in brackets", () => {
    expect(asked("Q?\nanswer: Yes\nanswer: No")).toEqual([]);
    expect(asked("Q?\n`[[answer: Yes]]`\n`[[answer: No]]`")).toEqual([]);
  });

  it("leaves one, and more than five, as they were typed", () => {
    const one = `Keep it?\n${offer("Yes")}`;
    expect(readAnswers(one)).toEqual({ text: one, answers: [] });
    expect(asked(`Keep it?\n${offer("Yes", "Yes")}`)).toEqual([]);
    expect(asked(offer("1", "2", "3", "4", "5", "6"))).toEqual([]);
    expect(asked(offer("1", "2", "3", "4", "5"))).toHaveLength(5);
  });

  // An agent can write anything, and the page that draws it is everybody's.
  it("reads a message written to be slow at once", () => {
    const starts = "[[answer: x".repeat(900);
    const body = starts + " ".repeat(20_000 - starts.length);
    const began = performance.now();
    expect(asked(`${body}.`)).toEqual([]);
    expect(performance.now() - began).toBeLessThan(500);
  });

  it("reads none further up, nor in a block of code", () => {
    const two = offer("Yes", "No");
    expect(asked(`${two}\nis how it is written`)).toEqual([]);
    expect(asked(`\`\`\`\nQ?\n${two}\n\`\`\``)).toEqual([]);
    expect(asked(`\`\`\`\nQ?\n${two}`)).toEqual([]);
    expect(asked(`\`\`\`\ncode\n\`\`\`\n${two}`)).toHaveLength(2);
  });
});

describe("an answer that needs words", () => {
  it("is one that ends as if there were more of it", () => {
    expect(
      ["Change something…", "Other...", "Yes", "Wait… no", "v1.2"].filter(
        wantsWords,
      ),
    ).toEqual(["Change something…", "Other..."]);
  });
});
