'use strict';

/* =========================================================================
   Routing — #/ , #/all , #/new , #/p/<id> , #/p/<id>/edit ,
             #/species , #/s/new , #/s/<id> , #/s/<id>/edit ,
             #/s/<id>/pot , #/s/from/<pageId> ,
             #/seeds , #/seed/new , #/seed/<id> , #/seed/<id>/edit ,
             #/catalog , #/c/<pageId> , #/settings
   ========================================================================= */

const VIEWS = ['list', 'all', 'detail', 'edit', 'species', 'species-detail',
               'species-edit', 'seeds', 'seed-detail', 'seed-edit',
               'catalog', 'catalog-detail', 'settings'];

function route() {
  return (location.hash || '#/').slice(1);
}

/* A screen with room for two pages at once: a list, and what was opened from
   it. The same figure is in styles.css, which does everything about the wide
   layout that is a matter of where things go. What is here is the part CSS
   cannot do, which is to have the list drawn at all while a plant is open. */
const WIDE = window.matchMedia('(min-width: 1000px)');

/* The list each page stands beside. A page not named here has the screen to
   itself at any width. */
const BESIDE = {
  detail: 'all', edit: 'all',
  'species-detail': 'species', 'species-edit': 'species',
  'seed-detail': 'seeds', 'seed-edit': 'seeds',
  'catalog-detail': 'catalog'
};

/* How to draw each of those lists without going to it. Handed `follow` when
   the page beside it has just changed, which is when a list turns to whatever
   page of itself holds the open row. */
const LISTS = {
  all: (follow) => drawAll(follow),
  species: (follow) => drawSpecies(follow),
  seeds: () => drawSeeds(),
  catalog: () => drawCatalogBeside()
};

let shown = 'list';              // the view the route asked for
let shownPath = null;            // and the route it was last laid out at

/**
 * Draw one view, and work out from the route whether it needs a way back.
 *
 * A page the bar at the bottom goes straight to has nothing to go back to —
 * the bar is already the way out, and an arrow that unwinds a trail you did
 * not know you were leaving only invites the question of where it goes. So
 * the back button appears on exactly the pages the bar cannot reach: a plant,
 * a species, a sowing, a catalogue entry, and the forms that add or edit them.
 * That is the same question as which tab is lit, and is answered in the same
 * loop, so the bar is the only thing that has to be edited when one of these
 * moves. The new-plant form gained an arrow for free the moment it stopped
 * being a tab; the catalogue search lost one the moment it became one.
 */
function show(view, title) {
  shown = view;
  $('#title').textContent = title;
  paneTitle(view, title);

  const moved = route() !== shownPath;
  layOut();
  // With the list still on screen there is a place to lose, so a redraw that
  // went nowhere — a sync, a plant ticked off — leaves the scroll alone.
  if (moved || !WIDE.matches) toTop(view);
}

/**
 * Put on screen whatever `shown` calls for at this width: the view alone, or
 * the view with its list beside it. Apart from `show` because turning a
 * tablet round has to do this much without redrawing a half-typed form.
 */
function layOut() {
  const path = route();
  const follow = path !== shownPath;
  shownPath = path;

  const beside = (WIDE.matches && BESIDE[shown]) || '';
  for (const name of VIEWS) {
    $('#view-' + name).hidden = name !== shown && name !== beside;
  }
  const list = beside || (shown in LISTS ? shown : '');
  document.body.setAttribute('data-panes', list ? 'two' : 'one');
  document.body.setAttribute('data-list', list);
  $('#pick').hidden = !WIDE.matches || !(shown in LISTS);

  let onTab = false;
  for (const tab of $$('.tab')) {
    const here = tab.getAttribute('data-tab');
    // The list beside a page is where you are, so its tab is lit as well.
    tab.classList.toggle('active', here === path || (!!beside && here === '/' + beside));
    onTab = onTab || here === path;
  }
  $('#back').hidden = onTab;

  const today = todayKey();
  $('#today-count').textContent = dueToday(today).length + seedsDue(today).length || '';

  if (beside) {
    LISTS[beside](follow);
    markOpen(beside, follow);
  }
}

/** A page's own title, for the pages that have one: see `.pane-title`. */
function paneTitle(view, title) {
  const node = $('#view-' + view + ' .pane-title');
  if (node) node.textContent = title;
}

/* Which box scrolls depends on the width, and setting the ones that do not
   scroll costs nothing. */
function toTop(view) {
  $('main').scrollTop = 0;
  $('#view-' + view).scrollTop = 0;
  if (view === 'catalog') $('#cat-results').scrollTop = 0;
}

/** Mark the row of a list whose page is open beside it, and find it if asked. */
function markOpen(list, follow) {
  const open = '#' + route().replace(/\/edit$/, '');
  for (const a of $$('#view-' + list + ' .list a')) {
    if (a.getAttribute('href') !== open) {
      a.removeAttribute('aria-current');
      continue;
    }
    a.setAttribute('aria-current', 'true');
    if (follow) a.scrollIntoView({ block: 'nearest' });
  }
}

/** The id in a route like `/p/<id>` or `/p/<id>/edit`, or ''. */
function openId(prefix) {
  const path = route();
  return path.startsWith(prefix) ? path.slice(prefix.length).split('/')[0] : '';
}

/** Redraw a list that has turned a page, whether or not it is the page itself. */
function turned(list) {
  LISTS[list](false);
  markOpen(list, false);
  toTop(list);
}

