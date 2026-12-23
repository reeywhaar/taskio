import { marked } from "marked";
import { afterEach, describe, expect, it, vi } from "vitest";

import { rememberSizes } from "@app/api/images";
import {
  excerpt,
  render,
  Rendered,
  toggleCheck,
  Unrendered,
} from "@app/markdown";

/** The blocks as one string, a failed one marked, for tests that ask what the page would say. */
const page = (source: string) =>
  render(source)
    .map((b) => (b instanceof Rendered ? b.html : `[unrendered]${b.source}`))
    .join("");

/** Breaks read back as newlines, so a test can say where the lines fall. */
const plain = (source: string, limit?: number) =>
  excerpt(source, limit)
    .map((piece) => (piece.br ? "\n" : piece.text))
    .join("");

/** As a room draws it, where the only message is 337. */
const room = (source: string) =>
  render(source, (id) => id === 337)
    .map((b) => (b instanceof Rendered ? b.html : b.source))
    .join("");

describe("render", () => {
  /**
   * The description is not always written by the person reading it: an agent summarising a web
   * page into one is a path from untrusted text to this screen.
   */
  it("strips script however it arrives", () => {
    for (const source of [
      "<script>alert(1)</script>",
      '<img src="x" onerror="alert(1)">',
      "[click](javascript:alert(1))",
      '<a href="javascript:alert(1)">click</a>',
    ]) {
      const html = page(source);
      expect(html).not.toContain("<script");
      expect(html).not.toContain("onerror");
      expect(html).not.toContain("javascript:");
    }
  });

  it("renders ordinary markdown", () => {
    expect(page("# Title")).toContain("<h1>Title</h1>");
    expect(page("- one\n- two")).toContain("<li>one</li>");
  });

  /** A mention becomes a link; an email address does not. */
  it("turns @id into a chip and leaves an address alone", () => {
    expect(page("See @8qw4tz9k")).toContain('href="/t/8qw4tz9k"');
    expect(page("misha@8qw4tz9k")).not.toContain('href="/t/');
    expect(page("@8qw4tz9k#3, first")).toContain('href="/t/8qw4tz9k#c3"');
    expect(page("`see @8qw4tz9k`")).not.toContain('href="/t/');
  });

  /** A chip in an attribute closed it, and what followed was markup nothing had looked at. */
  it("leaves an attribute alone, and what is in it as words", () => {
    const box = document.createElement("div");
    box.innerHTML = page(
      '[a](https://x.example "see @8qw4tz9k <img src=x onerror=alert(1)>")',
    );
    expect(box.querySelector("img")).toBeNull();
    expect(box.querySelectorAll("a")).toHaveLength(1);
    expect(box.querySelector("a")?.title).toBe(
      "see @8qw4tz9k <img src=x onerror=alert(1)>",
    );
  });

  it("turns the number of a message there is into a button, in a room only", () => {
    expect(room("The update is in @337.")).toContain('data-to="337"');
    expect(room("@337 has it")).toContain('data-to="337"');
    expect(room("@338 is gone, v1@337 a version")).not.toContain("data-to");
    expect(room("`@337`")).not.toContain("data-to");
    expect(page("The update is in @337.")).not.toContain("data-to");
  });

  it("keeps an image, which is the whole point of the editor", () => {
    expect(page("![](/api/assets/a_01j9z)")).toContain("<img");
  });
});

