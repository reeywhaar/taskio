import { useEffect, useRef, useState, type Ref } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { postAssets } from "@app/api/actions/assets";
import { postRoomMessage } from "@app/api/actions/rooms";
import { qk } from "@app/api/keys";
import { Button } from "@app/components/Button";
import { CrossIcon } from "@app/components/icons/Icon";
import {
  Editor,
  markdownFor,
  sendKeys,
  type EditorHandle,
} from "@app/islands/app/Editor";
import { readReply } from "@app/replyTo";

const ASSET_MAX = 10 << 20;

/** A file going with what is being typed. */
type Attached = {
  key: number;
  name: string;
  /** The picture as this page already has it, drawn before it has gone anywhere. */
  preview?: string;
  /** What it becomes in the message once it has uploaded, or nothing if it could not be. */
  markdown: Promise<string>;
};

let keys = 0;

/** Lets go of the pictures this page was holding to draw them. */
function release(gone: Attached[]) {
  for (const { preview } of gone) if (preview) URL.revokeObjectURL(preview);
}

/**
 * What somebody says in a room.
 *
 * A picture is attached beside the words rather than put among them. In a description its address
 * stands in the text because the text is what is kept and edited; here it was two lines of
 * `![image.png](/api/assets/a_01…)` filling a box two lines tall, over words sent once and never
 * edited. It goes into the message as it is sent, after the words, so what arrives is the same.
 */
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
  const [body, setBody] = useState("");
  const [files, setFiles] = useState<Attached[]>([]);
  const [error, setError] = useState("");

  const detach = (key: number) =>
    setFiles((now) => {
      release(now.filter((file) => file.key === key));
      return now.filter((file) => file.key !== key);
    });
  // Those still here when the room is left.
  const held = useRef(files);
  held.current = files;
  useEffect(() => () => release(held.current), []);

  const attach = (added: File[]) => {
    setError("");
    const fits = added.filter((file) => file.size <= ASSET_MAX);
    if (fits.length < added.length)
      setError(`That is larger than ${ASSET_MAX >> 20} MB.`);
    const next = fits.map((file): Attached => {
      const key = ++keys;
      return {
        key,
        name: file.name,
        preview: file.type.startsWith("image/")
          ? URL.createObjectURL?.(file)
          : undefined,
        markdown: postAssets(file).then(
          (asset) => markdownFor(file.name, asset.url, asset.image),
          (err: Error) => {
            detach(key);
            setError(err.message || `${file.name} could not be uploaded.`);
            return "";
          },
        ),
      };
    });
    setFiles((now) => [...now, ...next]);
  };

  const send = useMutation({
    // One still on its way is waited for: what is said here is not edited after.
    mutationFn: async (sent: { body: string; files: Attached[] }) => {
      const shown = await Promise.all(sent.files.map((file) => file.markdown));
      // Something of what was meant to be sent is missing, and is said to be: it is not sent
      // without it.
      if (shown.includes("")) return false;
      await postRoomMessage(
        id,
        [sent.body.trimEnd(), ...shown].filter(Boolean).join("\n\n"),
      );
      return true;
    },
    onSuccess: (went, sent) => {
      if (!went) return;
      // Only what was sent: with a picture to wait for there is time to have typed more.
      setBody((now) => (now === sent.body ? "" : now));
      release(sent.files);
      setFiles((now) => now.filter((file) => !sent.files.includes(file)));
      onSent();
      void client.invalidateQueries({ queryKey: qk.rooms });
    },
  });
  // Something said or shown, and not only what it answers.
  const ready =
    (files.length > 0 || readReply(body).text.trim() !== "") && !send.isPending;
  const submit = () => {
    if (!ready) return;
    setError("");
    send.mutate({ body, files });
  };
  const wrong = error || (send.isError ? send.error.message : "");

  return (
    <form
      // Stays at the foot on a phone, where the page scrolls as one and took it away with it.
      className="mx-auto flex w-full max-w-3xl shrink-0 flex-col gap-1 px-3 pb-3 max-md:sticky max-md:bottom-0 max-md:bg-page max-md:pt-2 md:px-6 md:pt-1.5 md:pb-4"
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
        limits={{ assetMax: ASSET_MAX }}
        onSubmit={submit}
        onFiles={attach}
        // On the clip's line, where a row of its own under the box was a tenth of a phone.
        floor={
          <>
            <ul className="flex min-w-0 flex-1 flex-wrap items-center gap-2.5">
              {files.map((file) => (
                <li key={file.key} className="relative">
                  {file.preview ? (
                    <img
                      src={file.preview}
                      alt={file.name}
                      className="size-10 rounded-md object-cover"
                    />
                  ) : (
                    <span className="block max-w-40 truncate rounded-md bg-bg px-2 py-1.5">
                      {file.name}
                    </span>
                  )}
                  <button
                    type="button"
                    aria-label={`Remove ${file.name}`}
                    title="Remove"
                    disabled={send.isPending}
                    onClick={() => detach(file.key)}
                    className="absolute -top-1.5 -right-1.5 flex size-5 items-center justify-center rounded-full bg-fg text-bg"
                  >
                    <CrossIcon className="size-3" />
                  </button>
                </li>
              ))}
            </ul>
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
      {wrong ? <p className="text-sm text-accent">{wrong}</p> : null}
    </form>
  );
}
