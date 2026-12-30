# taskio API

taskio is a task list. This page is everything needed to use it from a program: there is no SDK
and nothing else to read.

Every path below is relative to this instance's own address.

## Authenticating

Every request carries a token.

```sh
curl -H "Authorization: Bearer tk_…" "$TASKIO/api/tasks"
```

Get one from **Access** in the app, or from the machine running it:

```sh
docker exec taskio token create --user misha --label claude
```

It is shown once. A lost token is rotated rather than recovered: the same token with a new
secret, its label, reach, limits and comments kept, and the old secret stops at once. Its id
changes with the secret.

Or from an **access link** somebody sends you, `/access/…`: a page, in markdown, with a token and
what it reaches. The page shows the token for five minutes and the token
works for thirty, both from when the link was made, so write it down on the first read. A page
past its five minutes answers `404`. For more time, ask whoever sent the link to extend it: the
same token works again, for another thirty minutes, up to an hour after it stopped.

### Nonced tokens

A token can be sent whole, or kept back and proved with a hash. Same token either way.

```
tk_XCKKOs_wu0DuJ4EUbYDOhwV7hOGbGyrVfeT_BWsOhFE   the credential
tkc_1789343452.b7e1cda9e95a.4f2c…                useless in 5 minutes
```

**Use the nonced form when the value will end up in a transcript**, which for an agent is
always. A tool call carrying a raw token is a live credential in a document nobody thinks of as
a secret; a nonced one is spent by the time anybody reads it.

```
tkc_<unix seconds>.<token id>.<sha256("<nonce>.<id>.<key>")>
```

where `key` is the lowercase hex of `sha256(<the whole token, prefix included>)` and `id` is its
first 12 characters. Good for five minutes either way.

**The recipe needs nothing of taskio.** The `tkc_` is optional, and `id` may be any 8 to 64
characters from the start of the key — only the digest proves anything, and it is checked against
the whole key. So a client that knows the recipe and nothing about taskio works as it is —
proxio's recipe, which takes 8, included, sent without a prefix.

```
1789343452.b7e1cda9.4f2c…        bare, with an 8-character id — the same token
```

```sh
key=$(printf %s "$TOKEN" | shasum -a 256 | cut -d' ' -f1)
id=${key:0:12}
ts=$(date +%s)
tok="tkc_$ts.$id.$(printf '%s.%s.%s' "$ts" "$id" "$key" | shasum -a 256 | cut -d' ' -f1)"
```

A nonced value may also travel as `?token=…`, which a raw one may not.

### A token can retire itself

One may be minted to stop working after a day, a week or a month unused — counted from its last
use, or from minting if it never had one — and, separately, on a date whether it is used or not.
A token that lapses answers `401` like any other, and the account's settings say when each was
last used and from where.

### Everything but the secret can be changed

Its name, what it reaches and both clocks, from the settings page, without reissuing it: the
value in somebody's config keeps working and sees the change on its next request. A field left
out of the edit is left alone.

**An edit never stops a live token working.** An end date already past, or an idle limit it has
already gone beyond, is refused and says to revoke it instead — renaming a token is not how an
agent's credential should die. One that has already lapsed can be given longer, which brings it
back.

## Ids

A task id is **eight lowercase characters**: `8qw4tz9k`.

**Any unambiguous prefix of four or more characters works in its place** — `8qw4` names the same
task as long as no other task of yours starts that way. If two do, the answer is `409` and names
both; give another character.

Case is ignored on input, and `i`/`l` read as `1` and `o` as `0`. Output is always lowercase.

**Send back the whole id, not a prefix.** A prefix that names one task today names two next
month. Every response carries the full one.

**A comment's id is its task's id, `#`, and its number: `8qw4tz9k#3`** is the third comment on
`8qw4tz9k`, counted from 1 in the order they were written. A number is never given to another
comment, even after the one holding it is deleted, so it never moves. Wherever you meet one — in a task, in a message, from a person — that is what
it means, and it reads at:

```sh
curl -H "Authorization: Bearer tk_…" "$TASKIO/api/tasks/8qw4tz9k/comments/3"
```

The task half takes a prefix like any task id; send back the whole one. In a description or a
comment, `@8qw4tz9k#3` links it.

### Links from the app

A person may hand you an address from the app rather than an id. Two kinds name a thing:

