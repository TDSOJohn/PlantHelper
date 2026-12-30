'use strict';

/* =========================================================================
   The reference catalogue

   14,244 species sitting in a SQLite file on the Pi, out of three sources:
   5,065 mined from the English Wikipedia dump, 7,161 with a pfaf.org page,
   and 3,666 with one on edibleplantdb.org, overlapping on 1,599 plants that
   two or three of them describe. pfaf.org states soil, shade and hardiness
   outright where an encyclopedia had to be read for them; edibleplantdb.org
   mostly restates pfaf in prose, and earns its place with the 3,150 plants
   neither of the others lists and the synonyms it knows the rest by.

   It is searched there rather than held here: an encyclopedia has no business
   in localStorage, and unlike your own plants this is reference data you never
   edit, so there is nothing to sync and nothing to lose by needing the Pi to
   read it.

   Entries come back shaped exactly like a plant or a species — same four
   condition groups, same field names — so the formatting below is the code
   that already draws your own records.
   ========================================================================= */

const CATALOG = new URL('api/catalog', document.baseURI).href;
const CATALOG_WAIT = 250;        // ms of quiet before a typed name is searched

/* The catalogue describes light four ways where the app's own records know
   two, so it does its own phrasing rather than bending LIGHT to fit. An entry
   gives a range of them, shadiest first: see `catalogLightText`. */
const CATALOG_LIGHT = { direct: 'Direct sun', indirect: 'Indirect light',
                        partial: 'Partial sun', shade: 'Shade' };

/* Marks rather than figures: a set flag means the article commits to it, and
   an unset one means nobody wrote it down. Keyed by the field the server
   sends. These are what an entry wears as pills; what the filters ask is
   CATALOG_USES below, which overlaps but is not the same list. */
const CATALOG_MARKS = { edible: 'Edible', otherUses: 'Other uses',
                        aquatic: 'Aquatic' };

/* The three kinds of usefulness, as the filters name them. Two of them are
   marks above as well, because a use can be asked about either way; medicinal
   is only ever a pfaf.org rating, so it has no pill and never says
   "mentioned". */
const CATALOG_USES = { edible: 'Edible', medicinal: 'Medicinal',
                       otherUses: 'Other uses' };

/* pfaf.org words a growth form in lower case, and ../plants_db keeps it that
   way because the case on a pfaf page is a template artifact rather than a
   distinction. It opens a fact on the entry page, where it reads as a label,
   so the capital goes back on here. (Soil moisture is lower case too, and has
   its own labels in core.js, because a species shows it as well.) The
   eleven growth forms themselves are the `#cat-growthForm` options and the
   `FORMS` tuple in server.py, which rejects anything outside them. */
const sentenceCase = (text) => text ? text[0].toUpperCase() + text.slice(1) : '';

const catalogMarks = (entry) =>
  Object.keys(CATALOG_MARKS).filter((name) => entry[name]).map((n) => CATALOG_MARKS[n]);

/** Draws an entry's marks into `node`, replacing whatever was there. */
function fillMarks(node, entry) {
  const marks = catalogMarks(entry);
  node.textContent = '';
  for (const label of marks) {
    const pill = document.createElement('span');
    pill.className = 'flag';
    pill.textContent = label;
    node.appendChild(pill);
  }
  return marks;
}

/* Which sources an entry was built from. Plain `enwiki` says nothing worth a
   line — it is the absence of the other two, and the page already says
   Wikipedia twice. Empty on the Wikipedia-only build of the catalogue, which
   records no provenance at all. The seven combinations are spelled out rather
   than assembled from parts: six of them are a phrase somebody should be able
   to read once, and a fourth source would be a line here rather than a rule
   to work out. They say where the figures came from and nothing about whether
   there is an article to read: most plants no article was mined for have been
   matched to one since, and the link says that. */
