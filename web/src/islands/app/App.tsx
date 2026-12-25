import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import { useAges } from "@app/ago";
import { getTags, putTagsOrder } from "@app/api/actions/tags";
import {
  getTasks,
  patchTasksById,
  postTasksByIdDone,
  postTasksByIdTodo,
} from "@app/api/actions/tasks";
import type { Tag, Task } from "@app/api/types";
import { qk } from "@app/api/keys";
import { optimisticTask, restoreTasks } from "@app/api/optimistic";
import { isOpen } from "@app/api/status";
import { useBehind } from "@app/api/build";
import { useLive } from "@app/api/live";
import { Button } from "@app/components/Button";
import { Segmented } from "@app/components/Segmented";
import { CrossIcon, SearchIcon } from "@app/components/icons/Icon";
import { TextField } from "@app/components/TextField";
import { AgentAccess, useWhere } from "@app/islands/app/AgentAccess";
import { Nav } from "@app/islands/app/Nav";
import { TagCloud } from "@app/islands/app/TagCloud";
import { TaskRow } from "@app/islands/app/TaskRow";
import { NewTaskDialog } from "@app/islands/app/NewTaskDialog";
import { TaskDialog } from "@app/islands/app/TaskDialog";
import { useHeldOrder, type Moved } from "@app/islands/app/held";
import { BulkBar, selectAll } from "@app/islands/app/BulkBar";
import { Elsewhere } from "@app/islands/app/Elsewhere";
import { Access, Settings } from "@app/islands/app/Settings";
import { Rooms } from "@app/islands/app/Rooms";
import { useLastList } from "@app/islands/app/lastList";
import { picks, useLetGo, type Selection } from "@app/islands/app/picked";
import {
  printAnd,
  scrollToOffset,
  setScroller,
  storedScroll,
  useLocation,
  type Filters,
  type Location,
  type View,
} from "@app/islands/app/route";

