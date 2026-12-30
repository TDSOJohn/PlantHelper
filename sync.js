'use strict';

/* =========================================================================
   Sync

   The server merges whatever we send with whatever it already has, so there
   are no conflicts to resolve here and no revision to keep track of: send the
   local list, adopt the list that comes back.

   What does need care is the time in between. The list goes on being edited
   while a reply is on its way, and that reply knows nothing about it.
   ========================================================================= */

/** Union of two lists by id; the most recently updated copy of each wins. */
function merge(local, remote) {
  const out = new Map();
  for (const p of remote.concat(local)) {
    if (!p || !p.id) continue;
    const seen = out.get(p.id);
    if (!seen || (p.updatedAt || '') >= (seen.updatedAt || '')) out.set(p.id, p);
  }
  return Array.from(out.values());
}

/** Order-independent fingerprint, to tell whether two lists say the same thing. */
const signature = (list) =>
  list.map((p) => p.id + ':' + (p.updatedAt || '') + (p.deletedAt ? ':x' : ''))
      .sort()
      .join('|');

/** A server too old to know about a list simply does not mention it. */
const remoteList = (doc, key) => (Array.isArray(doc[key]) ? doc[key] : []);

async function request(method, payload) {
  const options = { method: method, cache: 'no-store', headers: { Accept: 'application/json' } };
  if (payload) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(payload);
  }
  if (typeof AbortSignal !== 'undefined' && AbortSignal.timeout) {
    options.signal = AbortSignal.timeout(TIMEOUT);
  }

  let res;
  try {
    res = await fetch(API, options);
  } catch (e) {
    throw new Error(e.name === 'TimeoutError' ? 'the server did not answer' : 'no connection');
  }

  if (!res.ok) {
    let detail = '';
    try {
      detail = (await res.json()).error || '';
    } catch (e) { /* not JSON */ }
    throw new Error(detail || ('the server returned ' + res.status));
  }

  const doc = await res.json();
  if (!doc || !Array.isArray(doc.plants)) throw new Error('unexpected reply from the server');
  return doc;
}

/**
 * Take the server's list as ours, keeping the objects we already had.
 *
 * An open form holds the record it is editing, and a photo on its way up the
 * plant it is of. Swapping in the server's copies would leave both of them
 * writing to a record that is no longer in any list.
 */
function adopt(mine, theirs) {
  const held = new Map(mine.map((record) => [record.id, record]));
  return theirs.map((record) => {
    const own = held.get(record.id);
    if (!own || own === record) return record;
    for (const key of Object.keys(own)) {
      if (!(key in record)) delete own[key];
    }
    return Object.assign(own, record);
  });
}

let syncing = false;
let edits = 0;                   // how many times `commit` has run

async function sync(quiet) {
  if (syncing) return;           // whatever is new goes in the next one, below
  syncing = true;
  let sent = edits;              // the edits the server has been told about
  if (!quiet) setStatus('Syncing…', false, true);

  try {
    let doc;
    if (dirty) {
      doc = await request('PUT', { plants: plants, species: species, sowings: sowings });
    } else {
      doc = await request('GET');
      sent = edits;              // the merge below takes in any made meanwhile
      // Nothing of ours is missing in the usual case; push only if it is.
      const mergedPlants = merge(plants, doc.plants);
      const mergedSpecies = merge(species, remoteList(doc, 'species'));
      const mergedSowings = merge(sowings, remoteList(doc, 'sowings'));
      if (signature(mergedPlants) !== signature(doc.plants) ||
          signature(mergedSpecies) !== signature(remoteList(doc, 'species')) ||
          signature(mergedSowings) !== signature(remoteList(doc, 'sowings'))) {
        doc = await request('PUT', { plants: mergedPlants, species: mergedSpecies,
                                     sowings: mergedSowings });
      }
    }

    // Ticking down Today's list is an edit every half second, and on a slow
    // connection several land before the first is answered. The reply is older
    // than those, so it is merged with them rather than put in their place, and
    // they stay marked as unsent until a sync has carried them.
    const missed = edits !== sent;
    const take = (mine, theirs) => adopt(mine, missed ? merge(mine, theirs) : theirs);
    plants = take(plants, doc.plants);
    species = take(species, remoteList(doc, 'species'));
    sowings = take(sowings, remoteList(doc, 'sowings'));
    indexSpecies();
    persist();
    dirty = missed;
    write(K_DIRTY, dirty);
    lastSync = new Date();
    lastError = '';
    refresh();
    setStatus(quiet ? '' : 'Synced', false);
  } catch (e) {
    lastError = e.message;
    setStatus('Not synced (' + e.message + ') — your changes are saved on this device.', true, true);
  } finally {
    syncing = false;
    if (route() === '/settings') renderSettings();
    // Their own turn: `commit` asked for a sync and was turned away, because
    // this one was running. Failed or not, or an edit made while the server
    // was timing out would be the only kind that is never tried.
    if (edits !== sent) sync(true);
  }
}