/* Where a catalogue photo came from, by how plants_db spells it, and how its
   licence is written out. The credit is the photographer's line as the source
   captioned it, which on iNaturalist names the licence already and on GBIF
   and Wikimedia usually does not. */
const PHOTO_SOURCE = { iNaturalist: 'iNaturalist', gbif: 'GBIF',
  wikimedia: 'Wikimedia Commons', Wikipedia: 'Wikipedia' };

const licenceText = (licence) => licence === 'pd' ? 'public domain'
  : licence.toUpperCase().replace(/^CC-/, 'CC ');

/**
 * The line under a catalogue photo. Every licence but CC0 and public domain
 * requires the credit shown beside the picture, so it always is; the licence
 * and the source are added unless the credit already says them.
 */
function photoCredit(photo) {
  const credit = photo.credit || '';
  const has = (words) => credit.toLowerCase().includes(words.toLowerCase());
  const licence = licenceText(photo.licence);
  const source = PHOTO_SOURCE[photo.source] || photo.source;
  return [credit, has(licence) ? '' : licence, has(source) ? '' : 'via ' + source]
    .filter(Boolean).join(' · ');
}

/**
 * Fill a page's header with an entry's photos, best first: a strip swiped
 * sideways a photo at a time, under the name. The credit and the count follow
 * whichever photo is showing, so the credit is always the one beside it. No
 * photos leaves the plain heading. Past the first they load as they come near.
 */
function showPhotos(hero, photos, alt) {
  const strip = hero.querySelector('.hero-strip');
  const caption = hero.querySelector('figcaption');
  const count = hero.querySelector('.hero-count');
  strip.replaceChildren(...photos.map((photo, i) => {
    const img = document.createElement('img');
    img.src = photo.url;
    img.alt = i === 0 ? alt : '';
    if (i > 0) img.loading = 'lazy';
    return img;
  }));
  hero.classList.toggle('has-photo', photos.length > 0);
  // Back to the first photo only once the strip is shown again: set while it
  // is hidden, as it is between one entry and the next, the browser ignores
  // it and puts back wherever the last entry was left.
  strip.scrollLeft = 0;
  count.hidden = photos.length < 2;

  const current = () => {
    const i = Math.min(photos.length - 1,
                       Math.round(strip.scrollLeft / (strip.clientWidth || 1)));
    caption.textContent = photos.length ? photoCredit(photos[i]) : '';
    count.textContent = (i + 1) + ' / ' + photos.length;
  };
  strip.onscroll = current;
  current();
}

const CATALOG_SOURCE = {
  'enwiki+pfaf': 'filled out from pfaf.org',
  'enwiki+epdb': 'filled out from edibleplantdb.org',
  'enwiki+pfaf+epdb': 'filled out from pfaf.org and edibleplantdb.org',
  pfaf: 'from pfaf.org',
  epdb: 'from edibleplantdb.org',
  'pfaf+epdb': 'from pfaf.org and edibleplantdb.org' };

/* pfaf.org's three 0-5 ratings, in the order it prints them. Unlike the marks
   these have a real zero — somebody looked and found no use of that kind —
   so a 0 is shown rather than dropped, and the whole line is absent only
   where the plant was never rated. */
const CATALOG_RATINGS = { edible: 'edible', medicinal: 'medicinal',
                          other: 'other uses' };

/**
 * Draws the ratings line into `node`. Returns whether there was one.
 *
 * Written out as "4/5" rather than as stars: the marks above are already
 * pills, a second row of ornaments would compete with them, and the figure is
 * the thing worth reading — pfaf's own pages print the number too.
 */
function fillRatings(node, entry) {
  const ratings = entry.ratings || {};
  const said = Object.keys(CATALOG_RATINGS)
    .filter((name) => typeof ratings[name] === 'number')
    .map((name) => ratings[name] + '/5 ' + CATALOG_RATINGS[name]);

  node.textContent = said.length ? 'pfaf.org rates it ' + said.join(' · ') : '';
  node.hidden = !said.length;
  return said.length > 0;
}