/**
 * Navigate, replacing the current history entry. Used after saving or deleting
 * so that Back never returns to a form that has already been submitted.
 */
function replaceRoute(hash) {
  location.replace(hash);
  render();     // the hashchange fires too; rendering twice is harmless
}

/** Re-render after a background change, without clobbering a half-typed form. */
function refresh() {
  const path = route();
  // Where the page itself is left alone, `layOut` still brings the list beside
  // it and the count on the Today tab up to date.
  if (path === '/new' || path === '/s/new' || path === '/seed/new') return layOut();
  if (/\/(edit|pot)$/.test(path)) return layOut();
  if (/^\/s\/from\/-?\d+$/.test(path)) return layOut();  // a form half filled from the catalogue
  // The catalogue is not made of plants. Nothing a sync brings back can change
  // what is on screen there, and re-rendering it would re-run the search over
  // the network: a second round trip for the same answer, landing under
  // whatever was being read at the time.
  if (path === '/catalog' || /^\/c\/-?\d+$/.test(path)) return layOut();
  render();
}

function render() {
  const path = route();

  if (path === '/settings') return renderSettings();
  if (path === '/all') return renderAll();
  if (path === '/new') return renderForm(null);
  if (path === '/species') return renderSpecies();
  if (path === '/s/new') return renderSpeciesForm(null);
  if (path === '/seeds') return renderSeeds();
  if (path === '/seed/new') return renderSeedForm(null);
  if (path === '/catalog') return renderCatalog();

  // The minus sign is part of the id, not a typo: the 9,179 catalogue
  // entries that came from pfaf.org or edibleplantdb.org rather than from an
  // article have no Wikipedia page id and carry a negative one instead, so a
  // pattern of digits alone would drop every one of them on the floor and
  // quietly render Today.
  const entryMatch = path.match(/^\/c\/(-?\d+)$/);
  if (entryMatch) return renderCatalogEntry(entryMatch[1]);

  const filled = path.match(/^\/s\/from\/(-?\d+)$/);
  if (filled) return renderSpeciesFromCatalog(filled[1]);

  const seedEdit = path.match(/^\/seed\/([^/]+)\/edit$/);
  if (seedEdit) return renderSeedForm(seedEdit[1]);

  const seedDetail = path.match(/^\/seed\/([^/]+)$/);
  if (seedDetail) return renderSeedDetail(seedDetail[1]);

  const speciesEdit = path.match(/^\/s\/([^/]+)\/edit$/);
  if (speciesEdit) return renderSpeciesForm(speciesEdit[1]);

  const potUpMatch = path.match(/^\/s\/([^/]+)\/pot$/);
  if (potUpMatch) return renderPotUp(potUpMatch[1]);

  const speciesDetail = path.match(/^\/s\/([^/]+)$/);
  if (speciesDetail) return renderSpeciesDetail(speciesDetail[1]);

  const editMatch = path.match(/^\/p\/([^/]+)\/edit$/);
  if (editMatch) return renderForm(editMatch[1]);

  const detailMatch = path.match(/^\/p\/([^/]+)$/);
  if (detailMatch) return renderDetail(detailMatch[1]);

  return renderToday();
}

/* ---------- lists ---------- */

/* How many rows a list puts on one page. Twenty is a thumb's worth of
   scrolling on a phone and a number you can hold in your head — "the second
   page" means something on a list of forty plants in a way that "somewhere
   past the middle" does not.

   The catalogue's pages are not this size: the server slices those, because it
   is the one holding 14,244 rows, and it names the size in every reply. So
   this is the size of the two lists that live in the browser, and `drawPager`
   below is told a page count rather than working one out, so that both kinds
   can use it. */
const PAGE_SIZE = 20;

/** How many pages `n` rows make — always at least one, because an empty list
    still has a first page and it is the one saying it is empty. */
const pageCount = (n) => Math.max(1, Math.ceil(n / PAGE_SIZE));

/** The rows page `page` shows, counting from nought. */
const pageOf = (items, page) => items.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

/** A page number brought back inside a list that has changed under it —
    deleting the last plant on the last page is the ordinary way that
    happens. */
const clampPage = (page, pages) => Math.min(Math.max(page, 0), pages - 1);

/**
 * Draws "‹ Prev · Page 2 of 5 · Next ›" into `node`, and hides it where
 * everything fits on one page — which is every list until it grows, so the
 * ordinary case is a list with nothing under it at all.
 *
 * Prev and Next rather than numbered pages: a catalogue search can run to
 * hundreds of pages, and a row of numbers wide enough to be worth having is
 * wider than a phone. Walking to page 200 is not the way to find anything
 * there — narrowing the search is — so the pager is for reading on rather than
 * for jumping about.
 */
function drawPager(node, pages, page, go) {
  node.textContent = '';
  node.hidden = pages < 2;
  if (pages < 2) return;

  const step = (label, to, enabled) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn';
    button.textContent = label;
    // Disabled rather than absent at either end: a button that vanishes takes
    // the one beside it with it, and Next lands where Prev was standing.
    button.disabled = !enabled;
    if (enabled) button.onclick = () => go(to);
    node.appendChild(button);
  };

  step('‹ Prev', page - 1, page > 0);

  const where = document.createElement('span');
  where.className = 'where';
  where.textContent = 'Page ' + (page + 1) + ' of ' + pages;
  node.appendChild(where);

  step('Next ›', page + 1, page < pages - 1);
}

