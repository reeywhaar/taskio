import { Fragment, useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  getGroups,
  getGroupsTodo,
  putGroupsOrder,
} from "@app/api/actions/groups";
import { getProjects, putProjectsOrder } from "@app/api/actions/projects";
import { getRooms } from "@app/api/actions/rooms";
import { getTokens } from "@app/api/actions/tokens";
import type { Group, GroupTodo, Project, Token } from "@app/api/types";
import { qk } from "@app/api/keys";
import {
  BurgerIcon,
  ChevronDownIcon,
  PencilIcon,
} from "@app/components/icons/Icon";
import { AgentAccess } from "@app/islands/app/AgentAccess";
import { useCarry } from "@app/islands/app/carry";
import { GroupDialog, type Editing } from "@app/islands/app/GroupDialog";
import {
  ProjectDialog,
  type EditingProject,
} from "@app/islands/app/ProjectDialog";
import { markURI } from "@app/mark";
import { href, title, type Location } from "@app/islands/app/route";
import { keepUnsentOf } from "@app/outbox";
import { keepDraftsOf } from "@app/roomDrafts";

/**
 * The nav rail is the only thing always in the same place: the projects, the open one's groups,
 * settings, and the docs at the foot. Where you are is drawn in the foreground color rather
 * than hidden.
 *
 * A project row is the whole project, which is what All used to be: the list with nothing lit.
 * The open project's groups are drawn, a step in from it — a group is a view of one project's
 * tags, and every project's groups at once is a rail about the other projects. The chevron at a
 * project's end unfolds another's, or folds the open one's, without opening anything: on a
 * phone, reaching a group in another project was opening the project, the sheet closing, and
 * opening the sheet again.
 *
 * Below the breakpoint it goes behind a burger and slides over as a sheet — the same component
 * with different chrome rather than a second nav.
 */