export function App() {
  const { location, go, replace, close } = useLocation();
  useLive();
  useAges();
  /**
   * The tasks picked on the list, or null when not picking: never empty, since unticking the last
   * one ends it. Held here rather than in the list
   * so the phone's bar, which belongs to the rail, can let an agent in on them too.
   */
  const [selection, setSelection] = useState<Selection>(null);

  // A tags value the pills cannot represent can only have come from outside. It is dropped and
  // the URL rewritten, so the address bar never shows a filter that is not in effect.
  useEffect(() => {
    const raw = new URL(window.location.href).searchParams.get("tags");
    if (raw && raw !== printAnd(location.filters.tags)) replace(location);
    // Once, against the URL as it arrived.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (location.route.name === "settings") {
    return (
      <Shell location={location} onGo={go}>
        <Settings />
      </Shell>
    );
  }
  if (location.route.name === "access") {
    return (
      <Shell location={location} onGo={go}>
        <Access />
      </Shell>
    );
  }
  if (location.route.name === "rooms" || location.route.name === "room") {
    return (
      <Shell location={location} onGo={go}>
        <Rooms location={location} onGo={go} />
      </Shell>
    );
  }

  return (
    <Shell location={location} onGo={go} picked={selection}>
      <List
        location={location}
        onGo={go}
        onReplace={replace}
        onClose={close}
        selection={selection}
        setSelection={setSelection}
      />
    </Shell>
  );
}

function Shell({
  location,
  onGo,
  picked = null,
  children,
}: {
  location: Location;
  onGo: (next: Location) => void;
  picked?: string[] | null;
  children: React.ReactNode;
}) {
  // Two columns that scroll on their own above the breakpoint: the page itself does not move,
  // so the rail stays beside whatever the list is doing. Below it the page scrolls as one, which
  // is what a phone expects and what leaves room for a list at all.
  return (
    <div className="flex min-h-dvh flex-col md:h-dvh md:min-h-0 md:flex-row md:overflow-hidden">
      <Nav location={location} onGo={onGo} picked={picked} />
      <main className="flex min-w-0 flex-1 flex-col md:overflow-hidden">
        {children}
      </main>
    </div>
  );
}

function List({
  location,
  onGo,
  onReplace,
  onClose,
  selection,
  setSelection,
}: {
  location: Location;
  onGo: (next: Location) => void;
  onReplace: (next: Location) => void;
  onClose: (fallback: Location) => void;
  selection: Selection;
  setSelection: React.Dispatch<React.SetStateAction<Selection>>;
}) {
  const client = useQueryClient();
  const behind = useBehind();
  const { filters, route } = location;
  const { view } = filters;
  const where = useWhere(filters.project, filters.tags);
  useLastList(location, onReplace);
  // Picking ends with the list: Settings and back is a fresh list, as it was when this was the
  // list's own state.
  useEffect(() => () => setSelection(null), [setSelection]);
  const stopPicking = () => setSelection(null);
  /** The new-task dialog: null when shut, and otherwise the title it opens with. */
  const [writing, setWriting] = useState<string | null>(null);

  // Pinned is a property of a todo, so the pinned view is the todo list narrowed rather than a
  // status of its own; the others are the API's.
  const params = {
    project: filters.project,
    tags: printAnd(filters.tags),
    status: filters.view === "pinned" ? "todo" : filters.view,
    pinned: filters.view === "pinned" ? "true" : undefined,
    q: filters.q,
  };
  // The answer to the last question stays on screen while the next one is fetched. Without
  // this, lighting a tag empties the list for as long as the round trip takes — and an empty
  // list is not "wait", it is "there is nothing", which is a different sentence.
  const list = useQuery({
    queryKey: qk.taskList(JSON.stringify(params)),
    queryFn: () => getTasks(params),
    placeholderData: keepPreviousData,
  });
  /**
   * The snoozed ones, at the end of the todo list after a gap rather than behind a view of their
   * own: away, but still somebody's to do, and a tab was one more place to remember to look.
   * The same question otherwise, so a search or a tag narrows them as it narrows the rest.
   */
  const awayParams = { ...params, status: "snoozed", pinned: undefined };
  const snoozed = useQuery({
    queryKey: qk.taskList(JSON.stringify(awayParams)),
    queryFn: () => getTasks(awayParams),
    enabled: view === "todo",
    placeholderData: keepPreviousData,
  });
  const tags = useQuery({
    queryKey: qk.tagsOf(filters.project),
    queryFn: () => getTags(filters.project),
  });

  /**
   * The same search with nothing narrowing it, for what the filter is hiding.
   *
   * One request rather than one per section: every match on the account comes back and the ids
   * already on screen are taken out of it, so the two groups below the list are two slices of
   * one answer rather than two more round trips.
   *
   * Only once the bottom of the list is in view. Somebody who found what they wanted in the
   * first three rows never asks the question, and the answer is a whole-account scan.
   */
  const [deep, setDeep] = useState(false);
  const wider = useQuery({
    // Everywhere in this project: search is a project's, and another project's tasks are not
    // what this one's list is hiding.
    queryKey: qk.taskList(
      JSON.stringify({
        project: filters.project,
        q: filters.q,
        everywhere: true,
      }),
    ),
    queryFn: () =>
      getTasks({ project: filters.project, q: filters.q, status: "all" }),
    enabled: filters.q !== "" && deep,
    placeholderData: keepPreviousData,
  });

  // The browser restores scroll on a real navigation and not at all on a pushState one, so
  // closing a task on a long list would otherwise drop somebody at the top of it.
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setScroller(scroller.current);
    return () => setScroller(null);
  }, []);

  // A new search is a new question, and the old answer is not an answer to it.
  useEffect(() => setDeep(false), [filters.q]);

  /**
   * The foot of the list, watched rather than measured: a scroll handler asking where it is on
   * every frame is the same question answered worse.
   *
   * Not while the list is still coming. An empty page has its foot at the top of the window, so
   * an observer attached then reports the bottom as reached before there is a list to reach the
   * bottom of — which is how a lazy request fires on every search, immediately, and lazily only
   * in the comment above it.
   *
   * Rebuilt per search rather than kept, because a new observer reports what it sees when it
   * starts. Without that, a search whose results are short enough to leave the foot in view
   * would wait for an intersection that has already happened and will not happen again.
   */
  const foot = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = foot.current;
    if (!el || list.isPending) return;
    const eye = new IntersectionObserver(
      ([seen]) => seen?.isIntersecting && setDeep(true),
      // A little before it arrives, so the answer is usually there by the time it does.
      { root: scroller.current, rootMargin: "200px" },
    );
    eye.observe(el);
    return () => eye.disconnect();
  }, [filters.q, list.isPending]);
  useEffect(() => {
    if (route.name === "list" && list.data) {
      const offset = storedScroll();
      if (offset) scrollToOffset(offset);
    }
  }, [route.name, list.data]);

  // Both draw the answer first and send it after: one bit, and a button that waits a round
  // trip to show it is a button somebody presses twice.
  // A todo goes forward, snoozed or not; done and deleted both come back. There is no verb for
  // putting a deleted task in the done pile, because nobody has ever wanted one.
  const toggleDone = useMutation({
    mutationFn: (task: Task) =>
      isOpen(task) ? postTasksByIdDone(task.id) : postTasksByIdTodo(task.id),
    onMutate: (task) =>
      optimisticTask(client, task.id, (t) => ({
        ...t,
        status: isOpen(t) ? "done" : "todo",
      })),
    onError: (_err, _task, before) => before && restoreTasks(client, before),
    onSettled: () => client.invalidateQueries({ queryKey: qk.tasks }),
  });

  const togglePinned = useMutation({
    mutationFn: (task: Task) =>
      patchTasksById(task.id, { pinned: !task.pinned }),
    onMutate: (task) => {
      // The cache is put in its new order now, so the answer moves nothing; the screen holds
      // its order a moment longer, so the next row to pin is still where it was.
      order.press(task.id);
      return optimisticTask(
        client,
        task.id,
        (t) => ({ ...t, pinned: !t.pinned }),
        view === "done" ? undefined : qk.taskList(JSON.stringify(params)),
      );
    },
    onError: (_err, _task, before) => before && restoreTasks(client, before),
    onSettled: () => client.invalidateQueries({ queryKey: qk.tasks }),
  });

  /**
   * The arrangement is drawn before the server has it, because the pill is already where the
   * finger let go of it — putting it back for one round trip is the cloud arguing with what
   * somebody just did.
   */
  const arrange = useMutation({
    mutationFn: (slugs: string[]) => putTagsOrder(filters.project, { slugs }),
    onMutate: (slugs) => {
      const key = qk.tagsOf(filters.project);
      const before = client.getQueryData<{ tags: Tag[] }>(key);
      if (before) {
        const by = new Map(before.tags.map((tag) => [tag.slug, tag]));
        client.setQueryData(key, {
          tags: slugs.flatMap((slug) => by.get(slug) ?? []),
        });
      }
      return before;
    },
    onError: (_err, _slugs, before) =>
      before && client.setQueryData(qk.tagsOf(filters.project), before),
    onSettled: () => client.invalidateQueries({ queryKey: qk.tags }),
  });

  const toggleTag = (slug: string) => {
    const next = filters.tags.includes(slug)
      ? filters.tags.filter((s) => s !== slug)
      : [...filters.tags, slug];
    onGo({ ...location, filters: { ...filters, tags: next } });
  };

  // Held still for a moment after a pin: see useHeldOrder.
  const order = useHeldOrder(
    JSON.stringify(params),
    list.data?.tasks ?? [],
    (moved) => {
      follow.current = moved;
    },
  );
  const tasks = order.tasks;
  /** After the end of the todo list, so not while there is more of it to load. */
  const away =
    view === "todo" && !list.data?.next_cursor
      ? (snoozed.data?.tasks ?? [])
      : [];
  /** Every row on screen, which is what a selection is made from. */
  const rows = away.length ? [...tasks, ...away] : tasks;
  useLetGo(JSON.stringify(params), view, rows, selection, setSelection);
  const rowOf = (task: Task, apart: boolean) => (
    <TaskRow
      key={task.id}
      task={task}
      apart={apart}
      picking={selection !== null}
      selected={selection?.includes(task.id) ?? false}
      onSelect={(id) =>
        setSelection((current) =>
          picks(
            current?.includes(id)
              ? current.filter((x) => x !== id)
              : [...(current ?? []), id],
          ),
        )
      }
      onOpen={(id) => onGo({ ...location, route: { name: "task", id } })}
      onToggleDone={(t) => toggleDone.mutate(t)}
      onTogglePinned={(t) => togglePinned.mutate(t)}
    />
  );
  // Replaces rather than pushes, like the typing that filled it: clearing a five-letter query
  // should not be a sixth entry to press back through.
  const clearSearch = () =>
    onReplace({ ...location, filters: { ...filters, q: "" } });
  // Showing one question's answer while another is in flight. A background refetch of the same
  // question is not this: the rows do not change, and a bar that blinks on every one of those
  // is noise rather than news.
  const stale = list.isPlaceholderData || list.isLoading;

  /*
   * The rows a hold let go of flash where they land, because a row that has moved looks like
   * every other row. Not followed: the list settles a few seconds after the press, and scrolling
   * then would take somebody away from wherever they have got to since.
   */
  const follow = useRef<Moved[] | null>(null);
  useLayoutEffect(() => {
    const moved = follow.current;
    if (!moved) return;
    follow.current = null;

    for (const going of moved) {
      const now = tasks.findIndex((task) => task.id === going.id);
      if (now === -1 || now === going.from) continue;
      const row = scroller.current?.querySelector(`[data-task="${going.id}"]`);
      if (!(row instanceof HTMLElement)) continue;
      // Taken off again as soon as it has played. A class left behind replays every time the
      // row is reordered — the browser restarts a CSS animation on an element that is taken
      // out of the DOM and put back — so rows pinned earlier would flash along with this one.
      // The timer is for reduced motion, where animationend never comes.
      row.classList.remove("flash");
      void row.offsetWidth; // restart it, if the same row flashed a moment ago
      row.classList.add("flash");
      const done = () => row.classList.remove("flash");
      row.addEventListener("animationend", done, { once: true });
      window.setTimeout(done, 1200);
    }
  }, [tasks]);

  // Here from the breakpoint the rail shows up at; below it, in the phone's bar, where the
  // toolbar had no room left for it. While picking, the link is for the tasks picked: "check"
  // and their ids come with it.
  const access = (
    <AgentAccess
      project={where.project}
      group={where.group}
      tasks={selection ?? undefined}
      trigger={(open) => (
        <Button
          // The size of what stands beside it: New task's in the toolbar, the actions' while
          // picking.
          size={selection ? "compact" : "bar"}
          className="max-md:hidden"
          onClick={open}
        >
          Agent access
        </Button>
      )}
    />
  );

  return (
    <div className="relative flex flex-col md:min-h-0 md:flex-1">
      {/*
        What asks the question stays put and what answers it scrolls. The head is short and is
        needed at any point in a long list — it is the query that produced what is under it.

        Full width with the column inside, rather than a scrolling column, so the scrollbar is
        at the edge of the window where a scrollbar belongs.
      */}
      <div className="mx-auto w-full max-w-3xl shrink-0 px-3 pt-3 md:px-6 md:pt-4">
        {/* Above everything it might be wrong about: the page is older than the server, and
            what it draws may not be what the server now means. */}
        {behind ? (
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mb-3 w-full rounded-md bg-brand px-3 py-2 text-left text-sm text-brand-ink"
          >
            Update available. Tap to reload
          </button>
        ) : null}
        {/* Search, tags, then the row that acts: the query first, read down the screen, and
            what to do with what it found last, next to the list it does it to. */}
        {/* The icon says what the box is for without spending the placeholder on it, and stays
          there once somebody has typed and the placeholder is gone. */}
        <span className="relative flex items-center">
          <SearchIcon className="pointer-events-none absolute left-3 text-faint" />
          <TextField
            type="search"
            placeholder="Search"
            // The browser draws its own clear button inside a search field, in its own place and
            // at its own size, and only on some of them. One of ours, everywhere.
            className="w-full pr-10 pl-9 [&::-webkit-search-cancel-button]:hidden"
            value={filters.q}
            // Replaces rather than pushes, so a five-letter query is one entry to press back
            // through rather than five.
            onChange={(e) =>
              onReplace({
                ...location,
                filters: { ...filters, q: e.target.value },
              })
            }
            // Escape is what a search field does everywhere, and half the browsers that draw
            // their own clear button wire it up. It is a keystroke away from the caret, which
            // is where the hand already is.
            onKeyDown={(e) => e.key === "Escape" && clearSearch()}
          />
          {filters.q ? (
            <button
              type="button"
              aria-label="Clear the search"
              onClick={clearSearch}
              className="absolute right-2 rounded-md p-1.5 text-faint hover:bg-fill hover:text-fg"
            >
              <CrossIcon />
            </button>
          ) : null}
        </span>

        <div className="mt-3">
          <TagCloud
            tags={tags.data?.tags ?? []}
            selected={filters.tags}
            onToggle={toggleTag}
            onOnly={(slug) =>
              onGo({ ...location, filters: { ...filters, tags: [slug] } })
            }
            onReorder={(slugs) => arrange.mutate(slugs)}
          />
        </div>
      </div>

      {/* Which list, then Agent access and New task at the end. While picking — a row's box
          ticked — the row is the selection's: the actions stand where the segments did. One
          row swapped for another at the same height, rather than a bar docked over the foot of
          the list.

          Its own block rather than the head's last line, so on a phone, where the page scrolls
          as one, it can stay at the top while picking: the actions are wanted at any point down
          a long list. Stuck, most of the room above it scrolls away, and a little below keeps
          the rows off its edge — taken back by as much margin, so starting to pick moves
          nothing. */}
      <div
        // Further from the tags than from the tasks: it acts on the list, so it sits with it.
        // Above the breakpoint the list scrolls under it, so it keeps a band of its own below,
        // and the list starts that much nearer the top of its box: rows scrolled up stop 6px
        // short of the buttons rather than 2px, and at rest the first is 8px away.
        className={`mx-auto w-full max-w-3xl shrink-0 px-3 pt-7 md:px-6 md:pb-1 ${
          selection
            ? "max-md:sticky max-md:-top-4 max-md:z-20 max-md:-mb-2 max-md:bg-page max-md:pb-2"
            : ""
        }`}
      >
        <div className="flex min-h-9 flex-wrap items-center justify-between gap-1.5 sm:gap-2">
          {selection ? (
            <BulkBar
              ids={selection}
              chosen={rows.filter((task) => selection.includes(task.id))}
              tags={tags.data?.tags ?? []}
              view={filters.view}
              project={filters.project}
              access={access}
              onCancel={stopPicking}
              everything={
                rows.length > 0 &&
                rows.every((task) => selection.includes(task.id))
              }
              onSelectAll={() =>
                setSelection((current) =>
                  picks(
                    selectAll(
                      current ?? [],
                      rows.map((task) => task.id),
                    ),
                  ),
                )
              }
              onDone={() => {
                stopPicking();
                client.invalidateQueries({ queryKey: qk.tasks });
                client.invalidateQueries({ queryKey: qk.tags });
              }}
            />
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <Segmented
                  label="Which list"
                  value={filters.view}
                  options={["pinned", "todo", "done"] as const}
                  onChange={(next) =>
                    onGo({ ...location, filters: { ...filters, view: next } })
                  }
                />
              </div>

              <div className="flex items-center gap-1.5 sm:gap-2">
                {access}
                <Button
                  variant="solid"
                  size="bar"
                  onClick={() => setWriting("")}
                >
                  New task
                </Button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Its own row rather than an overlay: it is the same two pixels whatever is under it,
          and it moves nothing on the way in or out. */}
      <div className="h-0.5 shrink-0 overflow-hidden" aria-hidden="true">
        {stale ? <div className="pulse h-full w-full" /> : null}
      </div>

      <div
        ref={scroller}
        className="md:min-h-0 md:flex-1 md:overflow-y-auto md:overscroll-contain"
      >
        <div
          className={`mx-auto w-full max-w-3xl px-3 pb-4 md:px-6 ${
            stale ? "opacity-60" : ""
          }`}
          aria-busy={stale}
        >
          {rows.length === 0 &&
          !stale &&
          !(view === "todo" && snoozed.isLoading) ? (
            <Empty
              filters={filters}
              onClear={(next) => onGo({ ...location, filters: next })}
              onWrite={(title) => setWriting(title)}
              onView={
                selection
                  ? (next) => {
                      stopPicking();
                      onGo({
                        ...location,
                        filters: { ...filters, view: next },
                      });
                    }
                  : undefined
              }
            />
          ) : (
            <>
              {tasks.length > 0 ? (
                <ul className="mt-1.5 flex flex-col gap-2 md:mt-0.5">
                  {tasks.map((task, i) =>
                    rowOf(
                      task,
                      // A wider gap where the run changes, so the bands are something to see
                      // rather than something to work out by reading down the column.
                      //
                      // Not in the finished list, which is one run: it is ordered by when
                      // things were finished and by nothing else, so a band drawn where the pin
                      // or the number changes is a line across a list that is not sorted by
                      // either.
                      filters.view !== "done" &&
                        i > 0 &&
                        order.rankOf(tasks[i - 1]!) !== order.rankOf(task),
                    ),
                  )}
                </ul>
              ) : null}
              {/* Further apart than a band inside the list: not a change of rank among what is
                  to do now, but the end of it. Soonest back first, each row saying when. */}
              {away.length > 0 ? (
                <ul
                  aria-label="Snoozed"
                  className={`flex flex-col gap-2 ${tasks.length > 0 ? "mt-10" : "mt-1.5 md:mt-0.5"}`}
                >
                  {away.map((task) => rowOf(task, false))}
                </ul>
              ) : null}
            </>
          )}

          {/* Watched rather than measured, and below the list rather than after it: what marks
              the foot is where the rows end, whether there were twenty of them or none. */}
          <div ref={foot} aria-hidden="true" />

          {filters.q ? (
            <Elsewhere
              found={wider.data?.tasks ?? []}
              shown={rows}
              view={filters.view}
              waiting={deep && wider.isPending}
              onOpen={(id) =>
                onGo({ ...location, route: { name: "task", id } })
              }
            />
          ) : null}

          {/* A search turns pagination off, so the button is not drawn while the box has
          something in it. */}
          {list.data?.next_cursor && !filters.q ? (
            <div className="mt-4 flex justify-center">
              <Button
                onClick={() =>
                  getTasks({ ...params, cursor: list.data.next_cursor }).then(
                    () => client.invalidateQueries({ queryKey: qk.tasks }),
                  )
                }
              >
                Load more
              </Button>
            </div>
          ) : null}
        </div>
      </div>

      {/* Opened with whatever pills are lit: filtering to home and pressing new task means a
          home task, and typing the word again is work the screen knows the answer to. The
          title comes the same way from a search that found nothing.

          The search is cleared when a task is actually written, not when the dialog opens:
          somebody who changes their mind and closes it has their words back, and somebody who
          goes through with it is not left filtering the list by the title of the one task they
          just made. */}
      <NewTaskDialog
        open={writing !== null}
        project={filters.project}
        tags={filters.tags}
        title={writing ?? ""}
        onClose={() => setWriting(null)}
        onCreated={() => onGo({ ...location, filters: { ...filters, q: "" } })}
      />

      {route.name === "task" ? (
        <TaskDialog
          id={route.id}
          toComment={route.comment}
          // Replaced: the same task, its address now naming the comment pressed.
          onComment={(n) =>
            onReplace({
              ...location,
              route: { name: "task", id: route.id, comment: n },
            })
          }
          project={filters.project}
          group={where.group}
          onClose={() => onClose({ ...location, route: { name: "list" } })}
          // Replaced rather than pushed: it is the same place, drawn over the right list.
          onElsewhere={(there) =>
            onReplace({
              ...location,
              filters: {
                ...filters,
                project: there.default ? "" : there.slug,
                tags: [],
              },
            })
          }
        />
      ) : null}
    </div>
  );
}