/**
 * "Inside · Every 9 days · Due today", with the schedule in a span of its own:
 * the list pane of a wide screen has no room for all three and leaves it out.
 * The dot after a part belongs to that part, so it goes when the part does.
 */
function fillSub(node, before, schedule, after) {
  node.textContent = [before, after].filter(Boolean).join(' · ');
  if (!schedule) return;

  const span = document.createElement('span');
  span.className = 'sched';
  span.textContent = schedule + (after ? ' · ' : '');
  node.replaceChildren(before ? before + ' · ' : '', span, after);
}

/**
 * One row: a link to the plant, plus (on today's list) a button to tick it off
 * without opening it.
 */
function plantRow(plant, today, withTick) {
  const li = document.createElement('li');

  const a = document.createElement('a');
  a.href = '#/p/' + encodeURIComponent(plant.id);

  if (plant.photo) {
    const thumb = document.createElement('img');
    thumb.className = 'thumb';
    thumb.src = photoSrc(plant);
    thumb.alt = '';
    thumb.loading = 'lazy';
    a.appendChild(thumb);
  } else {
    // Drawn only on a wide screen, where the rows are close enough together
    // for a name without a photo to look out of line.
    const blank = document.createElement('span');
    blank.className = 'thumb none';
    a.appendChild(blank);
  }

  const text = document.createElement('div');
  text.className = 'text';

  const name = document.createElement('div');
  name.className = 'name';
  name.textContent = plant.name;
  text.appendChild(name);

  const status = waterStatus(plant, today);
  const schedule = withTick ? '' : scheduleText(plant);
  const standing = statusText(plant, today);
  const rest = standing || (withTick || schedule ? '' : plant.water || '');
  if (placeText(plant) || schedule || rest) {
    const sub = document.createElement('div');
    sub.className = 'sub' + (status.late > 0 ? ' late' : '');
    fillSub(sub, placeText(plant), schedule, rest);
    text.appendChild(sub);
  }

  a.appendChild(text);
  li.appendChild(a);

  if (withTick) {
    const tick = document.createElement('button');
    tick.type = 'button';
    tick.className = 'tick';
    tick.textContent = '✓';
    tick.setAttribute('aria-label', 'Mark ' + plant.name + ' as watered');
    tick.onclick = () => markWatered(plant.id);
    li.appendChild(tick);
  }

  return li;
}

/* =========================================================================
   Species groups

   Five basil plants are five rows on All plants, and five rows of the same
   name are a list you scroll past rather than read. So a species with two or
   more plants following it draws one row, which opens in place to the plants
   inside it. Two is the threshold rather than one: a lone plant hidden behind
   a row that says "1 plant" is a tap in exchange for nothing.

   Nothing is stored for any of this. A group is the plants that share a
   `speciesId`, which was already true before anything drew it. A plant with no
   species, or one naming a species this device does not have, stays a row of
   its own.

   All plants only. Today's list stays one row per plant, because a ✓ on a
   group would water plants that are not due; watering several at once is a
   tool of its own, still to be designed.
   ========================================================================= */

/* Which groups are open, by species id. Kept while the app is running so that
   opening a plant and coming back finds the group as you left it, and
   forgotten on reload like the page you were on. */
const openGroups = new Set();

/** The plant in a group that most wants water: the latest, then the soonest due. */
function leadPlant(members, today) {
  return members.slice().sort((a, b) => {
    const late = waterStatus(b, today).late - waterStatus(a, today).late;
    if (late !== 0) return late;
    const next = String(nextDueKey(a, today)).localeCompare(String(nextDueKey(b, today)));
    return next !== 0 ? next : byName(a, b);
  })[0];
}

/**
 * `plants` as a list of rows to draw: a group where two or more follow one
 * species, a plain plant everywhere else.
 *
 * Every item carries a `name`, so the ordinary `byName` sorts groups and loose
 * plants together without knowing which is which. A group goes by what you
 * call the species where you have said, because plants are named that way
 * too: five basils belong among the B's, not under Ocimum.
 */
function groupItems(plants, today) {
  const bySpecies = new Map();
  for (const plant of plants) {
    const record = speciesOf(plant);
    if (!record) continue;
    const seen = bySpecies.get(record.id) || [];
    seen.push(plant);
    bySpecies.set(record.id, seen);
  }

  const items = [];
  for (const plant of plants) {
    const record = speciesOf(plant);
    const members = record ? bySpecies.get(record.id) : null;
    if (!members || members.length < 2) {
      items.push({ name: plant.name, plant: plant });
      continue;
    }
    if (members[0] !== plant) continue;   // the group is drawn once, at its first plant
    items.push({
      name: record.knownAs || record.name,
      species: record,
      id: record.id,
      members: members,
      lead: leadPlant(members, today)
    });
  }
  return items;
}

/**
 * One group: a disclosure that opens to the plants inside it.
 *
 * A button rather than a link, because it goes nowhere — the same shape as the
 * catalogue's Filters, and the reason `aria-expanded` is on it. What it says
 * about watering is what its most urgent plant says, so a group with one plant
 * two days late reads as late.
 */