/* A tri-state field's word, or '' where the field was never sent — which is
   what `fill` turns into its own "Not recorded". */
const boolText = (value, yes, no) =>
  typeof value === 'boolean' ? (value ? yes : no) : '';

/* The other names an entry answers to, for the line under it. Both halves of
   this are the third source's doing. 625 entries have no alias at all now, so
   the phrase has to be able to come out empty rather than trailing off after
   "as"; and edibleplantdb.org knows one pandanus by 241 names, which is a
   paragraph where the line wants a phrase. Twelve is enough to recognise a
   plant by, and the count is kept rather than dropped because "and 229 more"
   is itself the useful fact about that entry. */
const ALIAS_SHOWN = 12;

function aliasText(entry) {
  const names = entry.aliases || [];
  if (!names.length) return '';
  const extra = names.length - ALIAS_SHOWN;
  const shown = names.slice(0, ALIAS_SHOWN).join(', ');
  return 'known here as ' + (extra > 0 ? shown + ' and ' + extra + ' more' : shown);
}

/* "Partial sun – Direct sun": the light it is comfortable in, from the
   shadiest end to the sunniest, or one label where both ends are the same. */
function catalogLightText(entry) {
  const light = entry.light || {};
  const low = CATALOG_LIGHT[light.min] || '';
  const high = CATALOG_LIGHT[light.max] || '';
  const kind = low === high ? low : [low, high].filter(Boolean).join(' – ');
  const hours = figure(entry, 'light', 'hours');
  const spell = hours === null ? '' : (hours === 1 ? '1 hour a day' : hours + ' hours a day');
  return [kind, spell].filter(Boolean).join(', ');
}

function catalogError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

async function catalogRequest(suffix, wait = TIMEOUT) {
  const options = { cache: 'no-store', headers: { Accept: 'application/json' } };
  if (typeof AbortSignal !== 'undefined' && AbortSignal.timeout) {
    options.signal = AbortSignal.timeout(wait);
  }

  let res;
  try {
    res = await fetch(CATALOG + suffix, options);
  } catch (e) {
    throw catalogError(0, e.name === 'TimeoutError' ? 'the Pi did not answer'
                                                    : 'no connection to the Pi');
  }

  if (!res.ok) {
    let detail = '';
    try {
      detail = (await res.json()).error || '';
    } catch (e) { /* not JSON */ }
    throw catalogError(res.status, detail || ('the server returned ' + res.status));
  }
  return res.json();
}

/* ---------- searching ---------- */

/* Every filter but the name, as id suffix -> how to read the control. The
   list is also what counts the ones that are set for the button, and what
   `catalogFilters` walks, so a control added here needs nothing else. */
const CATALOG_FIELDS = {
  temp: 'text', heightMin: 'text', heightMax: 'text', growthForm: 'select',
  kind: 'select', ph: 'text', edible: 'select', medicinal: 'select',
  otherUses: 'select', aquatic: 'check', drought: 'check', pfaf: 'check',
};

const catalogFilters = () => {
  const filters = { q: $('#cat-q').value.trim() };
  for (const name of Object.keys(CATALOG_FIELDS)) {
    const node = $('#cat-' + name);
    // '1' rather than true for a tick box, because these go straight into the
    // query string and the server is strict about what a flag may say.
    filters[name] = CATALOG_FIELDS[name] === 'check'
      ? (node.checked ? '1' : '')
      : node.value.trim();
  }
  return filters;
};

/** How many filters are set, the name box aside — what the button reports. */
const catalogSetCount = (filters) =>
  Object.keys(CATALOG_FIELDS).filter((name) => filters[name]).length;

/**
 * Puts the button and the Clear beside it in step with the form.
 *
 * The count is the point of it: the panel is shut by default, and a filter you
 * cannot see narrowing a list you can is the one way this arrangement misleads.
 */