export function Nav({
  location,
  onGo,
  picked = null,
}: {
  location: Location;
  onGo: (next: Location) => void;
  /** The tasks picked on the list, which the bar's Agent access is then for. */
  picked?: string[] | null;
}) {
  const [open, setOpen] = useState(false);
  const agents = useAgents();
  /**
   * On a touch screen, a press on a project or a group opens its editor rather than its list.
   *
   * The pencil waits for a pointer, and without one it was on every row: a rail about editing
   * rather than about where you are. So a touch screen has none, and edits the way a phone's
   * own lists do — Edit, then the row itself. A pointer still shows the pencil on hover.
   */
  const [editMode, setEditMode] = useState(false);
  // Put away with the sheet, so it opens again as the rail it usually is.
  useEffect(() => {
    if (!open) setEditMode(false);
  }, [open]);
  const [editing, setEditing] = useState<Editing>(null);
  /** The project the group being edited is in, which need not be the one on screen. */
  const [editingIn, setEditingIn] = useState("");
  /** Projects somebody folded or unfolded, by id; the rest show their groups when open. */
  const [unfolded, setUnfolded] = useState<Record<string, boolean>>({});
  const [editingProject, setEditingProject] = useState<EditingProject>(null);
  const client = useQueryClient();

  const here = location.filters.project;
  const projects = useQuery({ queryKey: qk.projects, queryFn: getProjects });
  const groups = useQuery({
    queryKey: qk.groupsOf(here),
    queryFn: () => getGroups(here),
  });
  const listedProjects = projects.data?.projects ?? [];
  /** The project on screen: named in the URL, or the default when it names none. */
  const opened = listedProjects.find((p) =>
    here ? p.slug === here : p.default,
  );

  /** The projects being carried, on the same terms as the groups. */
  const [carryingProject, setCarryingProject] = useState<string | null>(null);
  const [ontoProject, setOntoProject] = useState<string | null>(null);
  const arrangeProjects = useMutation({
    mutationFn: (ids: string[]) => putProjectsOrder({ ids }),
    onMutate: (ids) => {
      const before = client.getQueryData<{ projects: Project[] }>(qk.projects);
      if (before) {
        const by = new Map(before.projects.map((p) => [p.id, p]));
        client.setQueryData(qk.projects, {
          projects: ids.flatMap((id) => by.get(id) ?? []),
        });
      }
      return before;
    },
    onError: (_err, _ids, before) =>
      before && client.setQueryData(qk.projects, before),
    onSettled: () => client.invalidateQueries({ queryKey: qk.projects }),
  });
  const dropProject = () => {
    const ids = listedProjects.map((p) => p.id);
    const from = carryingProject ? ids.indexOf(carryingProject) : -1;
    const to = ontoProject ? ids.indexOf(ontoProject) : -1;
    setCarryingProject(null);
    setOntoProject(null);
    if (from < 0 || to < 0 || from === to) return;
    const next = [...ids];
    next.splice(from, 1);
    next.splice(to, 0, ids[from]!);
    arrangeProjects.mutate(next);
  };
  const markForProject = (id: string): "above" | "below" | null => {
    if (!carryingProject || ontoProject !== id) return null;
    const ids = listedProjects.map((p) => p.id);
    return ids.indexOf(carryingProject) < ids.indexOf(id) ? "below" : "above";
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const onList =
    location.route.name === "list" || location.route.name === "task";

  /** Lit by what the list is filtered by rather than by what was last pressed: the tags are
   *  the state, and they can also be changed a pill at a time. */
  const litBy = (tags: string[]) => onList && same(location.filters.tags, tags);

  /**
   * The group being looked at, which is a question about the tags rather than about what was
   * last pressed — so it survives a reload, a link from somebody else, and the pills.
   */
  const current = (groups.data?.groups ?? []).find((g) => litBy(g.tags));
  const color = current?.color ?? "";

  // What agents have said in the rooms since each was last read.
  const rooms = useQuery({ queryKey: qk.roomList, queryFn: getRooms });
  const unread = (rooms.data?.rooms ?? []).reduce((n, r) => n + r.unread, 0);
  useEffect(() => {
    if (!rooms.data) return;
    const there = rooms.data.rooms.map((r) => r.id);
    keepDraftsOf(there);
    keepUnsentOf(there);
  }, [rooms.data]);
  const inRoom = location.route.name === "room" ? location.route.id : undefined;
  const room = rooms.data?.rooms.find((r) => r.id === inRoom)?.title;

  // The tab's name, here with its icon: both say where the list is, and this is where the
  // project's and the group's names already are. The location alone has only slugs.
  useEffect(() => {
    document.title = title(location, {
      project: opened?.name,
      group: current?.name,
      room,
    });
  }, [location, opened?.name, current?.name, room]);

  // The tab wears it, which is the whole point of a group having one: two windows open on two
  // groups are two icons rather than two of the same icon. A dot on it while a room has something
  // unread, wherever in taskio the tab is: another tab is where somebody waiting on an agent is.
  const dotted = unread > 0;
  useEffect(() => {
    const links =
      document.querySelectorAll<HTMLLinkElement>('link[rel="icon"]');
    for (const link of links) {
      // The .ico is for browsers that will not read an svg, and they will not read a data URI
      // of one either: it is left alone and stays the brand.
      if (link.type !== "image/svg+xml") continue;
      link.href =
        color || dotted ? markURI(color || undefined, dotted) : "/favicon.svg";
    }
  }, [color, dotted]);

  /** A project as the URL says it: the open one as it is said now, the default as nothing. */
  const slugOf = (project: Project) =>
    project.id === opened?.id ? here : project.default ? "" : project.slug;

  /** Where a group's row goes: its project's list, with its tags lit. */
  const toGroup = (project: Project, group: Group): Location => ({
    ...location,
    route: { name: "list" },
    filters: {
      ...location.filters,
      project: slugOf(project),
      tags: group.tags,
    },
  });

  /** The whole of a project. Its tags are its own, so none of the ones lit here carry over. */
  const toProject = (project: Project): Location => ({
    ...location,
    route: { name: "list" },
    filters: {
      ...location.filters,
      project: project.default ? "" : project.slug,
      tags: [],
    },
  });

  const go = (to: Location) => {
    setOpen(false);
    onGo(to);
  };
  const showProject = (project: Project) => go(toProject(project));

  const items = (
    <ul className="flex flex-1 flex-col gap-0.5 p-2">
      {listedProjects.map((project) => {
        const isOpen = project.id === opened?.id;
        const unfold = unfolded[project.id] ?? isOpen;
        return (
          <Fragment key={project.id}>
            <Item
              id={project.id}
              kind="project"
              label={project.name}
              lit={isOpen && litBy([])}
              opened={isOpen}
              carried={carryingProject === project.id}
              mark={markForProject(project.id)}
              to={toProject(project)}
              onClick={() => showProject(project)}
              // The sheet stays open behind it, in Edit, so the next one is a press away.
              onEdit={() => setEditingProject(project)}
              onOver={(id) => {
                setCarryingProject(project.id);
                setOntoProject(id && id !== project.id ? id : null);
              }}
              onDrop={dropProject}
              editMode={editMode}
              folded={!unfold}
              onFold={() =>
                setUnfolded((was) => ({ ...was, [project.id]: !unfold }))
              }
            />

            {unfold ? (
              <Groups
                slug={slugOf(project)}
                editMode={editMode}
                lit={(group) => isOpen && litBy(group.tags)}
                to={(group) => toGroup(project, group)}
                onOpen={(group) => go(toGroup(project, group))}
                onEdit={(group) => {
                  setEditingIn(slugOf(project));
                  setEditing(group);
                }}
                onNew={() => {
                  setOpen(false);
                  setEditingIn(slugOf(project));
                  setEditing("new");
                }}
              />
            ) : null}
          </Fragment>
        );
      })}

      {/* Room above it, or under the last project it runs into that project's New group. */}
      <li className="mt-2">
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            setEditingProject("new");
          }}
          className="w-full rounded-md px-3 py-1 text-left text-xs text-faint hover:bg-shade hover:text-fg"
        >
          New project
        </button>
      </li>

      {/* At the foot with Docs, away from the projects: these are about taskio rather than
          about any project in it. Never nearer New project than 48px, which on a full rail is
          all that is left between them; at 16px Settings read as one more project. Rooms are
          where the account and its agents talk; Access is the tokens, which were a section of
          Settings. */}
      <li className="mt-auto pt-12">
        <Item
          label="Rooms"
          count={unread}
          countSays={`${unread} unread`}
          lit={
            location.route.name === "rooms" || location.route.name === "room"
          }
          to={{ ...location, route: { name: "rooms" } }}
          onClick={() => go({ ...location, route: { name: "rooms" } })}
          bare
        />
      </li>
      <li>
        <Item
          label="Access"
          count={agents}
          countSays={`${agents} active agent access${agents === 1 ? "" : "es"}`}
          lit={location.route.name === "access"}
          to={{ ...location, route: { name: "access" } }}
          onClick={() => go({ ...location, route: { name: "access" } })}
          bare
        />
      </li>
      <li>
        <Item
          label="Settings"
          lit={location.route.name === "settings"}
          to={{ ...location, route: { name: "settings" } }}
          onClick={() => go({ ...location, route: { name: "settings" } })}
          bare
        />
      </li>

      {/* An ordinary link to a page the server renders, so it is the one entry here that
          leaves the application. The page is the same text an agent reads, and one page cannot
          disagree with itself.

          At the bottom rather than behind a rule: a rule in a list this short is a heavier mark
          than the thing it separates, and the distance says the same thing without drawing
          anything. */}
      <li>
        <a
          className="block rounded-md px-3 py-2 text-sm text-muted hover:bg-shade hover:text-fg"
          href="/docs"
        >
          Docs
        </a>
      </li>
      <li className="px-3 pb-2 text-[0.6875rem] text-faint">
        by{" "}
        <a
          className="hover:text-fg"
          href="https://vyrtsev.com"
          target="_blank"
          rel="noopener"
        >
          Misha Vyrtsev
        </a>{" "}
        (
        <a
          className="hover:text-fg"
          href="https://github.com/reeywhaar/taskio"
          target="_blank"
          rel="noopener"
        >
          GitHub
        </a>
        )
      </li>
    </ul>
  );

  /**
   * Only where there is no pointer: one shows the pencil on hover, and needs no mode. A word
   * rather than a button with a ground: a raised button at the head of the rail was the
   * heaviest thing on it, for the thing done least.
   */
  const edit = (
    <button
      type="button"
      aria-pressed={editMode}
      onClick={() => setEditMode(!editMode)}
      className={`rounded-md px-2 py-1 text-sm pointer-fine:hidden ${
        editMode ? "font-medium text-brand" : "text-muted"
      }`}
    >
      {editMode ? "Done" : "Edit"}
    </button>
  );

  return (
    <>
      <div className="flex items-center gap-2 border-b border-line px-2 py-2 md:hidden">
        <button
          type="button"
          aria-label="Menu"
          aria-expanded={open}
          className="rounded-md p-2 text-lg hover:bg-shade"
          onClick={() => setOpen(true)}
        >
          <BurgerIcon />
        </button>
        <Mark color={color} />
        {/* Where the list is, since the rail that says so is folded away on a phone: the
            project, and the group when one is lit. */}
        <span className="min-w-0 truncate font-semibold">
          {opened?.name ?? "taskio"}
          {current ? (
            <span className="font-normal text-muted"> • {current.name}</span>
          ) : null}
        </span>
        {/* The list toolbar's on a wider screen; on a phone it had no room left there. */}
        {onList ? (
          <AgentAccess
            project={opened}
            group={current}
            tasks={picked ?? undefined}
            trigger={(show) => (
              <button
                type="button"
                onClick={show}
                className="ml-auto shrink-0 rounded-md px-2 py-1 text-sm text-muted hover:bg-shade hover:text-fg"
              >
                Agent access
              </button>
            )}
          />
        ) : null}
      </div>

      <nav className="hidden w-48 shrink-0 flex-col overflow-y-auto bg-surface shadow-rail md:flex lg:w-60 xl:w-72">
        <div className="flex items-center justify-between gap-2 px-4 py-3">
          <span className="flex items-center gap-2 font-semibold">
            <Mark color={color} />
            taskio
          </span>
          {edit}
        </div>
        {items}
      </nav>

      {/* Mounted whether or not it is open, because a sheet that is unmounted when shut has
          nothing to animate on the way out — it would slide in and then vanish.

          inert while shut rather than merely invisible: it is still in the page, and a rail
          nobody can see is not a rail anybody should be able to tab into. */}
      <div
        className={`fixed inset-0 z-50 md:hidden ${open ? "" : "pointer-events-none"}`}
        inert={!open}
      >
        <button
          type="button"
          aria-label="Close menu"
          tabIndex={open ? 0 : -1}
          className={`absolute inset-0 bg-black/50 transition-opacity duration-200 motion-reduce:transition-none ${
            open ? "opacity-100" : "opacity-0"
          }`}
          onClick={() => setOpen(false)}
        />
        {/* Wider than it was, and still a strip of the list beside it to press to close. At
            224px the names stopped short of the counts with half a 390px screen spare; at 320
            it was a page rather than a drawer. */}
        <div
          className={`relative h-full w-[min(17rem,80vw)] transition-transform duration-200 ease-out motion-reduce:transition-none ${
            open ? "translate-x-0" : "-translate-x-full"
          }`}
        >
          {/* It scrolls, as the rail does: a sheet as tall as the screen with more in it than
              that was cut off at the bottom with no way down to it. */}
          <nav className="flex h-full w-full flex-col overflow-y-auto overscroll-contain bg-surface shadow-rail">
            <div className="flex items-center justify-between px-4 py-3">
              <span className="flex items-center gap-2 font-semibold">
                <Mark color={color} />
                taskio
              </span>
              {/* No close of its own: the list beside it is the way out, and Escape. */}
              {edit}
            </div>
            {items}
          </nav>
        </div>
      </div>

      <GroupDialog
        editing={editing}
        project={editingIn}
        onClose={() => setEditing(null)}
        onMoved={(group, to) => {
          // The list it was showing went with it, so the list goes too.
          if (current?.id !== group.id) return;
          setOpen(false);
          onGo({
            ...location,
            route: { name: "list" },
            filters: {
              ...location.filters,
              project: to.default ? "" : to.slug,
              tags: group.tags,
            },
          });
        }}
      />
      <ProjectDialog
        editing={editingProject}
        onClose={() => setEditingProject(null)}
        onGo={(project) => showProject(project)}
        onGone={() =>
          onGo({
            ...location,
            route: { name: "list" },
            filters: { ...location.filters, project: "", tags: [] },
          })
        }
      />
    </>
  );
}

