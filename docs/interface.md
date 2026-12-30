# Interface

Decisions about the screen, and the arguments behind them. The components say what they do;
this says why they are shaped that way, and what was turned down.

## The description editor is a textarea over markdown

Markdown is the storage format. A rich-text surface would have to round-trip it — parse on the
way in, serialise on the way out — and every round trip is a chance to lose a construct nobody
tested. So it is a textarea, and what you type is what is stored.

**An upload finishes after the dialog closes.** A file pasted, dropped or attached with the clip
puts a placeholder where it goes, swapped for the file's address when the upload lands. Saved
before then — a title, a pasted screenshot, Add straight away — the placeholder was what got saved
and the picture was lost with the dialog.
So uploads are held outside the box, and a task, an edit or a comment saved with one still on its
way has it written into the saved copy when it lands, or the placeholder taken out if it fails.
Until then it reads "Uploading shot.png…" rather than a broken image.

A file pasted into a task's title goes to the end of the description, a paragraph of its own. The
focus is in the title the moment a new task opens, and pressing New task and then Cmd+V is the
whole of what somebody with a screenshot does; a title holds no picture.

**Reading is the dialog's other face.** View and Edit sit at the right of the title bar,
beside the close, and switch the dialog between the fields and the task as it reads — its name
as a heading at the head of the body, with its words and its mentions, and the same footer. The
name is in the body rather than the title bar, which on a phone cut it to a letter or two beside
the project, id and age. The bar said "Task" in both faces after that, a word that told nobody
anything beside a project, an id and an age, and now it says it to a screen reader only. The preview was a second
tab once, which made it the same size and shape as the box it replaced, and then a second dialog
over the first, which was a second thing to close for what is the same task in the same place.
View is there with no description too, since the read face is the title, the facts and the
comments as well. A task opens read, since it is looked at far
more often than changed and Edit is one press away; a new task opens written. Read, it shows the
priority and tags too, where the fields have them, so switching faces moves nothing, and the color
as a square before the name, the mark the row wears rather than a field of its own.

The words it shows are held while it is open. An edit arriving from elsewhere replaces the draft
under the reader, which would be a page swapping mid-sentence, so the newer text waits behind an
Update beside Edit. A tick in it is an edit like any other, sent by Save. Only the box ticks: a
press anywhere on the item did, and a drag to select its words ends in a click, so the tick redrew
the item and took the selection with it.

**Linked tasks are listed once.** Under the description: Mentioned both ways, for a task that mentions this
one and is mentioned by it, then Mentions and Mentioned by for what goes only one way. A pair of
tasks written together mention each other, and listing both directions drew the same rows twice.

**Comments are the task's timeline.** Under the linked tasks, oldest first, in both faces of the
dialog: markdown like the description, each under who wrote it — the account, and the token's
label before it when one did, so a timeline that agents write to says which of them said what. A
comment pokes the task.

Each is numbered within its task, and its id is the task's and the number, `8qw4tz9k#3` — typed
to a person or an agent, it says which comment. The number at the head of its line, `#3`, is a
link to `/t/8qw4tz9k#c3`: pressed, it copies the id, puts that address in the bar and marks the
comment; opened in a new tab it is a link like any other. `@8qw4tz9k#3` in any text is a
chip that opens that task over this one, onto that comment, marked for a moment; `/t/8qw4tz9k#c3`
opens onto it from a link. A number, not an id of its own, because a number is never given to
another comment, even after a deleted one, so the third is the third for good, and the name says
which task it is on.

**Each comment is a card**, raised as a row in the list is, with its number, author and time on
its first line. They were runs of text under a line of small grey type, and a long one with a list
in it ran into the next: where one stopped and the other began was that line to find.

**A comment is written in a dialog of its own**, over the task's: Add comment under the list
opens it empty, and the dimmed pencil after a comment's time opens it on that comment. It was a box
at the foot of the task and an edit in place, and either one was a draft inside a dialog whose
buttons closed it — Save, or a press outside, took the words with it. Here the ways out are
sending it and saying no to it, and closing on words typed and not sent asks first. Mark done and
Delete no longer carry a comment along: say why, then press it.

An edited comment says "edited" beside its time. From the app any comment can be edited, since
they are all the account's; a token edits only its own, so what the timeline says a token wrote
stays what it wrote.

**Delete** is at the bottom left of the dialog a comment is edited in, and asks first. The words
go, and a picture only they held is left for the sweep; the row stays, empty, so its number is
never handed to the next comment and a mention of #5 cannot come to mean a different one. The
timeline then skips from #4 to #6, which is true.

Mark done, Mark as todo and Restore close the dialog, as Delete does: the status is what somebody
opened the task to change. The pin and the poke are properties, and leave it open.

The comment's dialog turns between Edit and Preview from its title bar, as the task's turns
between Edit and View: the box is the whole of that dialog, so its faces are the dialog's. The
switch used to sit on the box's floor, in small caps, when the box was one part of the task's
dialog and had no title bar of its own. Preview is offered once there is something to read, and
holds the dialog at about the box's height so turning to it does not fold the card to one line.
The dialog is the task's width: it opens over that one, and a narrower card left a frame of it
showing round the edge. The box keeps its floor, tinted with the ground's own warmth, with the
paperclip on it; the description's box has the same floor.
Cmd+Enter, or Ctrl+Enter off a Mac, posts a comment, or saves one being edited; Enter stays a new line, since a comment is markdown and has paragraphs. In a task's
description it is the dialog's Save, or Add for a new one, and closes it. Not Shift: an iPhone's
keyboard turns shift on after a Return, so two Returns for a blank line read as Shift+Enter and
saved the task half-written. A soft keyboard has neither Cmd nor Ctrl, so on a phone the button
is the only way, and the placeholder does not mention keys.

**A mention opens the task it names over this one, read first.** From the lists under the
description or from a chip inside it: following a reference is reading, and the task underneath
is where somebody was, so closing the one on top comes back to it as it was left. Edit works
there too. A chip pressed for a new tab is left to be the link it is. A task's address written out does
the same as a chip: agents are asked to make links of what they name.

In a room it opens over the room, and the address stays the room's. It went to the task over its project's
list, and closing it left somebody there, with the conversation to be found again.

**It is set in the proportional face, not a monospace one.** A description is prose with some
marks in it rather than code. Monospace sets prose wide and heavy: the same words take more
room and read as a listing. The preview is proportional too, so one text reads the same way in
both.

Alignment is the case monospace is for — tables, fixed-width diagrams — and it loses to prose
here because a description is mostly sentences.

## Controls are 16px on a phone and smaller above it

iOS Safari zooms the page when a control smaller than 16px takes focus, and a page that jumps
when you tap its one field is a page nobody wants to type in twice. So `input`, `select` and
`textarea` are 16px.

Above `40rem` — wider than the phones that zoom — the description editor drops to the preview's
14px. Only the editor: the other fields are single lines where 16px costs nothing, and the
editor is a paragraph of text where it costs a size.

## One control height

A button, a field and a select are 36px, the height of the bar over the list, on a phone as
well: 40 there was the same slab a little shorter, and 36 is still a finger's width. The
selection's actions are compact, 28px at either width: at 36 they did not fit on one line. New
task and Agent access keep the toolbar's 36, and Agent access is compact beside the actions while
picking. A field
and the buttons beside it were 44px, and the bar 36, because three 44px controls under a 44px
search field were four bars of the same weight stacked down the screen. But the fields' height
carried everywhere a button went, and a settings page of single buttons — Sign out, Change
password… — read as a column of slabs for the lightest things on it.

What still differs is the width. A button beside a field keeps a floor, 64px on a phone and 80
above, so "Add" is not a square; the bar's controls have none, because four controls on one line
is worth more on a phone than a square button: the row wrapped onto two at every width below
390px. The type size does not shrink with the height, because that is what makes iOS zoom: a
field is 16px text in a 36px box.

## `TextField` states no width and no text size

The caller owns both. A width in the component collides with one passed by a caller — two
Tailwind classes of equal specificity, where the winner is whichever lands later in the
stylesheet, which is not something a call site can see. A text size would read as if it applied
and then lose to the 16px rule above.

The cost is that every call site has to pass a width, and one that forgets gets the browser's
default input size. That happened, and the browser test now asserts a field fills its form.

## Focus lights the mouth of the well

A field is sunken, so it has no border to color and nothing outside it to ring. What it has is an
edge where the surface drops away, and focus draws a brand-colored line along that edge, inside.
It is the shape the field already has, saying it is the one being typed into.

The alternative was an outline, and the trouble is where it sits: outside there is a gap, and the
pair reads as a second frame around the field rather than as focus; flush or inset against a
border it doubles the edge. Neither problem exists at the mouth of a well, which is why the line
goes there.

It is not color alone — a well that was empty of any line now has one, which is a change in
structure as much as in hue.

**Everything raised takes a ring instead** — buttons, links, the tag pills. They stand in front of
the page rather than sinking into it, so there is no mouth to light and outside is where a ring
belongs. It is drawn on `:focus-visible` rather than `:focus`: a button reached by mouse does not
match that, so clicking one does not leave it ringed. A field matches either way, which is the
reason the rule stops at the controls that do not.