function drawCatalogControls(filters) {
  const set = catalogSetCount(filters);
  const toggle = $('#cat-toggle');
  const open = !$('#cat-filters').hidden;

  toggle.textContent = set ? 'Filters · ' + set : 'Filters';
  // Only worth colouring while they are out of sight; with the panel open the
  // controls speak for themselves.
  toggle.classList.toggle('active', set > 0 && !open);
  toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  // Nothing typed anywhere is nothing to clear, and the button is dead weight
  // above a list. The name counts here where it does not in the tally.
  $('#cat-clear').hidden = !set && !filters.q;
  if (catalogAsked) drawAsked(askedText(filters, catalogAsked));
}

let catalogTimer = null;
let catalogRun = 0;              // replies from an older keystroke are dropped
/* And the same for one entry being read, counted apart: on a wide screen the
   search and the entry are on screen together, and sharing a counter would
   have whichever was asked for second throw the other's answer away. */
let entryRun = 0;
let catalogDrawn = false;        // the list holds an answer, or is waiting for one
/* Which page of the results is on screen. Unlike the two lists in the browser
   this one is the server's idea of a page — it holds the rows and decides how
   many make one — so this is only ever a number to ask it for, and what comes
   back is what the pager is drawn from. */
let catalogPage = 0;

/**
 * Search again after `wait` ms of quiet, landing on `page`.
 *
 * The first page unless told otherwise, because everything that calls this
 * with one argument has changed the search itself: the results are new ones,
 * and page nine of the old answer means nothing about them.
 */
function queueCatalogSearch(wait, page) {
  clearTimeout(catalogTimer);
  catalogTimer = setTimeout(() => runCatalogSearch(page || 0), wait);
}

async function runCatalogSearch(page) {
  const filters = catalogFilters();
  drawCatalogControls(filters);      // before the round trip, not after it

  const params = new URLSearchParams();
  for (const name of Object.keys(filters)) {
    if (filters[name]) params.set(name, filters[name]);
  }
  // Nought is the default at both ends, so the first page asks for nothing and
  // the common request keeps the shape it has always had.
  if (page) params.set('page', page);

  const query = params.toString();
  const mine = ++catalogRun;

  let doc;
  try {
    doc = await catalogRequest(query ? '?' + query : '');
  } catch (e) {
    if (mine !== catalogRun) return;
    return drawCatalogProblem(e);
  }
  if (mine !== catalogRun) return;      // a later search already answered
  drawCatalog(doc, filters);
}

/* ---------- asking in plain words ----------

   "Qualcosa per un balcone all'ombra" is a question the filters can answer and
   the name box cannot. The server has a language model turn the words into
   those same filters; they are put in the form here and searched like any
   others. The model is slow and shared, so it is asked once, on the button,
   and never while typing. */

const ASK_WAIT = 58000;          // over the server's own wait, so its reason is the one shown

let catalogAsked = null;         // what the last question asked that no filter covers
let askRun = 0;                  // an answer that comes after Clear is dropped

function drawAsked(text, isError) {
  const line = $('#cat-asked');
  line.hidden = !text;
  line.textContent = text;
  line.classList.toggle('error', !!isError);
}

function forgetAsked() {
  askRun++;
  catalogAsked = null;
  $('#cat-ask-go').disabled = false;
  drawAsked('');
}

/**
 * What the question became: the filters as they stand in the form now, so the
 * line stays true when one is changed by hand, then whatever was left out. The
 * second half matters most: "safe for cats" is not something the catalogue
 * knows, and a list that ignored it in silence would read as an answer.
 */
