/**
 * The answers a message offers: two to five of `[[answer: Yes]]` at its end, each drawn as a button
 * that sends it.
 *
 * Written in the message, as what it answers is, and in brackets for the same reason: see replyTo. On
 * lines of their own, one or several to a line, and with brackets in them if they like. One is not a
 * choice and more than five are not a quick one, so either stays the text it was typed as, as do any
 * further up, or in a block of code.
 */
// Whatever is between, trimmed after: three ways to match a space, one after another, took seconds
// over a long run of them.
const CODE = /\[\[\s*answer:(.*?)\]\](?!\])/gi;
const FENCE = /^\s*(```|~~~)/;

export function readAnswers(body: string): { text: string; answers: string[] } {
  const lines = body.trimEnd().split("\n");
  const found: string[] = [];
  let end = lines.length;
  // Up from the end, over nothing but answers and the empty lines between them.
  while (end > 0 && !lines[end - 1]!.replace(CODE, "").trim()) {
    const here = [...lines[end - 1]!.matchAll(CODE)].map((code) =>
      code[1]!.trim(),
    );
    found.unshift(...here.filter(Boolean));
    end--;
  }
  const answers = [...new Set(found)];
  const said = lines.slice(0, end);
  const inCode = said.filter((line) => FENCE.test(line)).length % 2 === 1;
  return answers.length < 2 || answers.length > 5 || inCode
    ? { text: body, answers: [] }
    : { text: said.join("\n"), answers };
}

/** Whether an answer is only the start of one, as "Change something…" is, and needs words of its own. */
export const wantsWords = (answer: string) => /(…|\.\.\.)$/.test(answer);