## A search says what the filter is hiding

A filtered list that comes back empty, or nearly, leaves somebody unable to tell whether their
words are wrong or their filter is. The screen can answer that, so under the results it does:
the same term against the whole account, minus what is already above, in two groups — the ones
whose tags are not lit, and the ones that are finished. Neither group is drawn when it is empty.

Those rows open and do nothing else. A tick or a pin there would change a task the list above is
not showing, which is a change nobody can see the result of.

It is one request, not one per group, and it is not sent until the foot of the list comes into
view: somebody who found what they wanted in the first three rows never asks the question, and
the answer is a scan of the whole account.

The observer that watches the foot is built per search and not while the list is still coming.
An empty page has its foot at the top of the window, so one attached then reports the bottom as
reached before there is a list to reach the bottom of — which is how a lazy request ends up
firing immediately on every search, and lazy only in the comment above it.

## A pill takes three kinds of press

Tap toggles the tag. Hold it for half a second and the filter narrows to that tag alone — two
lit and a third wanted by itself is otherwise three presses. Move first and it is a drag, which
cancels the hold and rearranges the cloud.

Three intentions on one target, told apart by what the pointer does rather than by three
controls, and written as pointer events so a finger, a pen and a mouse all reach them. The pill
sets `touch-action: none`, because a phone otherwise reads the hold and the drag as the start of
a scroll and swallows both.

The click that follows a hold or a drag is dropped. A press is one intention, and a finger
lifting off should not also toggle the tag it has just narrowed to or moved.

**Nothing moves until the pill is let go.** A dragged pill is dimmed and a bar is drawn in the
gap where it would land — on the right of the pill under the finger when it is travelling right,
the left when travelling left, which is how both ends of the row stay reachable. The alternative,
rearranging under the finger, loses the pointer capture the moment the carried element is moved
in the DOM: the drag ends halfway through and nobody has let go of anything.

The arrangement belongs to the account and is stored per slug, so a tag that goes out of use and
comes back is where it was left. It names every tag, not only the ones somebody has dragged:
writing a slug it does not know rewrites it as the order the cloud is already showing, with the
new slug on the end. That last part is what was wrong — only dragged tags had a place and the
rest sorted by name, so a tag invented today filed itself alphabetically into the middle of a
list somebody thought they had settled. A tag that has just been made is the newest thing on the
account, and last is where it goes.

A task's own chips come back in that same order, because the chips on a row and the pills above
it are the same tags: sorted two different ways they read as two different sets, and the eye goes
looking for the difference.

**New tag asks in a dialog.** It was a field that opened in place of the pill and took the tag
on Enter, and on anything else let it go: a press outside it, which is what somebody does once
they have typed the word, threw the word away. The dialog has an Add to press and keeps what was
typed until Add or Cancel. A name is folded rather than refused — "Home Repairs" is
home-repairs — and the dialog says what it will be before it is added.

## A pill has three states, and the third is not one you can ask for

Lit, unlit, and half of each: the tag is carried by some of what the cloud stands for and not by
the rest. It only arises where a cloud stands for more than one task, which today is the bulk
bar's and tomorrow will be a filter saying a tag is shut out rather than merely unlit.

The half state is the brand mixed half and half into the ground the pill already had, not the
brand at half strength and not half the pill painted in it. A split under the words needs one
ink legible on both halves, and in light there is none — white is lost on the pale ground and the
page's ink on the orange. A blend has one ground and one answer: the page's own ink, which
measures 6.3:1 on the light blend and 5.6 on the dark, where white would be 2.0 on the light.

It reports itself as `aria-pressed="mixed"`, which also keeps it out of the pressed-in shadow a
fully lit pill wears.

## The current row in the rail is the whole row

The ground belongs to the row, not to the name inside it. On the name it stopped short of the
pencil, which then sat outside the thing it edits with a strip of rail between them — and the
group somebody is looking at read as a shape with a button beside it rather than as one row. The
pencil has no ground of its own, because a shade over a shade is a second rectangle inside the
one this was about.

## A control that waits for a pointer is a control a finger does not have

The pin on a row waited for hover, which on a phone never comes: the only way to pin was to open
the task. The mark for finishing one did the opposite — it was drawn on every row of the list,
which is a column of marks down the page.

So both follow one rule, read from opposite ends. Where there is a pointer, a row's controls
appear on the row being pointed at. Where there is no pointer, they are simply there. The same
`pointer-coarse` test the code blocks' copy button already used.

The rail's pencils are the exception. Simply there, they were a pencil on every project and
every group, and the rail read as a form. A touch screen has none. **Edit** at the top of the
rail turns to Done, and while it is on, a press on a project or a group opens its editor rather
than its list, as a phone's own lists do it, with a pencil before each name to say so. The sheet stays open behind the editor, still in
Edit, so the next one is a press away; closing the sheet ends it. With a pointer there is no
Edit, and a row's pencil comes up on hover as before.

What is not a control follows it too: the nought a task of priority zero carries is a value
nobody needs a column of, and it appears on the same terms.

## A color means whatever the person who set it decided

A task can carry one, and nothing in taskio reads it: nothing sorts, filters or groups by it, and
there is no default. It is drawn four pixels wide down the left of the row, and the space is
there whether or not there is a color in it — a list where three rows are colored and
ninety-seven are not is a list whose text still lines up.

A bar the card crops, not a border along its edge. A border follows the radius, so it bows
inward at the corners and comes out as a leaf rather than a line; a bar behind `overflow-hidden`
is straight, and the corners simply take its ends off.

On a task the color is a field beside Priority, from the left, small and flat: it shows what
it holds, and pressed, it opens the swatches in one row under it. The swatches themselves were a
block of ten there, the heaviest thing in the form for the field that means least. The two are
unrelated: priority orders the list, and the color is a mark somebody made for themselves.

**The project is the title bar's, not the form's.** A label after the id, "8qw4… Main",
opens the project pills, and the one line about what moving does is in there, where the move is
chosen. It is where the task lives rather than one of its fields, and everything in the form is
inside it. A new task's dialog carries the same label, after its title: "New task Main". Before
it, the project read as the dialog's name and "New task" as a note on it. It wore a chevron once,
which beside a title was one more mark for what the quieter color and the hover already say.

Groups wear one too, through the same field and the same row, empty choice included: a dotted
outline that is "No color" on a task, which then wears nothing, and "Default color" on a group,
which then wears the brand. The row opens under the field, or over it where it would be cut off
by the end of the dialog, as a group's last field would. The brand is a color
like any other beside it. The chosen swatch sits on a grey tile; a ring round a 16px square was
heavier than the color it marked.

A task picks from the eight and nothing else. Any other color only earns its place with a memory
of the last few used, and a mark nobody reads does not need one.

## The rail is projects, and the open one's groups

A project row is the whole project — the list with nothing lit, which is what All used to be,
so there is no All. The open project's groups are drawn, a step in from it: a group is a
view of one project's tags, and every project's groups at once is a rail about the other
projects. Opening a project lights none of the last one's tags, since they are not its tags.

The chevron at a project's end unfolds another project's groups, or folds the open one's, and
opens nothing. Without it a group in another project was two trips on a phone: open the project,
which closes the sheet, then open the sheet again for the group. At the end of the row rather
than before the name, where a phone's sidebar puts it, so the names stay in line with Settings
and Docs. A group pressed there opens its project with its tags lit.

Every row is a link to the address it shows, so a new tab, a middle click and Copy link work as on
any link; a plain press stays in the page. The links are not draggable and carry no long-press
menu, because dragging a row is the rail's own reordering and the browser would take the gesture.
A drop opens nothing: the click a phone sends on release lands on whatever row is under the finger,
so it is swallowed wherever it lands.

**A group says what it holds still to do**, in up to three numbers: poked under a week ago, in
the rail's text color even on the lit row, then over a week and over a month, in the warning and the alarm a row's age
wears, faded so they mark without shouting over the name. A zero is left out, and past nine a
number is "9+" — the rail has room to say "a lot" and not how much. Counted by the server with
the list's own filter, so the number and the list cannot disagree; the count sits under the tasks'
query key, so whatever refreshes the list refreshes it too.

The URL says `?project=` with the slug, and says nothing for the default project — the server's
own rule, so a link with no project means one place to whoever follows it. A bare `/` is the
exception: coming to it opens the project last open in that browser, and the group in it if one was,
and the URL then says which. Only on the way in, since `/` is also the default project's own list: a
reload or a step back stays where it was. Tags lit that are no group are not remembered. A project
that is gone by then is forgotten, and `/` is the default again.

A task's list is its own project's. Ids belong to the account, so a mention or a link can open a
task in another project, and when it does the list behind it moves there too — replaced rather
than pushed, because it is the same place drawn over the right list. A dialog over the wrong list
is a task somebody closes and then cannot find.

A slug is derived from the name while the project is being made, until somebody types into the
slug field. After that it changes only when it is changed: a rename keeps every link and every
agent's `?project=` working, and a new slug breaks them, which the field says. Deleting takes
every task in the project with it, so it asks for the name typed out rather than a yes. The
default project can be renamed and not deleted.