function groupRow(item, today) {
  const li = document.createElement('li');
  li.className = 'grouped';
  const open = openGroups.has(item.id);

  const head = document.createElement('button');
  head.type = 'button';
  head.className = 'fold';
  head.setAttribute('aria-expanded', open ? 'true' : 'false');

  const mark = document.createElement('span');
  mark.className = 'twist';
  mark.textContent = open ? '▾' : '▸';
  head.appendChild(mark);

  const text = document.createElement('div');
  text.className = 'text';

  const name = document.createElement('div');
  name.className = 'name';
  name.textContent = item.name;
  text.appendChild(name);

  // The place and the schedule are only worth saying where the whole group
  // agrees on them. What the row cannot say for everybody it leaves to the
  // plants inside it.
  const agreed = (say) => {
    const said = new Set(item.members.map(say));
    return said.size === 1 ? [...said][0] : '';
  };
  const count = item.members.length + ' plants';
  const sub = document.createElement('div');
  sub.className = 'sub' + (waterStatus(item.lead, today).late > 0 ? ' late' : '');
  fillSub(sub, [count, agreed(placeText)].filter(Boolean).join(' · '),
          agreed(scheduleText), statusText(item.lead, today));
  text.appendChild(sub);

  head.appendChild(text);
  li.appendChild(head);

  const nested = document.createElement('ul');
  nested.className = 'list nested';
  nested.hidden = !open;
  for (const plant of item.members.slice().sort(byName)) {
    nested.appendChild(plantRow(plant, today, false));
  }
  li.appendChild(nested);

  // Opened and shut in place rather than by re-rendering the list, which
  // would put the page back to the top and lose your place in a long one.
  head.onclick = () => {
    const opening = !openGroups.has(item.id);
    if (opening) openGroups.add(item.id);
    else openGroups.delete(item.id);
    nested.hidden = !opening;
    mark.textContent = opening ? '▾' : '▸';
    head.setAttribute('aria-expanded', opening ? 'true' : 'false');
  };

  return li;
}

function renderToday() {
  const today = todayKey();
  const all = live();
  const due = dueToday(today);
  const seeds = seedsDue(today);

  const ul = $('#today-list');
  ul.textContent = '';
  for (const plant of due) ul.appendChild(plantRow(plant, today, true));

  // Seeds whose germination window has arrived: a separate group, because
  // "go and look whether anything is through" is a different errand from
  // watering, and there is nothing to tick off without looking first.
  const seedList = $('#today-seeds');
  seedList.textContent = '';
  for (const sowing of seeds) seedList.appendChild(sowingRow(sowing, today));

  const hasPlants = all.length > 0;
  const hasSown = liveSowings().length > 0;

  $('#today-heading').hidden = !hasPlants;
  $('#today-empty').hidden = !hasPlants || due.length > 0;
  $('#today-seeds-heading').hidden = !hasSown;
  $('#today-seeds-empty').hidden = !hasSown || seeds.length > 0;

  // Nothing sown and nothing growing is the only genuinely empty day.
  $('#no-plants').hidden = hasPlants || hasSown;

  drawWeek(today);
  drawComing(today);

  const total = due.length + seeds.length;
  show('list', total ? `Today (${total})` : 'Today');
}

/* How many days the week beside Today looks ahead: with today, seven. */
const WEEK_AHEAD = 6;

/**
 * The days to come, a column each: what will want water, and what the packets
 * say should be up. Plants of one kind share a line, as on All plants, because
 * three basils on every other day would be most of the week.
 */
function drawWeek(today) {
  const all = live();
  const box = $('#week-days');
  box.textContent = '';
  $('#week').hidden = !all.length;
  $('#today-date').textContent = parseKey(today).toLocaleDateString(undefined, {
    weekday: 'long', month: 'long', day: 'numeric'
  });

  const days = new Map();
  for (let i = 1; i <= WEEK_AHEAD; i++) days.set(addDays(today, i), []);
  for (const plant of all) {
    for (const key of daysAhead(plant, today, WEEK_AHEAD)) days.get(key).push(plant);
  }

  const line = (href, text, className) => {
    const a = document.createElement('a');
    a.href = href;
    a.className = className;
    a.textContent = text;
    return a;
  };

  for (const [key, due] of days) {
    const col = document.createElement('div');
    col.className = 'day';

    const head = document.createElement('h3');
    const date = document.createElement('b');
    date.textContent = parseKey(key).getDate();
    head.appendChild(date);
    head.appendChild(document.createTextNode(
      ' ' + parseKey(key).toLocaleDateString(undefined, { weekday: 'short' })));
    col.appendChild(head);

    for (const item of groupItems(due, today).sort(byName)) {
      col.appendChild(item.plant
        ? line('#/p/' + encodeURIComponent(item.plant.id), item.name, 'water')
        : line('#/s/' + encodeURIComponent(item.id),
               item.name + ', ' + item.members.length + ' plants', 'water'));
    }
    const seeds = liveSowings().filter((s) => tally(s).trying > 0 && expectedKey(s) === key);
    for (const sowing of seeds) {
      const parent = sowingSpecies(sowing);
      col.appendChild(line('#/seed/' + encodeURIComponent(sowing.id),
                           ((parent && parent.knownAs) || sowingName(sowing)) + ' seeds', 'seed'));
    }

    if (!due.length && !seeds.length) {
      const none = document.createElement('p');
      none.textContent = 'Nothing';
      col.appendChild(none);
    }
    box.appendChild(col);
  }
}

/* Which page of the list is on screen. Kept here rather than in the route so
   that opening a plant and coming back lands where you were — the same reason
   the catalogue keeps its search — and forgotten on reload, when a list you
   have not seen for a day is better met from the top. */
let plantsPage = 0;

function renderAll() {
  show('all', drawAll());
}

