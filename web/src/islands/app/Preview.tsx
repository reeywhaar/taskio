import {
  useEffect,
  useRef,
  type ComponentProps,
  type KeyboardEvent,
  type MouseEvent,
} from "react";

import { addCopyButtons } from "@app/codeblocks";
import { Boundary } from "@app/components/Boundary";
import {
  type HasMessage,
  render,
  toggleCheck,
  Unrendered,
} from "@app/markdown";
import { taskAt } from "@app/islands/app/route";

/**
 * A description as it reads: the words, with nothing to write in.
 *
 * A face of the dialog the task is open in rather than a dialog of its own over it — the same
 * place, read instead of written, and Edit in the title bar turns it back.
 *
 * Three things in it answer a press. A box ticks, which is an edit to the text it was rendered
 * from — the box itself, so the words beside it can be selected like any others. A mention opens
 * that task, read the same way, over what is on screen, and so does its address written out; or in a
 * room it goes to the message it numbers. And a code block copies.
 */
export function Preview({
  source,
  onChange,
  onMention,
  messages,
}: {
  source: string;
  /** A tick, as the text with that box flipped. Left out, the boxes do not tick: a comment is
   *  not edited. */
  onChange?: (next: string) => void;
  /** A mention pressed, by the id it names, and the comment's number when it names one. */
  onMention: (id: string, comment?: number) => void;
  /** In a room, the messages a number in it may name, and how to go to one. */
  messages?: { has: HasMessage; show: (id: number) => void };
}) {
  const box = useRef<HTMLDivElement>(null);

  // After every render rather than on a change of the text: React replaces the markup of a block
  // that changed, which takes its buttons with it.
  useEffect(() => {
    if (box.current) addCopyButtons(box.current);
  });

  const tick = (target: Element) => {
    const item = target.closest("li[data-check]");
    if (!item || !box.current) return;
    const index = [...box.current.querySelectorAll("li[data-check]")].indexOf(
      item,
    );
    if (index >= 0) onChange?.(toggleCheck(source, index));
  };

  const press = (e: MouseEvent) => {
    if (!(e.target instanceof Element)) return;
    const link = e.target.closest("a");
    const task = link && taskAt(link);
    if (task) {
      // A new tab or window is the link's own business, and it is a real link for that.
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
      e.preventDefault();
      onMention(task.id, task.comment);
      return;
    }
    const numbered = e.target.closest("button.mention[data-to]");
    if (numbered) {
      messages?.show(Number(numbered.getAttribute("data-to")));
      return;
    }
    // The box and nothing else. A press anywhere on the item ticked it, and a drag to select
    // its words ends in a click: the tick redrew the item, and the selection went with it.
    if (e.target.closest(".box")) tick(e.target);
  };

  // A box is ticked from the keyboard as a checkbox is. Only on the box's own row: Enter on a
  // link inside the description is the link's.
  const key = (e: KeyboardEvent) => {
    if (e.key !== " " && e.key !== "Enter") return;
    if (!(e.target instanceof Element) || !e.target.matches("li[data-check]"))
      return;
    e.preventDefault();
    tick(e.target);
  };

  if (!source.trim())
    return <p className="text-sm text-muted">No description.</p>;

  return (
    // As tall as its words: the floor is the dialog's, under the comments too. shrink-0 so the
    // dialog scrolls rather than the prose shrinking under it.
    <Boundary what="The description">
      <Rendered
        ref={box}
        source={source}
        has={messages?.has}
        className="prose shrink-0 text-sm"
        onClick={press}
        onKeyDown={key}
      />
    </Boundary>
  );
}

/** A component of its own, so the boundary around it catches what the parser throws. */
function Rendered({
  source,
  has,
  ...rest
}: { source: string; has?: HasMessage } & ComponentProps<"div">) {
  return (
    <div {...rest}>
      {render(source, has).map((block, i) =>
        block instanceof Unrendered ? (
          <p
            key={i}
            className="unrendered"
            title="This part could not be rendered"
          >
            {block.source}
          </p>
        ) : (
          // contents: the wrapper exists for React and not for the layout, so the block inside
          // is what the prose spacing sees.
          <div
            key={i}
            className="block contents"
            dangerouslySetInnerHTML={{ __html: block.html }}
          />
        ),
      )}
    </div>
  );
}