function askedText(f, unmatched) {
  const picked = (name) => $('#cat-' + name).selectedOptions[0].text.toLowerCase();
  const height = [f.heightMin && 'from ' + f.heightMin, f.heightMax && 'up to ' + f.heightMax]
    .filter(Boolean).join(' ');
  const set = [f.q, f.growthForm && picked('growthForm'), f.kind && picked('kind'),
               f.temp && 'survives ' + f.temp + ' °C', height && height + ' cm',
               f.ph && 'pH ' + f.ph,
               ...Object.keys(CATALOG_USES).map((name) =>
                 f[name] && CATALOG_USES[name].toLowerCase() + ' ' + picked(name)),
               f.aquatic && 'aquatic', f.drought && 'little water'].filter(Boolean);
  return [set.length ? 'Searching for: ' + set.join(' · ') + '.' : '',
          unmatched.length ? 'The catalogue can’t filter by: ' + unmatched.join(', ') + '.' : '']
    .filter(Boolean).join(' ');
}

async function askCatalog() {
  const question = $('#cat-ask').value.trim();
  if (!question || $('#cat-ask-go').disabled) return;

  forgetAsked();
  const mine = askRun;
  $('#cat-ask-go').disabled = true;
  drawAsked('Asking…');

  let answer;
  try {
    answer = await catalogRequest('/ask?q=' + encodeURIComponent(question), ASK_WAIT);
  } catch (e) {
    if (mine !== askRun) return;
    $('#cat-ask-go').disabled = false;
    return drawAsked('Cannot ask — ' + e.message + '.', true);
  }
  if (mine !== askRun) return;
  $('#cat-ask-go').disabled = false;

  // Nothing to search by leaves the form, and the list under it, as they were.
  if (!Object.keys(answer.filters).length) {
    return drawAsked(askedText({}, answer.unmatched) || 'Nothing there to search by.');
  }

  // A new question starts from a clean form: it says what is wanted, not what
  // to change about the last search.
  $('#cat-q').value = answer.filters.q || '';
  for (const name of Object.keys(CATALOG_FIELDS)) {
    const value = answer.filters[name] || '';
    const node = $('#cat-' + name);
    if (CATALOG_FIELDS[name] === 'check') node.checked = value === '1';
    else node.value = value;
  }
  catalogAsked = answer.unmatched;
  catalogPage = 0;
  // Not from another page: the form is set, and coming back to the catalogue
  // searches with it.
  if (!$('#view-catalog').hidden) queueCatalogSearch(0);
}

/**
 * Why a filter found nothing, in the catalogue's own terms.
 *
 * Four entries in five record no temperature at all, and that is a fact about
 * an encyclopedia rather than about the search — worth saying, or the tool
 * looks broken every time it is asked something reasonable.
 */
function noMatchReason(doc, filters) {
  const cover = doc.coverage || {};
  const said = [];
  const note = (asked, n, what) => {
    if (!asked || typeof n !== 'number') return;
    // A count of nought is the most useful answer of the lot — it is what the
    // Wikipedia-only build has to say about every rating — so it is spelled
    // out rather than dropped for being falsy.
    said.push((n ? 'only ' + n : 'none') + ' ' + what);
  };

  note(filters.temp, cover.temp, 'record a temperature');
  note(filters.ph, cover.ph, 'record a soil pH');
  note(filters.heightMin || filters.heightMax, cover.height, 'record a height');
  note(filters.growthForm, cover.form, 'record a growth form');
  note(filters.kind, cover.light, 'record the kind of light');
  note(filters.aquatic, cover.aquatic, 'are marked aquatic');
  note(filters.drought, cover.drought, 'are recorded as drought tolerant');
  note(filters.pfaf, cover.pfaf, 'have a pfaf.org page behind them');

  // Each of the three uses asks one of two questions. Asked as a rating they
  // all draw on the same 7,161 entries, so the three would repeat each other
  // word for word; the Set below is what keeps that to one sentence.
  for (const name of Object.keys(CATALOG_USES)) {
    const asked = filters[name];
    if (!asked) continue;
    if (asked === 'mentioned') {
      note(true, cover[name], 'are marked ' + CATALOG_USES[name].toLowerCase());
    } else {
      note(true, cover['rated' + name[0].toUpperCase() + name.slice(1)],
           'carry a pfaf.org rating');
    }
  }

  const kept = [...new Set(said)];
  if (!kept.length || !cover.total) return '';
  const last = kept.pop();
  const list = kept.length ? kept.join(', ') + ' and ' + last : last;
  return 'Of the ' + cover.total + ' entries, ' + list + '.';
}