/** Draws the list and returns its title. `follow` turns to the open plant. */
function drawAll(follow) {
  const today = todayKey();
  const plants = live().sort(byName);
  // What is paged is rows rather than plants: a species of five is one of the
  // twenty, open or shut.
  const items = groupItems(plants, today).sort(byName);
  const pages = pageCount(items.length);

  // Opened from somewhere other than this list — Today, a species — the plant
  // may be on another page of it, or inside a group that is shut.
  const id = follow ? openId('/p/') : '';
  const at = !id ? -1 : items.findIndex((item) =>
    (item.members || [item.plant]).some((plant) => plant.id === id));
  if (at !== -1) {
    plantsPage = Math.floor(at / PAGE_SIZE);
    if (items[at].members) openGroups.add(items[at].id);
  }
  plantsPage = clampPage(plantsPage, pages);

  const ul = $('#plant-list');
  ul.textContent = '';
  for (const item of pageOf(items, plantsPage)) {
    ul.appendChild(item.plant ? plantRow(item.plant, today, false) : groupRow(item, today));
  }

  drawPager($('#plant-pager'), pages, plantsPage, (n) => {
    plantsPage = n;
    turned('all');
  });

  // The count is the whole list, not the page: it answers "how many plants do
  // I have", which is not a question about where you are standing in them.
  const title = `All plants (${plants.length})`;
  paneTitle('all', title);
  return title;
}

/* ---------- detail ---------- */

function renderDetail(id) {
  const today = todayKey();
  const p = plants.find((x) => x.id === id && !x.deletedAt);
  if (!p) {
    location.replace('#/');   // no history entry for a plant that is gone
    return;
  }

  $('#d-name').textContent = p.name;

  const photo = $('#d-photo');
  photo.hidden = !p.photo;
  if (p.photo) {
    photo.src = photoSrc(p);
    photo.alt = p.name;
  } else {
    photo.removeAttribute('src');
  }

  const parent = speciesOf(p);
  const speciesLink = $('#d-species-from');
  fill($('#d-species'), parent ? parent.name : p.species, 'Not set');
  speciesLink.hidden = !parent;
  if (parent) {
    speciesLink.textContent = 'open';
    speciesLink.href = '#/s/' + encodeURIComponent(parent.id);
  }

  fill($('#d-place'), placeText(p), 'Not set');

  // Figures may be the plant's own or its species'; say which, so that a
  // number you did not type is never mistaken for one you did.
  showResolved(p, 'temps', '#d-temp', tempText);
  showResolved(p, 'humidity', '#d-humidity', humidityText);
  showResolved(p, 'ph', '#d-ph', phText);
  showResolved(p, 'light', '#d-light', lightText);
  // Only ever the species': a plant has no height of its own to record, and
  // the row simply reads "Not set" until the kind it follows knows one.
  showResolved(p, 'height', '#d-height', heightText);
  markInherited($('#d-sched-from'), inherited(p, 'schedule').from);

  const schedule = scheduleText(p);
  const status = statusText(p, today);
  fill($('#d-sched'), [schedule, status].filter(Boolean).join(' · '), 'No schedule set');
  $('#d-sched').classList.toggle('late', waterStatus(p, today).late > 0);

  fill($('#d-water'), p.water, 'No watering notes');
  fill($('#d-notes'), p.notes, 'No notes');

  const meta = [];
  if (p.createdAt) meta.push('Added ' + fmtDate(p.createdAt));
  if (p.lastWatered) {
    meta.push(p.lastWatered === today
      ? 'Watered today'
      : 'Last watered ' + fmtDayKey(p.lastWatered));
  }
  $('#d-meta').textContent = meta.join(' · ');

  const watered = $('#d-watered');
  watered.disabled = p.lastWatered === today;
  watered.textContent = watered.disabled ? 'Watered today ✓' : 'Mark as watered';
  watered.onclick = () => markWatered(p.id);

  const add = $('#d-photo-add');
  const remove = $('#d-photo-remove');
  const picker = $('#d-photo-file');
  add.textContent = p.photo ? 'Replace photo' : 'Add photo';
  add.onclick = () => picker.click();
  remove.hidden = !p.photo;
  remove.onclick = () => removePhoto(p.id);
  picker.onchange = (e) => {
    const file = e.target.files[0];
    e.target.value = '';               // let the same file be picked again
    attachPhoto(p.id, file);
  };

  $('#d-edit').href = '#/p/' + encodeURIComponent(p.id) + '/edit';
  $('#d-delete').onclick = () => {
    if (!confirm(`Delete “${p.name}”?`)) return;
    if (p.photo) {
      fetch(photoEndpoint(p.id), { method: 'DELETE', cache: 'no-store' }).catch(() => {});
    }
    p.deletedAt = new Date().toISOString();
    p.updatedAt = p.deletedAt;
    commit();
    // Back must not return to the plant that was just deleted. With the list
    // beside it, that list is where you still are.
    replaceRoute(WIDE.matches ? '#/all' : '#/');
  };

  show('detail', p.name);
}

/**
 * Write one resolved group into its row on the detail page, flagged with
 * where it came from. `format` is handed an object carrying just that group,
 * so it reads the species' figures rather than the plant's empty ones.
 */
function showResolved(plant, key, selector, format) {
  const found = inherited(plant, key);
  const holder = {};
  holder[key] = found.value;

  fill($(selector), found.value ? format(holder) : '', 'Not set');
  markInherited($(selector + '-from'), found.from);
}

/** Flags a detail field whose value came from the species, not the plant. */
function markInherited(node, from) {
  node.hidden = from !== 'species';
  node.textContent = from === 'species' ? 'inherited' : '';
}