/**
 * One project's groups, a step in under it so they read as belonging to it, and pressed and
 * moved among themselves.
 *
 * Nothing moves until the group is let go, and All is not in it. The same arrangement as the tag
 * cloud's, one axis over: a bar above or below the row it would land on, drawn as its own
 * element so the rows do not shift under the finger.
 */
function Groups({
  slug,
  editMode,
  lit,
  to,
  onOpen,
  onEdit,
  onNew,
}: {
  /** The project's, as the URL says it. */
  slug: string;
  editMode: boolean;
  /** The group on screen, which is only ever one in the project on screen. */
  lit: (group: Group) => boolean;
  to: (group: Group) => Location;
  onOpen: (group: Group) => void;
  onEdit: (group: Group) => void;
  onNew: () => void;
}) {
  const client = useQueryClient();
  const groups = useQuery({
    queryKey: qk.groupsOf(slug),
    queryFn: () => getGroups(slug),
  });
  const todo = useQuery({
    queryKey: qk.groupTodo(slug),
    queryFn: () => getGroupsTodo(slug),
  });
  const listed = groups.data?.groups ?? [];

  /** The group being carried, and the one it would be dropped on. */
  const [carrying, setCarrying] = useState<string | null>(null);
  const [onto, setOnto] = useState<string | null>(null);

  const arrange = useMutation({
    mutationFn: (ids: string[]) => putGroupsOrder(slug, { ids }),
    onMutate: (ids) => {
      const key = qk.groupsOf(slug);
      const before = client.getQueryData<{ groups: Group[] }>(key);
      if (before) {
        const by = new Map(before.groups.map((g) => [g.id, g]));
        client.setQueryData(key, {
          groups: ids.flatMap((id) => by.get(id) ?? []),
        });
      }
      return before;
    },
    onError: (_err, _ids, before) =>
      before && client.setQueryData(qk.groupsOf(slug), before),
    onSettled: () => client.invalidateQueries({ queryKey: qk.groups }),
  });

  const drop = () => {
    const ids = listed.map((g) => g.id);
    const from = carrying ? ids.indexOf(carrying) : -1;
    const at = onto ? ids.indexOf(onto) : -1;
    setCarrying(null);
    setOnto(null);
    if (from < 0 || at < 0 || from === at) return;
    const next = [...ids];
    next.splice(from, 1);
    next.splice(at, 0, ids[from]!);
    arrange.mutate(next);
  };

  const markFor = (id: string): "above" | "below" | null => {
    if (!carrying || onto !== id) return null;
    const ids = listed.map((g) => g.id);
    return ids.indexOf(carrying) < ids.indexOf(id) ? "below" : "above";
  };

  return (
    <li>
      <ul className="ml-3 flex flex-col gap-0.5">
        {listed.map((group) => (
          <Item
            key={group.id}
            id={group.id}
            label={group.name}
            todo={todo.data?.todo[group.id]}
            lit={lit(group)}
            carried={carrying === group.id}
            mark={markFor(group.id)}
            to={to(group)}
            onClick={() => onOpen(group)}
            onEdit={() => onEdit(group)}
            editMode={editMode}
            onOver={(id) => {
              setCarrying(group.id);
              setOnto(id && id !== group.id ? id : null);
            }}
            onDrop={drop}
          />
        ))}
        {/* Smaller than the rows: they make a row rather than being one, and at the rows' size
            they read as one more group and one more project. */}
        <li>
          <button
            type="button"
            onClick={onNew}
            className="w-full rounded-md px-3 py-1 text-left text-xs text-faint hover:bg-shade hover:text-fg"
          >
            New group
          </button>
        </li>
      </ul>
    </li>
  );
}