function drawCatalog(doc, filters) {
  const list = $('#cat-list');
  list.textContent = '';
  for (const entry of doc.results) list.appendChild(catalogRow(entry));

  $('#cat-ask-box').hidden = !doc.ask;
  $('#cat-error').hidden = true;
  $('#cat-error').textContent = '';

  const shown = doc.results.length;
  const count = $('#cat-count');
  count.hidden = shown === 0;
  // The whole answer, not the page: "7,161 entries" is what the search found,
  // and the pager underneath says which twentieth of it you are reading. It
  // used to say "showing the first 60" as well, because the other 7,101 could
  // not be reached at all; they can now, so the apology has gone with them.
  count.textContent = doc.total + (doc.total === 1 ? ' entry' : ' entries');

  // Both figures come off the reply rather than being assumed here: the page
  // size is the server's to choose, and reading it back is what lets this draw
  // "page 3 of 359" without knowing what a page holds.
  catalogPage = doc.page || 0;
  const pages = Math.max(1, Math.ceil(doc.total / (doc.limit || shown || 1)));
  drawPager($('#cat-pager'), pages, catalogPage, (n) => {
    // A new page starts at its first row.
    toTop('catalog');
    runCatalogSearch(n);
  });
  catalogDrawn = true;
  markOpen('catalog', false);

  const empty = $('#cat-empty');
  empty.hidden = shown > 0;
  if (!shown) {
    empty.textContent = 'Nothing matches.';
    const why = noMatchReason(doc, filters);
    if (why) {
      const line = document.createElement('span');
      line.textContent = why;
      empty.appendChild(document.createElement('br'));
      empty.appendChild(line);
    }
  }
}

function drawCatalogProblem(err) {
  catalogDrawn = false;
  $('#cat-list').textContent = '';
  $('#cat-count').hidden = true;
  $('#cat-count').textContent = '';
  // The rows are gone, so the pager under them has nothing left to page
  // through — and Next on a search that just failed would only fail again.
  $('#cat-pager').hidden = true;
  $('#cat-pager').textContent = '';

  // A complaint about what was typed belongs under the boxes; anything else is
  // about the Pi, and belongs where the results would have been.
  const mistyped = err.status === 400;
  $('#cat-error').hidden = !mistyped;
  $('#cat-error').textContent = mistyped ? err.message : '';

  // Which means it is inside the panel, and the panel may well be shut — only
  // the four typed figures can draw a complaint, and every one of them lives
  // in there. Open it rather than print the message where nobody can see it.
  if (mistyped && $('#cat-filters').hidden) {
    $('#cat-filters').hidden = false;
    drawCatalogControls(catalogFilters());
  }

  const empty = $('#cat-empty');
  empty.hidden = mistyped;
  empty.textContent = mistyped ? '' : 'Cannot search the catalogue — ' + err.message + '.';
}