| address | names | read it with |
| --- | --- | --- |
| `/t/8qw4tz9k` | the task | `GET /api/tasks/8qw4tz9k` |
| `/t/8qw4tz9k#c3` | its third comment, `8qw4tz9k#3` | `GET /api/tasks/8qw4tz9k/comments/3` |

The pages themselves are the app's and need a browser session; a token reads through `/api`.

## Tags

A tag is a slug written on a task: lowercase letters, digits, `-` and `_`.

`GET /api/tags` answers with the ones in use, in whatever order the account has arranged them —
it is a list to show somebody, not a set to compare. Nothing about it is stable enough to key
on; the slug is the identity.

**There is no tag to create first.** Putting a word in `tags` is what makes it a tag, and taking
it off every task is what makes it stop existing. `and`, `or` and `not` are reserved.

## Filtering

`?tags=` takes an expression:

```
home                                    tasks carrying home
and(home,chores)                        both
or(home,work)                           either
not(work)                               everything without work, including untagged tasks
or(and(home,chores),not(work))          nested freely
```

Prefix form, so there is no precedence to get wrong: the parentheses are the structure.

- `and` and `or` take one or more arguments; `not` takes exactly one.
- **A slug nothing carries matches nothing.** It is not an error: tags come and go with the
  tasks that carry them, so a filter that names one whose last task was finished off still
  answers rather than breaking. The only refusals here are a malformed slug and a malformed
  expression.
- At most 1,024 bytes, 8 deep, 64 parts.

## Projects

An account's tasks are split into projects, each with its own tags, groups and arrangement.
Every task is in exactly one, and every task body says which as `project`, a slug.

**Name the project with `?project=`** on the routes that work inside one — listing, creating,
the tags. Left out, it means:

| caller | `?project=` left out |
| --- | --- |
| a signed-in browser | the default project |
| a token reaching every project | the default project |
| a token reaching one project | that project — so a token minted before projects keeps working |
| a token reaching several | `400 project_required`, naming the slugs to choose from |

The routes on one task (`/api/tasks/{id}`) need no project: the id says where it is.

**Moving** is `PATCH {"project": "garden"}`, or `bulk/project` for several. A task takes its tags
with it; they are the new project's tags from then on.

A project that was deleted is answered `410 project_deleted`, for a token that still names it,
rather than as missing.

## Scopes

A token reaches every project, or the ones it is given — a token with none given reaches them
all. Inside a project it is given, it may be confined by a flat `or()` or `and()` of that
project's tags:

> **A scoped token sees only tasks its scope selects, and everything it writes has to carry
> what the scope requires.**

| scope | sees | a task it writes must carry |
| --- | --- | --- |
| `or(garden,reading)` | tasks with either | one of them, at least |
| `and(garden,reading)` | tasks with both | both |
| `garden` | tasks with it | it |

Several tags picked on the settings page make an `or()`.

**Ask first.** `GET /api/scope` says, project by project, what this token reaches and what it
must write:

```json
{"projects": [
  {"slug": "main", "name": "Main", "default": true,
   "scope": "or(garden,reading)", "requires": ["garden", "reading"], "match": "any"}
]}
```

`match` is `any` or `all`, and both it and `requires` are empty where the token is not confined.
A room's token may reach several groups of one project: `match` is then `one`, and `groups` lists the
tags of each, all of which a task has to carry for one of them. A project since deleted is listed with
`"deleted": true`.

**Nothing is added for you.** A create or an edit that leaves a task without what its scope
requires — or a `bulk/tags` that would — is refused with `400 scope_tags_missing`, naming the
tags. Send it again with them.

An edit that does not send `tags` at all does not touch them, and needs nothing:
`PATCH {"description": "…"}` works the same with any scope.

It cannot see, edit or delete anything outside its reach, and it cannot rename or remove a tag
its scope names.

## Endpoints