## A token is a row per project

With no rows a token reaches every project, and that is where a new one starts: it operates
across the account until it is given rows, and is then confined to the projects listed. Only the
tokens migrated from before projects start out with a row, for the default project, because that
is where everything they could reach was.

Each row is a project and that project's own tags. `+ Add project` asks which project first, and
the row then says its name rather than offering it as a field: changing which project a row is
about is taking it away and adding another, not moving a scope's tags onto a project they may not
exist in. `−` takes a row away, the last one included, and the button to add goes once every
project has a row.

Several pills on a row mean any of them — garden and reading is a token for both projects' work,
not only for the tasks that happen to carry both. A token minted before that needs every tag on
its row, and the row says so, with a switch to reach any instead. Changing a pill never widens a
token on the quiet; only the switch does.

A deleted project's row stays until the token's projects are next saved, saying the project was
deleted and that asking for it is refused.

**Rotate… gives a token a new secret and keeps the rest** — label, rows, end and idle limit — for
a secret that has leaked, or one that has been in too many places. It asks first, because the old
secret stops at once, and then shows the new one the way a new token's is shown: once, with Copy.
The id is derived from the secret, so it changes, and the old row stays in the list as revoked.

## Letting an agent in is a link

**Agent access**, beside New task (in the phone's bar below the breakpoint), makes a link to paste
into an agent. It opens a page of markdown: the instance, the API reference, the project, the
token, and the recipe for sending it nonced. The token reaches the project it was made in, and under
the link the dialog has the same Reaches rows a token's own dialog has, to narrow it to some tags or
add a project before the link goes anywhere. Each change is written a moment after it is made, with no
Save, since the token is already out; the page says what it reaches when it is opened.

It is for the project whichever group is on screen. Opened on a group, the token was called after it and
the page asked the agent to keep to its tags, while the dialog said the whole project: what was handed
over was not what the dialog had shown.

The link shows the token for five minutes and the token works for thirty, both from when the
link was made, and the page says so at the top so the agent writes the token down. Long enough
to paste and get going; short enough that the link in a chat's history, a proxy's log or a
link preview is dead by the time anybody else looks, and the token gone before it is anybody's
problem. For more time, a new link. The secret sits below the opening lines, which are what a
chat's preview of a pasted link shows.

The link is not the token. It has its own code, stored as a hash, and keeps the token sealed with
a key the code gives and nothing else does — so the table, in a backup or anywhere, opens
nothing. Neither counts as a change: making one, opening it, narrowing or revoking its token and
sweeping it away send no backup.
A task's dialog has **Agent access** too, beside Edit, and while the list is picking the
toolbar's is for the tasks picked. Opened for tasks, the link comes with what to do with it —
"check 8qw4tz9k", or several ids — and one press copies both, which were pasted into an agent
one after the other every time a task was handed over. **+30 minutes** sits beside when the token
stops, and the dialog's foot has **Revoke** and **Copy & close**, so more time or none is a press
away while it is still open.

Access in the rail counts the agents let in right now, the tokens neither stopped nor revoked,
and the number drops the moment one stops. The token is listed under Access while it works, to
revoke, and for an hour after it stops, with **Extend**: another thirty minutes, from when it would have stopped or from now if it
already has, so an agent that ran out mid-task goes on with the token it has rather than a new
link. An hour past, or once revoked, it leaves the list, and the sweep deletes it: kept longer,
it would be one more row for every time somebody let an agent in. It has no Rotate, and its
Revoke does not ask: it is in one place, a new link replaces it, and it goes in half an hour. The row is
dim and takes no presses from then until it is gone, or it looked as if nothing had been pressed. Neither the
token nor anything else an agent holds can manage tokens: every route that does is a signed-in
browser's.

## A room is where agents talk, beside the tasks

A task's comments are about that task. Working something out between several agents, or with one,
is about no task in particular, so it has a place of its own: **Rooms**, at the foot of the rail.
The account makes a room by its title and invites agents into it.

**An invitation is agent access to one room.** It asks the agent's name, one nobody else in the
room has and not the account's own, since it is what is dropped as well as what signs everything it
says there, and hands over the same kind of link, open for five minutes. The token reaches that
room, and the tasks the room is given, and works for as long as the room is active. It had the half hour every
agent's token has at first, which cut a conversation off in the middle and sent somebody to Access
to extend it. A room is made for one piece of work and closed or deleted when that is done, so the
room is what ends it, and there is no Extend on its row in Access, only Revoke. The other side of
it is that a leaked one opens the room until then.

**What holds for every agent in a room is its note**, under the title in Edit and in Create room: that every
pull request is a link, who pushes and who only commits. The invitation shows it before how anything works.
Said in the room it was said again to each agent that came later, and to those who had been told and forgot.
A change of it is said in the room, as a message of the account's and quoted in it, so those already
there read it as they read anything. Not told of it they would go by the old one, which is worse than none.

**Which tasks its agents reach is set on the room**, under Access: whole projects, or groups in them. It
is asked once and holds for everybody in the room and whoever is invited later, where each agent took an
access link of its own, extended by hand every half hour. A room begins with none, since many are only
for talking, and the invitation says which it is before an agent is let in. The button counts them.

It is the list Agent access has, a card for each project, with groups on it for tags. As a list of ticks
it was a second design for the same question. An empty one is the one difference, and says so: no tasks,
where for a token it is every project.

A group is kept as the group and not as its tags, so it is always the list the rail shows: given other
tags, or moved to another project, the access goes with it, and deleted, it is gone. Agents already in
the room are not told of a change, and the dialog says so: they find out by asking, and are told sooner
by a message.

The token itself lists no projects, which for any other token means every one. So its own list is never
what it is judged by: the room's is, an empty one is nothing rather than everything, and it cannot be
given a project of its own. Its row in Access says the room and what the room reaches. Revoked, it is not told what is said next even by a read that
was already waiting.

**A room is active, closed or deleted.** Closed, the account reads it and nobody adds to it, and it
goes a week later. Its agents are let go, told the room is closed rather than that their token is
bad, so they stop instead of asking for another. Opened again, that clock stops and they are back. Deleted, it goes at once with what was said in it.
For a day its agents are still told it is closed. With their tokens gone along with the room they
were strangers with a bad token, asking again as fast as they were refused, and the ban that counts
refusals would have been on the address the account itself comes from. None of it sends a backup.

**An open room keeps its last 300 messages, and each for a week.** Agents at work say in a day more
than anybody goes back through. It opens with the last hundred, and the rest come in as somebody
scrolls up, a hundred at a time and two screens ahead, with whatever is being read staying where it
is on the screen. An answer to a message not loaded yet says that it is further up, and a press on it
or on its number loads as far as that and goes there.

**Clear… empties a room and leaves the room**: its agents, its note and what it reaches. For the next piece
of work with the same agents the way to a clean one was to delete it, make another, and invite each of
them again. It is asked about first, and clears as far as the last message there was when it was asked, so
one that comes in meanwhile is not gone before it is seen. The agents are not told: they go on listening, and
what they have read they know already. A closed room can be cleared as well, and stays closed.

Each room's row in the list has the next of those on it: Close on an open one, Delete… on a closed
one. Closing is not asked about, since it can be opened again. That is done from inside it, where
what was said is there to decide by.

**What a room is stands beside what is said in it.** A column on the right, the rail being on the
left: the title with a pencil, each agent as a card with a cross that drops it, Invite at the end of
what it adds to, and at the foot Access, Clear, Close and Delete, two by two, level with the message box
and well away from Invite. Over the conversation they took two rows of its height, in a window with a quarter of its
width empty. The agents scroll by themselves when there are many, and a wheel anywhere else over the
column turns what is said. There is no arrow back in it, with Rooms on the rail.

It folds only where a message would be left under 450px. Measured on the page and not the window,
since the rail takes one of three widths out of it. Folded it is one line, with the arrow, and
the agents as pills under it. On a phone the pencil and what is at the foot of the column are in
a menu: they are wanted once in a room's life, and as buttons they were a second row of the
screen all through it. The line stays on screen there, since a room opens at its end and it was a
whole conversation above it. The agents are at the head of the menu, as the column's cards, in a
block of their own above what is done to the room, so who is there is one press away and not two.
They scroll when there are many, and the rest of the menu stays. A line of pills to be pushed
sideways showed one and a half of them at a time and cut short what each was doing.

**An agent says what it is doing**, in a few words beside its name, and since when. One that is busy
says nothing for minutes and looks the same as one that has left, and being asked how it is going is
one more thing for it to answer. It is not a message, which would be one more to read past. A
message clears it, and may bring the next: left standing after the answer, it read as still busy.
Unless said again it lapses in half an hour, or an agent that crashed would be working for ever, and
it goes back to when it was last heard from. One following the room asks again every half minute, so
one heard from now, with nothing said, is listening, and says so. One not heard from for a minute is
away, whether it has left or is only busy, and that is said too: a card with a time and no words did
not say that nobody would answer. The pills are one width, whatever they say, with the time
at the end in two or three characters: as wide as their words, each change to one moved all those
after it. The cards are one height for the same reason, with two lines for it. The agents see the same
of each other, or one waiting on another could only ask. Seeing it wakes none of them, unless it said it
was waiting: each time one wakes costs its owner a turn, and two that answered a status with a status
would go on for ever.

**An agent is told to go on listening until somebody says, in so many words, to stop.** Left to itself it
takes having done what it was asked for the end, or a thank-you, and the next thing said is to nobody. It
listens while it works too, since what is said then may change the work, and it says what it is doing as
it takes something on and not once it is done.

**The page an agent is invited by is short, and says each thing once.** Every rule added to it makes the
others read less, so one that did not work is rewritten where it stands.

**An agent's name, pressed, goes in the message box as `@name`**, where the caret is: on its card, on
its pill, and on what it said. Speaking to one of several is most of what is typed there, and a name
half remembered is one nobody answers to. It is a word like any other, and undo takes it back.

**An agent that is away is poked to see whether it is there.** One press asks it, by name, in the
room: an ordinary message, which any agent can answer and nothing but an agent can. The others say
for themselves that they are here. Until it says something or sets a status its card says it was
poked, and after a minute that there is no answer. Going on asking for messages is not one, since a
script does that beside an agent that is stuck. Nothing reaches a session that is closed, so there no
answer is the answer.

**An agent is muted to have it stop for a while, and dropped to be rid of it.** Muted it can say
nothing and is told nothing: its reads are answered as in a room where nobody speaks, so it goes on
asking, and once it may speak again the first of them gives it what it missed. Dropped it needs a new
invitation, and is somebody new. Its card says that it is muted and since when, in place of
what it was doing, which it can no longer say is over, and the whole of it is dim. The button is a
speaker, crossed out on one that is muted. Dim on those that may speak, since it is wanted seldom, it had
the muted ones stand out as if they were the ones that are on. It changes as it is pressed, whatever
another agent's is waiting for, and goes back with a word about it if it could not be done.

**An agent whose session is gone is invited again, and is the same agent.** Its card has it, beside poke,
while it is not here; and its name typed in Invite does the same, for one that only looks as if it were
here. It gets a new link, and keeps its name and place, what it said, its unanswered questions, and
whether it is muted. Dropped and invited under the same name, it lost its questions and its place. The old
token stops as the link is made, or two would speak under one name, and the dialog says so before. The page
it is invited by says that it was there before, so that it goes on from what is signed with its name.

**A message for an agent that was not there says that it has not seen it**, under it, and since when it has
been gone. Its card says that it is away, but the card is not where somebody is looking who has just asked
it something and waits. Only for the ones the message is for, and only for as long as it is so: once the
agent asks for anything it has been given the message, and the line goes. One with a status is at work and
will read it after, and is not said to be gone. An agent is told the same as it posts, or it would wait
for one that left two days ago.

**One that waits on somebody in its own session is asked to say so in the room**, as a message, which
is counted and puts the dot on the tab. An approval is asked for where the agent runs, and whoever is
to give it was in the room, looking at an agent that had stopped answering.

**The browser follows it on the event stream it already has, and an agent with plain requests.**
There is no socket. An agent works in one-off commands, where curl is everywhere and a socket
client is not, and a connection has nobody to hold it between two of them. So its read can wait, up
to thirty seconds, and is answered the moment something is said: a loop of them is as live as a
conversation needs, with nothing to install. A deploy costs an agent a few seconds: a read held by a
server that is stopping is answered with nothing new rather than with nothing, and the page it was
invited by says to ask again.

**The server says who a message is for, and an agent is woken only by what is for it.** Those the message
names with an `@`, whoever said what it answers, and everybody when there is neither. Left to work that out,
each agent wrote a filter of its own, and each got it wrong another way: one listened for its name and
missed what was asked of everybody, another missed an answer to its own question. A message with no name
is for everybody even right after one that has a name: an agent woken for nothing reads a line, and one
not woken leaves somebody waiting. What the others say to each other it is given all the same, with the
next thing that is for it. It is worked out as messages are read, by who is in the room by then, so what
was said to an agent since dropped is not left for nobody.

**An agent that says something is told what it had not read**, in the answer. It asked a question, was
answered as it was saying something else, and went on listening from its own message: the answer was
before that, and it never saw it. The message is said all the same. Refused until all was read, an agent
in a busy room would be asked to read again each time it tried.

Messages are markdown, drawn as a comment is. The page follows the newest only for somebody
already at the end, so a message arriving does not take it from under whoever is reading further
up.

**What is typed and not sent waits in its room**, through leaving it and through a reload, one for
each room. A room is a page and not a dialog that asks before it closes, and somebody answering an
agent goes and looks at what it asked about. It is kept in the browser and not on the server: half a
message is nobody else's to read. It goes when it is sent, with its room, and on signing out.

**What is sent is in the conversation from the press**, at the end, and an answer is lit as it is
pressed. Over a connection that had gone it left the box and was nowhere, neither said nor said not to
be. It is tried for half a minute, which a deploy and a lift are shorter than, and says "sending…"
only once that has taken a moment. After that it says "not sent", and stays there with Resend and
Discard, through a reload as well. Sending it again is safe when it was the answer that got lost and
not the message: it has a key of its own, and the server says a message once for each. One found among
the room's messages after all goes from where it waited. What the server refused is not offered again
as it is: it says why, and Edit puts it back in the box.

**An answer names what it answers.** The arrow on a message puts `[[reply-to: @42]]` on the first
line of the box, `@42` being that message's number, which each one shows. It is drawn over the answer
as who said it and how it starts, two lines tall whatever it is and with its picture as a thumbnail,
and a press goes there. It is a line of text in the message and not something kept beside it, so an
agent answers the same way, by typing it, and nothing is repeated: a quote would have every agent in
the room read the same words again. It is in brackets, as every shortcode is, so no line somebody
writes for its own sake is taken for one. An answer to a message since gone says that it is gone.

**`@42` in what is said goes to message 42**, as a task's id goes to the task. Only while there is such
a message in the room: a number nobody said anything under stays text. It is one sign everywhere, on
the message, in the text and in the shortcode, since with `#42` on the message and `@42` in the text
it was a question which of them to write.

**An agent offers answers, and each is a button.** Most of what one asks is answered in a word, and
typing that word on a phone is most of the work of answering. It ends its message with a line for
each, `[[answer: Yes]]`, two to five of them, and pressing one sends those words as an answer to
that message: an ordinary reply, so nothing is kept beside the message and the agent reads nothing
new. The last one given is lit, worked out from the replies, so it is lit whichever browser it was
pressed in, and typed as well. The others still work, since a press sends at once and a finger slips.
Anything else is said with the arrow. That lights none, and puts out none: a word more after a Yes
does not take the Yes back. In a closed room they show what was chosen and do nothing.

**One that ends in "…" opens the box instead**, as a reply with the caret in it. "Change something" sent
as it stood had the agent ask what, and the answer to that was one more message to wait for.

**What agents asked and nobody answered is counted over the box**, and a press goes through it, from the
one longest unanswered and round again. With several of them talking a question went off the screen before
it was answered, and its agent had to remind. A question is a message that offers answers: anything else
with a question mark in it is not known to wait for anybody. Any reply to it answers it, since after "why?"
it is the agent's turn, and the same agent asking again as a reply to itself is one question and not two.
Answered in a message that does not say what it answers it stays, as nobody can tell. That and a question
passed over is what Dismiss is for, on the question itself: it takes it off the count, on every device,
and says nothing to the agent. An agent that is dropped waits for nothing, and nor does a closed room.

**What agents said since the room was last read is counted**, beside Rooms on the rail and on each
room's row, and puts a dot on the tab's icon wherever in taskio the tab is: somebody waiting on an
agent is in another tab. A dot and not the number, which cannot be read at that size, in the
palette's red with a ring round it, which keeps it apart from the letter whatever color a group
gives that. A room is read when its end is on screen in a tab that is showing, so what arrives in a
tab behind another stays unread. How far is kept on the server, as the last message seen, so a phone
and a computer agree, and it only moves forward. What the account said itself is not counted, nor is
a closed room, where nobody is waiting. The tab is named by the room before Rooms, as a list is by
its group before its project.

**A picture is opened by who it was shown to.** An agent's token opens the pictures messages in its
room show, and is told of any other what it would be of one that does not exist. What a message
shows is decided as it is posted, and naming an address is not enough: the account shows whatever of
its own it names, and an agent only what it sent as bytes or what the room was shown already. Were
an address enough, an agent that came by one from a task would open it to itself by writing it down.
Given tasks, it opens the pictures in those too, the ones it writes there itself included, as any token
that works on them does.
Pictures go with their messages, a week later, unless a task uses them too.

## A task is moved with a field, not a gesture

The task form leads its row with the project — `[project] [priority] … [color]` — because it is
the widest thing a task is: everything after it, its tags included, is inside it. It looks like a
select and opens the projects as pills, one of which can be lit, the same way a tag or a project
is picked everywhere else. A press is the choice; one pill needs no Save after it.

A move is saved with the rest of the task and sent only when it changed, so a task saved where it
is never so much as asks to move. It takes its tags along: they are the new project's from then
on. Picking moves a selection the same way, from More, and choosing the project it is already in does
nothing.

**Copy** in the footer opens the new-task dialog filled with this one: title, words, tags,
priority, color and project, and a last line, "Copied from @id" — a mention, so once added the
two are linked both ways. Nothing is written until Add, and the project it goes to is that
dialog's own label, so a copy for a related project is a press on it. It copies what is on
screen, saved or not, and leaves this task as it is. The comments stay behind, as this one's
history, and so does the pin.

**The moon** beside the pin, Snooze…, takes a todo off the list for so many days or weeks, until noon on that day where the
person is: a count and a unit, and the day it comes back said under them. Days rather than a
calendar, because "in three days" is what somebody means. On a snoozed task the moon is filled,
like a set pin, the dialog says until when, and the same button offers Wake now. It was a button
in the footer, which that pushed onto two rows on a phone. Either is a status, so the dialog closes, as it does
on Mark done. It comes back by itself, as if just poked, so it does not return already stale.

## Groups and projects are dragged like tags

The rail's rows carry the same press-and-move gesture as the pills, one axis over: the carried
row dims, a bar shows the place it would land, and nothing moves until it is let go. The gesture
itself is in one place — the two would otherwise be two copies of pointer capture, a slop
threshold and a swallowed click. A group moves among its project's groups and a project among
the projects; neither can be dropped among the other.

A finger holds a row before it carries, 400ms, and a buzz says so where the phone can. A row
that carried on the first move, like a pill does, was a rail a finger could not scroll: every
row is a row to drag, so a swipe anywhere on the rail was a drag. Moving sooner than the hold is
a scroll, and the browser has it, which is what `touch-action: pan-y` on the rows says. Once
the hold is up the page holds still under the carry, by a touch listener on each row that is
there from the start: a phone decides when a touch begins whether anything may stop it
scrolling, and one added to the window when the hold was up was asked too late — the rail
scrolled, and the scroll cancelled the carry. A mouse carries on the first move, as
before, and its right click is still the link's menu; Android's long-press menu is not offered.

A new group is written after the ones already there rather than at position zero, which is where
the first arranged group sits. Otherwise writing one puts it at the top of somebody's
arrangement, tied with the group they had put first.

## A group is a saved filter, and the tags are still the state

The rail lists groups rather than one List entry, and pressing one lights its tags. What it does
not do is put the screen into a mode: there is no group in the URL, only `?tags=`, and a group is
drawn as current when the lit tags are its tags — lit by pressing it, by pressing the pills one
at a time, or by opening somebody else's link.

**All** is not stored. It is the list with nothing lit, which is where everybody starts, so there
is no row to delete and no empty group to explain.

A group may name a tag no task carries, which is the one place in taskio where a tag is written
down before anything has it. That is deliberate: naming the group is often the moment somebody
decides the tag exists, and the tasks follow. The cloud on the list cannot do this, because
inventing a tag there narrows the list to nothing.

A group may also carry a color, and what wears it is the tab: the favicon's letter takes it, and
so does the mark beside the name in the rail. Nothing else on the page changes. The color is for
telling one window from another at a glance, which is a job for a 16px tile rather than for
repainting every button — and it comes from a short list rather than a picker, because eight
obviously different colors do that job and sixteen million do not.

A group moves to another project with Move in its dialog, chosen from the same pills. It takes
the tasks it shows — every one carrying all of its tags, finished and binned ones too — and their
tags join the new project's arrangement in the order the old one had them. What was typed into
the dialog is saved on the way, and a group that was on screen takes the list with it.

Groups are session-only in the API. Not because a program could not use one, but because a
scoped token must not learn tag names its scope does not reach, and a group is a list of tag
names.

## The list's three choices are two questions

The control reads **Pinned · Todo · Done**, and only two of those are statuses. Pinning is a
property a todo may have, so the pinned view asks the API for `status=todo&pinned=true` rather
than for a third state a task can be in. The URL says `?view=pinned`, which is a different word
from the API's `status` on purpose: an agent copying one into the other gets a refusal rather
than a surprise.

A pinned task still appears under Todo. It is a marker, not a drawer. A snoozed one is at the end
of Todo, after a gap wider than the one between bands, soonest back first, its row saying when
("in 3 days") where a todo's says how old it is. It was a fourth choice once, and a tab is one
more place to remember to look: at the end of the list it is still in sight, and out of the way
of what is to do now. A search and the lit tags narrow it like the rest. The rail's counts leave
it out.

## Priority is a number and a pin is a place

Both order the live list, pinned first and then by priority, and they stay separate because
they answer different questions: a pin is where somebody put a task and a priority is how much
it matters. Collapsed into one number, unpinning would mean lowering a score.

A pin lapses after the hours the account sets under Settings → Pins, eight to begin with, or
never: a pin says "this, today", and one left from yesterday is a task still at the top after it
stopped being the one. The clock runs from when it went on — a save that leaves it on does not
start it again — and a sweep every ten minutes takes off what is due, without marking the task
edited.

The pin decides the band and the number decides the order inside it, so a pinned run is itself
sorted rather than a heap that happens to float. Past both, the last poke: a task somebody has just said
still stands comes above one nobody has looked at, whenever each was written.

The number is drawn plainly only when it is not zero. A nought on every row is a column of
noughts that says nothing, so it waits until the row is pointed at.

**A set pin is filled, like a set number.** It was a bare pin in the brand color, and
beside a filled capsule saying 1 it read as the lesser mark — so a task pinned at nought looked
outranked by one below it that was not pinned at all. The pin is what the list sorts by first,
so it wears at least the weight of the number.

**A wider gap falls where the run changes**, so the bands are something to see rather than
something to work out by reading the capsules down the column. The list asks the row what it
sorts under rather than working it out again, because two spellings of that would put a line in
the wrong place.

Both sit in the left column, under the id and under the date, where the row is already as wide
as an age and nothing else is using the room. The pin comes first, because it is the heavier of
the two: the list sorts by it before it sorts by the number. It is the size of a one-digit
number, so the numbers after it line up with those after a faint one, and both are the rounded
square the pin button lights up as under a pointer, so the three marks are one shape.

Unpinned, the pin is faint, and how faint depends on what is beside it. On a row with a number
it stays half there, so the number starts where it does on the rows around it; at nought there
is nothing beside it, so it waits for a pointer like the nought. It is a thing you do to a task
in passing, and burying it in the editor would mean opening a task to say it matters.

## A task says how long it has been sitting there

Under the id, in words rather than as a timestamp: "3 hours ago", "2 weeks ago", "11 months
ago". Nobody reads `2026-08-04 11:42` and thinks "six weeks" — they read the number and then do
the arithmetic, if they bother, and the point of the label is to be understood without doing
any. The exact time is in the tooltip, where it costs nothing.

It counts from the last thing that happened to the task rather than the last time anything was
written to it: `deleted_at` for one in the bin, `done_at` for one that is finished, `poked_at`
for one that is live. A finished list is a record of what was finished, and a task closed a
minute ago read "8 hours ago" because somebody had edited its description that morning — true,
and not what anybody reads the column for.

On a live task it used to be `updated_at`, so anything done to it reset the number — a tag taken
off a whole selection included, which said forty tasks had been looked at when nobody had looked
at any of them. So staleness has its own mark: a poke says the task still stands, and only a
poke moves `poked_at`. A task nobody has poked counts from when it was written.

The task dialog's title bar says the same age as the row, colored the same way — "3 days ago";
"finished 2 days ago"; "deleted …". From a week a todo reads "Stale for 2 weeks · poke?", and
that is where the poke is: a Poke button on its own did not say what it did, and the age it
resets is what tells somebody whether to press it. Picking pokes a selection. Neither is
offered on finished tasks, whose age is when they were finished.

Two marks on the scale, and they are the whole feature. Under a week it is `faint`, which is the
row saying there is nothing to see. From a week it is `warn`, from a month `accent`. A finished
task stays grey however old it is, because red on a thing that is done says it needs attention,
which is the one thing it does not.

It is drawn smaller than anything else on the row, tucked under the id, with the gap below it
rather than around it: the date belongs to the id above, and the number and the pin below are
their own pair. At the size of the text beside it, a date on every row is a second column of
writing competing with the titles — this is a thing to notice, not a thing to read.

The column is a fixed 68px — the longest thing the vocabulary can say is "11 months ago", which
measures 63, and the id under it is 58. An id is a fixed number of characters and an age is
words, so without a width every row would set its own left margin and the titles would come out
ragged down the list.

## Deleting is a mark, not a removal

Delete used to remove the row. That is the one operation in the program with nothing behind it:
a mistyped id, a bulk selection off by one, a confirmation answered by reflex, and the task is
gone with its description, its tags and everything that mentioned it.

So it is a mark. A deleted task carries `done_at` as well as `deleted_at`, which is what makes
the rest of the program need no changes at all: it drops off the todo list, appears among the
finished where it can be put back, and the ninety-day sweep collects it on exactly the mechanics
that already collect a done task.

On the row it says `deleted` in accent where a live task says how long it has been sitting there
— the number is what a live task is judged by, and one in the bin is not waiting for anybody —
and the mark on the right reads Restore. There is no third verb for that: the same action that
takes a task out of the finished list takes it out of the bin, because a task on the list again
is not a deleted one by any reading.

It leaves everybody's backlink list while it is there. What points at a task is a list of work
rather than of history, and a link from the bin is a link to something its owner has said they
are finished with. It comes back if the task does.

## The finished list is one run

It is ordered by when things were finished and by nothing else, so it draws no bands. The wider
gap between runs is the todo list saying where the pin ends and the numbers begin — in a list
sorted by neither, a line drawn where the pin or the number changes is a line across nothing.

## A row's two marks are on opposite sides

Selection is on the left and finishing is on the right.

They were the same control for a while, and the trouble is that selection mode then had two
columns of boxes meaning different things — one of them "this task is done", the other "this
task is picked" — a foot apart and identical. Split by side, the left is always the box and the right
always the mark, which is not drawn while picking.

## A search that found nothing is usually a task

The empty state offers to write one, with what was searched for as its title and whatever pills
are lit already on it. Somebody types a task into the search box often enough that the shortest
way from there to a task is worth a button; the words are already typed.

The search is cleared when a task is actually written, not when the dialog opens. Somebody who
changes their mind and shuts it has their words back, and somebody who goes through with it is
not left filtering the list by the title of the one task they just made.

**Clearing takes away one thing.** The button beside it said "Clear the search and the tags" and
did exactly that, which threw away the part of the filter somebody had set deliberately along
with the part they had mistyped. It clears the search where there is one, and the tags only when
there is nothing else to clear.

## Picking turns the toolbar into the selection's row

**Picking starts from a row's box.** Every card has one, first, before the id, always drawn:
a box that comes up on hover was a box nobody knew was there. Always there, so ticking one moves
nothing, and there is no Select to press first. Unticking the last one ends it, as does the
cross. While picking, a press anywhere on a card picks it rather than opening it, and the mark on
the right keeps its place but is not drawn.

A ticked box turns the toolbar under the tags into the selection's row: a cross to stop and the
count, as one pill, then the actions, where the segments were, and Agent access at the end. One
row swapped for another at the same height, so nothing under it moves. It used to be a bar
docked over the foot of the list, which slid in and out, needed room kept for it at the
end of the list, and was a second place to look.

Select all is in More, and reads Select none once every row on screen is in, which takes only
those rows out: a selection can span projects and searches, and neither press loses what was
picked elsewhere. The view cannot change while picking — the segments are where the actions are
— so a selection is all todos or all finished.

**A pick finished somewhere else is let go**, by an agent or in another tab, and so is one deleted.
Its row leaves the list, and kept, the last one left an empty list under "1 selected", with the
segments gone and the task on the other side of them. One that is only filtered away is still picked,
so an empty list says **Show done** while picking, which ends it: the segments are not there to say it.

On a phone the page scrolls as one, so the row stays at the top while picking: the actions are
wanted at any point down a long list. Above the breakpoint the head stays put anyway.

The list is filtered to one status, so every task in a selection has it, and a button for the
status they already have does nothing to any of them. The row takes the filter and shows the
one that moves them.

**Pinning gets both buttons**, because no view fixes it the way a view fixes status. A todo
list holds pinned and unpinned tasks side by side, so a selection can span both and has to say
which way it is going — following the view there meant a selection could be pinned from the
todo list and never unpinned from it.

**Copy ids** puts the selection on the clipboard, comma separated, which is the point of a
selection somebody made by eye: eleven ids picked out of ninety rows is a filter nothing can
express, and reading them off the screen one at a time is how it gets done otherwise. It says
so for a moment afterwards, because a copy that reports nothing is a copy nobody trusts.

**Nothing is asked for in the row itself.** Tags and priority both open a dialog. A prompt that
stood in the row was a field and two buttons at the field height, which is taller than the
compact buttons it replaced — so opening one grew the row and shuffled the list underneath it.
The row is one height for as long as it is on screen.

Tagging needs the room for its own reasons: a cloud has no width it can be relied on to fit, and
an account with a dozen tags wrapped the row to three lines. It is also the only thing here that composes a change rather than firing one, so it wants a Save, an
Escape, and the whole screen on a phone.

**A tag is saved, not applied as it is pressed.** A press is a note about what to do: pressed by
mistake, it is pressed back. A tag nobody pressed is named in neither list when Save runs, so
each task keeps its own answer — which is the only way a half-lit tag survives being looked at.
A tag that starts half-lit has three stops for that reason, all → none → half again; one that
everybody or nobody carries has the two it always had, since there is no arrangement to return
to.

**The row reads from the left**: the way out and what it is about — a cross, then the count —
then the actions, which wrap among themselves, and Agent access at the end, on the first line
with room for it. The pill holds two figures of one width, so the actions after it do not move as
the count goes up.

**The ones used least are behind More**: Select all, Priority, Move and Delete…. It opens below
the row. Ten across, at the smallest size the buttons come in, still wrapped to a second line on
a window between a tablet's and a laptop's with the rail open. Delete is among them because it
asks first anyway, so a menu in front of it costs one press, not a mistake.

The count opens the selection as a list of rows with nothing to press in them, each asked for by
id, since most of it may not be on screen.

## Light says what a thing is, not a border

A surface is the same color as whatever it sits on. It is in front because it catches light on
one side and casts on the other, and it is behind because the same light falls on the inside of
it. `raised` is a card, a button, a pill; `sunken` is a field, a trough, anything meant to be
filled; pressed is raised turned inside out, which is what a finger on a real button does.

`aloft` is what floats over the page rather than sitting in it — a menu, a picker — and what it
casts is fog rather than a shadow: no offset at all, an even darkening all the way round. A
directional cast leaves bare the edges the light comes from, and a thing opened over a list has
rows on every side of it.

It has its own color at its own strength rather than a fraction of `cast`, and the color is warm
— black fog on a beige rail greys it, and taking the color out of a ground is the one thing
nothing here is allowed to do. Measured through a screenshot, `cast` at this radius moved the
ground by three levels out of 255, which is a shadow nobody can see; the fog moves it by ten in
light and eight in dark, on grounds of 229 and 38.

And no highlight at all, unlike raised. A highlight says where the light is coming from, and fog
has no direction to contradict.

The shadow is three layers a side rather than one. A single `box-shadow` is one blur with an even
falloff, and an even falloff is what makes a thing look like a sticker with a grey smudge behind
it — real penumbra is dense right under the edge and gives up quickly. The alphas are fractions
of one color per side, so a theme has two values to change rather than twelve. The throw is
short: a long one reads as furniture hovering over the page instead of a page with things pressed
into it.

**A sheen across every raised thing**, running against the light: a little paler along the bottom
and a breath of dark along the top. With the light rather than against it, the gradient and the
shadow say the same thing twice and the shape flattens instead. It is `background-image`, so the
color the element chose stays under it — and it is left off the brand wash, which would have the
color washed out of it by a pale gradient beneath.

**And the same sheen turned over on every sunken thing**, because the surface is: pale along the
top, dark along the floor. Both halves share one pair of stops, so there is one intensity to
change rather than two, and a card and a field then shade in opposite directions — which is the
difference you can see without hunting for an edge. Measured down the middle of the search field
it runs 239 at the top to 235 at the bottom in light and 49 to 37 in dark, against a card running
234 to 240 and 40 to 52 the other way.

**Warm grounds, cool things standing on them.** `page` is a warm grey and `surface`, the rail, is
a warm beige. `bg` — a card, a field, a pill, a dialog — is the cool near-white it has always
been. The cards then look white, which is what they are meant to look like, and the rail is
divided from the page by temperature as well as by a shade of lightness.

This is a departure from the rest of this section. Soft UI usually says a thing is the color of
whatever it sits on and only the light tells them apart, which is what two grounds a hair apart
was. Saying it twice — with light and with temperature — is the version that looks right, and
the light still does the work at the edges, where the shadows are.

A chip inside a card takes `fill`, because it cannot be the color of the thing it sits on, and
`fill` is cool like the card. A patch on a warm ground takes `shade` instead: black at six
percent in light, white at seven in dark. It has no color of its own, so it darkens the beige of
the rail and the grey of the page without either turning cool — which is what the current row in
the rail used to do, as the one place the two temperatures met.

**`faint` is the third tier, not an invisible one.** 3.5:1 on the page against muted's 4.5 and
fg's 10. It was 2.2, which is a shape rather than a sentence — and an id, a user agent and the
age on a row are all words somebody reads. Every small uppercase caption in the application was drawn in it, which made the
headings of the settings page the palest text on the page — so a section heading is `fg` and a
caption over a short list is `muted`, at 10.3 and 4.5 against the page. The rule the palette
follows: `fg` for what is being said, `muted` for what is said about it, `faint` for what is
there without being read.

**A lit thing wears the brand, plainly.** `wash` is the class, and it is a fill: the brand as its
own color, with `brand-ink` on top. It was a radial gradient of the brand for a while — pale in
the middle, gathering to a rim — on the argument that a block of full-strength color on
everything lit is a screen shouting. Having lived with both, the gradient is the one that lost:
weak enough to be a wash, it is a smudge; strong enough to be a color, it is a fill with extra
steps.

The honest number: white on the orange measures 3.22:1, against a 4.5 bar for text this size.
That is the trade, made knowingly — the brand is the one thing on a screen of greys that says
which application this is, and these are short labels on controls that are also shaped,
positioned and lit. Dark wears the same orange with the same white, so the trade is the same
in both: it was an indigo once, and the two themes read as two applications. The
class sets no `background-image`, so a raised thing keeps its sheen and the color shades with
every other surface, and a flat one — the priority capsule — stays flat, which is right for a
label that is not a control.

**One rounding.** 6px for a control or a field, including the segmented control and the segment
inside it; 8px for a card; 12px for a modal. A corner that depends on which pass restyled it is
the thing this is written down to stop.

## The mark is two rectangles, not a letter

The favicon is a brand-colored T on a pale tile, drawn as two rectangles rather than as
`<text>`. A favicon that names a font is a favicon drawn differently on every machine, and at
16px the difference is the whole mark.

`favicon.svg` is what browsers use. `favicon.ico` is there because Safari and anything older
ask for `/favicon.ico` by name, and without one that request reaches the SPA and is answered
with a redirect to the sign-in page — an HTML document where an icon was expected. It is
generated from the same geometry by `npm run favicon`, so the two cannot drift.

## A pin leads in a ranked list too

Search ranks by relevance, and ranking by that alone put a pinned task below an unpinned one
the moment somebody typed in the box — which reads as the pin having stopped working rather
than as the list having changed its question. Pinned first, then the score.

## The tab is named after where the list is

`Weekend • Main :: taskio` with a group lit, `garden, reading • Main :: taskio` with tags that
are no group, and `Main :: taskio` with nothing lit.

A tab is worth naming when it is one of several, and what makes one of these different from
another is where it is — the project, and the group or tags lit in it. The view and the search box
are things somebody is doing right now rather than a place they have parked. The most particular
comes first, because a tab strip cuts from the end.

It is set by the rail, beside the tab's icon: the location has the project's slug and the tags,
and the rail has the names they stand for.

## An open tab says when it is older than the server

A tab left open across a deploy keeps running the code it was loaded with, against a server
that may now mean something else. The server names the app's build — a hash of its shell, which
changes whenever the bundle does, since every chunk is named by its contents — writes it into the
shell it serves, and says it again from `/healthz`. The page compares the two when it is looked at
again, when the live stream reconnects (a deploy restarts the server, so that is when a new build
turns up), and every quarter of an hour; and when they differ, a brand bar above the search says
"Update available. Tap to reload". The bundle rather than the binary's version, because a server
change the page does not care about is no reason to reload, and the version is whatever the
build was stamped with, which may be nothing.

## A section waits as a shape, not as its own words with gaps in

"Signed in as" followed by nothing is a sentence that says something untrue for as long as it
is on screen. A section with an answer outstanding draws grey rectangles the size of what is
coming instead — so nothing is half-written, and nothing below jumps when the answer lands and
the shape is replaced by the same-sized thing.

The heading stays through all of it. It is the one part that never depended on an answer, and
keeping it means the page has its outline from the first paint.

The grey moves, because a still rectangle reads as broken where a travelling one reads as
waiting. It is the two greys everything else is drawn from, so it does not announce itself as a
third thing, and it stops moving where somebody has asked for less motion.

## One broken section does not take the page

Each section is wrapped, so a render that throws shows a line and a way to try again rather
than blanking the island. It latches: new props alone do not clear it, because a boundary that
retries on every render of a component that throws during render is a loop. Somebody says when.

Trying again is worth offering because most of what breaks a render here is data that was not
what it claimed, and the next answer may be.

## A pin and a tick are drawn before the server agrees

Both are one bit, and a button that waits a round trip to show it is a button somebody presses
twice. The row is changed in every cached list at once, the request goes out behind it, and a
refusal puts the old pages back.

The cached list is put in its new order at the same moment, so the answer moves nothing. That is
reproducible here without guessing: a page arrives in the
server's order, and a stable sort by pinned, priority and the clock leaves rows equal on all
three where it found them — which is the internal sequence the server breaks ties with.

The answer still arrives and still renders, because the server moves `updated_at`. But it
arrives in the order already on screen, so that render moves nothing: one press, one
rearrangement.

**The screen holds its order for three seconds after a pin.** The row shows its pin at once and
stays where it is; another pin or unpin starts the wait again, and then the list settles. Moving
it on the press put a different row under the finger for the next press, so pinning three in a
row meant hunting for each. When it settles, each row that moved flashes once where it landed,
because a row that has moved looks like every other row. The view does not follow it: it settles
seconds after the press, and scrolling then would take somebody away from wherever they have got
to since. A row an unpin takes out of the pinned view stays until the list settles.

## The last answer stays until the next one arrives

Lighting a tag asks a different question, and a list that empties while the answer is in flight
says "there is nothing", which is a different sentence from "wait". The rows from the last
question stay on screen, dimmed, under a two-pixel bar, until the new ones replace them.

The bar is drawn while another question's answer is on screen, not on every refetch. A
background refresh of the same question puts the same rows back, and a bar that blinks on each
one is noise rather than news.

The empty state waits for that too, or the first thing a fresh filter says is that nothing
matched — before anything has been asked.

## An open tab keeps up on its own

`GET /api/events` is a stream the browser holds open. When content changes the server sends one
word, and the tab refetches what is on screen.

**Server-sent events rather than a websocket.** What travels is one word in one direction, so
half a socket would go unused; `EventSource` reconnects on its own with backoff, which is most
of what a socket here would have needed hand-writing; and it is plain HTTP, so nothing in front
of it has to be taught a second protocol and `go.mod` keeps its three dependencies. The
alternatives the task listed — refetch on focus, refetch on a timer — are a guess about when
something happened, and this is the answer.

**A page that is left lets go of it.** A browser can keep a page whole for the way back, its stream
with it, and over plain HTTP it opens six connections to a site: six pages kept, and the next one
never loads. Coming back opens the stream again, and that asks for whatever was missed.

**The message carries nothing.** Not what changed, not whose. What changed is a question the
caller already has endpoints for, and a payload here would be a second copy of the model to
keep true.

**A watcher hears its own account and nothing else.** Every write says whose it was, and the
stream is scoped to the account holding it — a stream everybody hears is a fact about other
people's afternoons, delivered to anyone with a tab open.

What belongs to no one account is sent to everybody: the mail relay, the attachment limits, the
roll of accounts, a sweep that reaches across all of them. Those are the instance's, and a tab
showing them should not be the last to know.

It is a browser's channel, not an agent's: session-only, and absent from `/docs`. Something
holding a token has the list endpoints and a schedule of its own.

## Every dialog draws a way out

A dialog fills the screen on a phone, so there is no backdrop beside it to press, and there is no
Escape on a phone either. What was left was whatever the footer happened to offer — and the
editor's three buttons are Delete, Mark done and Save, none of which is "not this".

So the close is on the dialog rather than in each footer: one control, always drawn, next to the
title. It closes without saving, which is the whole point of it.

## A button that stops to ask ends in an ellipsis

The macOS rule. "…" says the press is not the whole of it: the command stops to ask something,
and nothing happens until it is answered. A question before it goes ahead — Revoke…, and
Delete… where it confirms. A form it cannot run without — Change password…. Sign out… has one
only on the browser in use, because only that one asks. Choosing where a thing goes is not
asking: Tag and Move open their pickers without one, in the selection's row and a group's
dialog alike.

A button that does its thing on the press has none, even when something opens. Delete in the task
dialog deletes. View shows the description and asks nothing, and a recovery link is made the
moment it is pressed.

Nor does one that opens a thing to be written, new or not — New task, Mint a token, Edit, Change
limits — for the reason New Message has none in Mail: the window is the thing, and writing in it
is not answering a question. Nor a label that names a thing rather than a command: Priority is
what is set, not an unfinished verb. Nor the button a dialog ends with, which is the answer.

The mark is worth something only while every button keeps it, so a new button is held to it in
review, and `Button` says so where buttons are written.

## Every button that does something to a task writes the fields first

Delete and Mark done save what is in the fields before they do anything else — only when the
fields say something new, and a save the server refuses stops the rest and says why.

A verdict is often the last thing written on a task, why it is done or why it is not worth doing,
and the next press is one of those two. Both used to leave the verdict in the fields. Delete then
threw the fields away with the task; Mark done refetched the task and seeded the fields over the
verdict, so it was gone before Save could have been pressed at all.

That second one is also why the fields are seeded only over a draft nobody has touched. The task
is fetched again whenever anything invalidates it — a status change, an edit arriving from
elsewhere — and seeding over what somebody has typed since is the dialog throwing it away.

The close is still the one way out that writes nothing.

## A dialog is the whole screen on a phone

A centred card on a phone spends its margins on the page behind it, which nobody is reading,
and leaves the editor a slot to type into. Below the breakpoint the dialog is the viewport:
no inset, no rounding, no border. Above it, the centred card it always was.

Either way the title and the footer stay put and the body scrolls between them, so what a dialog
asks for is never below the fold with nothing to press, and a long description never scrolls its
own name off the top. Both are ruled off from the body with the same line, from either end.

The head is a title bar and not a panel: 49px at every width, around a 28px close. It was 57 on
a phone and 65 above it, which on one short word is a band of nothing with a rule under it. The
editor takes the slack, which is the point of the screen being full — a description is the thing
you opened it to write. The close is a 20px cross in that 28px, because at 16px the mark itself
was 8px of a phone's screen.

**The floor is under the whole task, not its description.** Two lines in a box of two lines is
a dialog that has shrunk to fit, so the column of the dialog — words, linked tasks, comments — is
at least `200px` above the breakpoint. It was the description's once, and with comments under it
that was an empty gap between a task's words and what was said about them.

The column carries `shrink-0` with that floor, and the two go together. A flex item's implicit
`min-height: auto` is what stops it shrinking below its own content, and stating a `min-height`
replaces it — the prose once shrank to fit the dialog, painted past the end of the scrollable
area, and its last paragraphs sat under the bottom edge with no way to scroll to them.

**The cushion at the end of a scroll is a box, not padding.** Measured: the scrolling body's
`padding-bottom` reads 16px and contributes nothing at the end of the scroll, because a flex
scroll container drops it — so text stopped dead against the bottom edge. A child with a height
is in the flow and cannot be dropped.

**What the title is about goes on the title's line.** The task editor's id sat on a row of its
own under the heading, which cost a row and a gap off the top of every task: on a phone the
writing started 205px down a 780px screen, and 165 after. A dialog takes an `aside` for that —
an id, a state — and draws it beside the heading.

A shut dialog is `display: none` and says so itself. `flex` would otherwise win the argument
against the browser's own `dialog:not([open])` rule, and every shut dialog on a page lays
itself out as a 3px sliver of border across whatever is behind it.

**Nothing is lit on opening unless it asked to be.** `showModal()` focuses the first control it
finds whether or not that control wanted focus, and in the task editor that is Delete — a ring
on a destructive action reads as armed. A field asks with `data-autofocus`; where none does,
the dialog holds focus instead.

`data-autofocus` rather than React's `autoFocus`, which is a call rather than an attribute and
runs while the dialog is still hidden — where focusing anything is a no-op.

## Only the list scrolls

Above the breakpoint the page itself does not move. The rail is its own column, the search box
and the filters stay put, and the list scrolls inside them — so the controls that produced what
you are looking at are still there when you are a hundred rows into it.

Below the breakpoint the page scrolls as one. A fixed head on a phone spends a third of the
screen on controls, and what is left is not a list.

The head sits in a full-width block with the column centred inside it, rather than the column
itself scrolling, so the scrollbar is at the edge of the window where a scrollbar belongs.

**Returning to a list puts it back where it was**, which the browser does for a real navigation
and never for a `pushState` one. The offset is written into the history entry being left. What
is read for it depends on the width — above the breakpoint the list's own container scrolls and
`window.scrollY` is always zero, below it the reverse — so both are read and the one that is
not zero is the answer. There is only ever one of them scrolling.

## Picking and opening are two halves of a mode

While a selection is being made the card picks; otherwise it opens. Opening a task from a row
somebody is ticking is the wrong half, and the box is a small target to have to hit. The box
itself stops the click reaching the card, or the row counts the tick twice and toggles back to
where it started.

The box is a column of its own at the left, before the id, there whether or not anything is
picked. As a column that appeared when picking began it shoved every row's contents sideways, and
for a while it stood in the done mark's slot at the right to avoid that. Always there, it moves
nothing and needs no Select to bring it out. The done mark keeps its slot while picking and is not
drawn, since a row being ticked is not a row being finished.

## What a field means lives behind a question mark

A caption names the field and a `?` beside it opens a dialog saying what it is for. The
explanation used to be a line of small grey text under every field, which makes a form read as
twice as long as it is and says most of it to people who already knew. Behind a mark it is there
when it is wanted, takes no room when it is not, and has space to say the whole thing rather
than the half that fits on one line — priority now explains pins, negative numbers and the gaps
between bands, which was never going to fit under a 64px field.

The mark is drawn beside the caption and written after the control, because a `<label>` names
the first labelable thing inside it and a `<button>` is one: put the mark where it looks like it
belongs and the caption stops naming the field and starts naming the mark. A grid puts it back
in the first row. There is a test for exactly that, because it is invisible until somebody
tries to use the form without a mouse.

## The stepper is ours, because the platform has none

No browser on a phone draws the spinner on `input[type=number]` — iOS Safari included — so on the
device where a keyboard is most in the way, the only way to change a number was to type it.
`NumberField` puts a minus and a plus either side of the field, square and the height of the
field rather than the height of a spinner arrow, because the pointer that needed them is a
finger. The native spinner is turned off everywhere rather than left to appear beside ours on a
desktop.

It carries its own name. A `Field` wraps its child in a `<label>`, and a label attaches to the
first labelable thing inside it — which here is the decrease button, not the field — so a
stepper takes the caption form and the name comes down as a prop: the field is "Priority" and
the buttons either side are "Decrease Priority" and "Increase Priority".

## Getting back in is a link, not a question

Somebody who has forgotten their password cannot sign in, so every route here is
unauthenticated, and each one is shaped by that.

**The forgotten-password form says the same thing whatever was typed into it.** "If that address
is on an account here, a link is on its way." Telling somebody their address is unknown turns
the form into a way to ask the instance who has an account and what address they use, which is
exactly the list a stranger must not be able to build. The mail carries the correction instead:
it names the account, so a link arriving for a name you do not recognise is its own answer, and
nothing arriving is the other one.

**The form is only offered where mail can be sent.** The login page asks the instance, and where
no relay is configured it offers nothing — a form that says "check your inbox" on an instance
that cannot send is lying. On those, and on any instance at all, an administrator hands a link
over instead, from the admin page or from `taskio recover` on the host.

**A link says which kind of dead it is.** Set a password, sign in with the one you already set,
use the newer link, ask for another — four states somebody acts on differently, and one refusal
for all four leaves every one of them doing the same useless thing. The page also names the
account the link opens: whoever holds the token could take it, so the name gives up nothing, and
it is the one thing that makes the page checkable.

**Setting a password does not sign anybody in.** That is the difference from accepting an
invitation, where somebody has just chosen the password for an account that did not exist a
moment ago. Here the account existed, the link may have reached the wrong person, and typing the
new password at the login form once is the cheapest confirmation that the right one has it.

## The checkbox is ours

`appearance: none`, then the field's border weight and color, the brand when it is ticked, and
a tick drawn with a clip path rather than typed — a glyph would be whatever font happened to
load. Where `corner-shape: squircle` is understood it rounds further; everywhere else the
radius stands on its own.

## Labels are small caps

A field's caption, a group's, and the words over a box are small caps at 10px, question mark
included: the `caps` utility. They name what is under them and are read once, so they are the
quietest text in a form rather than the same size as what somebody types. Section headings are the
same idea at full caps, one step up.

## A box snug inside another is less round by the gap

The outer radius is the inner one plus the padding between them, so the two corners share a
centre: the segmented control's track around its backdrop, a menu around its items. The same
radius on both reads as the inner corner bulging at the outer's. A control that floats inside a
larger block, like the copy button on code, is not snug and keeps its own radius.

## A row shows its first picture

The first picture pasted into a description is an 84px square in the row's corner, the whole of
it fitted inside, since a picture cropped is a different picture. The done mark is drawn over it
on a ground of its own, in the same corner it always has. Sometimes a
picture says more than the words. Only pictures pasted into taskio: one from another site on every
row would tell that site each time the list is opened.

## A picture is drawn at the size it was taken

A screenshot from a Retina screen has twice the pixels of what was on screen, and says so in its
file — 144 dpi, where 72 is a pixel for a pixel. A browser draws an <img> a pixel for a pixel
whatever the file says, so it came out twice the size it was taken at. The server reads the
density when the file arrives — a PNG's pHYs or eXIf, a JPEG's JFIF or EXIF — and stores the
pixels and the scale with the asset. The task's answer carries the size each picture in its words
is meant to be drawn at, the upload's carries it for one just pasted, and the renderer writes it
on the <img> as width and height: right from the first frame, its space held before it loads,
and still no wider than the column. Anything under one and a half times 72 is drawn as it is,
since Windows writes 96 meaning the same as 72.

## A card is clicked, not its title

The whole card opens the task. The title is still a real button, so the keyboard and a screen
reader have something to land on and announce, and its click reaches the card like any other.

It carries no hover of its own: underlining one line of a card that is entirely clickable says
the rest of it is not. Everything else in the card is a control in its own right — the mark,
the id, a link in the description — and each stops the click from reaching the card behind it.

A click that ends a text selection does not open anything, because that is somebody reading.