function catalogRow(entry) {
  const li = document.createElement('li');

  const a = document.createElement('a');
  a.href = '#/c/' + encodeURIComponent(entry.pageId);

  const text = document.createElement('div');
  text.className = 'text';

  const name = document.createElement('div');
  name.className = 'name';
  name.textContent = entry.title;
  text.appendChild(name);

  const ph = phText(entry);
  // Height leads: the line is one truncated row and a plant that records its
  // temperature band, its limits and its light fills that on a phone before
  // it gets to the end. Of the facts here it is the shortest and the one you
  // can act on without reading the rest — it either fits the shelf or it does
  // not — so it is the one that has to survive the ellipsis.
  const summary = [heightText(entry), tempText(entry), ph && 'pH ' + ph,
                   catalogLightText(entry), humidityText(entry)]
                  .filter(Boolean).join(' · ');

  const row = document.createElement('div');
  row.className = 'flags';
  const marks = fillMarks(row, entry);

  const sub = document.createElement('div');
  sub.className = 'sub';
  // "A name only" would be a lie on a row that is carrying a mark or two.
  sub.textContent = summary ||
    (marks.length ? '' : 'A name only — no figures recorded');
  text.appendChild(sub);
  if (marks.length) text.appendChild(row);

  a.appendChild(text);
  // At the far end rather than leading, as a plant's own photo does: a third
  // of the catalogue has none, and a photo in front would set every name that
  // has one further in than the names either side of it.
  if (entry.thumb) {
    const thumb = document.createElement('img');
    thumb.className = 'thumb';
    thumb.src = entry.thumb;
    thumb.alt = '';
    thumb.loading = 'lazy';
    a.appendChild(thumb);
  }
  li.appendChild(a);
  return li;
}

function renderCatalog() {
  // The boxes are left exactly as they were: coming back from an entry should
  // land on the search that found it, not on a blank form — and on the page of
  // it you were reading, which is what the second argument carries.
  queueCatalogSearch(0, catalogPage);
  entryRun++;                    // an entry still loading is no longer wanted
  show('catalog', 'Catalogue');
}

/**
 * The search beside an open entry. It is left as it stands, because moving
 * from one entry to the next has not changed what was asked for, and is run
 * only where there is nothing to leave: an entry opened from a species, or
 * from an address typed in.
 */
function drawCatalogBeside() {
  paneTitle('catalog', 'Catalogue');
  if (catalogDrawn) return;
  catalogDrawn = true;
  queueCatalogSearch(0, catalogPage);
}

/* ---------- one entry ---------- */