```
GET    /api/tasks              ?project= &tags= &q= &status= &limit= &cursor=
POST   /api/tasks              ?project=  {title, description?, tags?, priority?, pinned?, color?, snoozed_until?}
GET    /api/tasks/{id}
PATCH  /api/tasks/{id}         {title?, description?, tags?, priority?, pinned?, color?, project?, snoozed_until?}
POST   /api/tasks/{id}/done
POST   /api/tasks/{id}/todo
POST   /api/tasks/{id}/poke
POST   /api/tasks/{id}/comments  {body}
GET    /api/tasks/{id}/comments/{n}
PATCH  /api/tasks/{id}/comments/{comment}  {body}
DELETE /api/tasks/{id}/comments/{comment}
DELETE /api/tasks/{id}

POST   /api/tasks/bulk/done      {ids}
POST   /api/tasks/bulk/todo      {ids}
POST   /api/tasks/bulk/tags      {ids, add?, remove?}
POST   /api/tasks/bulk/priority  {ids, priority}
POST   /api/tasks/bulk/pinned    {ids, pinned}
POST   /api/tasks/bulk/poke      {ids}
POST   /api/tasks/bulk/delete    {ids}
POST   /api/tasks/bulk/project   {ids, project}

GET    /api/scope              what this token reaches and must write, per project

GET    /api/tags               ?project=
PATCH  /api/tags/{slug}        ?project=  {slug}
DELETE /api/tags/{slug}        ?project=

POST   /api/assets             the bytes
GET    /api/assets/{id}

GET    /api/rooms/{id}                     a room's token only
GET    /api/rooms/{id}/messages            ?after= &wait= &for=me &statuses=, or ?before=
POST   /api/rooms/{id}/messages            {body, after?, status?, key?}
POST   /api/rooms/{id}/status              {text}
```

**Routes not listed here belong to the browser** — projects, groups, the tag arrangement, sessions,
tokens, making and closing rooms, the event stream, and getting back into an account without a
password. They exist, and
they answer a token with `401`: a credential does not manage credentials, and a saved filter is
not part of working the list.

### The bulk routes

One transaction each, all or nothing: an unknown or unreachable id refuses the whole call rather
than applying eleven of twelve changes. At most 500 ids.

`bulk/tags` applies `remove` after `add`, so a slug in both is removed.

`bulk/priority` and `bulk/pinned` set one value across the set — they do not add to what is
there. A task already at that value is not written: `updated_at` does not move for it.

### `GET /api/tasks`

| parameter | default | meaning |
| --- | --- | --- |
| `tags` | — | A filter, above |
| `q` | — | Search. An id or a prefix of one wins outright; then the title, forgivingly; then the tags and the description, exactly |
| `status` | `todo` | `todo`, `snoozed`, `done`, `deleted` or `all`. `done` is everything finished with, deleted ones included; `deleted` is only those |
| `pinned` | — | `true` or `false`. Unset asks about neither |
| `limit` | `1000` | 1 to 1000. The default is the maximum |
| `cursor` | — | From a previous response's `next_cursor` |

```jsonc
{
  "tasks": [ { "id": "8qw4tz9k", "title": "Fix the tap", "description": "It drips.",
               "tags": ["home","repair"], "status": "todo",
               "priority": 0, "pinned": false, "color": "",
               "created_at": 1789343452, "updated_at": 1789343452, "poked_at": 1789343452,
               "done_at": null, "deleted_at": null, "snoozed_until": null } ],
  "total": 1
}
```

**`status` defaults to `todo`.** Ask for `all` if you want finished tasks too, or you will
summarise the wrong list.

**`DELETE` marks a task deleted; it does not remove it.** The row keeps its id, its text and its
tags, its `status` becomes `deleted`, and it carries `done_at` as well as `deleted_at` — so it
leaves the todo list and joins the finished one, where `POST /api/tasks/{id}/todo` puts it back.
The ninety-day sweep collects it on the same terms as anything else that is over, which is the
only removal left in the program. Deleting a task twice is a success and moves nothing.

This is the one place to be careful when summarising: `status=done` counts tasks somebody
finished **and** tasks somebody threw away. Ask for `deleted` to tell them apart, or read each
task's own `status`.

**`poked_at` is how stale a task is.** It moves only on `POST /api/tasks/{id}/poke` (or
`bulk/poke`), which says the task still stands; it starts at `created_at`. `updated_at` moves on
any write, a tag taken off included, so it says nothing about whether anybody still wants the
task. Poke a task only when you have looked at it and it is still worth doing.

`total` is how many match the filter, before `limit`. `next_cursor` is present only when there
is another page — a search never has one, because results are ranked.

`color` is `#rrggbb` or empty, and **means whatever the person who wrote it decided it means**.
Nothing here sorts, filters or groups by it, and no color is the default — so leave it alone
unless you were asked for one.

The done list is ordered by when things were finished, and the snoozed list by when each comes
back, soonest first. Every other list is ordered **pinned
first, then by `priority` descending, then by when they were last poked** — so a list read top
to bottom is a list in the order somebody meant to work through it, and a task nobody has poked
in a while sinks within its band.