/** Every change goes through here: save locally first, then try to sync. */
function commit() {
  indexSpecies();
  persist();
  edits++;
  dirty = true;
  write(K_DIRTY, true);
  refresh();
  sync(true);
}

/* =========================================================================
   Photos

   Resized to a 512x512 JPEG in the browser before upload: the Pi never has to
   decode a 4 MB phone photo, and nothing extra has to be installed on it. The
   file itself lives on the server, not in plants.json — a few dozen base64
   photos would blow past the ~5 MB localStorage quota and be re-sent on every
   sync. The plant record only carries `photo`, a version stamp used to bust
   the image cache when a photo is replaced.
   ========================================================================= */

const photoEndpoint = (id) =>
  new URL('api/photo/' + encodeURIComponent(id), document.baseURI).href;

const photoSrc = (plant) =>
  new URL('photos/' + encodeURIComponent(plant.id) + '.jpg?v=' +
          encodeURIComponent(plant.photo), document.baseURI).href;

/** Centre-cropped square JPEG, with EXIF rotation honoured. */
async function squareJpeg(file, size) {
  let bitmap = null;
  let objectUrl = '';
  let source;

  if (typeof createImageBitmap === 'function') {
    try {
      bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      source = bitmap;
    } catch (e) {
      bitmap = null;    // older Safari, or a format it cannot decode this way
    }
  }

  if (!source) {
    objectUrl = URL.createObjectURL(file);
    source = await new Promise((resolve, reject) => {
      const img = document.createElement('img');
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('the browser cannot read that image'));
      img.src = objectUrl;
    });
  }

  try {
    const width = source.width || source.naturalWidth;
    const height = source.height || source.naturalHeight;
    if (!width || !height) throw new Error('the image has no size');

    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, size, size);

    const side = Math.min(width, height);
    ctx.drawImage(source, (width - side) / 2, (height - side) / 2, side, side, 0, 0, size, size);

    return await new Promise((resolve, reject) => {
      canvas.toBlob(
        (blob) => blob ? resolve(blob) : reject(new Error('could not encode a JPEG')),
        'image/jpeg', PHOTO_QUALITY);
    });
  } finally {
    if (bitmap && bitmap.close) bitmap.close();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

async function attachPhoto(id, file) {
  const plant = plants.find((x) => x.id === id && !x.deletedAt);
  if (!plant || !file) return;

  setStatus('Preparing photo…', false, true);

  let blob;
  try {
    blob = await squareJpeg(file, PHOTO_SIZE);
  } catch (e) {
    setStatus('Could not use that image: ' + e.message, true, true);
    return;
  }

  setStatus('Uploading photo…', false, true);
  try {
    const res = await fetch(photoEndpoint(id), {
      method: 'PUT',
      cache: 'no-store',
      headers: { 'Content-Type': 'image/jpeg' },
      body: blob
    });
    if (!res.ok) {
      let detail = '';
      try {
        detail = (await res.json()).error || '';
      } catch (err) { /* not JSON */ }
      throw new Error(detail || ('the server returned ' + res.status));
    }
  } catch (e) {
    // Photos go straight to the server — there is no offline queue for them.
    setStatus('Photo not saved (' + (e.message || 'no connection') +
              '). Photos need the server, so try again at home.', true, true);
    return;
  }

  plant.photo = new Date().toISOString();
  plant.updatedAt = plant.photo;
  commit();
  setStatus('Photo saved', false);
}

async function removePhoto(id) {
  const plant = plants.find((x) => x.id === id && !x.deletedAt);
  if (!plant) return;
  if (!confirm('Remove the photo of “' + plant.name + '”?')) return;

  try {
    await fetch(photoEndpoint(id), { method: 'DELETE', cache: 'no-store' });
  } catch (e) {
    // The record is what matters; a stray file on the Pi is harmless.
  }

  delete plant.photo;
  plant.updatedAt = new Date().toISOString();
  commit();
}

function markWatered(id) {
  markWateredAll([id]);
}

/**
 * Tick off several plants at once.
 *
 * One `commit`, not one per plant: commit writes localStorage and starts a
 * sync, and four of those for one tap on one watering can is three too many.
 * The same instant goes on every one of them, which is also what makes them
 * carry on falling due together afterwards.
 */
function markWateredAll(ids) {
  const today = todayKey();
  const now = new Date().toISOString();
  let touched = false;

  for (const id of ids) {
    const p = plants.find((x) => x.id === id && !x.deletedAt);
    if (!p) continue;
    p.lastWatered = today;
    p.updatedAt = now;
    touched = true;
  }

  if (touched) commit();
}

