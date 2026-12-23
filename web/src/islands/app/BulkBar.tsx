import { useState, type ReactNode } from "react";

import {
  postTasksBulkDelete,
  postTasksBulkDone,
  postTasksBulkPinned,
  postTasksBulkPoke,
  postTasksBulkProject,
  postTasksBulkTodo,
} from "@app/api/actions/tasks";
import type { Filters } from "@app/islands/app/route";
import type { Tag, Task } from "@app/api/types";
import { Button } from "@app/components/Button";
import { useConfirm } from "@app/components/Confirm";
import { Menu, MenuItem } from "@app/components/Menu";
import { CrossIcon } from "@app/components/icons/Icon";
import { copy } from "@app/clipboard";
import { BulkPriorityDialog } from "@app/islands/app/BulkPriorityDialog";
import { BulkTagDialog } from "@app/islands/app/BulkTagDialog";
import { ProjectSelectDialog } from "@app/islands/app/ProjectPicker";
import { SelectionDialog } from "@app/islands/app/SelectionDialog";

/**
 * Select all: the rows on screen added to the selection, or taken back out of it when they are
 * all in it already. Only those rows either way, because a selection can span projects and
 * searches, and neither press should lose what was picked somewhere else.
 */
export function selectAll(current: string[], here: string[]): string[] {
  return here.every((id) => current.includes(id))
    ? current.filter((id) => !here.includes(id))
    : [...new Set([...current, ...here])];
}

/**
 * The toolbar's row while picking, one request per action.
 *
 * Delete asks for confirmation and nothing else does. It is reversible now — a deleted task
 * goes to the finished list and can be put back from there — but it is still the one action
 * here that takes a row off the screen, and a whole selection disappearing on a mis-tap is
 * worth one question.
 *
 * The status button follows the view, which fixes the status every selected task has, so it is
 * always the one that moves them — the pinned view is todos, so it finishes them. Pinning gets
 * both buttons, because no view fixes that. See docs/interface.md.
 */