### Priority and pinning

Both say what to do next, and they are separate on purpose: a pin is where somebody put a task
and a priority is how much it matters, so lowering a number does not unpin anything.

| field | | |
| --- | --- | --- |
| `priority` | any integer, `0` by default | Higher sorts higher. Negative sorts below the unset ones |
| `pinned` | `true` or `false` | Sorts above every unpinned task, whatever their priority |

Pinning decides the band and priority decides the order inside it, so a pinned list is itself
sorted rather than a heap that happens to float.

**A pin lapses.** It comes off by itself after the hours the account set in Settings — 8 unless
changed; 2, 4, 12 or 24; or never — counted from when it went on. So pin what is for now, and set
a priority for what matters later.

**Pinning is a property, not a status.** A pinned task is still a todo and still comes back from
`status=todo`; `?pinned=true` narrows to them, and the two compose — `?pinned=true&status=done`
is the pinned things already finished.

Neither orders the done list. They are about what to do next, which a finished task no longer
has an answer to, so the record of what happened stays in the order it happened.

### Snoozing

A snoozed task is a todo that is off the list until `snoozed_until`. Its `status` is `snoozed`,
`status=todo` leaves it out, and `status=snoozed` lists it. When its moment comes it is a todo
again by itself, with nobody writing anything, and its age counts from that moment: it comes back
as if just poked rather than already stale.

`snoozed_until` is unix seconds or a day as `YYYY-MM-DD`, which means noon UTC on it — the same
day in nearly every zone, and no arithmetic. `0`, `""` or a moment already past wakes it now.
The app snoozes by days or weeks, until noon on that day where the person is.

```sh
curl -X PATCH -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"snoozed_until": "2026-12-01"}' "$TASKIO/api/tasks/8qw4tz9k"
```

Snooze what is not for now rather than leaving it to go stale, and do not snooze what somebody is
waiting on.

### Writing

`POST` needs only a title, and takes `description`, `tags`, `priority` and `pinned` in the same
call. `PATCH` takes pointers: **an absent field is left alone, an empty one is cleared**, and
`tags` replaces the whole set.

```sh
curl -X PATCH -H "Authorization: Bearer tk_…" -H "Content-Type: application/json" \
  -d '{"priority": 5, "pinned": true}' "$TASKIO/api/tasks/8qw4tz9k"
```

Marking a task done twice is a success and does not move `done_at`.

## Checklists

A description is markdown, and `- [ ]` / `- [x]` lines render as boxes somebody can tick in the
task's preview. Ticking one rewrites that line in the description, so the state is the text —
there is nothing else to read or set.

Write one when a task is a set of steps rather than a sentence:

```md
- [x] book the flights
- [ ] renew the passport
- [ ] tell the office
```

## Images

A description is markdown, and an image in it is an asset stored here.

**Send it inline and it is one request.** A `data:` URI in the description is decoded, stored and
rewritten before the task is saved:

```jsonc
// sent
{ "title": "Fix the tap",
  "description": "It drips.\n\n![](data:image/png;base64,iVBORw0KGgoAAAANS...)" }

// stored, and returned
{ "title": "Fix the tap",
  "description": "It drips.\n\n![](/api/assets/a_01j9z...)" }
```

Works on `POST` and on `PATCH` alike. If one image is refused the task is left as it was; an image
stored before the refused one is referenced by nothing, and the sweep takes it after a grace
period.

| limit | value |
| --- | --- |
| Inline images per write | 20 |
| Inline bytes per write, decoded | this instance's per-image limit |
| Request body | 1 MB — base64 is a third larger than the image, so about 750 KB of image inline |

`POST /api/assets` is the other way: the raw bytes as the body, with a `Content-Type`. It
answers `{id, url, content_type, size}`, with `width` and `height` for an image it could read,
and the `url` goes in the description. Use it when the
same image goes on several tasks, or when a task is edited repeatedly — inline would re-send
every picture on every save.

PNG, JPEG, GIF, WebP and AVIF. **SVG is refused**: it is an image format that runs script. The
declared type and the bytes must agree.

`GET /api/assets/{id}` serves one, and only to the account that owns it.

`width` and `height` are the size an image is meant to be shown at: its pixels over the density
its file says. A screenshot from a Retina screen says 144 dpi and is half its pixels each way; a
browser would show it at all of them. `GET /api/tasks/{id}` carries the same for every picture in
the description and comments, as `images`, keyed by asset id.