async function renderCatalogEntry(pageId) {
  show('catalog-detail', 'Catalogue');

  const fields = ['#c-title', '#c-binomial', '#c-temp', '#c-humidity', '#c-ph',
                  '#c-moisture', '#c-light', '#c-height', '#c-leaf', '#c-form',
                  '#c-family', '#c-zone', '#c-drought', '#c-weedy', '#c-flags',
                  '#c-ratings', '#c-uses', '#c-notes', '#c-lead', '#c-meta'];
  for (const sel of fields) $(sel).textContent = '';
  showPhotos($('#c-photo'), [], '');

  $('#c-add').textContent = 'Add as a species';

  const mine = ++entryRun;
  let entry;
  try {
    entry = await catalogRequest('/' + encodeURIComponent(pageId));
  } catch (e) {
    if (mine !== entryRun) return;
    $('#c-title').textContent = 'Cannot open this entry';
    $('#c-binomial').textContent = e.message + '.';
    return;
  }
  if (mine !== entryRun) return;

  // Its photos across the page, at the 320 px they were cut for this rather
  // than the 160 px thumbnail the list shows.
  showPhotos($('#c-photo'), entry.photos || [], entry.title);

  $('#c-title').textContent = entry.title;
  $('#c-binomial').textContent =
    [entry.binomial !== entry.title ? entry.binomial : '', entry.genus]
      .filter(Boolean).join(' · ');

  fill($('#c-temp'), tempText(entry), 'Not recorded');
  // A minimum read off a hardiness zone is a coarser figure than one an editor
  // wrote in a sentence, and 6,525 of the entries have one.
  const zoned = $('#c-temp-from');
  zoned.hidden = !entry.fromZone;
  zoned.textContent = entry.fromZone ? 'from a zone' : '';

  fill($('#c-humidity'), humidityText(entry), 'Not recorded');
  const ph = phText(entry);
  fill($('#c-ph'), ph && 'pH ' + ph, 'Not recorded');
  // The same warning, for the same reason. pfaf.org states soil as named
  // bands rather than numbers and edibleplantdb.org repeats those bands in
  // prose, so 7,480 of the 7,895 entries that carry a pH carry the edges of a
  // band somebody named — 6.0-8.5 is "mildly acid to mildly alkaline" and not
  // a figure anyone measured. There are seven such pairs in the whole
  // catalogue against 115 written out by hand, which is the shape of a
  // vocabulary rather than of a measurement.
  const banded = $('#c-ph-from');
  banded.hidden = !entry.phFromBands;
  banded.textContent = entry.phFromBands ? 'from soil bands' : '';
  // pfaf.org's phrase for the soil it wants, one of the six in MOISTURE.
  fill($('#c-moisture'), moistureText(entry), 'Not recorded');
  fill($('#c-light'), catalogLightText(entry), 'Not recorded');
  fill($('#c-height'), heightText(entry), 'Not recorded');
  fill($('#c-leaf'), leafText(entry), 'Not recorded');
  fill($('#c-form'), sentenceCase(entry.growthForm), 'Not recorded');
  fill($('#c-family'), entry.family, 'Not recorded');
  fill($('#c-zone'), entry.zone && 'Zone ' + entry.zone, 'Not recorded');

  // The two three-state ones, and the third state is why they are facts here
  // rather than pills beside the marks. A mark is only ever "somebody said
  // so"; these can also say "somebody looked and did not" — the server sends
  // `false` for that and sends nothing at all where no pfaf.org page exists,
  // so an absent field falls through to "Not recorded" like every fact above.
  fill($('#c-drought'), boolText(entry.droughtTolerant, 'Tolerant', 'Not tolerant'),
       'Not recorded');
  fill($('#c-weedy'), boolText(entry.weedy, 'Yes', 'No'), 'Not recorded');

  // The paragraph is not always a recipe: 23 entries carry one with neither
  // flag set, because what the article had to say was a warning. Those are
  // worth reading more than the rest, so an unmarked entry still shows it.
  const marks = fillMarks($('#c-flags'), entry);
  $('#c-flags').hidden = !marks.length;
  const rated = fillRatings($('#c-ratings'), entry);
  const uses = $('#c-uses');
  uses.hidden = !entry.uses && (marks.length > 0 || rated);
  fill(uses, entry.uses, 'Nothing recorded');

  fill($('#c-notes'), entry.notes, 'Nothing quotable in the article');
  fill($('#c-lead'), entry.lead, 'No lead stored');
  // A page id is Wikipedia's, so a plant whose figures came from no article
  // cannot have one — `plants_db --promote` gives those a negative id precisely
  // because a key that is obviously not a page id cannot collide with a real
  // one. Naming it would be a lie, so it is not named.
  const article = entry.pageId > 0;
  $('#c-meta').textContent = [article ? 'Wikipedia page ' + entry.pageId : '',
                              CATALOG_SOURCE[entry.source],
                              entry.wikiUrl ? '' : 'no Wikipedia article',
                              aliasText(entry)]
                             .filter(Boolean).join(' · ');

  // The link is a column of its own rather than built from the id, because
  // most of those negative ids have an article after all: plants_db matched
  // 6,616 of them to one by name, and their lead is that article's too. A
  // `genus` or `species` match is an article about something broader than
  // this plant, so the button says so rather than promising the plant itself.
  const wiki = $('#c-wiki');
  wiki.hidden = !entry.wikiUrl;
  wiki.href = entry.wikiUrl || '#';
  wiki.textContent = entry.wikiMatch === 'genus' ? 'Open the genus on Wikipedia'
    : entry.wikiMatch === 'species' ? 'Open the species on Wikipedia'
    : 'Open on Wikipedia';

  // The way out of the catalogue and into your own records. It says which
  // species it would fill, because filling one you already keep is the common
  // case and silently editing it would be a surprise.
  const existing = speciesForEntry(entry);
  const add = $('#c-add');
  add.href = '#/s/from/' + encodeURIComponent(entry.pageId);
  add.textContent = existing ? 'Fill in ' + existing.name : 'Add as a species';
}