function fill(node, text, placeholder) {
  node.textContent = text || placeholder;
  node.classList.toggle('blank', !text);
}

/* ---------- add / edit ---------- */

const placeRadios = () => $$('input[name="place"]');

function loadPlace(plant) {
  const value = (plant && plant.place) || 'none';
  for (const radio of placeRadios()) radio.checked = radio.value === value;
}

/** Reads the picker; '' for "not set", which is how an unset plant reads too. */
function readPlace() {
  const checked = placeRadios().filter((r) => r.checked)[0];
  return !checked || checked.value === 'none' ? '' : checked.value;
}

/* The two groups of optional figures, for whichever form is asking. `fields`
   is listed lowest to highest, which is the order the boxes have to read in,
   and `placeholders` lives here rather than in the markup so that a box can
   show the figure it would inherit instead. */
function figureGroups(prefix) {
  const at = (name) => '#' + prefix + '-' + name;
  return [
    {
      group: 'temps',
      fields: { absMin: at('abs-min'), avgMin: at('avg-min'),
                avgMax: at('avg-max'), absMax: at('abs-max') },
      placeholders: { absMin: '5', avgMin: '18', avgMax: '27', absMax: '38' },
      floor: -60,
      ceiling: 60,
      error: at('temp-error'),
      message: 'Those read out of order — they should rise from the coldest it survives to the hottest.'
    },
    {
      group: 'humidity',
      fields: { min: at('hum-min'), max: at('hum-max') },
      placeholders: { min: '40', max: '60' },
      floor: 0,
      ceiling: 100,
      error: at('hum-error'),
      message: 'The first figure cannot be higher than the second.'
    },
    {
      group: 'ph',
      fields: { min: at('ph-min'), max: at('ph-max') },
      placeholders: { min: '6', max: '7' },
      floor: 0,
      ceiling: 14,
      decimals: 1,
      error: at('ph-error'),
      message: 'The first figure cannot be higher than the second.'
    }
  ];
}

/* The fifth group, appended for the species form alone. A plant has no height
   boxes to fill in, so `GROUPS` — which is also what the plant detail reads
   its inherited figures through — is left exactly as it was. */
const heightGroup = (prefix) => ({
  group: 'height',
  fields: { min: '#' + prefix + '-height-min', max: '#' + prefix + '-height-max' },
  placeholders: { min: '30', max: '90' },
  floor: 0,
  ceiling: 20000,          // 200 m, over the 116 of the tallest thing in the catalogue
  error: '#' + prefix + '-height-error',
  message: 'The first figure cannot be higher than the second.'
});

/* And a leaf's length and width, the same again but to a decimal place: a
   good many leaves are under a centimetre across. Each has its own error line,
   because the two are checked apart and one must not clear the other's. */
const leafGroup = (prefix, side, placeholders) => {
  const at = (name) => '#' + prefix + '-leaf-' + side + '-' + name;
  return {
    group: side === 'length' ? 'leafLength' : 'leafWidth',
    fields: { min: at('min'), max: at('max') },
    placeholders,
    floor: 0,
    ceiling: 3000,         // 30 m, over the 11 of the longest in the catalogue
    decimals: 1,
    error: at('error'),
    message: 'The first figure cannot be higher than the second.'
  };
};

const GROUPS = figureGroups('f');            // the plant form
const SPECIES_GROUPS = figureGroups('sp').concat(heightGroup('sp'),
  leafGroup('sp', 'length', { min: '5', max: '10' }),
  leafGroup('sp', 'width', { min: '2', max: '4' }));

function loadFigures(spec, record, from) {
  for (const key of Object.keys(spec.fields)) {
    const box = $(spec.fields[key]);
    const value = record ? figure(record, spec.group, key) : null;
    box.value = value === null ? '' : value;
    box.classList.remove('invalid');
  }
  showInherited(spec, from);
  $(spec.error).hidden = true;
}

/**
 * Put whatever the plant would inherit into the empty boxes as their
 * placeholder, so that "left blank" visibly means "18 from the species"
 * rather than looking like nothing at all.
 *
 * The `inheriting` class separates the two kinds of grey figure a box can
 * show: a plain example of what belongs there, and a real figure that will
 * apply if the box is left alone. They are worth telling apart — the second
 * is data, the first is only a hint.
 */
function showInherited(spec, from) {
  for (const key of Object.keys(spec.fields)) {
    const value = from ? figure(from, spec.group, key) : null;
    const box = $(spec.fields[key]);
    box.placeholder = value === null ? spec.placeholders[key] : String(value);
    box.classList.toggle('inheriting', value !== null);
  }
}

/** Whole numbers everywhere except pH, which is kept to one decimal place. */
function roundTo(value, decimals) {
  const factor = Math.pow(10, decimals || 0);
  return Math.round(value * factor) / factor;
}

/**
 * Read a typed number, accepting a comma for the decimal point.
 *
 * Most of Europe puts a comma there, and that is the key iOS offers on its
 * decimal keypad. An `<input type="number">` only understands a full stop, and
 * when it cannot parse what is in it, it hands back an empty string rather
 * than the text — so a pH typed as "6,5" vanished silently. The pH boxes are
 * therefore plain text and the parsing happens here.
 */
const decimal = (raw) => Number(String(raw).replace(/,/g, '.'));

