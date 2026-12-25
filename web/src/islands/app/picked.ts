import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { getTasksById } from "@app/api/actions/tasks";
import { qk } from "@app/api/keys";
import { isOpen } from "@app/api/status";
import type { Task } from "@app/api/types";
import type { View } from "@app/islands/app/route";

/** The tasks picked on the list, or null when not picking. */
export type Selection = string[] | null;

/** A selection with nothing in it is no selection: picking ends with the last one unticked. */
export const picks = (ids: string[]): Selection => (ids.length ? ids : null);

/**
 * Lets go of a pick that was finished, reopened or deleted somewhere else, by an agent or in
 * another tab.
 *
 * A selection is all todos or all finished, and its row stands where the segments do: kept, the
 * last such pick left an empty list with no way to the done one, where the task now was.
 *
 * Only a pick whose row went while the question stayed the same is asked about, and by id, since
 * a row also goes when its tags change. That one, and one filtered away, are still picked.
 */
export function useLetGo(
  question: string,
  view: View,
  rows: Task[],
  selection: Selection,
  setSelection: React.Dispatch<React.SetStateAction<Selection>>,
) {
  const client = useQueryClient();
  const last = useRef({ question, ids: [] as string[] });
  useEffect(() => {
    const before = last.current;
    const ids = rows.map((task) => task.id);
    last.current = { question, ids };
    if (!selection || before.question !== question) return;
    for (const id of before.ids) {
      if (ids.includes(id) || !selection.includes(id)) continue;
      client
        .fetchQuery({ queryKey: qk.task(id), queryFn: () => getTasksById(id) })
        .then((task) => {
          if (isOpen(task) === (view !== "done")) return;
          setSelection((now) => now && picks(now.filter((x) => x !== id)));
        })
        // Not read, so not known to have changed: still picked.
        .catch(() => {});
    }
  });
}