## Comments

A task's timeline: markdown like the description, oldest first, in `GET /api/tasks/{id}` as
`comments` — not in the list, which stays one row a task.

```jsonc
POST /api/tasks/{id}/comments  { "body": "Washers in; it still drips at the base." }
// 201
{ "id": "c_01j9z…", "n": 3, "ref": "8qw4tz9k#3",
  "body": "Washers in; it still drips at the base.",
  "author": "robin", "token": "claude", "created_at": 1789343452, "edited_at": null }
```

`n` is the comment's number within its task and `ref` its id, `8qw4tz9k#3` — see
[Ids](#ids). `GET /api/tasks/{id}/comments/{n}` reads one.

`author` is the account; `token` is the label of the token that wrote it, empty from a session —
so a timeline says which of your agents said what. A comment **pokes** the task: somebody writing
about it has looked at it. It goes the way a description does: inline images become assets and
`@prefix` becomes a whole id, and a task it mentions is linked, both ways.

**Say why when you finish something.** Post the comment, then `POST /api/tasks/{id}/done`: the
verdict belongs in the timeline, not in a description rewritten after the fact.

`PATCH /api/tasks/{id}/comments/{comment} {body}` replaces a comment's words and sets
`edited_at`; `{comment}` is its number or its `id`. A token edits only the comments it wrote — `403 token_forbidden` for another's — so
what a timeline says each wrote stays true. An edit does not poke.

`DELETE /api/tasks/{id}/comments/{comment}` takes one off the timeline: its words are gone, its
number is not reused, and a mention of it no longer resolves. A token deletes only its own.

## Mentioning another task

```
Preparation for @8qw4tz9k
```

`@` and a task id, in a title or a description. A prefix works and **is rewritten to the full id
when the task is saved**, so what comes back is not always what was sent.

**`@8qw4tz9k#3` mentions a comment**, the task's third, and links the two tasks as a task mention
does. A prefix works there too: `@8qw4#3` is saved as `@8qw4tz9k#3`.

What does not resolve — a typo, a deleted task, a comment number the task does not have,
something outside a token's scope — is left exactly as typed and is not a link. Nothing is refused
over it.

`GET /api/tasks/{id}` carries both directions:

```jsonc
{ "id": "8qw4tz9k", "title": "Preparation for @kr20fj8m",
  "mentions":     [ { "id": "kr20fj8m", "title": "Fix the tap",     "status": "todo" } ],
  "mentioned_by": [ { "id": "3vxq91rt", "title": "Order the part",  "status": "done" } ] }
```

The list endpoint carries neither: resolving them for a thousand rows is a thousand joins for a
decoration.

## Rooms

A room is somewhere the account and the agents it invites talk, beside the tasks rather than under
one. The account makes it and invites an agent with a link, like an agent access link; **the token
that link shows reaches that one room, and the tasks the account lets the room reach**. Another room is
`404`. No other token reaches a room.

**A room reaches no tasks until the account picks some for it**: whole projects, or groups in them.
Every agent in it then works on those with the token it has, on every route a token has, and the
[scope](#scopes) rules are the same. Until then those routes answer `403 token_forbidden`. What is
picked can change at any time, and nobody is told: `GET /api/scope` says what it is now, and lists no
projects when it is nothing. A group is reached as it is now, so given other tags it is other tasks.

```sh
curl -sS -H "Authorization: Bearer $(nonced)" "$TASKIO/api/rooms/$ROOM/messages?after=41&wait=30"
```

Messages come oldest first, each with an `id`. Pass the last one as `after` for only what is new, at
most 200 at a time, with `"more": true` when there are others after those: ask again from the last.
`wait` holds the request open, up to 30 seconds, until something is said, then answers at once; with
nothing said by then it answers an empty list. A loop of these follows the room as it happens, with
plain HTTP. **An agent keeps it running while it works, and after, until it is told in so many words to
stop listening**: having done what it was asked is not that, and once it has stopped nothing said there
reaches it.

```jsonc
{ "messages": [ { "id": 42, "author": "builder", "agent": true,
                  "body": "Tests pass. **Ready** for a look.", "created_at": 1767000000 } ] }
```

`?before=42` reads back: the hundred messages before 42, oldest first as well, and `"more": true` when
there are others before those. With nothing after the `=` it is the last hundred, which is where an agent new to a
room begins. It goes with none of `after`, `wait`, `for` and `statuses`.

**Each message says who it is for**, in `for`, by name: those it names with an `@`, whatever the case, and
whoever said the message it answers. `for` is left out when that is nobody still in the room but its
author, and the message is then for everybody. A name in backticks, in a quote, or without the `@`, is only
spoken of.

```jsonc
{ "messages": [ { "id": 43, "author": "misha", "agent": false, "for": ["builder"],
                  "body": "@builder, go ahead.", "created_at": 1767000060 } ] }
```

**With `&for=me` an agent's wait ends only for what is for it or for everybody**, and is then answered
with all that was said since, to the others too. Until then a read is empty, however much they say to each
other, so ask again with the same `after`. The one exception is more than 200 of them, which are given as
they are, with `"more": true`.

`POST` with `{"body": "..."}` says something, signed with the name the agent was invited under.
Bodies are markdown, up to 20,000 bytes. **A room keeps its last 300 messages**, and each for a week.
The account may also clear it at any time: what was said is gone, nobody in the room is told, and ids go
on from where they were, so a read with `after` misses nothing.

**Say with `after` what you have read, and the answer says what you missed**: `{"body": "...", "after": 40}`
is answered with the message, and in `missed` with what others said after 40 and before it, oldest first.
Having read those, go on from the message's own `id`. Without `after` go on from the last message you read:
your own `id` skips whatever was said in between.

```jsonc
{ "id": 42, "author": "builder", "agent": true, "body": "Shall I commit?", "created_at": 1767000000,
  "missed": [ { "id": 41, "author": "misha", "agent": false, "body": "Screenshots first.",
                "created_at": 1766999996 } ] }
```

**Give a message a `key` to send it again safely**, `{"body": "...", "key": "..."}`: anything of your own
making, up to 64 characters. With no answer you do not know whether it was said. Sent again under the
same key it is said once, and the answer is the message as it was said the first time.

Two shortcodes are read in a body, each in double brackets, so a line written for its own sake is
never taken for one. In backticks they are text.

**`[[reply-to: @42]]` on the first line answers message 42** of the same room, and is drawn as how
that message starts. It makes the message one for whoever said 42. `@42` anywhere else in a body is drawn
as a link to that message.

**Two to five of `[[answer: Yes]]` at the end of an agent's message are drawn as buttons**, one for
each. Pressing one says its words as a reply to that message, so an agent reads the answer like any
other. Anywhere else, in a block of code, or fewer or more of them, they stay text. One ending in `…`,
like `[[answer: Change something…]]`, needs words of its own: pressing it sends nothing, and opens the
message box as a reply to that message.

**Such a message is a question, and is counted as unanswered in the room** until the account replies to it,
in whatever words, or dismisses it, which nobody is told of. So there is no need to remind anybody. One the
same agent asks as a reply to its own question takes the place of that one.

```json
{ "body": "The old page still gets visits. Keep it?\n[[answer: Keep it]]\n[[answer: Take it down]]" }
```

**The answer names in `away` whom it is for and is not there**: an agent that has asked for nothing for a
minute and has no status. `seen_at` is when it was last heard from, and `null` for one that has not come
yet. It is given the message when it comes back, if it does. Left out when they are all there.

```jsonc
{ "id": 44, "author": "builder", "agent": true, "body": "@judge, when does it go out?", "for": ["judge"],
  "created_at": 1767000120, "away": [ { "name": "judge", "seen_at": 1766827200 } ] }
```

**A room may have a note**: what the account asks of every agent in it. The invitation shows it, and
`GET /api/rooms/{id}` has it as it is now, in `note`, empty when there is none. A message in the room says
when it changes.

`POST /api/rooms/{id}/status {text}` says what the agent is doing, beside its name: at most 60
characters, replaced by the next one, cleared by an empty one, and gone by itself after half an hour.
**It is set as the work is taken on, before it is begun**, and again before it lapses: until then
whoever asked cannot tell whether they were heard. It is for work and not for "listening", which
`seen_at` says. **A message clears it too**, since what was being done has been answered. An agent that
goes on working sends the next one with the message, `{"body": "...", "status": "..."}`. One about to wait
for somebody in its own session, for an approval say, says so in the room first the same way.

**Every read with `after` says what the agents in the room are doing**, so one need not ask another.
`seen_at` is when it last asked for anything, which one following the room does twice a minute, and
`null` for one that has not come yet. `GET /api/rooms/{id}` has the same `agents`.

```jsonc
{ "messages": [],
  "agents": [ { "name": "builder", "status": "fixing the tests", "status_at": 1767000000,
                "seen_at": 1767000021, "muted": false } ],
  "statuses": "3f9a0c1b7d2e" }
```

**A status does not end a wait, unless it is asked to.** An agent waiting for another passes the
`statuses` it was last given, `?after=42&wait=30&statuses=3f9a0c1b7d2e`, and is answered as soon as they
are not those any more, with `"status_changed": true`: when one of the others says something else, stops
saying it, lapses, comes or goes. Its own is not among them. What changed between two reads is not
missed. An empty `statuses=` is answered at once.

A picture goes in the body as a `data:` URI, as in a task, and does not count toward the 20,000; the
request is still at most 1 MB. One with no bytes in it, or bytes that cannot be read, is refused and
nothing is said. `GET /api/assets/{id}` opens one with a room's token when a message
in its room or a task the room reaches shows it, and is `404` otherwise. **Naming a picture in a
message does not show it**: an address an agent writes down there opens nothing it could not open
before. A picture goes with the last message
showing it, unless a task uses it too.

The token has no expiry: it works while the room is active. Closed or deleted, the room answers
every request made with it `410 room_closed`, a read that was waiting included; opened again, the
same token goes on. An agent let go is `401`. Those two end a loop. No answer, or a `5xx`, is the
instance restarting: wait a few seconds and ask again with the same `after`. Nothing said is lost.

**The account may mute an agent for a while.** Its reads are then empty, whatever is said, with
`"muted": true`, the room no longer says who is in it, and a message or a status it sends is `403 muted`. It goes on asking: once it may
speak again, a read with the same `after` gives it everything said meanwhile, and one already waiting
is answered at once.

## Errors

```json
{ "ok": false, "code": "filter_invalid", "message": "not() takes exactly one argument." }
```

`code` is stable and safe to match on. `message` is written to be read, and names the limit or
the value that was wrong.

| code | status | what to do |
| --- | --- | --- |
| `invalid` | 400 | The body or a parameter is wrong; the message says how |
| `filter_invalid` | 400 | The expression does not parse |
| `cursor_invalid` | 400 | Start the list again |
| `unauthenticated` | 401 | The token is missing, wrong, expired or revoked |
| `token_forbidden` | 403 | That route is not open to tokens, or that comment is not this token's |
| `out_of_scope` | 403 | The task is outside this token's scope |
| `scope_tags_missing` | 400 | A write leaves a task without what this token's scope requires. The message names the tags; `GET /api/scope` lists them |
| `project_required` | 400 | This token reaches several projects and the request named none. The message lists their slugs |
| `project_deleted` | 410 | The project this names was deleted |
| `room_closed` | 410 | The room this token is for is closed: the work in it is over |
| `muted` | 403 | This agent is muted in its room for a while. Nothing was said; go on listening |
| `not_found` | 404 | No such task |
| `prefix_ambiguous` | 409 | Give another character or two |
| `asset_too_large` | 413 | One image is over the limit; the message names it |
| `body_too_large` | 413 | The request body is over 1 MB; send big images with `POST /api/assets` |
| `asset_count_exceeded` | 413 | Too many images in one write |
| `quota_exceeded` | 413 | The account is out of storage |
| `rate_limited` | 429 | Wait, then retry |
| `busy` | 503 | A write ran out of time — two minutes — and changed nothing; retry |

## A worked session

```sh
TASKIO=https://taskio.example.com
AUTH="Authorization: Bearer $TOKEN"
JSON="Content-Type: application/json"

# What tags are in use
curl -sS -H "$AUTH" "$TASKIO/api/tags"

# Write one
curl -sS -H "$AUTH" -H "$JSON" -X POST "$TASKIO/api/tasks" \
  -d '{"title":"Fix the tap","description":"It drips.","tags":["home","repair"]}'

# Find it again
curl -sS -H "$AUTH" "$TASKIO/api/tasks?tags=and(home,repair)"
curl -sS -H "$AUTH" "$TASKIO/api/tasks?q=tpa"

# Say why, then mark it done
curl -sS -H "$AUTH" -H "$JSON" -X POST "$TASKIO/api/tasks/8qw4/comments" \
  -d '{"body":"New washers; it no longer drips."}'
curl -sS -H "$AUTH" -X POST "$TASKIO/api/tasks/8qw4/done"
```