export function BulkBar({
  ids,
  chosen,
  tags,
  view,
  project,
  onDone,
  onCancel,
  onSelectAll,
  everything = false,
  access,
}: {
  ids: string[];
  /** The selected tasks the list can actually show, which is what the tag cloud counts. One
   *  picked and then filtered away is still acted on; it just has no tags to report. */
  chosen: Task[];
  tags: Tag[];
  view: Filters["view"];
  /** The project on screen, which is where the selection is now. Empty is the default. */
  project: string;
  onDone: () => void;
  /** Done picking, having done nothing. */
  onCancel: () => void;
  /** Every row the list is showing, or none of them when that is already the selection. */
  onSelectAll?: () => void;
  /** Whether the selection is already every row on screen. */
  everything?: boolean;
  /** Agent access for what is picked, at the end, where it stands outside picking too. */
  access?: ReactNode;
}) {
  // One prompt at a time, and both of them are dialogs. See the note on the bar below.
  const [asking, setAsking] = useState<
    "tag" | "priority" | "project" | "list" | null
  >(null);
  const [busy, setBusy] = useState(false);
  const confirm = useConfirm();
  const [copied, setCopied] = useState(false);

  /**
   * The ids, comma separated, for pasting somewhere that is not this application.
   *
   * Which is the point of a selection somebody made by eye: eleven ids picked out of ninety
   * rows is a filter nothing can express, and reading them off the screen one at a time is how
   * it gets done otherwise. It says so for a moment afterwards, because a copy that reports
   * nothing is a copy nobody trusts — the same answer the id on a row gives.
   */
  const copyIds = async () => {
    if (!(await copy(ids.join(", ")))) return;
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1200);
  };

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await action();
      onDone();
    } finally {
      setBusy(false);
    }
  };

  return (
    // Compact buttons, because eight controls at bar size wrapped to a second line. The row they
    // stand in keeps the toolbar's height, so picking swaps one row for the other and moves
    // nothing under it.
    //
    // Nothing is asked for in here: every prompt is a dialog, so the row is one height for as
    // long as it is on screen.
    <>
      {/* The count first, then the actions, which wrap among themselves; Agent access at the
          end, on the first line that has room for it. */}
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1 gap-y-2">
        {/* The way out and what the row is about, as one pill first in the row, where a
            selection starts reading: the cross, then the count. Raised as the buttons beside it
            and the tag pills are. The cross stops picking and does nothing to the selection;
            the count lists it, since it can span projects and searches and most of it may be
            nowhere on screen. Room for two figures of one width, so from 1 to 99 it is one
            width and nothing after it moves as the count goes up. */}
        <span className="raised flex h-7 shrink-0 items-center rounded-full bg-bg text-xs whitespace-nowrap text-muted">
          <button
            type="button"
            aria-label="Stop selecting"
            title="Stop selecting"
            onClick={onCancel}
            className="flex h-full items-center rounded-l-full pr-1 pl-2 hover:text-fg"
          >
            {/* Heavier, or its lines are thinner at this size than the 1.5px of the icons around it. */}
            <CrossIcon className="size-3.5" strokeWidth={2.5} />
          </button>
          <button
            type="button"
            disabled={ids.length === 0}
            onClick={() => setAsking("list")}
            className="flex h-full items-center rounded-r-full pr-2.5 pl-1 hover:text-fg disabled:opacity-50 disabled:hover:text-muted"
          >
            <span className="inline-block min-w-[2ch] text-right tabular-nums">
              {ids.length}
            </span>
            &nbsp;selected
          </button>
        </span>
        <Button
          size="compact"
          disabled={busy || ids.length === 0}
          onClick={() =>
            run(() =>
              view === "done" ? postTasksBulkTodo(ids) : postTasksBulkDone(ids),
            )
          }
        >
          {view === "done" ? "Todo" : "Done"}
        </Button>
        {/* Both, always. The view fixes the status every selected task has — a todo list is
              all todos — but it fixes nothing about pinning: a todo list holds pinned and
              unpinned tasks side by side, and a selection spanning both needs to say which. */}
        <Button
          size="compact"
          disabled={busy || ids.length === 0}
          onClick={() => run(() => postTasksBulkPinned(ids, true))}
        >
          Pin
        </Button>
        <Button
          size="compact"
          disabled={busy || ids.length === 0}
          onClick={() => run(() => postTasksBulkPinned(ids, false))}
        >
          Unpin
        </Button>
        {/* Not in the done view, where every row's age is when it was finished. */}
        {view === "done" ? null : (
          <Button
            size="compact"
            disabled={busy || ids.length === 0}
            onClick={() => run(() => postTasksBulkPoke(ids))}
          >
            Poke
          </Button>
        )}
        <Button
          size="compact"
          disabled={busy || ids.length === 0}
          onClick={() => setAsking("tag")}
        >
          Tag
        </Button>
        <Button
          size="compact"
          disabled={ids.length === 0}
          onClick={() => void copyIds()}
        >
          {copied ? "Copied" : "Copy ids"}
        </Button>
        {/* The ones used least, behind one button: ten across wrapped the bar to a second line
              on any window narrower than a laptop's with the rail open. Delete among them because
              it asks first anyway, so a menu in front of it costs one press, not a mistake. */}
        <Menu label="More" disabled={ids.length === 0}>
          {(close) => (
            <>
              {onSelectAll ? (
                <MenuItem
                  onClick={() => {
                    close();
                    onSelectAll();
                  }}
                >
                  {everything ? "Select none" : "Select all"}
                </MenuItem>
              ) : null}
              <MenuItem
                disabled={ids.length === 0}
                onClick={() => {
                  close();
                  setAsking("priority");
                }}
              >
                Priority
              </MenuItem>
              <MenuItem
                disabled={busy || ids.length === 0}
                onClick={() => {
                  close();
                  setAsking("project");
                }}
              >
                Move
              </MenuItem>
              <MenuItem
                danger
                disabled={busy || ids.length === 0}
                onClick={async () => {
                  close();
                  const yes = await confirm({
                    title: `Delete ${ids.length} tasks?`,
                    message:
                      "They go to the finished list, where you can put them back.",
                    confirm: "Delete",
                    danger: true,
                  });
                  if (yes) void run(() => postTasksBulkDelete(ids));
                }}
              >
                Delete…
              </MenuItem>
            </>
          )}
        </Menu>

        <div className="ml-auto flex shrink-0 items-center">{access}</div>
      </div>

      <SelectionDialog
        open={asking === "list"}
        ids={ids}
        onClose={() => setAsking(null)}
      />

      <BulkPriorityDialog
        open={asking === "priority"}
        ids={ids}
        onClose={() => setAsking(null)}
        onSaved={onDone}
      />

      {/* A press is the move: there is one project to choose, and moving back is the same
          press again. Choosing the one they are already in is nothing to do. */}
      <ProjectSelectDialog
        open={asking === "project"}
        title="Move to project"
        current={project}
        onChoose={(target) => {
          setAsking(null);
          if (target.slug === project || (!project && target.default)) return;
          void run(() => postTasksBulkProject(ids, target.slug));
        }}
        onClose={() => setAsking(null)}
      />

      <BulkTagDialog
        open={asking === "tag"}
        ids={ids}
        chosen={chosen}
        tags={tags}
        onClose={() => setAsking(null)}
        onSaved={onDone}
      />
    </>
  );
}
