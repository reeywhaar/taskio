import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  deleteTasksById,
  deleteTasksByIdCommentsById,
  getTasksById,
  patchTasksById,
  patchTasksByIdCommentsById,
  postTasksByIdComments,
  postTasksByIdDone,
  postTasksByIdPoke,
  postTasksByIdTodo,
} from "@app/api/actions/tasks";
import { ApiError } from "@app/api/transport";
import { copy } from "@app/clipboard";
import { getProjects } from "@app/api/actions/projects";
import type {
  Comment,
  Group,
  Project,
  Task,
  TaskDetail,
  TaskStub,
} from "@app/api/types";
import { qk } from "@app/api/keys";
import { ago, MONTH, WEEK } from "@app/ago";
import { Button } from "@app/components/Button";
import { Dialog } from "@app/components/Dialog";
import {
  CommentIcon,
  MoonIcon,
  PencilIcon,
  PinIcon,
} from "@app/components/icons/Icon";
import { Dummy } from "@app/components/Dummy";
import { Group as Caption } from "@app/components/Field";
import { CommentDialog, type Writing } from "@app/islands/app/CommentDialog";
import { emptyDraft, TaskForm, type Draft } from "@app/islands/app/TaskForm";
import { Preview } from "@app/islands/app/Preview";
import { NewTaskDialog } from "@app/islands/app/NewTaskDialog";
import { AgentAccessDialog } from "@app/islands/app/AgentAccess";
import { dayOf, SnoozeDialog } from "@app/islands/app/SnoozeDialog";
import { isOpen } from "@app/api/status";
import { finishInComment, finishInTask } from "@app/uploads";
import { ProjectLabel, projectNamed } from "@app/islands/app/ProjectPicker";
import { TaskId } from "@app/islands/app/TaskId";

/** The fields as the server has them. */
function seed(task: TaskDetail): Draft {
  return {
    title: task.title,
    description: task.description,
    priority: String(task.priority),
    tags: task.tags,
    color: task.color,
    project: task.project,
  };
}

/** Whether the fields say something the server copy does not. Tags as a set: a pill pressed
 *  off and on again has moved to the end of the list, which is not a change to the task. */
function differs(draft: Draft, task: TaskDetail): boolean {
  return (
    draft.title !== task.title ||
    draft.description !== task.description ||
    (Number(draft.priority) || 0) !== task.priority ||
    draft.color !== task.color ||
    draft.project !== task.project ||
    draft.tags.length !== task.tags.length ||
    draft.tags.some((tag) => !task.tags.includes(tag))
  );
}

/** Which face the dialog shows: the fields to write in, or the task as it reads. */
export type Mode = "edit" | "preview";

/**
 * A modal at every size. The editor is a route, so the system back gesture closes it rather
 * than the whole application — which on a phone is the difference between a working app and
 * one that feels broken.
 *
 * Two faces, switched from the title bar: the fields, and the task as it reads. One dialog
 * rather than a preview opened over the editor, because they are the same task in the same
 * place, and a second modal is a second thing to close. It opens read: a task is looked at far
 * more often than it is changed, and Edit is one press. A new task opens written.
 *
 * A mention opens the task it names over this one, read rather than written: following a
 * reference is reading, and the task underneath is where somebody was.
 */