/** Reads one group's boxes. Returns null when none of them were filled in. */
function readFigures(spec) {
  const out = {};
  let any = false;
  for (const key of Object.keys(spec.fields)) {
    const raw = $(spec.fields[key]).value.trim();
    if (!raw) continue;
    const value = roundTo(decimal(raw), spec.decimals);
    if (!isFinite(value)) continue;      // reported by markFigureProblem instead
    out[key] = Math.min(spec.ceiling, Math.max(spec.floor, value));
    any = true;
  }
  return any ? out : null;
}

/**
 * The first box holding a figure lower than the one before it, or '' if they
 * all read low to high. Blanks are skipped, so filling in only the two
 * comfortable temperatures checks them against each other and nothing else.
 */
function firstOutOfOrder(spec, values) {
  if (!values) return '';
  const filled = Object.keys(spec.fields).filter((key) => key in values);
  for (let i = 1; i < filled.length; i++) {
    if (values[filled[i]] < values[filled[i - 1]]) return filled[i];
  }
  return '';
}

const NOT_A_NUMBER = 'That does not read as a number.';

/**
 * A box holding something no amount of goodwill turns into a number, or ''.
 * Only the pH boxes can reach this: the rest are `type="number"`, which will
 * not let anything else be typed in the first place.
 */
function firstUnreadable(spec) {
  for (const key of Object.keys(spec.fields)) {
    const raw = $(spec.fields[key]).value.trim();
    // The emptiness check is belt and braces today, since Number('') is 0
    // rather than NaN, but it is what stops an empty box being called a bad
    // one the moment anybody reaches for parseFloat instead.
    if (raw && !isFinite(decimal(raw))) return key;
  }
  return '';
}

/** Shows or clears one group's complaint; returns the offending key, or ''. */
function markFigureProblem(spec, values) {
  const unreadable = firstUnreadable(spec);
  const wrong = unreadable || firstOutOfOrder(spec, values);

  for (const key of Object.keys(spec.fields)) {
    $(spec.fields[key]).classList.toggle('invalid', key === wrong);
  }
  $(spec.error).textContent = !wrong ? '' : (unreadable ? NOT_A_NUMBER : spec.message);
  $(spec.error).hidden = !wrong;
  return wrong;
}

/* Light is a number and a choice rather than a range, so it gets its own pair
   of readers instead of joining the figure groups above. */
function lightControls(prefix) {
  return {
    hours: '#' + prefix + '-light-hours',
    radios: 'input[name="' + (prefix === 'f' ? 'light' : prefix + '-light') + '"]'
  };
}

const PLANT_LIGHT = lightControls('f');
const SPECIES_LIGHT = lightControls('sp');

function loadLight(spec, record, from) {
  const hours = record ? figure(record, 'light', 'hours') : null;
  $(spec.hours).value = hours === null ? '' : hours;

  const kind = (record && record.light && record.light.kind) || 'none';
  for (const radio of $$(spec.radios)) radio.checked = radio.value === kind;

  showInheritedLight(spec, from);
}

/** The hours box borrows its species' figure as a placeholder, as ranges do. */
function showInheritedLight(spec, from) {
  const hours = from ? figure(from, 'light', 'hours') : null;
  const box = $(spec.hours);
  box.placeholder = hours === null ? '6' : String(hours);
  box.classList.toggle('inheriting', hours !== null);
}

/** Reads the light controls. Returns null when neither half was filled in. */
function readLight(spec) {
  const out = {};

  const raw = $(spec.hours).value.trim();
  if (raw) {
    const hours = Math.round(decimal(raw));
    if (isFinite(hours)) out.hours = Math.min(24, Math.max(0, hours));
  }

  const checked = $$(spec.radios).filter((r) => r.checked)[0];
  if (checked && checked.value !== 'none') out.kind = checked.value;

  return 'hours' in out || 'kind' in out ? out : null;
}

/* The schedule controls, for whichever form is asking. A species schedule is
   a shape only — `anchored` is what says whether a start date belongs on it. */
function scheduleControls(prefix, anchored) {
  const at = (name) => '#' + prefix + '-' + name;
  return {
    radios: 'input[name="' + (prefix === 'f' ? 'sched' : prefix + '-sched') + '"]',
    days: at('days'),
    weekBoxes: at('days-of-week') + ' input[type="checkbox"]',
    intervalPanel: prefix === 'f' ? '#sched-interval' : at('sched-interval'),
    weeklyPanel: prefix === 'f' ? '#sched-weekly' : at('sched-weekly'),
    anchored: anchored
  };
}

const PLANT_SCHED = scheduleControls('f', true);
const SPECIES_SCHED = scheduleControls('sp', false);

const schedRadios = (sched) => $$(sched.radios);
const dayBoxes = (sched) => $$(sched.weekBoxes);

function selectedSchedType(sched) {
  const checked = schedRadios(sched).filter((r) => r.checked)[0];
  return checked ? checked.value : 'none';
}

function showSchedPanels(sched) {
  const type = selectedSchedType(sched);
  $(sched.intervalPanel).hidden = type !== 'interval';
  $(sched.weeklyPanel).hidden = type !== 'weekly';
}

function loadSchedule(sched, record) {
  const s = (record && record.schedule) || null;
  const type = s ? s.type : 'none';

  for (const radio of schedRadios(sched)) radio.checked = radio.value === type;
  $(sched.days).value = (s && s.type === 'interval' && s.days) || 7;

  const selected = (s && s.type === 'weekly' && s.weekdays) || [];
  for (const box of dayBoxes(sched)) box.checked = selected.indexOf(Number(box.value)) !== -1;

  showSchedPanels(sched);
}