describe("excerpt", () => {
  it("takes the syntax off", () => {
    expect(plain("Ask about the **evening** slots.")).toBe(
      "Ask about the evening slots.",
    );
    expect(plain("A `code` word")).toBe("A code word");
  });

  /** The row clamps to two lines, so a second line is worth being a second line. */
  it("keeps a line break as a break", () => {
    expect(plain("First line\n\nSecond line")).toBe("First line\nSecond line");
    expect(plain("Soft break\nsecond line")).toBe("Soft break\nsecond line");
    expect(plain("# Heading\n\nAnd a paragraph")).toBe(
      "Heading\nAnd a paragraph",
    );
  });

  it("puts no break at either end", () => {
    expect(plain("One line only")).toBe("One line only");
    expect(plain("\nOne line only\n")).toBe("One line only");
    expect(excerpt("Trailing\n\n").filter((p) => p.br)).toEqual([]);
  });

  /** A description is often mostly a link, and one reduced to its text says nothing. */
  it("keeps a link a link", () => {
    expect(excerpt("See [the notes](https://example.com/x) first")).toEqual([
      { text: "See " },
      { text: "the notes", href: "https://example.com/x" },
      { text: " first" },
    ]);
  });

  it("links a bare url too", () => {
    const pieces = excerpt("Read https://example.com/x today");
    expect(pieces[1]).toEqual({
      text: "https://example.com/x",
      href: "https://example.com/x",
    });
  });

  // marked stopped sanitising hrefs, and the row must not render one a click would run.
  it("keeps the words but drops an href a browser should not follow", () => {
    expect(excerpt("[click](javascript:alert(1))")).toEqual([
      { text: "click" },
    ]);
  });

  // A pasted image is a data URI long enough to be the whole excerpt on its own.
  it("drops images rather than reading their alt text", () => {
    expect(
      plain("Before ![a screenshot](data:image/png;base64,AAAA) after"),
    ).toBe("Before after");
  });

  // marked keeps a list's children under items, which a walk over tokens alone steps over.
  it("reads a bulleted description, a line per bullet", () => {
    expect(plain("- Website for the tools\n- And a second line")).toBe(
      "Website for the tools\nAnd a second line",
    );
  });

  // A bound on what reaches the DOM. What is shown is the clamp's business, not this one's.
  it("caps what it hands to the row", () => {
    expect(plain("x".repeat(400), 50)).toBe("x".repeat(50));
  });

  it("is empty for an empty description", () => {
    expect(excerpt("")).toEqual([]);
  });
});

describe("toggleCheck", () => {
  const list = "- [ ] one\n- [x] two\n- plain\n1. [ ] three\n";

  it("flips the nth box and leaves the rest alone", () => {
    expect(toggleCheck(list, 0)).toContain("- [x] one");
    expect(toggleCheck(list, 0)).toContain("- [x] two");
    expect(toggleCheck(list, 1)).toContain("- [ ] two");
    // Plain items are not boxes, so the numbered one is the third.
    expect(toggleCheck(list, 2)).toContain("1. [x] three");
  });

  it("does nothing when there is no such box", () => {
    expect(toggleCheck(list, 9)).toBe(list);
  });
});

describe("render", () => {
  it("draws a task list as something that can be ticked", () => {
    const html = page("- [ ] one\n- [x] two\n");
    expect(html).toContain('data-check="0"');
    expect(html).toContain('data-check="1"');
    expect(html).toContain('aria-checked="true"');
    // marked's own disabled input is stripped; the box is ours.
    expect(html).not.toContain("<input");
  });

  /** An item holding blocks used to throw, and the throw took the whole page with it. */
  it("renders a list item holding a code block, a nested list and paragraphs", () => {
    const html = page(
      "1. Run it:\n\n   ```sh\n   make\n   ```\n\n2. Then:\n   - [ ] check\n\n   More.\n",
    );
    expect(html).toContain("<code");
    expect(html).toContain("make");
    expect(html).toContain('data-check="0"');
    expect(html).toContain("More.");
    expect(html).not.toContain("<input");
  });

  /** The item is a row of the box and one body; inline code and a nested list stay inside it. */
  it("keeps a ticked item's content in one body beside its box", () => {
    document.body.innerHTML = page(
      "- [ ] Data: the `store` and\n  - a nested line\n",
    );
    const item = document.querySelector("li.check")!;
    expect([...item.children].map((c) => c.className)).toEqual([
      "box",
      "check-body",
    ]);
    const body = item.querySelector(".check-body")!;
    expect(body.querySelector("code")?.textContent).toBe("store");
    expect(body.querySelector("ul li")?.textContent).toBe("a nested line");
  });

  it("draws a loose task list's box without marked's input", () => {
    const html = page("- [x] one\n\n- [ ] two\n");
    expect(html).toContain('aria-checked="true"');
    expect(html).not.toContain("<input");
  });
});

