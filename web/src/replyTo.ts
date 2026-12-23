/**
 * What a message answers: `[[reply-to: @42]]` on its first line, 42 being the number of a message in
 * the same room.
 *
 * Written in the message rather than kept beside it, so an agent answers the same way a person does,
 * by typing it, and reads it as it was typed. In brackets, as every shortcode is, so no line somebody
 * writes for its own sake is taken for one. First line only: further down it is somebody talking about
 * it.
 */
const LINE = /^\s*\[\[\s*reply-to:\s*@(\d+)\s*\]\][ \t]*(?:\n|$)/i;

/** A message's body apart from what it answers. */
export function readReply(body: string): { to?: number; text: string } {
  const found = LINE.exec(body);
  return found
    ? { to: Number(found[1]), text: body.slice(found[0].length).trimStart() }
    : { text: body };
}

/** A body answering a message, in place of whatever it answered before. */
export function writeReply(to: number, body: string): string {
  return `[[reply-to: @${to}]]\n${readReply(body).text}`;
}