/** Reads the schedule controls. Returns null for "no schedule". */
function readSchedule(sched, previous) {
  const type = selectedSchedType(sched);

  if (type === 'interval') {
    let days = parseInt($(sched.days).value, 10);
    if (!isFinite(days) || days < 1) days = 1;
    if (days > 365) days = 365;
    if (!sched.anchored) return { type: 'interval', days: days };
    // Keep the original anchor when only the interval length changed.
    const start = (previous && previous.type === 'interval' && previous.start) || todayKey();
    return { type: 'interval', days: days, start: start };
  }

  if (type === 'weekly') {
    const weekdays = dayBoxes(sched).filter((b) => b.checked).map((b) => Number(b.value));
    if (!weekdays.length) return null;      // no days ticked means no schedule
    return { type: 'weekly', weekdays: weekdays.sort((a, b) => a - b) };
  }

  return null;
}

/**
 * Reflect whatever species the box currently names: what it is linked to, and
 * what the empty boxes below would inherit if left alone.
 */
function applySpeciesToForm() {
  const typed = $('#f-species').value.trim();
  const parent = speciesByName(typed);
  const hint = $('#f-species-hint');

  if (!typed) {
    hint.textContent = 'Optional. Naming a species shares its conditions and ' +
                       'watering schedule with every plant of that kind.';
  } else if (parent) {
    hint.textContent = 'Linked to ' + parent.name +
                       '. Anything left empty below follows it.';
  } else {
    hint.textContent = 'No species called that yet — add one under Species to ' +
                       'share figures between plants of this kind.';
  }

  for (const spec of GROUPS) showInherited(spec, parent);
  showInheritedLight(PLANT_LIGHT, parent);
  showSchedHint(parent);
  return parent;
}

/** Says what an unset schedule will fall back to, when there is one. */
function showSchedHint(parent) {
  const hint = $('#f-sched-hint');
  const shape = parent && parent.schedule;
  const ownSchedule = selectedSchedType(PLANT_SCHED) !== 'none';

  hint.hidden = !shape || ownSchedule;
  if (!hint.hidden) {
    hint.textContent = 'Left as None, this plant follows ' + parent.name + ': ' +
                       scheduleText({ schedule: shape }).toLowerCase() + '.';
  }
}

/* `speciesName` is what a new plant's species box starts with: set when the
   form is opened by Pot up on a species page, empty otherwise. */
function renderForm(id, speciesName) {
  const p = id ? plants.find((x) => x.id === id && !x.deletedAt) : null;
  if (id && !p) {
    location.replace('#/');
    return;
  }

  const form = $('#form');
  form.reset();
  $('#f-name').value = p ? p.name : '';
  $('#f-water').value = p ? p.water || '' : '';
  $('#f-notes').value = p ? p.notes || '' : '';
  $('#f-name').classList.remove('invalid');
  $('#f-species').value = p ? p.species || '' : speciesName || '';
  loadPlace(p);
  for (const spec of GROUPS) loadFigures(spec, p);
  loadLight(PLANT_LIGHT, p);
  loadSchedule(PLANT_SCHED, p);
  applySpeciesToForm();      // fills in what the species would supply

  form.onsubmit = (e) => {
    e.preventDefault();
    const name = $('#f-name').value.trim();
    if (!name) {
      $('#f-name').classList.add('invalid');
      $('#f-name').focus();
      return;
    }

    // Every group is checked even once one has failed, so that a complaint
    // about a box that has since been fixed never survives on screen.
    const figures = {};
    let firstProblem = '';
    for (const spec of GROUPS) {
      figures[spec.group] = readFigures(spec);
      const wrong = markFigureProblem(spec, figures[spec.group]);
      if (wrong && !firstProblem) firstProblem = spec.fields[wrong];
    }
    if (firstProblem) {
      $(firstProblem).focus();
      return;
    }

    const now = new Date().toISOString();
    const speciesName = $('#f-species').value.trim();
    const parent = speciesByName(speciesName);
    const speciesId = parent ? parent.id : '';
    const temps = figures.temps;
    const humidity = figures.humidity;
    const ph = figures.ph;
    const light = readLight(PLANT_LIGHT);
    const water = $('#f-water').value.trim();
    const notes = $('#f-notes').value.trim();
    const place = readPlace();
    const schedule = readSchedule(PLANT_SCHED, p && p.schedule);

    let saved = p;
    if (p) {
      Object.assign(p, { name, species: speciesName, speciesId, place, temps,
                         humidity, ph, light, water, notes, schedule, updatedAt: now });
    } else {
      saved = { id: uid(), name, species: speciesName, speciesId, place, temps,
                humidity, ph, light, water, notes, schedule,
                createdAt: now, updatedAt: now };
      plants.push(saved);
    }

    commit();
    // A submitted form must not stay in history, or Back from the plant lands
    // straight back in the editor. If the editor was opened from this plant's
    // own page, pop it; otherwise replace the entry. Either way a new plant
    // ends up on its own page, which is where a photo can be added.
    if (p && cameFrom === '/p/' + p.id) {
      history.back();
    } else {
      replaceRoute('#/p/' + encodeURIComponent(saved.id));
    }
  };

  $('#f-cancel').onclick = () => history.back();

  show('edit', p ? 'Edit plant' : 'New plant');
  if (!p) setTimeout(() => $('#f-name').focus(), 50);
}