/** Two sets of tags, compared as sets: the order they were lit in is not part of the filter. */
function same(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const inA = new Set(a);
  return b.every((slug) => inA.has(slug));
}

/**
 * The mark from the browser tab, beside the name, wearing whatever the tab is wearing.
 *
 * Drawn from the same geometry as the tab's icon rather than a second copy of the two
 * rectangles — a mark drawn in two places is a mark that will be changed in one of them. It
 * carries its own pale ground, so it is a tile at either theme and needs nothing from the
 * palette around it.
 */
function Mark({ color }: { color: string }) {
  return (
    <img
      src={color ? markURI(color) : "/favicon.svg"}
      alt=""
      className="size-5 rounded-[3px]"
    />
  );
}

/**
 * One row of the rail, and the pencil beside it where there is something to edit.
 *
 * The pencil waits for the pointer, because a rail of names with a control on every line is a
 * rail about editing rather than about where you are. Where there is no pointer there is no
 * pencil: Edit at the top of the rail makes the row itself the way to its editor.
 *
 * A group or a project row also carries: press and move and it goes somewhere else among its
 * own kind. A group cannot be dropped among the projects, nor a project among one's groups. A
 * finger holds first: a row that carried on the first move was a rail a finger could not scroll.
 */
function Item({
  id,
  kind = "group",
  label,
  todo,
  lit,
  opened = false,
  carried = false,
  mark = null,
  to,
  onClick,
  onEdit,
  onOver,
  onDrop,
  editMode = false,
  folded,
  onFold,
  bare = false,
  count = 0,
  countSays,
}: {
  /** The group or project this row is, where it is one. */
  id?: string;
  kind?: "group" | "project";
  label: string;
  /** What a group's list holds still to do. */
  todo?: GroupTodo;
  lit: boolean;
  /** The project on screen, which reads as the open one even while a group inside it is lit. */
  opened?: boolean;
  carried?: boolean;
  mark?: "above" | "below" | null;
  /** Where it goes, as an address: a link, so a new tab and Copy link work as on any link. */
  to: Location;
  /** The same place, reached without leaving the page. */
  onClick: () => void;
  onEdit?: () => void;
  onOver?: (id: string | null) => void;
  onDrop?: () => void;
  /** A press opens the editor rather than the list: Edit, on a touch screen. */
  editMode?: boolean;
  /** A project's groups are hidden, and the chevron that shows them is pointing at the name. */
  folded?: boolean;
  onFold?: () => void;
  /** Already inside an <li>, because the caller needed to space it. */
  bare?: boolean;
  /** A plain number at the row's end, where a group's counts go: Access's agents let in. */
  count?: number;
  /** What the number is, for its tooltip. */
  countSays?: string;
}) {
  const carry = useCarry({
    find: `[data-${kind}]`,
    enabled: !!onOver,
    onOver: (el) => onOver?.(el?.dataset[kind] ?? null),
    onDrop: () => onDrop?.(),
    hold: HOLD,
  });

  const row = (
    // The ground belongs to the row, not to the name inside it. On the name it stopped short of
    // the pencil, which then sat outside the thing it edits with a strip of rail between them —
    // and the current group looked like a shape with a button next to it rather than one row.
    <div
      className={`group/row relative flex items-center gap-1 rounded-md ${
        carried ? "opacity-40" : ""
      } ${lit ? "bg-shade" : "hover:bg-shade"}`}
    >
      {/* A link, so a new tab is a modifier away, and a plain press stays in the page. Not
          draggable and no long-press callout: dragging a row is the rail's own reordering, and
          the browser's link drag or menu would take the gesture from it. */}
      <a
        ref={carry.ref}
        href={href(to)}
        draggable={false}
        {...{ [`data-${kind}`]: id }}
        onPointerDown={carry.press}
        onPointerMove={carry.move}
        onPointerUp={carry.release}
        onPointerCancel={carry.cancel}
        onContextMenu={carry.menu}
        onClick={(e) => {
          if (carry.spent.current) {
            e.preventDefault();
            carry.spent.current = false;
            return;
          }
          if (
            e.metaKey ||
            e.ctrlKey ||
            e.shiftKey ||
            e.altKey ||
            e.button !== 0
          )
            return;
          e.preventDefault();
          if (editMode && onEdit) onEdit();
          else onClick();
        }}
        aria-current={lit ? "page" : undefined}
        aria-haspopup={editMode && onEdit ? "dialog" : undefined}
        className={`flex min-w-0 flex-1 items-center gap-2 rounded-md px-3 py-2 text-left text-sm select-none [-webkit-touch-callout:none] ${
          onOver ? "touch-pan-y" : ""
        } ${onEdit && !onFold ? "pointer-fine:group-hover/row:pr-9" : ""} ${
          lit
            ? "font-medium text-brand"
            : opened
              ? "font-medium text-fg"
              : "text-muted group-hover/row:text-fg"
        }`}
      >
        {/* Before the name in Edit, where a phone's own lists put what a row will do: the row
            is the button, and this says what it does now. */}
        {editMode && onEdit ? (
          <PencilIcon className="shrink-0 text-faint" />
        ) : null}
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {/* At the row's end, where the pencil comes up on hover and takes their place: the
            pencil kept its room while hidden, and left the numbers short of the edge. */}
        {todo ? (
          <Todo
            counts={todo}
            className="pointer-fine:group-hover/row:invisible pointer-fine:group-has-[button:focus-visible]/row:invisible"
          />
        ) : null}
        {count > 0 ? (
          <span
            aria-hidden="true"
            title={countSays}
            className="shrink-0 text-[0.6875rem] font-medium text-muted tabular-nums"
          >
            {capped(count)}
          </span>
        ) : null}
      </a>
      {onEdit ? (
        <button
          type="button"
          onClick={onEdit}
          aria-label={`Edit ${label}`}
          // No ground of its own: it is standing on the row's now, and a shade over a shade
          // is a second rectangle inside the one this change was about. Beside a chevron it
          // keeps its place in the row, rather than coming up over the chevron on hover.
          // None on a touch screen, which edits by Edit and then the row.
          className={`rounded-md p-1.5 text-faint opacity-0 hover:text-fg focus-visible:opacity-100 group-hover/row:opacity-100 pointer-coarse:hidden ${
            onFold
              ? ""
              : "pointer-fine:absolute pointer-fine:top-1/2 pointer-fine:right-1 pointer-fine:-translate-y-1/2"
          }`}
        >
          <PencilIcon />
        </button>
      ) : null}
      {/* At the end of the row, where a sidebar on a phone puts it, so the names stay in line
          with Settings and the rest. */}
      {onFold ? (
        <button
          type="button"
          onClick={onFold}
          aria-expanded={!folded}
          aria-label={`${folded ? "Show" : "Hide"} ${label}'s groups`}
          className="mr-1 rounded-md p-1.5 text-faint hover:text-fg"
        >
          <ChevronDownIcon
            className={`transition-transform motion-reduce:transition-none ${
              folded ? "-rotate-90" : ""
            }`}
          />
        </button>
      ) : null}
      {/* The bar itself rather than a pseudo-element on the row: it is absolute, so it takes
          no space and the rows do not shift under the finger to make room for it. */}
      {mark ? (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-3 h-0.5 rounded-full bg-fg ${
            mark === "above" ? "-top-0.5" : "-bottom-0.5"
          }`}
        />
      ) : null}
    </div>
  );
  return bare ? row : <li>{row}</li>;
}

/** How long a finger holds a row before it carries; moving sooner scrolls the rail. */
const HOLD = 400;

/** Past nine it says "a lot", which is all a rail has room to say. */
const capped = (n: number) => (n > 9 ? "9+" : String(n));

/** When a token stops. A room's has no end of its own, and is not listed once its room is closed. */
const ends = (token: Token) => token.expires_at ?? (token.room ? Infinity : 0);

/**
 * How many agents are let in right now: access tokens neither stopped nor revoked. Counted again
 * the moment the soonest of them stops, so the number goes down on time without asking the
 * server; a stopped one stays listed an hour, for Extend.
 */
function useAgents(): number {
  const tokens = useQuery({ queryKey: qk.tokens, queryFn: getTokens });
  const [now, setNow] = useState(() => Date.now() / 1000);
  const live = (tokens.data?.tokens ?? []).filter(
    (token) => token.temporary && !token.revoked_at && ends(token) > now,
  );
  const next = Math.min(...live.map(ends));
  useEffect(() => {
    if (!Number.isFinite(next)) return;
    const wait = window.setTimeout(
      () => setNow(Date.now() / 1000),
      Math.max(0, next * 1000 - Date.now()) + 500,
    );
    return () => window.clearTimeout(wait);
  }, [next]);
  return live.length;
}

/**
 * A group's tasks still to do. The live ones in the rail's text color, whatever the name wears;
 * the stale ones in the warning and the alarm a row's age wears, faded, so they mark without
 * shouting over the name. A zero is left out rather than drawn.
 */
function Todo({ counts, className }: { counts: GroupTodo; className: string }) {
  const parts = [
    { n: counts.fresh, tone: "text-muted", says: "fresh" },
    { n: counts.week, tone: "text-warn/60", says: "over a week old" },
    { n: counts.month, tone: "text-accent/60", says: "over a month old" },
  ].filter((part) => part.n > 0);
  if (parts.length === 0) return null;
  return (
    <span
      aria-hidden="true"
      title={parts.map((part) => `${part.n} ${part.says}`).join(", ")}
      className={`flex shrink-0 gap-1 text-[0.6875rem] font-medium tabular-nums ${className}`}
    >
      {parts.map((part) => (
        <span key={part.says} className={part.tone}>
          {capped(part.n)}
        </span>
      ))}
    </span>
  );
}
