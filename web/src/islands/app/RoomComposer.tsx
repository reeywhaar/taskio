import { useEffect, useState, type ReactNode, type Ref } from "react";

import { Button } from "@app/components/Button";
import { Editor, sendKeys, type EditorHandle } from "@app/islands/app/Editor";
import { readReply } from "@app/replyTo";
import { keepDraft, readDraft } from "@app/roomDrafts";
import { awaiting, whole } from "@app/uploads";

/** What somebody says in a room: the editor a comment is written in, a few lines tall, with Send
 *  along its floor. Sent, it leaves the box at once, and is seen to in the conversation. */
export function Composer({
  id,
  handle,
  above,
  onSend,
}: {
  id: string;
  /** For a message above to put its number in the box. */
  handle: Ref<EditorHandle>;
  /** A line over the box, which stays on screen with it. */
  above?: ReactNode;
  onSend: (body: string) => void;
}) {
  const [body, setBody] = useState(() => readDraft(id));
  useEffect(() => keepDraft(id, body), [id, body]);
  // The box finishes the uploads started in it, and one started before this room was left was
  // started in another.
  useEffect(() => {
    if (!awaiting(body)) return;
    void whole(body).then((text) =>
      setBody((now) => (now === body ? text : now)),
    );
  }, [body]);
  // Something said, and not only what it is said to.
  const ready = readReply(body).text.trim() !== "";
  const submit = () => {
    if (!ready) return;
    onSend(body);
    setBody("");
  };

  return (
    <form
      // Stays at the foot on a phone, where the page scrolls as one and took it away with it.
      className="mx-auto flex w-full max-w-3xl shrink-0 flex-col gap-1 px-3 pb-3 max-md:sticky max-md:bottom-0 max-md:bg-page max-md:pt-2 md:px-6 md:pt-1.5 md:pb-4 @beside:col-start-2 @beside:row-start-2"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {above}
      <Editor
        short
        handle={handle}
        label="Message"
        value={body}
        onChange={setBody}
        prompt={`Message. Markdown${sendKeys() ? `; ${sendKeys()} sends` : ""}.`}
        limits={{ assetMax: 10 << 20 }}
        onSubmit={submit}
        // On the clip's line, where a row of its own under the box was a tenth of a phone.
        floor={
          <>
            <span className="flex-1" />
            <Button
              type="submit"
              variant="solid"
              size="compact"
              className="-mr-1.5"
              disabled={!ready}
            >
              Send
            </Button>
          </>
        }
      />
    </form>
  );
}