const breaking = () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const real = marked.parser.bind(marked);
  return vi.spyOn(marked, "parser").mockImplementation((tokens, options) => {
    if (JSON.stringify(tokens).includes("BOOM")) throw new Error("marked");
    return real(tokens, options);
  });
};

/**
 * The next thing marked cannot render costs the block it is in, not the description. marked is
 * made to throw on anything containing BOOM, which is what a bug in it looks like from here.
 */
describe("render, when marked throws", () => {
  afterEach(() => vi.restoreAllMocks());

  it("gives the bad block back as its source and renders the rest", () => {
    breaking();
    const blocks = render(
      "# Before\n\nThis has BOOM <b>in</b> it\n\nAfter **all**\n",
    );
    expect(blocks.map((b) => b.constructor)).toEqual([
      Rendered,
      Unrendered,
      Rendered,
    ]);
    expect((blocks[0] as Rendered).html).toContain("<h1>Before</h1>");
    // The source as it was, to be drawn as text: its tags are not markup.
    expect((blocks[1] as Unrendered).source).toBe("This has BOOM <b>in</b> it");
    expect((blocks[2] as Rendered).html).toContain("<strong>all</strong>");
  });

  it("gives a list that throws back whole", () => {
    breaking();
    const blocks = render("Intro\n\n1. one\n2. BOOM two\n\nOutro\n");
    expect(blocks.map((b) => b.constructor)).toEqual([
      Rendered,
      Unrendered,
      Rendered,
    ]);
    expect((blocks[1] as Unrendered).source).toBe("1. one\n2. BOOM two");
  });

  /** Lexed as a whole, so a reference and its definition find each other across blocks. */
  it("keeps the context of the whole description", () => {
    const html = page(
      "See [the notes][n].\n\n[n]: https://example.com/notes\n",
    );
    expect(html).toContain('href="https://example.com/notes"');
  });
});

describe("a pasted picture", () => {
  const id = "a_01m5mrpjp24wzspz3vpz4nwmbb";
  /** The server read the file's density; a browser would not have. */
  it("is drawn at the size the server says", () => {
    rememberSizes({ [id]: { width: 531, height: 463 } });
    const img = page(`![shot](/api/assets/${id})`);
    expect(img).toContain('width="531"');
    expect(img).toContain('height="463"');
  });

  it("is left to the browser when the size is not known", () => {
    const img = page("![shot](/api/assets/a_0000000000000000000000000z)");
    expect(img).toContain("<img");
    expect(img).not.toContain("width=");
  });
});

/** Saved before its upload landed: it says so, rather than a broken image. */
it("says a picture still uploading is on its way", () => {
  const html = page("![shot <1>](uploading-aaaaaa)");
  expect(html).toContain(
    '<span class="uploading">Uploading shot &lt;1&gt;…</span>',
  );
  expect(html).not.toContain("<img");
});

const html = (source: string) =>
  render(source)
    .map((b) => (b instanceof Rendered ? b.html : b.source))
    .join("")
    .replace(/\n/g, "");

describe("a number and a dot", () => {
  // It is a list of one empty item to markdown, and an answer to whoever typed it.
  it("is what was typed when nothing follows it", () => {
    expect(html("Who?\n\n401.\n\nThat one.")).toBe(
      "<p>Who?</p><p>401.</p><p>That one.</p>",
    );
  });

  // The marker hangs in the padding, and three digits hung out past the card.
  it("says how many digits a long list needs room for", () => {
    expect(html("401. Unauthorized")).toContain('<ol data-digits="3"');
    expect(html("1. One\n2. Two")).toBe("<ol><li>One</li><li>Two</li></ol>");
  });
});