export function TaskDialog({
  id,
  project,
  onClose,
  onElsewhere,
  initialMode = "preview",
  toComment,
  onComment,
  group,
}: {
  id: string;
  /** The project the list behind it is showing, by slug; empty is the default. */
  project: string;
  onClose: () => void;
  /** The task turned out to be in another project, which the list should be showing. */
  onElsewhere?: (project: Project) => void;
  initialMode?: Mode;
  /** One of its comments, by number, to open onto: a mention of 8qw4tz9k#3, or a link to it. */
  toComment?: number;
  /** A comment's number pressed, for the address to name it. Only the dialog the address is
   *  about has one; a task opened over it from a mention leaves the address alone. */
  onComment?: (n: number) => void;
  /** The group the list is showing, which a link for an agent made from here asks it to keep
   *  to — when the task is one of the group's. */
  group?: Group;
}) {
  const client = useQueryClient();
  const projects = useQuery({ queryKey: qk.projects, queryFn: getProjects });
  const task = useQuery({
    queryKey: qk.task(id),
    queryFn: () => getTasksById(id),
  });
  const [draft, setDraft] = useState<Draft>(emptyDraft());
  const [error, setError] = useState("");
  const [mode, setMode] = useState<Mode>(initialMode);
  /** The dialog that lets an agent in on this task. */
  const [agent, setAgent] = useState(false);
  /** The task a mention opened over this one, read first, and the comment it named if any. */
  const [peek, setPeek] = useState<{ id: string; comment?: number } | null>(
    null,
  );
  const openPeek = (to: string, n?: number) => setPeek({ id: to, comment: n });

  /**
   * What the preview is showing, which is not always what the task now says.
   *
   * An edit from somewhere else arrives as an event and replaces the draft under the reader —
   * a page of prose swapping mid-sentence. This holds the text the preview opened with and
   * offers the newer one as a button. Null until there is something to hold.
   */
  const [shown, setShown] = useState<string | null>(null);
  useEffect(() => {
    if (mode === "preview" && shown === null && task.data)
      setShown(task.data.description);
  }, [mode, shown, task.data]);
  const newer =
    mode === "preview" && shown !== null && shown !== draft.description;
  const read = () => {
    setShown(draft.description);
    setMode("preview");
  };
  /** A tick in the preview is an edit to the text it was rendered from, and the draft's too. */
  const ticked = (next: string) => {
    setShown(next);
    setDraft((current) => ({ ...current, description: next }));
  };

  /**
   * Seeded from the server copy — but over a draft nobody has touched, and only that.
   *
   * The task is fetched again whenever anything invalidates it: marking it done does, and so
   * does an edit arriving from elsewhere. Seeding over the fields each time was the dialog
   * throwing away what somebody had typed since — a verdict written and then the task marked
   * done came back as an empty description, with Save still there to press and nothing left to
   * save.
   */
  const seededFrom = useRef<TaskDetail | undefined>(undefined);
  useEffect(() => {
    if (!task.data) return;
    const was = seededFrom.current;
    seededFrom.current = task.data;
    setDraft((current) =>
      was && differs(current, was) ? current : seed(task.data),
    );
  }, [task.data]);

  /**
   * The list behind a task is its own project's. Opened from a mention, or from a link, a task
   * can be in a project other than the one on screen — and a dialog over the wrong list is
   * a task somebody closes and then cannot find.
   */
  const lives = task.data?.project;
  useEffect(() => {
    const all = projects.data?.projects;
    if (!lives || !all || !onElsewhere) return;
    const here = projectNamed(all, project);
    const there = all.find((p) => p.slug === lives);
    if (here && there && here.id !== there.id) onElsewhere(there);
    // Asked when the task or the project on screen changes, not when a callback does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lives, project, projects.data]);

  /**
   * One reading of the status, used by the button's word and by what the button does.
   *
   * Two readings is how they disagree: while the task is still loading the footer already draws
   * a button, and a label computed one way beside an action computed another way is a button
   * that says Mark done and marks it todo.
   */
  const status = task.data?.status ?? "todo";
  const finish = {
    todo: "Mark done",
    snoozed: "Mark done",
    done: "Mark as todo",
    deleted: "Restore",
  }[status];

  const invalidate = () => {
    client.invalidateQueries({ queryKey: qk.tasks });
    client.invalidateQueries({ queryKey: qk.tags });
  };

  // A picture still uploading lands in the saved text once it is there, dialog or no dialog.
  const write = () =>
    patchTasksById(id, {
      title: draft.title,
      description: draft.description,
      tags: draft.tags,
      priority: Number(draft.priority) || 0,
      color: draft.color,
      // Only when it was changed: a task saved from where it is should not so much as ask to
      // move, and a token confined to its project would be refused for asking.
      ...(task.data && draft.project !== task.data.project
        ? { project: draft.project }
        : {}),
    }).then((saved) => {
      finishInTask(id, draft.description);
      return saved;
    });

  const save = useMutation({
    mutationFn: write,
    onSuccess: () => {
      invalidate();
      onClose();
    },
    onError: (err) =>
      setError(err instanceof ApiError ? err.message : "Something went wrong."),
  });

  /**
   * What is in the fields, written first if it says anything new — by every button that does
   * something to the task, not only by Save.
   *
   * A verdict is often the last thing written on a task, why it is done or why it is not worth
   * doing, and the next press is Mark done or Delete. Either one used to leave the verdict in
   * the fields, and the fields were then thrown away. A save the server refuses stops the rest
   * and says why, rather than losing the words a second way.
   */
  const flush = async () => {
    if (task.data && differs(draft, task.data)) await write();
  };

  /** The comment being written or edited, in a dialog of its own over this one. */
  const [writing, setWriting] = useState<Writing>(null);
  /** Waits for the task to come back, so the dialog closing shows the new words and not the old. */
  const sendComment = async (body: string) => {
    const sent = writing?.id
      ? await patchTasksByIdCommentsById(id, writing.id, body)
      : await postTasksByIdComments(id, body);
    // A picture still uploading lands in the comment once it is there.
    finishInComment(id, sent.id, body);
    await client.invalidateQueries({ queryKey: qk.task(id) });
    invalidate();
  };

  // A todo goes forward, snoozed or not; done and deleted both come back. A status is what
  // somebody came to change, so it closes, as Delete does; the pin and the poke are properties,
  // and stay.
  const toggleDone = useMutation({
    mutationFn: async () => {
      await flush();
      await (isOpen({ status })
        ? postTasksByIdDone(id)
        : postTasksByIdTodo(id));
    },
    onSuccess: () => {
      invalidate();
      onClose();
    },
    onError: (err) =>
      setError(err instanceof ApiError ? err.message : "Something went wrong."),
  });

  // A property rather than a status, so it stays open: the task is still the one being edited.
  const togglePinned = useMutation({
    mutationFn: async (next: boolean) => {
      await flush();
      return patchTasksById(id, { pinned: next });
    },
    // The answer is the task, so the pin is drawn from it at once rather than after a refetch.
    onSuccess: (updated) => {
      if (updated)
        client.setQueryData<TaskDetail>(
          qk.task(id),
          (old) => old && { ...old, ...updated },
        );
      invalidate();
    },
    onError: (err) =>
      setError(err instanceof ApiError ? err.message : "Something went wrong."),
  });
  /**
   * The pin as pressed, while the press is on its way: drawn from the server's copy it changed
   * a beat after the press, once the save, the write and the refetch were done, and the beat
   * read as the press not taking.
   */
  const pinned = togglePinned.isPending
    ? togglePinned.variables
    : task.data?.pinned;

  // Says the task still stands, and the row's age starts again. Stays open, like the pin.
  const poke = useMutation({
    mutationFn: async () => {
      await flush();
      await postTasksByIdPoke(id);
    },
    onSuccess: () => invalidate(),
    onError: (err) =>
      setError(err instanceof ApiError ? err.message : "Something went wrong."),
  });

  /**
   * A new task from this one: the new-task dialog, filled with what is on screen and a last
   * line saying where it came from — a mention, so the two are linked both ways once it is
   * added. Nothing is written until it is; the project it goes to is that dialog's label. The
   * comments stay here, as this one's history, and so does the pin.
   */
  const [copying, setCopying] = useState<Draft | null>(null);
  const startCopy = () =>
    setCopying({
      ...draft,
      description: draft.description.trim()
        ? `${draft.description.trimEnd()}\n\nCopied from @${id}.`
        : `Copied from @${id}.`,
    });

  /**
   * Off the list until then, or back on it now: either way a status, so it closes, as Mark done
   * does. 0 wakes it.
   */
  const [snoozing, setSnoozing] = useState(false);
  const snoozeUntil = async (until: number) => {
    try {
      await flush();
      await patchTasksById(id, { snoozed_until: until });
      setSnoozing(false);
      invalidate();
      onClose();
    } catch (err) {
      setSnoozing(false);
      setError(err instanceof ApiError ? err.message : "Something went wrong.");
    }
  };

  const remove = useMutation({
    mutationFn: async () => {
      await flush();
      await deleteTasksById(id);
    },
    onSuccess: () => {
      invalidate();
      onClose();
    },
    onError: (err) =>
      setError(err instanceof ApiError ? err.message : "Something went wrong."),
  });

  /** The task's own project, which is what a link for an agent made from here reaches. */
  const home = task.data
    ? projectNamed(projects.data?.projects ?? [], task.data.project)
    : undefined;
  const lit = new Set(task.data?.tags ?? []);
  const agentGroup =
    group &&
    home &&
    projectNamed(projects.data?.projects ?? [], project)?.id === home.id &&
    group.tags.every((t) => lit.has(t))
      ? group
      : undefined;

  return (
    <Dialog
      open
      wide
      onClose={onClose}
      // "Task" either way: the name itself is at the head of the body, read or written. Not
      // drawn: the project, id and age around it already say it is a task.
      title={task.data ? "Task" : "Loading"}
      hideTitle
      actions={
        task.data ? (
          <>
            {/* The link and "check 8qw4tz9k" in one copy: what was pasted into an agent, in two
                goes, every time a task was handed over. */}
            <Button size="compact" onClick={() => setAgent(true)}>
              Agent access
            </Button>
            {mode === "edit" ? (
              // Even with no description: the read face is the title, the facts and the comments
              // too, and hiding the way to it left the task with no way back to reading.
              <Button size="compact" onClick={read}>
                View
              </Button>
            ) : (
              <>
                {newer ? (
                  <Button
                    size="compact"
                    onClick={() => setShown(draft.description)}
                  >
                    Update
                  </Button>
                ) : null}
                <Button size="compact" onClick={() => setMode("edit")}>
                  Edit
                </Button>
              </>
            )}
          </>
        ) : null
      }
      aside={
        task.data ? (
          <>
            {/* The id first, the project after it: the id is the task's name here, and the
                project is where it lives. */}
            <TaskId id={task.data.id} />
            <ProjectLabel
              value={draft.project}
              onChange={(slug) => setDraft({ ...draft, project: slug })}
              hint={
                <p>
                  Moving it takes its tags along: they are the new
                  project&apos;s tags from then on.
                </p>
              }
            />
            {/* The row's own control, beside the id: the same icon for the same thing. */}
            <button
              type="button"
              aria-label={pinned ? "Unpin" : "Pin"}
              title={pinned ? "Unpin" : "Pin"}
              aria-pressed={pinned}
              disabled={togglePinned.isPending}
              onClick={() => togglePinned.mutate(!pinned)}
              // Pinned, the same capsule as on the row.
              className={
                pinned
                  ? "wash inline-flex size-5 shrink-0 items-center justify-center self-center rounded-md text-xs"
                  : "flex items-center self-center rounded-md p-0.5 text-base text-faint hover:bg-line hover:text-fg"
              }
            >
              <PinIcon />
            </button>
            {/* Beside the pin rather than in the footer, which it pushed onto two rows on a
                phone: the same kind of thing, where the task sits, and drawn the same way. */}
            {isOpen({ status }) ? (
              <button
                type="button"
                aria-label="Snooze…"
                title={
                  task.data.snoozed_until
                    ? `Snoozed until ${dayOf(new Date(task.data.snoozed_until * 1000))}`
                    : "Snooze…"
                }
                aria-pressed={status === "snoozed"}
                onClick={() => setSnoozing(true)}
                className={
                  status === "snoozed"
                    ? "wash inline-flex size-5 shrink-0 items-center justify-center self-center rounded-md text-xs"
                    : "flex items-center self-center rounded-md p-0.5 text-base text-faint hover:bg-line hover:text-fg"
                }
              >
                <MoonIcon />
              </button>
            ) : null}
            <Age
              task={task.data}
              pending={poke.isPending}
              onPoke={() => poke.mutate()}
            />
          </>
        ) : null
      }
      footer={
        <>
          {/* Not shown on a task already in the bin: there is nothing further to do to it
              from here, and a Delete that does nothing is worse than no Delete. */}
          {status === "deleted" ? null : (
            <Button variant="danger" onClick={() => remove.mutate()}>
              Delete
            </Button>
          )}
          <Button onClick={startCopy}>Copy</Button>

          <span className="flex-1" />
          {/* What it does, rather than what it is called elsewhere: "Finish" read as finishing
              the editing. */}
          <Button onClick={() => toggleDone.mutate()}>{finish}</Button>
          <Button
            variant="solid"
            onClick={() => save.mutate()}
            disabled={save.isPending}
          >
            Save
          </Button>
        </>
      }
    >
      {task.isError ? (
        <p className="text-sm text-accent">
          {task.error instanceof ApiError
            ? task.error.message
            : "That task could not be read."}
        </p>
      ) : null}

      {/* The shape of the form, not an empty dialog: the fields arrive in place rather than
          appearing where nothing was. */}
      {!task.data && !task.isError ? (
        <div className="flex flex-col gap-4">
          <Dummy className="h-9 w-full" />
          <div className="flex flex-col gap-2">
            <Dummy className="h-4 w-14" />
            <Dummy className="h-40 w-full" />
          </div>
          <div className="flex items-start justify-between gap-6">
            <Dummy className="h-9 w-40" />
            <Dummy className="h-9 w-32" />
          </div>
          <Dummy className="h-7 w-52" />
        </div>
      ) : null}

      {task.data ? (
        // A floor under all of it rather than under the description, so a short task does not
        // read as a dialog shrunk to fit, and its comments sit right under its words. Growing
        // and never shrinking: a stated min-height replaces the one that kept it from going
        // shorter than its content. Above the breakpoint only; a phone's dialog is the screen.
        <div className="flex flex-[1_0_auto] flex-col gap-4 sm:min-h-50">
          {mode === "edit" ? (
            <TaskForm
              draft={draft}
              onChange={setDraft}
              onSubmit={() => {
                if (!save.isPending) save.mutate();
              }}
            />
          ) : (
            <>
              <TitleRead title={draft.title} color={draft.color} />
              <Preview
                source={shown ?? draft.description}
                onChange={ticked}
                onMention={openPeek}
              />
              <Facts draft={draft} />
            </>
          )}

          <Links detail={task.data} onOpen={openPeek} />

          {/* One section, the button under the list it adds to, and set apart from the fields
              above: it was as near the tags as a field is, and as far from its own comments. */}
          <section className="mt-4 flex flex-col gap-3">
            <h3 className="text-xs font-medium tracking-wide text-muted uppercase">
              Comments
            </h3>
            <Timeline
              focus={toComment}
              onLink={onComment}
              list={task.data.comments}
              onMention={openPeek}
              onEdit={(c) => setWriting({ id: c.id, n: c.n, body: c.body })}
            />
            <Button
              size="compact"
              className="self-start"
              onClick={() => setWriting({ body: "" })}
            >
              <CommentIcon />
              Add comment
            </Button>
          </section>

          {error ? <p className="text-sm text-accent">{error}</p> : null}
        </div>
      ) : null}

      <NewTaskDialog
        open={copying !== null}
        project={copying?.project ?? project}
        tags={copying?.tags ?? []}
        from={copying ?? undefined}
        onClose={() => setCopying(null)}
      />
      <AgentAccessDialog
        open={agent}
        onClose={() => setAgent(false)}
        project={home}
        group={agentGroup}
        tasks={[id]}
      />
      <SnoozeDialog
        open={snoozing}
        until={task.data?.snoozed_until ?? null}
        onSnooze={snoozeUntil}
        onWake={() => snoozeUntil(0)}
        onClose={() => setSnoozing(false)}
      />
      <CommentDialog
        writing={writing}
        onSend={sendComment}
        onDelete={
          writing?.id
            ? async () => {
                await deleteTasksByIdCommentsById(id, writing.id!);
                await client.invalidateQueries({ queryKey: qk.task(id) });
                invalidate();
              }
            : undefined
        }
        onClose={() => setWriting(null)}
        onMention={openPeek}
      />

      {/* Over this one, and inside it, so it is this dialog's child: its close comes back
          here, and the page behind both stays where it was. */}
      {peek ? (
        <TaskDialog
          key={`${peek.id}#${peek.comment ?? ""}`}
          id={peek.id}
          toComment={peek.comment}
          project={project}
          initialMode="preview"
          onClose={() => setPeek(null)}
        />
      ) : null}
    </Dialog>
  );
}

/**
 * What has been said about the task, oldest first, in the order a timeline is read.
 *
 * Each says who: the account, and the token before it when one wrote it — so a timeline written
 * to by agents says which of them said what. The pencil after its time opens it in the comment
 * dialog.
 */
function Timeline({
  list,
  focus,
  onMention,
  onEdit,
  onLink,
}: {
  list: Comment[];
  /** The comment it was opened onto, scrolled to and marked for a moment. */
  focus?: number;
  onMention: (id: string, comment?: number) => void;
  onEdit: (comment: Comment) => void;
  /** A comment's number pressed: the address to say so, where there is one to change. */
  onLink?: (n: number) => void;
}) {
  const items = useRef<HTMLOListElement>(null);
  const [lit, setLit] = useState(focus);
  const arrived = list.length > 0;
  // Marked for a moment and brought into view: on opening onto it, and when its number is pressed.
  const mark = (n: number) => {
    setLit(n);
    items.current
      ?.querySelector(`[data-comment="${n}"]`)
      ?.scrollIntoView?.({ block: "center", behavior: "smooth" });
  };
  useEffect(() => {
    if (focus && arrived) mark(focus);
  }, [focus, arrived]);
  useEffect(() => {
    if (lit === undefined) return;
    const out = window.setTimeout(() => setLit(undefined), 1600);
    return () => window.clearTimeout(out);
  }, [lit]);
  if (list.length === 0) return null;
  return (
    <ol ref={items} className="flex flex-col gap-3">
      {list.map((c) => (
        <li
          key={c.id}
          data-comment={c.n}
          // A card each, raised as a row is: a long one with a list in it ran into the next, and
          // where one stopped and the other began was a line of small grey text to find.
          className={`raised flex flex-col gap-1.5 rounded-lg px-3.5 py-3 transition-colors duration-700 ${
            lit === c.n ? "bg-shade" : "bg-bg"
          }`}
        >
          <p className="flex items-center gap-1.5 text-xs text-muted">
            <CommentRef
              value={c.ref}
              n={c.n}
              onPress={(n) => {
                mark(n);
                onLink?.(n);
              }}
            />
            <span>
              {c.token ? `${c.token} • ${c.author}` : c.author}
              <span className="text-faint">
                {" "}
                · {ago(c.created_at)}
                {c.edited_at ? (
                  <span title={`Edited ${ago(c.edited_at)}`}> · edited</span>
                ) : null}
              </span>
            </span>
            <button
              type="button"
              aria-label="Edit comment"
              title="Edit"
              className="text-faint opacity-60 hover:text-fg hover:opacity-100"
              onClick={() => onEdit(c)}
            >
              <PencilIcon />
            </button>
          </p>
          <Preview source={c.body} onMention={onMention} />
        </li>
      ))}
    </ol>
  );
}

/**
 * The task's name, read: at the head of the body, where it wraps, rather than in the title bar,
 * where on a phone it was cut to a letter or two beside the project, id and age. The same place
 * the title field is when written.
 */
export function TitleRead({ title, color }: { title: string; color: string }) {
  return (
    <h2 className="text-xl leading-snug font-semibold wrap-break-word">
      {/* The color as the row wears it, a mark beside the name rather than a field of its own.
          Hidden from a reader: it means only what somebody decided, and says nothing aloud. */}
      {color ? (
        <span
          aria-hidden="true"
          title={`Color ${color}`}
          className="mr-2 inline-block size-[0.75em] rounded-[0.2em] align-[-0.02em]"
          style={{ background: color }}
        />
      ) : null}
      {title.trim() || "Untitled"}
    </h2>
  );
}

/**
 * The fields, read: priority and tags where the edit face has them, so the two faces show the
 * same task in the same order — the color is beside the name. Drawn as the row draws them, and
 * nothing for what is unset.
 */
function Facts({ draft }: { draft: Draft }) {
  const priority = Number(draft.priority) || 0;
  return (
    <>
      {priority ? (
        <Caption label="Priority">
          <span className="wash inline-flex h-5 min-w-5 items-center justify-center rounded-md px-1.5 text-xs font-medium tabular-nums">
            {priority}
          </span>
        </Caption>
      ) : null}
      {draft.tags.length > 0 ? (
        <ul aria-label="Tags" className="flex flex-wrap gap-1.5">
          {draft.tags.map((slug) => (
            <li
              key={slug}
              className="rounded-full bg-fill px-2.5 py-0.5 text-sm text-muted"
            >
              {slug}
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}

/**
 * A comment's number, and the way to its address: a link to /t/8qw4tz9k#c3. Pressed, it copies the
 * comment's id, 8qw4tz9k#3 — a number alone means nothing anywhere else — and goes there, which is
 * the address bar showing the comment and the comment marked. Opened elsewhere, it is a link.
 */
function CommentRef({
  value,
  n,
  onPress,
}: {
  value: string;
  n: number;
  onPress: (n: number) => void;
}) {
  const [copied, setCopied] = useState(false);
  const [task] = value.split("#");
  return (
    <a
      href={`/t/${task}#c${n}`}
      title={copied ? "Copied" : `Copy ${value}, and go to it`}
      onClick={async (e) => {
        // A new tab or window is the link's own business.
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        onPress(n);
        if (!(await copy(value))) return;
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1200);
      }}
      className={`font-mono tabular-nums ${copied ? "text-brand" : "text-faint hover:text-muted"}`}
    >
      #{n}
    </a>
  );
}

/**
 * The tasks this one is linked with, each listed once.
 *
 * A task that mentions this one and is mentioned by it was listed under both headings — the same
 * rows twice, which on a pair of tasks written together was every row. Those are under
 * Mentioned both ways,
 * and the other two lists are what goes only one way.
 */
function Links({
  detail,
  onOpen,
}: {
  detail: TaskDetail;
  onOpen: (id: string) => void;
}) {
  const back = new Set(detail.mentioned_by.map((stub) => stub.id));
  const both = detail.mentions.filter((stub) => back.has(stub.id));
  const mutual = new Set(both.map((stub) => stub.id));
  return (
    <>
      <Mentions heading="Mentioned both ways" list={both} onOpen={onOpen} />
      <Mentions
        heading="Mentions"
        list={detail.mentions.filter((stub) => !mutual.has(stub.id))}
        onOpen={onOpen}
      />
      <Mentions
        heading="Mentioned by"
        list={detail.mentioned_by.filter((stub) => !mutual.has(stub.id))}
        onOpen={onOpen}
      />
    </>
  );
}

/**
 * The titles come from the payload rather than a lookup, so the chips draw with no extra
 * request. A section with nothing in it is not shown.
 */
function Mentions({
  heading,
  list,
  onOpen,
}: {
  heading: string;
  list: TaskStub[];
  onOpen: (id: string) => void;
}) {
  if (list.length === 0) return null;
  return (
    <div>
      <h3 className="text-xs font-medium tracking-wide text-muted uppercase">
        {heading}
      </h3>
      <ul className="mt-1 flex flex-col gap-1">
        {list.map((stub) => (
          <li key={stub.id}>
            {/* Left-aligned, and the id on the first line's baseline: a button centres its
                text, so a title that wrapped came out centred under itself with the id
                halfway down beside it. */}
            <button
              type="button"
              onClick={() => onOpen(stub.id)}
              className="inline-flex items-baseline gap-2 text-left text-sm hover:underline"
            >
              <span className="shrink-0 font-mono text-xs text-faint">
                {stub.id}
              </span>
              <span
                className={
                  stub.status === "done" ? "text-muted line-through" : ""
                }
              >
                {stub.title}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * How old the task is, in the title bar with the other things said about it rather than written
 * in it — the same number the row shows, from the same moment.
 *
 * A todo counts from its last poke, and once it is stale, from a week, it offers the poke there:
 * the button on its own did not say what it did, and the age it resets is what tells somebody
 * whether to press it. A finished or deleted task says when that happened and offers nothing,
 * since a poke would move nothing anybody reads. Colored by the row's rules: grey, then amber from
 * a week and red from a month on a todo; grey however old on a finished one; red in the bin.
 */
function Age({
  task,
  pending,
  onPoke,
}: {
  task: Task;
  pending: boolean;
  onPoke: () => void;
}) {
  if (task.status === "deleted")
    return (
      <span className="text-xs whitespace-nowrap text-accent">
        deleted {ago(task.deleted_at ?? task.updated_at)}
      </span>
    );
  if (task.status === "done")
    return (
      <span className="text-xs whitespace-nowrap text-faint">
        finished {ago(task.done_at ?? task.updated_at)}
      </span>
    );
  // Away, so not stale: its age starts when it comes back.
  if (task.status === "snoozed" && task.snoozed_until)
    return (
      <span className="text-xs whitespace-nowrap text-faint">
        snoozed until {dayOf(new Date(task.snoozed_until * 1000))}
      </span>
    );

  const since = Date.now() / 1000 - task.poked_at;
  if (since < WEEK)
    return (
      <span className="text-xs whitespace-nowrap text-faint">
        {ago(task.poked_at)}
      </span>
    );
  return (
    <span
      className={`text-xs whitespace-nowrap ${since >= MONTH ? "text-accent" : "text-warn"}`}
    >
      Stale for {ago(task.poked_at).replace(/ ago$/, "")}
      {" · "}
      <button
        type="button"
        title="Say it still stands: its age starts again from now"
        disabled={pending}
        onClick={onPoke}
        className="underline underline-offset-2 hover:text-fg disabled:opacity-50"
      >
        poke?
      </button>
    </span>
  );
}
