import { useEffect, useState, type Ref } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { postRoomMessage } from "@app/api/actions/rooms";
import { qk } from "@app/api/keys";
import { Button } from "@app/components/Button";
import { Editor, sendKeys, type EditorHandle } from "@app/islands/app/Editor";
import { readReply } from "@app/replyTo";
import { keepDraft, readDraft } from "@app/roomDrafts";
import { awaiting, whole } from "@app/uploads";

/** What somebody says in a room: the editor a comment is written in, a few lines tall, with Send
 *  along its floor. */
export function Composer({
  id,
  handle,
  onSent,
}: {
  id: string;
  /** For a message above to put its number in the box. */
  handle: Ref<EditorHandle>;
  onSent: () => void;
}) {
  const client = useQueryClient();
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
  const send = useMutation({
    // Not a draft from here on, or a room left while it was being sent would offer it again. Back if
    // it was not sent, unless something else has been typed since.
    onMutate: () => keepDraft(id, ""),
    onError: (_, typed) => {
      if (!readDraft(id)) keepDraft(id, typed);
    },
    // A picture still on its way is waited for: what is said here is not edited after.
    mutationFn: async (typed: string) => {
      const text = await whole(typed);
      if (!readReply(text).text.trim())
        throw new Error("There is nothing left to send.");
      await postRoomMessage(id, text);
      return text;
    },
    onSuccess: (text, typed) => {
      // A picture landing meanwhile changed the text, which kept it as a draft again.
      if ([typed, text].includes(readDraft(id))) keepDraft(id, "");
      // Only what was sent: with a picture to wait for there is time to have typed more.
      setBody((now) => (now === typed || now === text ? "" : now));
      onSent();
      void client.invalidateQueries({ queryKey: qk.rooms });
    },
  });
  // Something said, and not only what it is said to.
  const ready = readReply(body).text.trim() !== "" && !send.isPending;
  const submit = () => {
    if (ready) send.mutate(body);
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
      {send.isError ? (
        <p className="text-sm text-accent">{send.error.message}</p>
      ) : null}
    </form>
  );
}
