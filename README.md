# Plants

A personal database of the plants I own, served on the home network: from my
llm-box since 2026-12-30 ([Running on llm-box](#running-on-llm-box)), from a
Raspberry Pi before that, which is what "the Pi" below refers to. A tab bar moves between **Today** (what needs water), **All plants**,
**Species**, **Seeds**, **Catalogue** and **Settings**. The arrow at the top
left shows up only on the pages that bar cannot reach — a plant, a species, a
sowing, a catalogue entry, and the forms that add or edit them — because
everywhere else is already one tap away, and an arrow that unwinds a trail you
did not know you were leaving only raises the question of where it goes.

A list you can add to opens with the button that adds to it: **Add a plant** at
the top of **All plants**, **Add a species** at the top of **Species**, **Sow
seeds** at the top of **Seeds**. Adding a plant used to be a tab of its own,
which made it the one item in the bar that *did* something rather than going
somewhere — the one you could press by accident and have to back out of. Each
button now sits above the list it changes, and the three pages that own a kind
of record are the three pages that make one.

The bar is for going places, and it got the [catalogue](#catalogue) in exchange.
That was a button at the foot of **Species**, which is a strange place for it:
14,244 entries you can read without owning a plant are not a footnote to the
handful of species you keep, and reaching them meant opening a list first. It
is a tab now, and **Add a species** has the top of that page to itself.

Both moves fell out of the same rule rather than being coded. The arrow shows
on a page the bar cannot reach, so the new-plant form gained one the moment it
stopped being a tab and the catalogue search lost one the moment it became one.
All three *new* forms behave the same way now, where the plant one used to be
the odd one out.

Each plant has a name and a species, notes, a watering schedule, a photo, the
temperatures it likes, and a note of whether it lives inside or outside. Figures that are true of a whole
kind of plant can live on a **species** record instead, and be shared by every
plant of that kind. Seeds are tracked before they are plants at all: a
[sowing](#seeds) records how many went in and how many came up, and keeps the
running score for each species.

No frameworks and no dependencies: a static page plus a ~250-line Python
standard-library server. Nothing to install on the Pi beyond what Raspberry Pi
OS already ships.

```
index.html  styles.css  icon*   the page
core.js  sync.js  wiring.js     state and model, server sync, boot
views.js  species.js  seeds.js  the screens
catalog.js                      the reference catalogue screens
server.py                       static files, /api/plants, photos
plants.service  install.sh      run it under systemd
migrate.py                      bring plants.json up to date (install.sh --migrate)
data/plants.sqlite              the reference catalogue
data/plants.export.sqlite       the same, plus pfaf.org and edibleplantdb.org
data/plants.full.sqlite         the same again, plus both raw crawls
data/plants.thumbs.sqlite       photos for 9,382 of its entries
```

## Long lists

**All plants**, **Species** and the **Catalogue** show twenty rows at a time,
with `‹ Prev · Page 2 of 5 · Next ›` underneath. The pager is absent until
there is a second page, so a list of nine plants looks exactly as it always
did — this is a thing that appears when a list has outgrown one screen, not a
piece of furniture every page carries.

Two of the three are sliced in the browser, because the whole list is already
there: your plants and species live in `localStorage` and the page just shows
a window onto them. The catalogue is sliced by the Pi, one request per page,
because 14,244 rows are not going anywhere near a phone. That is also what
made the whole of a search reachable: it used to answer with the best sixty
matches and stop, and *"7,161 entries · showing the first 60"* was as far as
you could get. The 60 is a 20 now, and the other 7,101 are 358 taps of **Next**
away — which is not how you would find any of them, and not the point. The
point is that a search is no longer quietly truncated.

There are no numbered pages and nothing to jump to the end with. A catalogue
search runs to hundreds of pages, a row of numbers wide enough to be useful is
wider than a phone, and page 200 of anything is not where the plant you want
is: narrowing the search is. Prev and Next are for reading on.

Which page you are on is remembered while the app is open, so opening a plant
from page three and coming back lands on page three — the same reason the
catalogue keeps your search when you come back from an entry. It is not in the
address, so a reload starts at the top, which is the right place to meet a list
you have not looked at since yesterday.

**Today** and **Seeds** are not paged. Today is one day's watering and one
day's germinations, and a day that fills two pages is a day you want to see the
whole of; the sowings list is the sowings you have going, which is a number
that stays small on its own.

## On a wide screen

From 1000 px across, the app stops being a phone in the middle of a monitor.
The tab bar stands up at the left, and a list stays where it is while what was
opened from it is read beside it: **Plants**, **Species**, **Seeds** and the
**Catalogue** all work this way, forms included. The row that is open is marked
in the list. Open a plant from somewhere else, from **Today** or from its
species, and the list turns to the page it is on and opens the group it is in.
There is no back arrow, because the list it would lead back to has not gone
anywhere.

Turning a page of a list, or searching the catalogue again, leaves what is open
alone. From 1280 px the catalogue's filters get a column of their own and stop
folding away, so a search, its results and an entry are all in view at once.

**Today** gets the rest of the week. Beside what needs water now are the next
six days, each with what will want it, and under them every tray of seeds still
going rather than only the ones that are due. The week supposes today's list
gets done and every plant is watered on its day from then on, so a basil on
every other day appears three times; a plant watered late moves everything
after it, and the week is worked out again from there. Plants of one kind due
on the same day share a line, which opens the species.

Below 1000 px nothing changed. The whole of the wide layout is one block at the
foot of `styles.css`, and the part CSS cannot do, having the list drawn at all
while a plant is open, is `show` and `layOut` in `views.js`. The width is
written in both places and has to agree.

## Name and species

The **name** is whatever you actually call the plant — *Basil*, *the big one in
the kitchen*. It is the only required field, and it is what the lists show and
sort by. The **species** is the botanical name: optional, free text, and shown
on the plant's own page rather than in the lists, which are already carrying
the place and the watering status.

Keeping the two apart means a nickname never has to pretend to be a binomial,
and two plants of the same species can still be told apart at a glance. On the
species box autocorrect and word-capitalisation are turned off, because a
binomial capitalises only its genus and iOS is otherwise keen to turn
*deliciosa* into *delicious*.

Nothing validates the species against a list of real plants. An earlier attempt
at that — the World Flora Online backbone baked in as a lookup — was dropped:
90-odd thousand names is a lot of file to carry for autocomplete alone, when
the taxonomy carries no care information to go with it.

Typing a name that matches a **species record** links the plant to it, which is
what the next section is about.

## Species

A species record holds what is true of every plant of that kind — the
temperatures, the humidity, the soil pH, the light it wants, how big it gets,
how often it wants water, and notes on the kind — and nothing that belongs to
an individual. No watering notes, no photo, and no record of when anything was
last watered.

Notes sit on both, because they are two different notes: the species holds what
is true of the kind, a plant what is true of yours.

A plant follows one by having exactly that name in its own species box; the
match ignores case and surrounding spaces. There is no picker to keep in sync
and no migration: a plant whose species is just typed text stays exactly as it
was until a record by that name exists.

### Known as

One box on a species is not a fact about the plant at all. **Known as** is what
*you* call the kind — *Swiss cheese plant*, *basilico* — and it starts empty
and stays empty until you type in it. Nothing fills it in, not even the
catalogue, which has a common name for most entries and would have been an
obvious thing to copy across. It is left alone because a name you did not
choose is not the name you would have recognised, and the field's whole job is
recognition.

Nothing matches on it either. A plant still joins a species by the botanical
name and nothing else, so filling this in, changing it or clearing it can never
move a plant from one species to another. That is what keeps it safe to treat
as a scribble.

It shows in three places: under the binomial on the species' own page, at the
front of its row in the species list, which is the list it is there to make
readable, and as the title of the species' group on **All plants** (below). A
species you have not filled it in for goes by its binomial.

### Grouped on All plants

Two or more plants following the same species fold into one row on **All
plants**: the species' name, how many plants, the place and schedule where they
all agree, and the watering status of whichever plant most wants water, so a
group with one plant late reads as late. Tap it to open the plants inside;
it stays open while the app is running. A species with a single plant, and a
plant with no species, stay ordinary rows. Nothing is stored for this; the
pager counts a group as one row.

**Today** is not grouped. Its ✓ waters one plant, and a ✓ on a group would
water plants that are not due.

### The species page

A row in the species list, and the **open** link beside a plant's species,
land on the species itself rather than on the form for it: the same facts a
catalogue entry shows, laid out the same way, then whatever the catalogue had
to say about the kind, the notes, and the plants of your own that follow it.
**Edit species** is the way into the form, and on a species that came from the
catalogue **Open the catalogue entry** goes back to the article's prose.
**Pot up** opens the new-plant form with this species already in its box, so
the plant follows it from the start and only its name and place are left to
type; saving lands on the new plant, and Back from there on the species.

A species is read far more often than it is changed — every time you wonder
what a plant of yours is supposed to want — and opening straight into a form
made every one of those a chance to change something by accident.

A species filled in from the catalogue shows that entry's
[photo](#photos-in-the-catalogue), credited as it is there, at the top of its
page and at the right end of its row in the list. It is fetched from the Pi
each time rather than copied onto the record: the photo and its credit are
the source's, and a species is yours. The list knows only which entry a
species came from, not whether that entry has a photo, so each row asks
`/api/catalog/<id>/thumb` and is sent on to the cached one, and a row whose
entry has none — or that cannot reach the Pi — shows nothing rather than a
broken image.

### Filling one in from the catalogue

Nine species in ten are already in the [catalogue](#catalogue), so you should
not have to type one out. Open the entry and press **Add as a species**: the
form opens with every figure the entry records already in its boxes, and you
press Save.

If you already keep a species that entry would describe — one linked to it
before, or simply one going by the same name — the button says **Fill in
*that*** instead, and it is that record the form opens on. Typing a species by
hand and finding it in the catalogue afterwards is the case this is really for.

What comes across: the four condition groups, the height, the leaf size, the
soil moisture, the notes, and the three marks with the *Uses* paragraph behind
them. What does not: the watering
schedule, because how often you water something is not a fact an encyclopedia
has an opinion on. The name and the notes are filled only where you left them
empty; the figures are written over. Nothing is saved until you press Save, so
a fill you did not want is one Cancel away.

The figures are **copied, not linked**. A phone holds your plants offline and
would otherwise have nothing to show for a species the moment it is away from
the Pi — and re-mining a newer dump must never silently change the care figures
of a plant you own. What the record keeps of the entry is its `catalogId`, so
the form can offer **Open the entry** to read the article's prose again, and
**Fill in again** to take a newer dump's figures deliberately.

The catalogue gives light as a range over four kinds where a species knows two,
so importing one has to choose, and it goes by the sunny end: a range that
reaches partial or direct sun comes across as **direct**, and one that tops out
at indirect light or shade as **indirect**. Partial sun is still sun, and shade
is the absence of it, which is what indirect light amounts to indoors. A range
of one kind comes across exactly as a single kind always did.

### What is inherited, and what wins

Anywhere a plant leaves a group **empty**, its species' figure applies. Anything
the plant fills in wins, field group by field group — so a species can set the
temperature while one particular plant on a cold windowsill sets its own. On the
plant's page, a value that came from the species is labelled *inherited*, so a
number you did not type is never mistaken for one you did.

Height is the one that only ever goes one way. How big a kind gets is a fact
about the kind, so a plant has no height boxes of its own; its page shows the
species' figure or *Not set*. Leaf size and soil moisture are species-only too,
and are shown on the species' page rather than the plant's.

On the forms a box is in one of three states, styled apart because two of them
are grey and would otherwise read as figures somebody had entered:

| | |
|---|---|
| **filled in** | upright, a little heavier, firmer border |
| **empty** | a dim italic example of the sort of figure that belongs there |
| **inheriting** | the figure the linked species actually supplies — accent-coloured, dashed border: grey enough to read as untyped, coloured enough to read as real |

The third appears only on a plant that follows a species, and only for figures
that species genuinely gives; being linked is not enough. Typing turns the box
into an ordinary filled one, and emptying it brings the inherited figure
straight back.

This works because *unset* was already how those fields read. Every plant that
existed before species did inherits nothing and behaves exactly as it always
has, and there is nothing to migrate.

### Schedules are the exception worth reading

A species supplies the **shape** of a watering schedule — every 7 days, or
Mondays and Fridays — but never the anchor. When the clock started is a fact
about your plant, not about the kind of plant it is, so an inherited interval
counts from that plant's last watering, falling back to the day it was added.

The practical consequence: linking a plant you added months ago to an
*every 7 days* species puts it on today's list immediately, rather than
pretending it was watered just now. One tap of ✓ settles it for good.

### Renaming and deleting

Plants link by id but remember the name they were typed with, so **renaming** a
species rewrites that text on every plant following it — otherwise the next edit
of one of those plants would find no species by that name and quietly unlink it.
Two species cannot share a name, for the same reason.

**Deleting** a species asks first, and says how many plants follow it. Those
plants keep every figure they had set themselves and lose only the ones they
were borrowing. Nothing happens to the catalogue entry it was filled from —
the app never writes to that file. The species itself becomes a tombstone, exactly like a deleted
plant.

### Why this is not a database

The obvious question is whether two related entities should mean SQLite —
which is in the Python standard library, so it would cost no new dependency.
It was left alone deliberately. The browser has to hold the whole dataset
anyway to keep working while the Pi reboots, so the wire format stays JSON
regardless and SQLite would only change what sits behind the API. At this size
there is no query to speed up, and the sync would get harder rather than
easier: two tables to merge instead of one list, and foreign keys that would
actively fight the design. A phone can quite legitimately create a plant
referencing a species another phone has not seen yet. That dangling reference
is a normal intermediate state, and the app treats it as one — the plant simply
falls back to its own figures until the species arrives.

There *is* a SQLite file on the Pi, and it is the exception that shows the
rule: the [catalogue](#catalogue) below is 14,244 rows nobody edits, rebuilt
from scratch whenever the sources behind it are re-mined, and never syncs
anywhere.
Every argument above turns on your plants being small, precious and offline.
None of the three is true of an encyclopedia.

## Catalogue

14,244 species built by [../plants_db](../plants_db) — the four condition
groups this app uses, plus a height, a leaf size, a growth form, a soil moisture, three
yes-or-nothing marks and two three-state flags that only make sense on a
catalogue. The **Catalogue** tab searches it.

Three sources are behind those rows, in the seven combinations that an entry
names at the foot of its page. **5,065** have an English Wikipedia article.
**7,161** have a page on [pfaf.org](https://pfaf.org), a plant-uses database
that states soil, shade and hardiness outright where an encyclopedia had to be
mined for them. **3,666** have one on
[edibleplantdb.org](https://edibleplantdb.org), an aggregate that re-renders
pfaf's own vocabulary as prose and pads it with Food Plants International's
wild-forage records. 1,599 plants are described by two of the three or by all
three; the rest are somebody's alone.

The third source is the thin one on purpose. Two thirds of it was already here,
so what it was read for is the tail: **3,150** plants neither of the others
lists, **499** existing rows filled in, and **28,374** synonyms — which are the
best thing in it per byte, because its taxonomy is a generation behind ours and
its accepted names are therefore our old ones: *Vigna sinensis* now finds the
cowpea, *Zea mays var. saccharata* the maize. The same lag made 105 of its
pages a second entry for a plant already here, PFAF's page under an old name
beside one under the accepted name; `plants_db` has merged each copy into the
entry it duplicated, so *Tara spinosa* is now an alias that finds *Caesalpinia
spinosa* rather than an entry of its own.

It shows in the coverage — the kind of light went from 1,224 rows to **10,979**,
a minimum temperature from 789 to **6,931**, soil pH from 235 to **7,895** —
and it is why the section below has two labels to distrust rather than one.

**9,179** rows carry a **negative** page id. The column is Wikipedia's page id
and they have none, so `plants_db` hands them a key that obviously is not one
rather than inventing a number a future dump could collide with. Nothing in the
app minds.

A negative id does not mean Wikipedia has no article, only that none was mined:
the first pass over the dump skipped them, mostly stubs with no section on
growing the plant. So `plants_db` read the dump a second time and matched
**6,616** of the 9,179 to an article by name — *Viburnum furcatum*, *Choisya
ternata* — taking the article's first paragraph as the entry's **Lead**. The
link is read from its own `wiki_url` column rather than built from the id, and
the other **2,563** have none, so their entry offers no link rather than a
wrong one. **271** of the matches land on the article about the plant's species
or genus — a variety whose species alone has a page — and the button on those
says *Open the species on Wikipedia* or *Open the genus on Wikipedia*.

It is the one part of the app that needs the Pi. Your plants are held in the
browser and work offline; an encyclopedia has no business in `localStorage`, so
the catalogue is queried on the server and the view says so plainly when it
cannot be reached.

### Three catalogues

The file comes in three builds. Which of the two full ones you have is a
storage question; whether you have one at all is a licensing question:

| | | |
|---|---|---|
| `data/plants.sqlite` | 4.9 MB | Wikipedia only, 5,065 rows. **In the repo.** |
| `data/plants.export.sqlite` | 15.9 MB | All three sources, 14,244 rows. The one that gets deployed. **Not in the repo**, and in `.gitignore`. |
| `data/plants.full.sqlite` | 76.5 MB | The same 14,244 rows with both raw crawls still attached. Lives only on the machine that built it. **Not in the repo**, and in `.gitignore`. |

The last two hold the identical catalogue. Most of the 61 MB between them is
the `pfaf` and `epdb` tables — the two crawls in full, one row per page read,
kept so a later mining of those pages needs no second pass over them — and the
rest is `plants_db`'s working papers: `wiki` (each article's own figures),
`wiki_llm` (the model's replies) and `conflict` (its audit list). The app has
never queried any of them and `server.py` does not know they exist, so the
copy that travels to the Pi is the one without them.

pfaf.org's pages carry `© Plants For A Future` and no reuse grant anyone can
find — the footer's link to a terms page is commented out in the HTML, so there
is not even a page to read. PFAF is a registered UK charity partly funded by
selling this same data as books and PDFs. Seeding a personal `plants.local`
from it is one thing; pushing a dump of it to GitHub is another, and not one
to do on a guess. So the full build stays off the public repo until somebody
has asked them. edibleplantdb.org is the same question a second time, and this
repo does not answer it either: the ZIM carries no licence file, and much of
what it aggregates is PFAF's to begin with.

Keeping the Wikipedia-only build in git rather than deleting it is what makes
that cheap: everything in it came from Wikipedia, which is CC BY-SA and says
so, and a clone with no catalogue copied to it still installs a working one.
`git checkout data/plants.sqlite` is the way back to it if the full build ever
has to go away in a hurry.

**All three carry every column the app reads.** The Wikipedia-only one leaves
the nine pfaf.org added — `source`, the three 0–5 ratings, `ph_from_bands`, and
the `growth_form` / `moisture` / `drought_tolerant` / `weed_potential` four —
empty rather than omitting them, so there is one shape for `server.py` to read
and no build to special-case. It also carries the three indexes those columns
brought with them, over nothing, for the same reason.

The two naming an article, `wiki_url` and `wiki_match`, are filled in on every
build. On the Wikipedia-only one they were added in this repo rather than by
`plants_db`, whose own copy of that build predates the pass that made them.
Every row there is an article, so every link is the `?curid=` form, and a fresh
copy of that build needs the same three statements before `server.py` can open
an entry from it:

```sql
ALTER TABLE species ADD COLUMN wiki_url TEXT;
ALTER TABLE species ADD COLUMN wiki_match TEXT;
UPDATE species SET wiki_url = 'https://en.wikipedia.org/?curid=' || page_id,
                   wiki_match = 'article';
```

The same goes for the two giving light as a range, `light_min` and
`light_max`, which arrived after that build was made. On it every range is one
kind wide, read off the `light_kind` it already had, so four more statements
bring a fresh copy level:

```sql
ALTER TABLE species ADD COLUMN light_min INTEGER;
ALTER TABLE species ADD COLUMN light_max INTEGER;
UPDATE species SET light_min = CASE light_kind WHEN 'shade' THEN 1
    WHEN 'indirect' THEN 2 WHEN 'partial' THEN 3 WHEN 'direct' THEN 4 END;
UPDATE species SET light_max = light_min;
```

And for the four leaf sizes, which came with the model's reading of the
articles, after that build too. That build has no such reading, so they stay
empty there:

```sql
ALTER TABLE species ADD COLUMN leaf_length_min_cm REAL;
ALTER TABLE species ADD COLUMN leaf_length_max_cm REAL;
ALTER TABLE species ADD COLUMN leaf_width_min_cm REAL;
ALTER TABLE species ADD COLUMN leaf_width_max_cm REAL;
```

The full builds carry columns the small one does not. `epdb_filled` records
what the edibleplantdb.org pass wrote into a row so that a later run of it can
take those values back; `llm_filled`, `llm_replaced` and `llm_was` say which
figures a language model read out of the Wikipedia article and what they held
before; and `soil_moisture` is `moisture` as a number from 1 (dry) to 5 (wet),
which the app has no use for while it shows the phrase and does not filter
on it. None of it is read here — every query in `server.py` picks
its columns out of a `SELECT *` by name, so a column present in one build and
absent from another costs nothing as long as it is not one of the names the
code asks for.

Empty is the honest state there rather than a placeholder. Every one of those
nine is pfaf.org's, and a build that exists so it can be redistributed is a
build with no pfaf.org in it. What follows from that is that **Only pfaf**,
every rating filter and the growth-form filter all match nothing on the
Wikipedia-only build — and the page says so in words rather than looking
broken.

`server.py` and `install.sh` both walk the three in the order above — export,
full, Wikipedia-only — and take the first that is there, so nothing has to be
configured either way. The startup line says which one you got:

```
plants: catalogue /home/…/data/plants.export.sqlite (ready)
```

### Copying the full build across

Neither full build travels in the repo, so they are made by hand — once per
rebuild, which is a few times a year. Into the Pi's clone, not into `/var/lib`,
so that `install.sh` still stages and restarts it properly:

```sh
# on the machine that built it: the full build, crawls and all, for provenance
cp ../plants_db/plants.sqlite data/plants.full.sqlite

# and the deployable one, which is that minus the tables nothing reads
cp data/plants.full.sqlite data/plants.export.sqlite
python3 -c "import sqlite3
sqlite3.connect('data/plants.export.sqlite').executescript(
    'DROP TABLE pfaf; DROP TABLE epdb; DROP TABLE wiki; DROP TABLE wiki_llm; '
    'DROP TABLE conflict; VACUUM;')"

# the photos, which plants_db cuts into a file of their own
cp ../plants_db/plants.thumbs.sqlite data/plants.thumbs.sqlite

# then to the Pi, into its clone
scp data/plants.export.sqlite plants.local:PlantHelper/data/plants.export.sqlite
scp data/plants.thumbs.sqlite plants.local:PlantHelper/data/plants.thumbs.sqlite

# and on the Pi, as usual
cd PlantHelper && sudo ./install.sh
```

The `scp` on its own is the whole update where you do not run the app locally,
which is what [step 2](#2-install) shows — and it is 15.9 MB over the Pi's
Wi-Fi rather than 76.5, which is the whole reason the export build exists as a
step rather than as a footnote suggesting you could drop the tables if you felt
like it.

Both are ignored by git at both ends, so a `git pull` on the Pi leaves them
alone and `git status` stays clean. A pull cannot undo the copy either: what it
updates is the tracked `data/plants.sqlite`, which is a different file, and the
installer takes whichever of the other two it finds regardless.

### Photos in the catalogue

9,382 of the 14,244 entries have photos, cut by `plants_db`'s `thumbs.py` out
of edibleplantdb.org's galleries — mostly from iNaturalist, then GBIF and
Wikimedia Commons. Most have three, a few up to nine: 25,959 in all, at 320 px
on the long edge, and the best of each again at 160 px for the lists. They
live in `data/plants.thumbs.sqlite`, a file of their own, because the
catalogue is rebuilt whenever a rule in `plants_db` moves and the photos only
when the ZIM does: at 480 MB they would dwarf the `scp` for every one of
those rebuilds. The gap is the houseplants. edibleplantdb.org is about eating
plants and has never heard of most of them, so of the 3,581 entries that only
Wikipedia describes, 397 have a photo.

A row in the list carries its photo at the **right** end, not in front of the
name as a plant of your own does. A third of the catalogue has none, and a
photo in front would push every name that has one further in than the names
either side of it; at the far end, the names all start at the same place.

The entry page — and a species filled in from it — opens with its photos
across the page at 320 px, cropped to 4:3 and swiped sideways one at a time,
best first, with a `1 / 3` in the corner where there is more than one. The
name sits on a half-dark band over their foot, and each photo is **always
shown with its credit underneath**, which changes as you swipe —
*"(c) Tim Messick, some rights reserved (CC BY) · via iNaturalist"*. That line
is not decoration. Every licence here but CC0 and public domain is granted on
condition the credit is shown beside the picture, and 5,723 of the photos are
CC BY-NC, which is also why the file is in `.gitignore` and travels by hand
like the full builds. GBIF's photos are mostly herbarium sheets — a pressed
specimen on card — and are shown anyway: an honest picture of the plant beats
none. 119 of them credit only "GBIF", which is all the source said.

The server looks for the file beside whichever catalogue it picked, holds the
list of which entries have one in memory, and sends each row's photo address
in the search reply, so a page of twenty asks for the photos that exist rather
than twenty to find out. The address carries the date and size the file was
cut, so the phone caches photos for good and still fetches a new cut the
moment one is installed. Without the file every row simply has no photo, and
the startup line says so:

```
plants: photos /home/…/data/plants.thumbs.sqlite (not installed)
```

### What you can search by

The name box is always out; everything else folds away behind a **Filters**
button and starts shut. A dozen controls in front of a list you came here to read
is a page of form on a phone, and the name answers most searches on its own.
The button carries a count of what is set — `Filters · 3` — and wears the
accent while the panel is shut, because a filter you cannot see narrowing a
list you can is the one way an arrangement like this lies.

| | |
|---|---|
| **name** | any title or binomial containing what you type; an exact name sorts first |
| **survives to** | entries whose recorded minimum is at or below that temperature |
| **height** | entries whose tallest recorded figure falls between the two, either end on its own |
| **growth form** | one of pfaf's eleven words for what kind of plant it is |
| **light** | entries whose range takes in shade, indirect light, partial sun or direct sun |
| **soil pH** | entries whose recorded range covers that figure |
| **edible · medicinal · other uses** | mentioned by a source, or rated *n*/5 or better by pfaf |
| **aquatic** | entries the article marks as such |
| **little water** | the 1,066 entries pfaf.org calls drought tolerant |
| **only pfaf** | the 7,161 entries with a pfaf.org page behind them |

Or describe it in your own words: see [asking in plain words](#asking-in-plain-words).

The figures deliberately mean different things, because the data does.

**Temperature** is asked as a floor: 6,931 entries record how cold a plant
takes and **96** record how hot, so asking it as a range makes "survives 45 °C"
match 6,844 of them — every plant whose ceiling nobody happened to write down.
That is a count of what the sources are missing, dressed up as an answer. Each
new source widens that gap rather than closing it: hardiness is exactly the end
a plant database states, and the other end still nobody does. Of the 5,068
plants here not mined from a Wikipedia article that record a temperature at
all, 5,050 record only a floor.

**Height** is asked from both ends, and both ends bound the same figure: the
tallest recorded, which is the top of the range where the source gave one and
the single figure otherwise. Bounding one figure twice rather than comparing
the two recorded ends is what keeps it explicable in a line, and it is also the
right reading — a plant recorded at 1–3 m does reach 2 m, so it answers "at
least 2 m". A single figure is written three ways, and all three read the same:
pfaf.org gives one height and it is stored as both ends (5,784 entries), an
article's "growing to 2 m tall" as a minimum alone (1,178), and now and then
the model's reading of an article gives a maximum alone (436). Only 1,688
entries give a true range. Either way an entry with one figure reads *To 3 m*,
never *3–3 m*. At 9,086 entries it is among the best-covered figures in the
catalogue, and the most evenly spread, from under 15 cm to over 30 m. That
spread is why it gained a floor: a windowsill asks **what stays under 60 cm**,
but 2,371 entries are over 5 m and a ceiling alone could never ask for those.

**Leaves** are a length and a width, each read like a height — a range, or one
figure as a ceiling — in centimetres to a decimal place. All of them are the
model's reading of an article: 2,520 entries, of which 2,382 give a length,
1,547 a width and 1,409 both. They are shown on an entry and copied onto a
species, and not searchable.

**Light** is asked as a point inside a range. An entry records the light it is
comfortable in, from the shadiest kind to the sunniest — pfaf's "full sun to
part shade" reads *Partial sun – Direct sun* — and a source naming one kind
gives a range of one. 11,494 entries record light and 4,791 of them span more
than one kind. Asking for partial sun finds every entry whose range takes it
in: 5,500, where matching the one word an entry used to carry found 4,316,
because the 4,128 plants happy anywhere from part shade to full sun could only
ever answer one of the two questions they fit. An entry read only off pfaf.org
or edibleplantdb.org records what the page says the plant *can grow in*, which
is wider than where it does best, so those turn up under more kinds than an
article's would.

**Growth form** is the odd one out: every other control narrows a list, and
this one is the only thing here you can *browse* by. It is pfaf's own
vocabulary — annual, bamboo, biennial, bulb, climber, corm, fern, lichen,
perennial, shrub, tree — lowercased upstream, because the case on a pfaf page
is a template artifact rather than a distinction, and it covers 7,117 entries.
Eleven words is few enough for a select and specific enough to be worth one:
*shrub* is 1,547 entries and *tree* 1,424, which is a shortlist rather than a
filter. The list is spelled out in `server.py` as well as in the page, so a
value outside it is a 400 naming the eleven rather than a search that silently
finds nothing.

**Soil moisture**, **drought** and **weed potential** come from the same
pfaf.org paragraph. Only drought can be searched, as *Little water*, and only
for its yes; the other two are just shown on an entry. The model's reading has
since given 1,469 more entries a moisture from their article, in the same
words, for 8,578 in all. Moisture is pfaf's phrase kept whole — `dry`, `moist`,
`wet` and the three ways of having more than one — because "dry, moist or wet"
is a plant that does not mind, and a point on a scale would put it in the
middle with *moist*. `plants_db` writes that scale too, as `soil_moisture`; the
app reads the phrase. Drought and weed potential are recorded three ways rather
than two, which is why they are facts on the page and not marks beside
*Edible*: a mark is only ever "somebody said so", but here **"Not recorded"
means pfaf.org has no page for this plant, while "Not tolerant" and "No" mean
it has one and it says otherwise.** 7,161 entries answer at all; 1,066 tolerate
drought and 679 are flagged weedy.

**pH** is asked as a range, because 7,854 of the 7,895 entries that record one
record both ends — a share that went up with pfaf, whose soil bands always give
two ends because that is what a band is, and stayed up with edibleplantdb.org,
which prints the same bands as a sentence. It is the weakest filter here, and
the page says so in its own hint: **6,352** of those 7,895 ranges are the
single band 6.0–8.5, pfaf's "mildly acid to mildly alkaline" read off words
rather
than measured, so asking for pH 6.5 keeps 7,782 of them — 99%. Only the
extremes bite: pH 5.0 leaves 142.

The promotions are what made it weak. They took the column from 1,278 rows to
**7,895** — better covered now than anything but height and light — and all but
415 of those rows carry a band rather than a number. Coverage and usefulness
moved in opposite directions, which is the whole reason the hint exists:
before, pH was a control that quietly threw away seven entries in eight; now it
is one that quietly keeps them. Same failure, other face.

**The three uses** are each asked one of two ways, because a flag and a rating
are different populations making different claims.

*Mentioned* is yes-or-nothing rather than yes-or-no: set from what a source
commits to — an article that brings the use up, or a pfaf.org page that rates
it above 0 — so a 0 means nobody wrote it down, which is why leaving the
control at Any asks nothing at all rather than asking for the plants that are
*not* edible. 9,467 entries are marked edible and 5,060 for some other use
(medicine, oil, dye, fibre — not timber or "ornamental", which are true of most
of the table and so separate none of it). At 66% of the catalogue, though, it
barely narrows anything, and each promotion made that worse rather than better:
pfaf.org lists plants *because* somebody found a use for them, and
edibleplantdb.org lists them because somebody eats them.

*Rated n/5 or better* is pfaf's, on the 7,161 entries it covers, and it is the
sharp instrument: **1,937** entries rate 3/5 or better for food, **879** for
medicine, **1,981** for some other use. A rating also has a real zero — somebody
looked and found no use of that kind — which is why an entry prints its 0 where
it drops an unset mark. A floor of 0 is not offered as a filter: every rated
entry clears it, so it would be the same question as "rated at all" wearing a
number, and Any already asks that.

**Medicinal** exists only as a rating. Wikipedia was never mined for a
medicinal flag, so the field arrived whole with the pfaf merge — and until the
merge caught up with the filters, it was the one thing the catalogue knew and
could not be asked about.

Asking for a rating restricts you to those 7,161 rows, which is the trap the
temperature range would have been if the page said nothing. It does say
something: a search that finds nothing prints why in the catalogue's own terms
— *"Of the 14,244 entries, only 7,161 carry a pfaf.org rating"* — and on the
Wikipedia-only build, where the answer is none, it says none. **Only pfaf** is
the same restriction asked for on purpose: those are the entries that state
soil, shade and hardiness outright instead of having had them read out of
prose, and it is the difference between a catalogue of 14,244 names and a
shortlist somebody actually wrote the growing conditions down for.

It used to be written as *not* `enwiki` rather than as a list of the other
combinations, on the argument that a source added later would land inside it by
default rather than being dropped without anybody noticing. edibleplantdb.org
is that later source, and the argument was simply wrong: the filter quietly
started answering "has a pfaf.org page" with 3,150 rows that have an
edibleplantdb.org page instead, none of which carries a rating. It now matches
on the name — `source LIKE '%pfaf%'` — which is what the question asks, and a
fourth source will need a decision here rather than inheriting one.

The marks still combine as they always did: edible **and** aquatic is 30 rows,
and one of them is a water chestnut.

There is no humidity or hours-of-light filter: 22 and 36 entries record them.
Neither moved with pfaf, which does not carry either. Both are implemented on
the server, so adding one is a line of HTML if that ever changes.

Nor is there one for moisture or weed potential, which an entry shows and a
search could ask about the way it asks about drought, or for evergreen against
deciduous and growth rate. Those two never reached `species`: they are in the
`pfaf` table only, so they are a `plants_db` job rather than an app one.
Joining `pfaf` live is not the way: the only key is a lowercased binomial with
no index, the join takes minutes, and the table is absent from the small build
entirely.

An entry that records nothing matches nothing — a search cannot honestly return
"we don't know" as a yes. Most entries record nothing, so when a filter finds
little the view says how much of the catalogue could have answered at all.

### Asking in plain words

*Or describe it* takes a request in Italian or English — "qualcosa per un
balcone all'ombra, sotto i 50 cm" — and **Ask** turns it into the filters above:
shade, up to 50 cm. They are set in the form and searched like any others, so
they can be checked and changed. The line under the box says what was
understood, and what the catalogue can't filter by ("safe for cats", "blue
flowers"): nothing in the results takes those into account.

- **A language model reads the sentence**, one short call per tap, never while
  typing. It doesn't see the catalogue and doesn't suggest plants. About 2.5 s
  with Qwen4 on the llm-box; longer if a chat is ahead of it, and after 50 s it
  gives up.
- **A name wins over a growth form**: pfaf.org files the lemon under shrubs, so
  "tree" would lose it. A species the catalogue doesn't list is searched by its
  genus, and the line says so.
- **A new question replaces the filters**, it doesn't add to them. One that sets
  none leaves the form and the list as they were.
- **It can misread**, and rewording `Asker.PROMPT` for one question can upset
  another ("almeno 15 metri" once became 2 m). After changing it, try a few
  dozen questions again.

The box is there only where a model is set up, in `/etc/plants.env` (root, mode
600; `install.sh` never touches it), followed by `sudo systemctl restart
plants`:

```sh
# any OpenAI-style API; comments only on lines of their own
PLANTS_LLM_URL=http://127.0.0.1:8080/v1
PLANTS_LLM_KEY=...
# PLANTS_LLM_MODEL=qwen4-35b-a3b is the default
```

At my parents' it's the same file, with the llm-box's Tailscale address. With the
model off or unreachable only Ask stops working, and it says so.

### Reading the results with the right suspicion

This is a **seed**, not a care sheet. Of the 14,244 entries, 13,318 carry a
figure of some kind, 10,783 carry at least one mark, 8,102 carry prose worth
keeping — and 664 carry none of the three and are names only.

That last number had not moved for a promotion before this one: it was 1,010
both before and after pfaf.org, because all 6,029 plants that came across from
pfaf alone arrived with at least a height, a light or a growth form, so not one
of them landed as a bare name. edibleplantdb.org is the first source to move it,
and it moved it the right way — 38 of those Wikipedia articles the extractor
found nothing quotable in now have a figure or a sentence from somewhere else.
Its own 3,150 new plants landed the same way pfaf's did: a plant that stated no
figure at all was not taken, which is why the file grew by a quarter and the
names-only count fell. That left it at 972. A language model reading the
Wikipedia articles for their figures, each quote checked against the text,
took it to 664: 308 entries whose article the extractor's patterns found
nothing in turned out to state a figure in words the patterns missed.

Two labels on the entry page are there to be distrusted, and they are the same
kind of thing twice: an honest number standing in for a coarser statement.

**from a zone** means the minimum was read off a hardiness zone rather than a
sentence somebody wrote. 6,525 entries have one and they dominate any cold
search — *Angelica glauca* comes out surviving −34.4 °C from zone 4–7 while its
own prose says it is happy at 10–15 °C.

**from soil bands** is why the pH column filled up at all.
pfaf states soil as named bands rather than as numbers, and edibleplantdb.org
reprints pfaf's sentence, so a pH from either is the edges of whichever bands
the page listed: 6.0–8.5 is "mildly acid, neutral and basic" and not a figure
anyone put a meter in the ground for. 7,480 of the 7,895 entries carrying a pH
carry one of these. It is a useful thing to sort on and a poor thing to quote,
and the tell is how few distinct values there are: **seven distinct pairs across
all 7,480**, against 115 among the 415 an editor wrote out, and **6,344 of the
7,480 read 6.0–8.5**, which is pfaf's way of saying the plant is not fussy. The
seventh pair is the third source's whole contribution to the vocabulary: one
plant at 5.0–7.5.

Those 415 are also where the acid end of the scale lives: no band starts below
5.0 and only that one starts below 6.0, so every one of the 67 entries under
pH 5 is a figure somebody wrote out — rhododendron, kalmia, blueberry — because
a vocabulary that bottoms out at *mildly acid* cannot produce a genuinely
acid-loving plant.

The promotions filled this column rather than skipping it: 6,563 of the 9,284
plants not mined from an article carry a pH, 6,406 of them banded, which is the
whole of the jump from 1,278 to 7,895. A pH nobody read off a word is no longer
quite the same thing as a Wikipedia article, though it nearly is: of the 415
unbanded figures, 258 come from an article and the other 157 are the numbers
edibleplantdb.org states outright instead of naming a band.

The **Uses** paragraph is not always a recipe. 23 entries carry one with
neither mark set, because what the source had to say was a warning — peace
lily, sago palm and winter aconite are all in there — and those are shown
anyway: a houseplant app has more use for *all parts of the plant are
poisonous* than for silence. The reverse happens too: 6,349 entries carry a mark
with no *Uses* sentence at all, and show the mark alone.

**Lead** is shown exactly as stored, unedited. That is deliberate: this is a
view onto the file, so anything wrong with the file should be visible here
rather than tidied up on the way past. (Earlier builds leaked taxobox tails —
`| image = … | genus = …` — into about a third of the leads. `plants_db` fixed
that at the source, which is where such a fix belongs.) On the 6,616 plants
matched to an article after the fact, it is that article's first paragraph —
which on a genus match is about the genus: *Sonneratia apetala* opens with
"Sonneratia is a genus of plants".

Nothing is copied into your own records behind your back, and the app never
writes to the file. **Add as a species** on an entry is the one road out of the
catalogue and into your own records, and it copies the figures rather than
linking to them, so that re-mining a newer dump can never silently change the
care figures of a plant you own. See
[filling one in from the catalogue](#filling-one-in-from-the-catalogue).

## Seeds

A **sowing** is a batch: so many seeds of one kind, into one tray, on one day.
It is deliberately not a plant. A plant is a thing you water; a sowing is a
small experiment whose result arrives a few seeds at a time over a fortnight,
and which may produce six plants, or one, or none.

So a sowing does not have a status. It has counts:

| | |
|---|---|
| **Sowed** | how many seeds went in, and the day they did |
| **Up in about** | what the packet promises, in days — optional |
| **Seedlings** | how many have appeared and are still in the tray |
| **Died** | how many rotted, or simply never came |

*Still trying* is what is left over, and the sowing is finished when it reaches
zero. Nothing is ever recorded for the batch as a whole, which is the only way
*four of the twelve came up* can be written down honestly. A single status
would force that same tray to be filed as either a success or a failure, and
the percentages further down would then be counting trays rather than seeds.

### Recording what happened

Both numbers are boxes on the sowing's own page, typed straight into the card
that shows them. Going out to the tray and coming back with *four up, three
gone* is one thought, not a sequence of decisions, and a box takes it in either
direction: a miscount is corrected by typing the right number over it, and a
sowing that has been given up on can be reopened the same way. Nothing is
recorded for the batch as a whole, so the tray is never filed as a success or
a failure — only counted.

The one button left is **Pot up as plants**, because it does not move a tally,
it makes things. The seedlings become ordinary plants, one each, already
following the sowing's species and so inheriting its conditions and its
watering schedule. They are numbered (*Ocimum basilicum 1*, *2*, *3*) when the
sowing has produced more than one, carrying on from the last number the sowing
gave out. Rename them as you like afterwards.

The plants are **not linked back** to the sowing. The sowing keeps a count of
how many it has potted up, and that is all: a plant given away or lost is
simply deleted, and the sowing's figures stay as they were — the seedling did
come up, and it did leave the tray. If it died and the sowing should say so,
raise **Died** by one: that takes it back off the potted-up count. The plants themselves are ordinary plants
from the moment they exist, each on its own row and its own watering clock,
which starts the day it was potted.

Potting up takes from the seedlings box first — those came up once and must not
be counted twice — and only what is left over from the seeds still under the
soil. Those potted up are shown beside the box rather than in it (*4* · *+ 2
potted up*), since typing a zero over a plant cannot be what you meant: the
plant is out there, in a pot, being watered.

Either box takes any number up to the size of the batch, and the rest gives
way: the seeds still trying first, then the other box. *Died* can reach past
the seedlings into the ones potted up; *Seedlings* never touches those, since
they are out of the tray. Editing the batch size later is allowed, but it
cannot be set below what has already been accounted for — that would make the
percentages lie.

### When to go and look

Give a sowing a germination time and it appears on the home screen under
**Seeds due** once that day arrives, in its own group under the plants to
water, and stays there — `4 days late` — until every seed is accounted for.
Looking to see whether anything is through is a different errand from watering,
and there is nothing to tick off without looking first, so the group has no ✓
buttons.

The group keeps the same shape as the watering one above it, down to the line
saying *Nothing due to come up today* — a day with nothing to look at is worth
being told about, and a group that vanished on the quiet days would leave you
wondering whether it had checked. It appears once anything has been sown, and
not before.

Leave the days empty and the sowing simply never turns up there. On a new
sowing the box is filled in from the last sowing of the same thing, since how
long a seed takes is a fact about the seed.

### How they did

The **Seeds** tab ends with one block per species: a bar in three parts and the
three percentages under it, *per seed rather than per batch*, pooled across
every sowing of that kind. The same block appears on the species' own page
under *From seed*. With more than one species there is an *All seeds* total
above the rest.

Sowings group by species record where there is one and by the name that was
typed where there is not, so a tray sown before you had the record joins its
own species once you add one — no editing required. A sowing keeps its name
either way.

Deleting a sowing keeps the plants it produced.

## Watering schedules

A plant can have one of two schedules, or none at all:

- **Every N days**, counted from the day you set it up, or from the last time
  you watered it if that is more recent.
- **Certain weekdays** — Mondays and Fridays, say.

Both are shown on the home screen under *Water today*, most overdue first, each
with a ✓ button to tick it off without opening the plant. A plant is off the
list for the rest of the day once it is watered, and an interval plant that was
missed keeps showing up, labelled `3 days late`, until it is dealt with.

Two things worth knowing:

- **A new "every N days" plant is not due the day you create it** — the clock
  starts then, so the first watering falls N days later. The form says
  *starting today* and the detail page shows the date, but if you want it in
  today's list straight away, set the interval and then let it come round, or
  use a weekday schedule instead.
- **Missing a weekday schedule does not carry over.** If a Monday plant is not
  watered on Monday, it is simply not due on Tuesday. That is what picking
  weekdays means; use an interval if you want lateness tracked.

The free-text watering note is still there, for the things a schedule cannot
express — *less in winter*, *let the soil dry out*.

Schedules are evaluated in **local calendar days**, not UTC instants, so the
list rolls over at your midnight rather than somewhere in the evening. The date
maths is checked against daylight-saving jumps in both directions.

## Inside or outside

Optional, and off by default: a plant is *Inside*, *Outside*, or simply not
marked. When it is set it appears first on the plant's own page and at the start
of its line in both lists — enough to split a watering round into the windowsills
and the balcony without having to open anything.

Nothing else keys off it: it does not filter the lists and does not affect
schedules. Plants added before it existed read as *Not set* until you say
otherwise, and can be left that way indefinitely.

## Conditions

Four groups of optional figures, on a plant or on its species:

| | |
|---|---|
| **Temperature** | four in whole °C — the range it is *happy* in, and the wider one it merely *survives* |
| **Humidity** | two, in whole per cent |
| **Soil pH** | two, on the 0–14 scale, kept to one decimal place |
| **Light** | roughly how many hours a day, and whether that light is direct or indirect |

Fill in whichever you know and leave the rest blank; a plant recorded only as
surviving down to 5 °C is a perfectly good record.

The detail page reads each group back on one line — `18–27 °C · Survives 5 to
38 °C`, `40–60%`, `5.5–6.5`, `6 hours of indirect light` — collapsing to a
bound where only one end of a range is set: *Above 12 °C*, *Below 60%*,
*Survives up to 38 °C*. Either half of the light stands alone too: *Direct
light* with no hours, or *6 hours of light* with no flag.

**pH is the one kept to a decimal**, because the difference between 6 and 6.5
is the difference between a happy hydrangea and a chlorotic one. Everything
else rounds to whole numbers, where a decimal would be false precision.

Type `6,5` or `6.5` as you prefer — the pH boxes take either. They are the only
plain-text fields on the forms, and that is why: an `<input type="number">`
accepts a full stop and nothing else, and when it cannot parse its own contents
it reports an empty string rather than the text. On an iOS keypad set to a
comma locale, a pH typed with one therefore vanished on save without a word.
Since a text box can hold anything at all, something that is not a number stops
the save and says so, rather than being quietly dropped.

The one rule enforced is **order**. Coldest to warmest the temperatures are
`absMin`, `avgMin`, `avgMax`, `absMax`; humidity and pH are `min` then `max`.
Within a group each figure must be at least the one before it. Blanks are skipped rather
than counted as zero, so filling in only the two comfortable temperatures
checks them against each other and nothing else, and the two groups are never
compared with one another. Saving stops with the offending box highlighted
rather than storing a range that reads backwards — and both groups are checked
on every attempt, so a complaint about a box you have since fixed does not
linger while you deal with the other one. Figures outside their scale —
-60…60 °C, 0…100%, pH 0…14, 0…24 hours — are clamped rather than refused.

Nothing else keys off them: they do not affect schedules, and they are kept off
the plant list lines, which already carry the place and the watering status —
though a species row summarises all of them, since that is the whole point of a
species. Plants added before any of these existed read as *Not set*.

The short facts — species, place, all four groups and the schedule — share a
single card on the plant's page rather than getting a bordered block each.
Seven stacked blocks pushed the notes and the buttons off the bottom of a phone
screen; the free-text notes still get the room they need underneath.

## Photos

One photo per plant, taken or picked with the normal iOS photo sheet.

The **browser** does the resizing: centre-cropped to 512x512 and encoded as JPEG
on a canvas before anything is sent, so the Pi never decodes a 4 MB phone photo
and needs no image library installed. EXIF rotation is honoured, so photos taken
sideways are not stored sideways. A finished photo is around 50 kB.

The file lives on the **server**, at `<data>/photos/<plant-id>.jpg`, not in
`plants.json`. A few dozen base64-encoded photos would blow past the browser's
~5 MB localStorage quota and be re-sent on every sync. The plant record carries
only `photo`, a version stamp that changes when the photo is replaced, which is
what lets the images be cached hard (a week) and still update instantly.

Photos are the one part of the app with **no offline path**: they go straight to
the server, and if it cannot be reached the app says so and changes nothing.
Everything else keeps working from the local cache.

Replacing a photo overwrites the same file — the name comes from the plant id,
so there is never an old one to clean up, and the write is atomic like every
other. Deleting a plant is handled twice over: the browser fires a `DELETE`,
and then every sync sweeps the photo of any plant carrying a `deletedAt`. The
sweep is the one that counts, because the browser's request is fire-and-forget
— a plant deleted while the Pi was unreachable, or from a phone that was
offline, would otherwise leave its JPEG behind with nothing pointing at it and
nothing to retry. Tombstones always arrive in the end, and a `deletedAt` is
final, so the file is unreferenced for good.

Ids reaching the sweep come out of the request body rather than a URL, so they
are checked against the same character class the photo routes use before being
turned into a filename; `../..` in an id is stored as an ordinary string and
never touches the disk.

One gap is left deliberately. If **Remove photo** fails to reach the server,
the record forgets the photo but the file stays. Sweeping on *the record has no
`photo` key* would catch it, but could race a photo that has been uploaded
seconds before its record syncs, and deleting a photo someone just took is
worse than leaving 50 kB on a memory card.

## How it works

The Pi serves both the page and its data, so everything is same-origin: no
tokens, no CORS, no cloud account.

    GET    /api/plants      ->  {"version": 3, "updatedAt": "...",
                                 "species": [...], "plants": [...],
                                 "sowings": [...]}
    PUT    /api/plants      <-  {"species": [...], "plants": [...],
                                 "sowings": [...]}
    PUT    /api/photo/<id>  <-  raw JPEG bytes
    DELETE /api/photo/<id>
    GET    /photos/<id>.jpg

    GET    /api/catalog?q=&temp=&ph=&heightMin=&heightMax=&kind=
                  &aquatic=&drought=&pfaf=&edible=&medicinal=&otherUses=&page=
                                                ->  one page of the catalogue
    GET    /api/catalog/ask?q=                  ->  a request in plain words, as filters
    GET    /api/catalog/<pageId>                ->  one entry in full
    GET    /api/catalog/<pageId>/thumb          ->  its best photo, a 160 px JPEG
    GET    /api/catalog/<pageId>/photo/<rank>   ->  one of its photos, a 320 px JPEG

A catalogue search answers with `{"total": …, "limit": 20, "page": 0,
"coverage": {…}, "results": […]}`. `page` counts from nought and is the only
thing the pager sends; how many rows one holds is `server.py`'s to choose, and
it comes back in `limit` so that the page can say "3 of 359" without having
been told the number. A page past the end is not an error — it is a search
whose answer shrank while somebody was reading it — so it answers with no rows
and the true total, which is what the pager needs to right itself.

A `PUT` is **merged** with what is already on disk rather than replacing it —
union by id, most recently updated copy wins, deletes are tombstones. Species,
plants and sowings are three lists of the same shape and go through the same
merge; a client that sends no `species` or `sowings` key at all leaves the ones
on disk alone, which is how a phone running an older copy of the page stays
safe to sync. So two phones edited while apart both keep their changes, in
whatever order they sync, and there is no revision number for the client to
juggle.

The browser keeps a copy in `localStorage`. That is only a cache: it lets the
app keep working while the Pi reboots or Wi-Fi drops, and any edit made
meanwhile is flagged and pushed on the next sync (on launch, when the tab
becomes visible, or when the network returns).

Only one sync runs at a time, and the list goes on being edited while it does.
An edit made before the answer is back is merged with that answer rather than
replaced by it, stays marked as unsent, and gets a sync of its own as soon as
the running one is done. Until 2026-12-30 the answer simply won: ticking
several plants off quickly against a slow server brought some of them back.

The catalogue routes are the exception to all of the above: read-only,
never cached on the phone, and answered straight from the SQLite file (`ask`
goes to the [model](#asking-in-plain-words) first), which is opened `mode=ro`
and never written by this process. `/data` is not served as a static directory,
so the file cannot be fetched whole — which matters more than it used to, now
that part of it is data nobody has licensed for redistribution.

## Running on llm-box

Since 2026-12-30 at <http://llm-box:8098> (tailnet, also away from home) or
<http://llm-box.local:8098> (LAN). Use one of the two on the phone: each address
keeps its own offline copy.

Same service and folders as on the Pi, installed with `PORT=8098`, because the
homescreen has port 80. Always pass it, or the service tries port 80 and fails.
From this folder:

```sh
rsync -a --exclude=.git --exclude=data ./ llmbox:/tmp/plants/
ssh -t llmbox 'cd /tmp/plants && sudo PORT=8098 ./install.sh --app-only; rm -r /tmp/plants'
```

For a new catalogue, also copy `data/plants.export.sqlite` and
`data/plants.thumbs.sqlite` into `/tmp/plants/data/` and leave out `--app-only`.

- **Homescreen icon:** `deploy/homescreen.toml` and `deploy/homescreen.svg`, as
  `plants.toml` and `plants.svg` in `/etc/homescreen/apps.d/`.
- **Firewall:** `sudo ufw allow from 192.168.1.0/24 to any port 8098 proto tcp
  comment "plants from LAN"`. The tailnet needs no rule.
- **Backup:** the list, the photos and the snapshots are in the box's nightly
  backup, the catalogue isn't. `sudo llm-box-restore plants` puts them back.

## Deploying on a headless Pi Zero 2 W

### 1. Flash the card

Use **Raspberry Pi Imager**, pick **Raspberry Pi OS Lite (64-bit)**, then open
the settings (gear icon) *before* writing — this is the whole headless story:

- **Hostname:** `plants` → the Pi answers to `plants.local`
- **Enable SSH**, with your public key
- **Wi-Fi** SSID, password and country (the Zero 2 W is 2.4 GHz only)
- Username, locale, timezone

Boot the Pi and `ssh <user>@plants.local`. iOS, macOS and Linux all resolve
`.local` names over mDNS with nothing to configure; Windows needs Bonjour.

### 2. Install

```sh
# on the Pi
git clone <this repo> PlantHelper && cd PlantHelper

# on the machine that built the catalogue — only if you want pfaf's figures,
# which do not travel in the repo. Into the clone, not into /var/lib, so that
# install.sh still stages and restarts it properly.
scp data/plants.export.sqlite plants.local:PlantHelper/data/plants.export.sqlite
# and the catalogue's photos, likewise — see "Photos in the catalogue"
scp data/plants.thumbs.sqlite plants.local:PlantHelper/data/plants.thumbs.sqlite

# back on the Pi
sudo ./install.sh
```

Skip the middle command and you get the Wikipedia-only catalogue that came
with the clone, which is a working one — 5,065 entries rather than 14,244. It
is the same `scp` every time the catalogue is rebuilt after this, and
[three catalogues](#three-catalogues) is the section about why, including how
`data/plants.export.sqlite` is made.

That copies the app to `/opt/plants`, creates a system user, puts the data in
`/var/lib/plants`, and enables the service. Override the defaults if you like:

```sh
APP_DIR=/opt/plants DATA_DIR=/var/lib/plants PORT=80 sudo -E ./install.sh
```

Every run copies the catalogue and its 480 MB of photos out of `data/` again.
When only the app changed — a `git pull` with no new `scp` behind it — skip
that:

```sh
sudo ./install.sh --app-only
```

Re-running it updates the app, refreshes the catalogue and restarts the
service; it never touches your plant list unless you pass `--migrate`.

`install.sh` places the catalogue too, taking `data/plants.export.sqlite` or
`data/plants.full.sqlite` where you have copied one across and
`data/plants.sqlite` — which does travel in the repo — otherwise. So a pull and
an install is still the whole update on a Pi that only wants the Wikipedia
figures, and a pull, a `scp` and an install on one that wants pfaf's as well.
See [three catalogues](#three-catalogues).

It is installed the way derived data can be and a plant list cannot: replaced
wholesale, every run. **`plants.json` is never copied from the repo.** The list
on the Pi is the only copy that matters, and overwriting it with a developer's
would be unrecoverable — so the installer takes the catalogue and nothing else
out of `data/`.

The file is staged and renamed rather than written over. The server opens it on
every search, and one landing in the window where a plain copy has truncated it
gets *"Cannot read the catalogue"* — about one request in 400 when measured,
rare enough to be baffling rather than obviously self-inflicted.

The restart at the end of `install.sh` matters for the same reason a fresh
search does not: searches open the file every time and pick up a replacement at
once, but the coverage counts behind the *"of the 14,244 entries, 7,927 record
a soil pH"* line are read once and kept for the life of the process.

Keeping a 4.6 MB binary in git costs a new copy in history every time the dump
is re-mined; at a handful of rebuilds that is fine. The two full builds are out
of the repo for a licensing reason rather than a size one, and the app did not
notice either way — `--catalog` points anywhere, and the default is just a
list of three names tried in order.

### 3. Open it

<http://plants.local> on the phone → Share → **Add to Home Screen**. It gets
its own icon and launches without Safari's chrome.

Port 80 is bound without running as root: the unit grants
`CAP_NET_BIND_SERVICE` to an unprivileged user. That is what keeps the URL free
of a `:8080` suffix.

### 4. Turn off Wi-Fi power saving

The Zero 2 W parks its radio aggressively, which shows up as a two-to-three
second delay on the first request after an idle period:

```sh
sudo iw dev wlan0 set power_save off                    # now
echo -e '[connection]\nwifi.powersave = 2' | \
  sudo tee /etc/NetworkManager/conf.d/wifi-powersave.conf   # and after reboots
```

(On an older Pi OS release that still uses `dhcpcd` rather than NetworkManager,
put the `iw` command in `/etc/rc.local` instead.)

### Migrating

Now and then a change to the app needs the plant list in a new shape. When it
does, install that version with:

```sh
sudo ./install.sh --migrate
```

That stops the service, runs `migrate.py` over `/var/lib/plants/plants.json`,
and starts the service again with the new app. The old file is kept as
`backups/pre-migrate-<date>-<time>.json.bak`, a name the daily pruning leaves
alone. If the migration fails the file is untouched and the service is started
again anyway.

Each migration in `migrate.py` looks at the data rather than at a version
number, and changes only records still in the old shape, so `--migrate` on a
list that is already up to date changes nothing. Every record it does change
gets a fresh `updatedAt`, which is what makes a phone holding the old shape
take the new one on its next sync rather than pushing the old one back.

A new migration is a function taking the document and the time, returning how
many records it changed, appended to `MIGRATIONS`.

### Everyday commands

```sh
systemctl status plants
journalctl -u plants -f
sudo systemctl restart plants
```

## Why not `php -S`

It would work, but `php -S` is documented as a development server: single
process unless you set `PHP_CLI_SERVER_WORKERS`, no supervision, and nothing
restarts it after a reboot or a crash. You would end up wrapping it in systemd
anyway — and if you wanted it done properly, `nginx` + `php-fpm`, which is three
moving parts and an `apt install` on a 512 MB machine.

Python is already on Raspberry Pi OS, `http.server` is stdlib, and one systemd
unit covers the supervision, the reboot and the port-80 permission. Same result,
less to install and less to keep updated.

The same honesty applies in the other direction: `http.server` is also not a
hardened production server. For a single-user app on a trusted LAN with no
untrusted input that is fine, and it is what the standard library is for. If
this ever faced the open internet, it should sit behind nginx.

## What LAN-only means

Away from home the app does not work at all — not even read-only. The page
itself comes from the Pi, so if `plants.local` is unreachable there is nothing
to load; the `localStorage` cache only helps a tab that is already open.

Serving the page from somewhere public instead does not help: an HTTPS page is
not allowed to call `http://plants.local` (mixed content), and a service worker
for real offline use needs a secure context, which a plain `.local` name cannot
be.

If you ever want it outside the house, the least-effort route is
[Tailscale](https://tailscale.com) on the Pi and the phone — your devices reach
each other from anywhere, and `tailscale serve` provides a real HTTPS
certificate, which as a bonus makes a service worker (and true offline use)
possible. Nothing else about the app would need to change.

## Security

There is no authentication. Anyone on your Wi-Fi — including guests — can read
and edit the plant list. For this data that seems like the right trade; if not,
put the Pi on a separate SSID or add a check to `server.py`.

## Backups

Three layers, in increasing order of effort:

- The server keeps a dated snapshot in `/var/lib/plants/backups/` on the first
  write of each day, pruned to the last 30.
- Settings → **Export JSON** saves the plants and the species together;
  **Import JSON** merges both back in, and tolerates a backup taken before
  species existed. Photos are not included — they are files, not JSON.
- Copy the whole data directory off the Pi periodically, photos and all:
  `rsync -a plants.local:/var/lib/plants/ ~/backups/plants/`

The catalogue needs none of this. It is not backed up, not snapshotted and not
exported, because it is derived data: `plants_db` rebuilds it. Losing it costs
CPU, not a plant.

It costs more CPU than it used to, though, and that is worth knowing before
wiping anything. The Wikipedia-only build is in git and one `git checkout`
away. The full one is not, and rebuilding it means re-downloading 27 GB of dump
*and* re-crawling 7,173 pages of pfaf.org at a page a second *and* keeping a
9.6 GB ZIM of edibleplantdb.org to hand — the better part of a day, most of it
spent being polite to somebody else's server. Keep the copy on the machine that
built it, which is the copy the Pi's came from.

Writes are atomic — temp file, `fsync`, rename — so a power cut leaves either
the old file or the new one, never a truncated one. That matters more than
usual on an SD card. Prefer `sudo shutdown -h now` over pulling the plug.

## Data format

```json
{
  "version": 3,
  "updatedAt": "2026-08-19T10:00:00Z",
  "species": [
    {
      "id": "sp-7f3a21",
      "name": "Monstera deliciosa",
      "knownAs": "Swiss cheese plant",
      "temps": { "absMin": 5, "avgMin": 18, "avgMax": 27, "absMax": 38 },
      "humidity": { "min": 40, "max": 60 },
      "ph": { "min": 5.5, "max": 7 },
      "light": { "hours": 6, "kind": "indirect" },
      "height": { "min": 2000 },
      "leafLength": { "min": 25, "max": 90 },
      "moisture": "moist",
      "schedule": { "type": "interval", "days": 7 },
      "notes": "Prefers bright indirect light and 20–30 °C.",
      "catalogId": 716481,
      "edible": true,
      "otherUses": true,
      "uses": "The flesh, similar to pineapple in texture, can be eaten.",
      "createdAt": "2026-08-19T09:00:00Z",
      "updatedAt": "2026-08-19T09:00:00Z"
    }
  ],
  "plants": [
    {
      "id": "m1a2b3-x9y8z7",
      "name": "The big one in the kitchen",
      "species": "Monstera deliciosa",
      "speciesId": "sp-7f3a21",
      "place": "inside",
      "temps": null,
      "humidity": { "min": 55, "max": 75 },
      "ph": null,
      "light": { "hours": 3, "kind": "direct" },
      "schedule": null,
      "lastWatered": "2026-08-19",
      "photo": "2026-08-19T10:04:00.000Z",
      "water": "Less in winter",
      "notes": "Bright indirect light. Repotted March 2026.",
      "createdAt": "2026-08-19T10:00:00Z",
      "updatedAt": "2026-08-19T10:00:00Z"
    },
    {
      "id": "k9j8h7-a1b2c3",
      "name": "Basil 1",
      "species": "Ocimum basilicum",
      "place": "outside",
      "temps": { "avgMin": 15 },
      "humidity": null,
      "ph": null,
      "light": null,
      "schedule": { "type": "weekly", "weekdays": [1, 5] },
      "water": "",
      "notes": "Kitchen windowsill.",
      "createdAt": "2026-08-19T10:00:00Z",
      "updatedAt": "2026-08-19T10:00:00Z"
    }
  ],
  "sowings": [
    {
      "id": "sw-4c5d6e",
      "species": "Ocimum basilicum",
      "speciesId": "",
      "count": 12,
      "sownOn": "2026-08-12",
      "days": 7,
      "sprouted": 4,
      "dead": 3,
      "potted": 2,
      "notes": "Windowsill propagator.",
      "createdAt": "2026-08-12T09:00:00Z",
      "updatedAt": "2026-08-19T10:00:00Z"
    }
  ]
}
```

A plant with `speciesId` set follows that species wherever its own value is
`null` or absent — the Monstera above takes its temperatures, its soil pH and
its watering interval from the record, and overrides the humidity and the
light. `species` is the
text that was typed; it is kept in step when a species is renamed, and stands
alone for a plant not linked to any record. A `speciesId` naming a species this
device has not synced yet resolves to nothing rather than being an error.

The last five keys on a species are what it kept of the
[catalogue entry](#filling-one-in-from-the-catalogue) it was filled from.
`catalogId` is a Wikipedia page id, and having it is what puts *Open the entry*
and *Fill in again* on the form; the marks and `uses` are there because they
are the only things the catalogue sends that have no box to be edited in. All
five are absent on a species you typed out yourself, and dropping the link
drops all five together. `height` is in whole centimetres and is a species key
only — a plant never carries one — and like the other groups a lone figure in
`min` reads as a ceiling: *to 20 m*. `leafLength` and `leafWidth` are two more
groups of the same shape, species only, in centimetres to a decimal place.
`moisture` is a species key only as well, one of pfaf.org's six phrases (`dry`,
`dry or moist`, `moist`, `moist or wet`, `wet`, `dry moist or wet`), and empty
or absent until it is set. `knownAs` is a species key only too, free
text, and empty or absent until you type in it; see [known as](#known-as).

`schedule` is `null` or absent when a plant has none, `weekdays` runs 0 = Sunday
to 6 = Saturday, and `lastWatered` is a local date. `photo` is absent when there
is none; when present its value is only a version stamp — the image itself is
`<data>/photos/<id>.jpg`. `place` is `"inside"`, `"outside"`, or empty/absent
when it was never set. `species` is free text, empty or absent when it was
never filled in. `temps` and `humidity` are each `null` or absent until
at least one of their figures is filled in, and then carry only the ones that
were — as in Basil above, which has a comfortable low and nothing else.
Plants saved before a field existed simply have no key for it — an older
plant has no `schedule` and never appears in *Water today*, and no `place` and
reads as *Not set*. Nothing to migrate either way.

A **sowing** is a third list of the same shape, and the three are merged by the
same code on both ends. `count` is how many seeds went in; `sprouted` and
`dead` are running tallies, and *still trying* is the remainder — there is no
status field, and no key for it. `sprouted` is everything that came up, potted
or not, and `potted` is how many of those were potted up as plants, so the
seedlings box on screen is `sprouted` less `potted`. They are clamped against `count` when read
rather than trusted, because two phones that both potted up the last seedling
would otherwise merge into a sowing claiming more seedlings than seeds.
`days` is `null` or absent when no germination time was given, which is what
keeps a sowing off *Seeds due*; `sownOn` is a local date like `lastWatered`.
`speciesId` works exactly as it does on a plant, except that a sowing carrying
only a `species` name is matched by that name too, so a tray sown before the
species record existed joins it as soon as there is one.

Plants potted up before `potted` existed carried a `sowingId` instead, and the
sowing counted them. `install.sh --migrate` turns that into the count on the
sowing and takes the ids off the plants; see [migrating](#migrating).

A deleted plant keeps its entry with a `deletedAt` timestamp, so that a phone
that was offline during the delete cannot bring it back. Species and sowings
are tombstoned the same way; deleting a sowing does not touch the plants it
produced.

## Local development

```sh
python3 server.py --port 8080 --data ./data/plants.json
```

then open <http://localhost:8080>. There is nothing to build.

The catalogue is looked for next to the data file — `plants.export.sqlite`
first, then `plants.full.sqlite`, then `plants.sqlite` — so dropping any of
them into `./data/` is all it takes; `--catalog` points elsewhere. Without one
everything still runs and the catalogue view says it is not installed. The
startup line tells you which you have, and a clone straight from git has the
last:

```
plants: catalogue /home/…/data/plants.export.sqlite (ready)
```