/**
 * An empty list, and why.
 *
 * "No tasks yet" under a filter is a sentence that is not true, and somebody reading it has to
 * look back up at the bar to work out what they did — so the emptiness names what is narrowing
 * the list and offers to undo exactly that, rather than a general reset that might clear
 * something they meant to keep.
 *
 * Four of them, because they mean four different things: the account is empty, which is true
 * once; the search matched nothing; the tags match nothing; or a view of the same list happens
 * to have nothing in it, which is not a filter to clear.
 */
function Empty({
  filters,
  onClear,
  onWrite,
  onView,
}: {
  filters: Filters;
  onClear: (next: Filters) => void;
  /** What was searched for, on its way to being the title of a task instead. */
  onWrite: (title: string) => void;
  /** To another view, ending the picking. Only while picking, when the segments are not drawn. */
  onView?: (next: View) => void;
}) {
  const searching = filters.q !== "";
  const tagged = filters.tags.length > 0;
  const next = filters.view === "todo" ? "done" : "todo";
  const across = onView ? (
    <Button onClick={() => onView(next)}>Show {next}</Button>
  ) : null;

  if (!searching && !tagged) {
    return (
      <div className="mt-8 flex flex-col items-center gap-3">
        <p className="text-sm text-muted">
          {filters.view === "pinned"
            ? "Nothing is pinned."
            : filters.view === "done"
              ? "Nothing finished yet."
              : "No tasks yet."}
        </p>
        {across}
      </div>
    );
  }

  // The label says what pressing it takes away, so nobody has to press it to find out — and
  // it takes away one thing. Clearing the tags as well threw away the part of the filter
  // somebody had set deliberately along with the part they had just mistyped.
  const what = searching ? "the search" : "the tags";

  return (
    <div className="mt-8 flex flex-col items-center gap-3">
      <p className="text-sm text-muted">
        Nothing matched{" "}
        {searching ? <b className="text-fg">{filters.q}</b> : null}
        {searching && tagged ? " under " : null}
        {tagged ? <b className="text-fg">{filters.tags.join(", ")}</b> : null}.
      </p>
      <div className="flex flex-wrap items-center justify-center gap-2">
        {/* A search that matched nothing is usually a task somebody has written into the
            wrong box. The words are already typed; this is the shortest way from there to a
            task, and it carries the lit tags along like any other new task. */}
        {searching ? (
          <Button variant="solid" onClick={() => onWrite(filters.q)}>
            Create a task
          </Button>
        ) : null}
        {across}
        <Button
          onClick={() =>
            onClear({
              ...filters,
              q: "",
              tags: searching ? filters.tags : [],
            })
          }
        >
          Clear {what}
        </Button>
      </div>
    </div>
  );
}
