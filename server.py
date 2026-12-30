#!/usr/bin/env python3
"""
Plants — a small LAN-only server for the plant database.

Serves the static page, one JSON endpoint and the plant photos:

    GET    /api/plants        ->  {"version": 3, "updatedAt": "...",
                                   "species": [...], "plants": [...],
                                   "sowings": [...]}
    PUT    /api/plants        <-  {"species": [...], "plants": [...],
                                   "sowings": [...]}
    PUT    /api/photo/<id>    <-  raw JPEG bytes (the browser resizes to 512x512)
    DELETE /api/photo/<id>
    GET    /photos/<id>.jpg
    GET    /api/catalog?q=&temp=&ph=&heightMin=&heightMax=&kind=&growthForm=
                        &aquatic=&drought=&pfaf=&edible=&medicinal=&otherUses=&page=
                              ->  the reference catalogue, one page at a time
    GET    /api/catalog/ask?q=              ->  a request in plain words, as
                                               filters for the search above
    GET    /api/catalog/<pageId>            ->  one entry in full
    GET    /api/catalog/<pageId>/thumb?v=   ->  its photo, a 160 px JPEG
                                               (no v: a redirect to the one with it)
    GET    /api/catalog/<pageId>/photo/<rank>?v=  ->  one of its photos, 320 px

A PUT to /api/plants is *merged* with what is already on disk rather than
replacing it, so two phones that were both edited offline can sync in any order
without losing an edit. Species, plants and sowings are three lists of the same
shape and are merged the same way; any of them may be omitted by an older
client, in which case what is on disk is kept. Writes are atomic and a snapshot
is kept once a day, because SD cards and power cuts do not mix.

Standard library only — nothing to install on the Pi beyond Python itself.
"""

import argparse
import http.client
import json
import os
import re
import shutil
import sqlite3
import tempfile
import threading
import urllib.parse
from datetime import datetime, timezone
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

API_PATH = "/api/plants"
PHOTO_API = re.compile(r"^/api/photo/([A-Za-z0-9_-]{1,64})$")
PHOTO_FILE = re.compile(r"^/photos/([A-Za-z0-9_-]{1,64})\.jpg$")
# The id is Wikipedia's page id, and the 9,179 plants it has no article for
# carry a negative one instead — see `Catalog` below. A minus sign is part of
# the key, so the route has to accept it or those entries cannot be opened.
CATALOG_API = re.compile(r"^/api/catalog(?:/(-?[0-9]{1,12}))?$")
CATALOG_ASK = "/api/catalog/ask"
CATALOG_THUMB = re.compile(r"^/api/catalog/(-?[0-9]{1,12})/thumb$")
CATALOG_PHOTO = re.compile(r"^/api/catalog/(-?[0-9]{1,12})/photo/([0-9]{1,3})$")

# What a plant id has to look like before it is turned into a file name. The
# two routes above get this from their own patterns; the sweep below needs it
# because the ids it works from come out of the request body, where "../.." is
# just as easy to write as anything else.
SAFE_ID = re.compile(r"^[A-Za-z0-9_-]{1,64}$")

MAX_BODY = 4 * 1024 * 1024        # a plant list will never come close
MAX_PHOTO = 2 * 1024 * 1024       # a 512x512 JPEG is ~50 kB
BACKUP_KEEP = 30                  # daily snapshots to retain
HIDDEN = ("/data", "/backups")    # never served as static files
CATALOG_LIMIT = 20                # rows on one page of a search

# Three builds of the catalogue, looked for in this order. Two are mined from
# Wikipedia *and* pfaf.org *and* edibleplantdb.org and cannot be
# redistributed, so neither is in the repo: plants.export.sqlite is the one
# that gets deployed, and plants.full.sqlite is the same catalogue with the
# raw pages of both crawls still in it, which nothing here reads. The
# Wikipedia-only build is in the repo and is what a fresh clone falls back to.
# See "Three catalogues" in the README. All three carry every column read
# below, so everything here reads whichever it is given without knowing which
# it got.
CATALOG_NAMES = ("plants.export.sqlite", "plants.full.sqlite", "plants.sqlite")
# The catalogue's photos, looked for beside whichever build was picked. Not in
# the repo either: most are CC BY-NC. See `Thumbs` below.
THUMBS_NAME = "plants.thumbs.sqlite"

_lock = threading.Lock()


def now_iso():
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def merge(current, incoming):
    """Union by id; the most recently updated copy of each record wins.

    Ties go to `incoming`, and deletes are tombstones (a record with a
    `deletedAt`), so a stale device cannot resurrect something you deleted.

    Nothing here is specific to plants: species and sowing records carry the
    same id, updatedAt and deletedAt fields, and are merged by the same call.
    """
    out = {}
    for record in list(current) + list(incoming):
        if not isinstance(record, dict):
            continue
        rid = record.get("id")
        if not isinstance(rid, str) or not rid:
            continue
        seen = out.get(rid)
        if seen is None or str(record.get("updatedAt") or "") >= str(seen.get("updatedAt") or ""):
            out[rid] = record
    return list(out.values())


class Store:
    """The plant list as a single JSON file, plus one JPEG per plant."""

    def __init__(self, path):
        self.path = os.path.abspath(path)
        self.dir = os.path.dirname(self.path)
        self.backup_dir = os.path.join(self.dir, "backups")
        self.photo_dir = os.path.join(self.dir, "photos")
        os.makedirs(self.dir, exist_ok=True)

    # ---------- the plant list ----------

    def load(self):
        try:
            with open(self.path, "r", encoding="utf-8") as handle:
                doc = json.load(handle)
        except FileNotFoundError:
            return {"version": 3, "updatedAt": None,
                    "species": [], "plants": [], "sowings": []}

        if isinstance(doc, list):          # tolerate a bare array
            doc = {"plants": doc}
        plants = doc.get("plants")
        species = doc.get("species")       # absent in a file written before v2
        sowings = doc.get("sowings")       # absent in a file written before v3
        return {
            "version": 3,
            "updatedAt": doc.get("updatedAt"),
            "species": species if isinstance(species, list) else [],
            "plants": plants if isinstance(plants, list) else [],
            "sowings": sowings if isinstance(sowings, list) else [],
        }

    def save(self, plants, species, sowings):
        doc = {"version": 3, "updatedAt": now_iso(),
               "species": species, "plants": plants, "sowings": sowings}
        text = json.dumps(doc, indent=2, ensure_ascii=False) + "\n"
        self._snapshot()
        self._atomic_write(self.path, text.encode("utf-8"))
        return doc

    # ---------- photos ----------

    def photo_path(self, plant_id):
        return os.path.join(self.photo_dir, plant_id + ".jpg")

    def save_photo(self, plant_id, data):
        os.makedirs(self.photo_dir, exist_ok=True)
        self._atomic_write(self.photo_path(plant_id), data)

    def delete_photo(self, plant_id):
        try:
            os.unlink(self.photo_path(plant_id))
            return True
        except FileNotFoundError:
            return False

    def sweep_photos(self, plants):
        """Drop the photo of every plant that is now a tombstone.

        The browser fires a DELETE of its own when you delete a plant, but it
        is fire-and-forget: if the Pi is unreachable at that moment, or the
        phone was offline, the JPEG is left behind with nothing referencing it
        and nothing to retry. A `deletedAt` is final — tombstones exist so an
        offline phone cannot resurrect a plant — so the file is unreferenced
        for good, and the tombstone always reaches the server eventually.

        Returns the number of files removed.
        """
        removed = 0
        for plant in plants:
            if not isinstance(plant, dict) or not plant.get("deletedAt"):
                continue
            plant_id = plant.get("id")
            if not isinstance(plant_id, str) or not SAFE_ID.match(plant_id):
                continue
            try:
                if self.delete_photo(plant_id):
                    removed += 1
            except OSError:
                pass          # a stray file is not worth failing a sync over
        return removed

    # ---------- disk ----------

    def _atomic_write(self, path, data):
        """Write to a temp file in the same directory, fsync, then rename over
        the original: a power cut leaves either the old file or the new one,
        never a half-written one."""
        directory = os.path.dirname(path)
        fd, tmp = tempfile.mkstemp(dir=directory, prefix=".tmp-", suffix=".part")
        try:
            with os.fdopen(fd, "wb") as handle:
                handle.write(data)
                handle.flush()
                os.fsync(handle.fileno())
            os.replace(tmp, path)
        except BaseException:
            if os.path.exists(tmp):
                os.unlink(tmp)
            raise

        dir_fd = os.open(directory, os.O_RDONLY)
        try:
            os.fsync(dir_fd)
        finally:
            os.close(dir_fd)

    def _snapshot(self):
        """Keep one copy of the plant list per day, pruned to BACKUP_KEEP days."""
        if not os.path.exists(self.path):
            return
        os.makedirs(self.backup_dir, exist_ok=True)
        dest = os.path.join(self.backup_dir, "plants-%s.json" % datetime.now().strftime("%Y-%m-%d"))
        if os.path.exists(dest):
            return
        shutil.copy2(self.path, dest)

        kept = sorted(f for f in os.listdir(self.backup_dir) if f.endswith(".json"))
        for stale in kept[:-BACKUP_KEEP]:
            os.unlink(os.path.join(self.backup_dir, stale))


def like_escape(text):
    """% and _ are LIKE wildcards; a name typed with either should match itself."""
    return text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


class Catalog:
    """The reference catalogue: 14,244 species built by ../plants_db.

    Three sources behind those rows, in the seven combinations that `source`
    names per row. 5,065 are an English Wikipedia article, 7,161 have a
    pfaf.org page — which states soil, shade and hardiness outright where an
    encyclopedia had to be mined for them — and 3,666 have a page on
    edibleplantdb.org, an aggregate whose own figures mostly restate pfaf's
    and whose worth here is the tail it adds: 3,150 plants neither of the
    other two lists, and 28,374 synonyms that make the other rows findable
    under the names they used to have.

    3,581 rows are Wikipedia alone, 5,914 pfaf.org alone and 3,150
    edibleplantdb.org alone; the remaining 1,599 are two or three of them
    agreeing on the same plant. There were 105 more until ../plants_db
    found them to be a pfaf.org plant listed again under an old name and
    merged each into the entry it duplicated, its names becoming aliases.

    The 9,179 not mined from an article carry a *negative* `page_id`. The
    column is Wikipedia's page id and they have none, so ../plants_db hands
    them a key that obviously is not
    one rather than inventing a number a future dump could collide with. It is
    a valid key everywhere here — `CATALOG_API` accepts the minus sign — and it
    is not what links an entry to Wikipedia: `wiki_url` is. A later pass matched
    6,616 of those 9,179 to an article by name, so a link built out of
    `page_id` would leave every one of them out.

    Read-only, and deliberately not part of plants.json. It is the opposite
    kind of data: nobody edits it, it is rebuilt from scratch whenever the
    sources are re-mined, and losing it costs a rebuild rather than a plant.
    Keeping it out of the document also keeps the document syncable — a phone
    holds the whole of plants.json offline, and would not want an encyclopedia
    on top.

    Nothing here writes. The file is opened read-only and never through the
    static file server either: /data is in HIDDEN.

    Queries are `SELECT *` and pick columns out by name, so a column added or
    renamed upstream costs nothing here unless it is one of the names below —
    and then it is a KeyError on the first request rather than a startup
    failure. `section_name` is not among them: it says which heading a figure
    was read from, which is provenance for the extractor rather than anything
    to show.

    Every build carries every column read here, including the nine pfaf.org
    added and the two naming a Wikipedia article. The Wikipedia-only one leaves
    the nine empty rather than omitting them, so there is one shape to read and
    no build to special-case. The two full builds carry one column beyond that
    — `epdb_filled`, which records what the edibleplantdb.org pass wrote so a
    later run can take it back — and nothing here reads it, which is why an
    extra column costs nothing.
    """

    # What a filter may ask about. Three shapes for the numbers, because the
    # data has three.
    #
    # BANDS: the recorded range has to cover the figure, with an unrecorded end
    # treated as open. Right for pH, where 7,854 of the 7,895 entries that
    # record one record both ends — pfaf.org's soil bands always give two,
    # because two ends is what a band is, and edibleplantdb.org restates the
    # same bands in prose. That is also the warning in the page's own hint:
    # 6,352 of those ranges are the single band 6.0–8.5, so asking for pH 6.5
    # keeps 7,782 of the 7,895 and a pH question throws away almost nothing it
    # can see. It is the widest filter here and the least informative, and the
    # two go together: the two promotions took the column from 1,278 rows to
    # 7,895 by reading words off pages, and words are not measurements. Only
    # the extremes still bite — pH 5.0 leaves 142.
    #
    # AT_MOST / AT_LEAST: one recorded figure has to be at or below — or at or
    # above — the number typed.
    #
    #   temp       the coldest it is known to take. A floor rather than a band
    #              because 6,931 entries say how cold a plant goes and 96 how
    #              hot: asked as a band, "survives 45 °C" matches 6,844 of
    #              them — every plant whose ceiling simply nobody wrote down.
    #              That is a count of what the sources are missing, dressed up
    #              as an answer. Each source widens the gap rather than
    #              closing it: hardiness is the one end a plant database
    #              states, and the other end still nobody does. Of the 5,068
    #              plants not mined from an article that record a temperature
    #              at all, 5,050 record only a floor.
    #   heightMin  both ends of the height question, and both bound the same
    #   heightMax  figure: the tallest it is known to get, which is the maximum
    #              where one was recorded and the minimum otherwise. A single
    #              figure is written three ways — pfaf.org's one height as both
    #              ends, an article's "growing to 2 m tall" as a minimum alone,
    #              and now and then a maximum alone — and max-or-min reads all
    #              three alike. Bounding one figure from both sides rather than
    #              comparing the two recorded ends is what makes the pair
    #              explicable in a line — and it is the right reading: a plant
    #              recorded at 1–3 m does reach 2 m, so it answers "at least
    #              2 m". Height is among the best-covered figures in the
    #              catalogue (9,086 entries) and the most evenly spread, from
    #              under 15 cm to over 30 m, which is why it is worth asking
    #              from both ends: 2,371 entries are over 5 m, and "no taller
    #              than" alone could never ask for those.
    BANDS = {
        "ph": ("ph_min", "ph_max"),
        "humidity": ("humidity_min", "humidity_max"),
    }
    AT_MOST = {
        "temp": "COALESCE(temp_abs_min, temp_avg_min)",
        "heightMax": "COALESCE(height_max_cm, height_min_cm)",
    }
    AT_LEAST = {
        "heightMin": "COALESCE(height_max_cm, height_min_cm)",
    }

    # Yes-or-no, and only yes is worth asking. The flags are set from what an
    # article commits to, so a 0 means nobody wrote it down rather than that
    # the plant is inedible or dry-footed: "the ones marked edible" is a
    # question this data can answer, "the ones that are not" is not.
    #
    # These three are also what an entry shows as marks, which is why all
    # three are here where only `aquatic` is still asked about as a flag: the
    # other two are asked about through USES below, which can say more.
    FLAGS = {"edible": "edible", "aquatic": "aquatic", "otherUses": "other_uses"}

    # The three kinds of usefulness, each asked about in one of two ways.
    #
    # A flag and a rating are different claims. The flag is only that somebody
    # brought the use up — an article that mentions eating the plant, or a
    # pfaf.org page that rates it above 0, or an edibleplantdb.org page, which
    # is a site about eating plants and so says yes to nearly all of its own —
    # and 9,467 entries carry the edible one, which is 66% of the catalogue
    # and so barely narrows anything at all any more. The rating is pfaf.org's
    # 0-5 on the 7,161 entries it covers, and it is the sharp instrument:
    # 1,937 rate 3/5 or better for food, 879 for medicine.
    #
    # So one control per kind, offering "mentioned" (the flag) or a floor on
    # the rating. Medicinal has no flag to offer because Wikipedia was never
    # mined for one and a rating says it better anyway.
    USES = {
        "edible": ("edible", "rating_edible"),
        "medicinal": (None, "rating_medicinal"),
        "otherUses": ("other_uses", "rating_other_use"),
    }

    # pfaf.org's own vocabulary for what kind of plant it is, lowercased by
    # ../plants_db because the case on the page is a template artifact. Eleven
    # words covering 7,117 entries, and the one axis this catalogue is worth
    # browsing along rather than searching: "show me the shrubs" is a question
    # nothing else here can ask. Spelled out rather than read from the file so
    # that a bad value is a 400 with the list in it, the way `kind` already is.
    FORMS = ("annual", "bamboo", "biennial", "bulb", "climber", "corm", "fern",
             "lichen", "perennial", "shrub", "tree")

    @classmethod
    def figures(cls):
        """Every filter that takes a number."""
        return tuple(cls.BANDS) + tuple(cls.AT_MOST) + tuple(cls.AT_LEAST)

    # The four kinds of light, shadiest first, which is also the scale
    # ../plants_db stores them on: `light_min` and `light_max` count 1-4 into
    # this tuple, so "full sun to part shade" is 3-4 and a source naming one
    # kind gives a range of one. The app's own records know only direct and
    # indirect, so importing a range has to choose — but a search over the
    # catalogue should still be able to say what it means.
    KINDS = ("shade", "indirect", "partial", "direct")

    def __init__(self, path, thumbs=None):
        self.path = os.path.abspath(path)
        self.thumbs = thumbs
        self._coverage = None

    def available(self):
        return os.path.exists(self.path)

    def _connect(self):
        """A fresh read-only connection per request.

        Each request already has a thread of its own and a sqlite3 connection
        may not cross one. Opening costs microseconds against a 4 MB file the
        page cache is holding anyway, so there is nothing worth pooling.
        """
        uri = "file:%s?mode=ro" % urllib.parse.quote(self.path)
        conn = sqlite3.connect(uri, uri=True)
        conn.row_factory = sqlite3.Row
        return conn

    # ---------- reading ----------

    def _shape(self, row, full=False):
        """One row in the shape the app's own records use.

        The four condition groups come back named exactly as a plant or species
        carries them, so the page can format a catalogue entry with the same
        code that formats your own plants. Height is a fifth group of the same
        shape that no plant record has: the app has never asked how big yours
        get, and an encyclopedia is the one place worth asking. A leaf's length
        and width are a sixth and a seventh, for the same reason. An empty
        group is left out rather than sent as a bag of nulls: absent already
        means unset everywhere else.
        """
        out = {"pageId": row["page_id"], "title": row["title"],
               "binomial": row["binomial"], "score": row["score"]}
        # Where the page fetches its photo, or null where there is none — sent
        # on every row so a list of twenty asks for the ones that exist and not
        # for twenty to find out.
        out["thumb"] = self.thumbs.url(row["page_id"]) if self.thumbs else None

        kind = lambda rank: self.KINDS[rank - 1] if rank else None
        groups = {
            "temps": {"absMin": row["temp_abs_min"], "avgMin": row["temp_avg_min"],
                      "avgMax": row["temp_avg_max"], "absMax": row["temp_abs_max"]},
            "humidity": {"min": row["humidity_min"], "max": row["humidity_max"]},
            "ph": {"min": row["ph_min"], "max": row["ph_max"]},
            # The light it is comfortable in, from the shadiest kind to the
            # sunniest, and the same kind twice where the source named one.
            # Sent as the words in KINDS rather than the 1-4 they are stored
            # as: words are what the page labels, and `light_kind`, the one
            # word the file used to carry, is no longer read.
            "light": {"hours": row["light_hours"], "min": kind(row["light_min"]),
                      "max": kind(row["light_max"])},
            # Centimetres, and a range where the source gave one. A single
            # figure is both ends at once from pfaf.org and one end alone
            # elsewhere, so the tall end of any entry is max-or-min, and the
            # page formats it that way and reads equal ends as one figure.
            "height": {"min": row["height_min_cm"], "max": row["height_max_cm"]},
            # A leaf's length and width, read the same way and in the same
            # unit. Two groups rather than one of four, because the page
            # checks that a group's figures rise from first to last, and a
            # leaf can be narrower than it is long or not.
            "leafLength": {"min": row["leaf_length_min_cm"],
                           "max": row["leaf_length_max_cm"]},
            "leafWidth": {"min": row["leaf_width_min_cm"],
                          "max": row["leaf_width_max_cm"]},
        }
        for name, bag in groups.items():
            kept = {key: value for key, value in bag.items() if value is not None}
            if kept:
                out[name] = kept

        # Sent only when set, which is the same convention: a 0 here means the
        # article said nothing, and absent already means unset everywhere else.
        for name, column in self.FLAGS.items():
            if row[column]:
                out[name] = True

        if full:
            out["genus"] = row["genus"]
            out["family"] = row["family"]
            out["rank"] = row["rank"]
            out["zone"] = row["zone"]
            # Which sources the row was built from: "enwiki", "enwiki+pfaf",
            # and empty on the Wikipedia-only build, which carries the column
            # but leaves it unset — there is only one source behind it, so it
            # has nothing to distinguish.
            out["source"] = row["source"] or ""
            # The two figures that were derived rather than read. Both are
            # honest numbers standing in for a coarser statement, and both are
            # worth distrusting on sight: a minimum read off a hardiness zone
            # (6,525 rows) and a pH read off named soil bands (7,480).
            out["fromZone"] = bool(row["temp_abs_min_from_zone"])
            out["phFromBands"] = bool(row["ph_from_bands"])
            # What kind of plant it is and what soil it wants, in pfaf.org's
            # own words. Absent where it has no page, like every group above.
            out["growthForm"] = row["growth_form"] or ""
            out["moisture"] = row["moisture"] or ""
            # Three-state, and the third state is the point: NULL is no
            # pfaf.org page, 0 is a page that claimed nothing of the kind, 1
            # is a page that did. Sent as a bool where it is known and left
            # out entirely where it is not, so the page can tell "no" from
            # "nobody looked" — which the marks above cannot.
            for name, column in (("droughtTolerant", "drought_tolerant"),
                                 ("weedy", "weed_potential")):
                if row[column] is not None:
                    out[name] = bool(row[column])
            out["notes"] = row["notes"] or ""
            out["lead"] = row["lead"] or ""
            # The article to open, and how ../plants_db found it. Every row
            # mined from one has a link, and so do 6,616 of the 9,179 that
            # were not — matched to an article by name afterwards, which is
            # also where their `lead` comes from. A "genus" or "species" match
            # is an article about something broader than this plant, and the
            # page says so on the button.
            out["wikiUrl"] = row["wiki_url"] or ""
            out["wikiMatch"] = row["wiki_match"] or ""
            # What the flags are about, in the article's words. Search results
            # get the flags but not this: it is a paragraph, times sixty rows.
            out["uses"] = row["uses"] or ""
            # pfaf.org rates every plant it lists 0-5 for each of three kinds
            # of usefulness, on 7,161 rows. Unlike the marks a 0 here is a
            # real answer — somebody looked and found no use — so these are
            # sent whenever they were recorded, zeroes included, and left out
            # entirely where nobody rated the plant at all.
            ratings = {"edible": row["rating_edible"],
                       "medicinal": row["rating_medicinal"],
                       "other": row["rating_other_use"]}
            kept = {k: v for k, v in ratings.items() if v is not None}
            if kept:
                out["ratings"] = kept
        return out

    def search(self, terms):
        where, args = [], []

        wanted = terms.get("q", "")
        if wanted:
            where.append("page_id IN (SELECT page_id FROM alias"
                         " WHERE key LIKE ? ESCAPE '\\')")
            args.append("%" + like_escape(wanted) + "%")

        for name, (low, high) in self.BANDS.items():
            if name not in terms:
                continue
            # One end has to be recorded, or the 6,454 rows with no pH at all
            # would answer every pH question. The other end may be missing:
            # a range known only to start at 4.0 still says something about 6.5.
            where.append("(({low} IS NOT NULL OR {high} IS NOT NULL)"
                         " AND ({low} IS NULL OR {low} <= ?)"
                         " AND ({high} IS NULL OR {high} >= ?))"
                         .format(low=low, high=high))
            args += [terms[name], terms[name]]

        for shape, test in ((self.AT_MOST, "<="), (self.AT_LEAST, ">=")):
            for name, column in shape.items():
                if name not in terms:
                    continue
                where.append("({col} IS NOT NULL AND {col} {test} ?)"
                             .format(col=column, test=test))
                args.append(terms[name])

        # Only `aquatic` is still asked about as a bare flag; the other two
        # marks are reached through USES, which can also ask the rating.
        if terms.get("aquatic"):
            where.append("aquatic = 1")
        # Yes only, like the marks, though this column does know a no: "wants
        # little water" is worth asking and "dies in a drought" is not.
        if terms.get("drought"):
            where.append("drought_tolerant = 1")

        for name, (flag, rating) in self.USES.items():
            asked = terms.get(name)
            if not asked:
                continue
            if asked == "mentioned":
                where.append(flag + " = 1")
            else:
                where.append("({col} IS NOT NULL AND {col} >= ?)".format(col=rating))
                args.append(asked)

        # Inside the range rather than equal to one word: "full sun to part
        # shade" is partial sun *and* direct, and 4,128 entries say exactly
        # that. Matched on a single kind, each answered only one of the two.
        if terms.get("kind"):
            rank = self.KINDS.index(terms["kind"]) + 1
            where.append("(light_min <= ? AND light_max >= ?)")
            args += [rank, rank]

        if terms.get("growthForm"):
            where.append("growth_form = ?")
            args.append(terms["growthForm"])

        # The 7,161 entries with a pfaf.org page behind them, whether or not
        # Wikipedia also has an article: the ones that state soil, shade and
        # hardiness outright instead of having had them read out of prose, and
        # the only ones carrying a rating. Worth asking for on its own — it is
        # the difference between a catalogue of 14,244 names and a shortlist of
        # plants somebody actually wrote the growing conditions down for.
        #
        # This was once written as the complement of `enwiki`, on the argument
        # that a third source should be included by default rather than
        # silently dropped. The third source arrived and that reading was
        # simply wrong: it answered "has a pfaf.org page" with the 3,150 rows
        # that have an edibleplantdb.org one instead, none of which carries a
        # rating. Naming pfaf is what the question asks, so it is named. On the
        # Wikipedia-only build no row is stamped at all, so this matches
        # nothing — which is the truth there, and the page says so rather than
        # looking broken.
        if terms.get("pfaf"):
            where.append("source LIKE '%pfaf%'")

        clause = (" WHERE " + " AND ".join(where)) if where else ""
        # Ordered by title within a score so that the sequence a pager walks is
        # the same one every time it asks: two rows that tie on both would swap
        # places between pages otherwise, and one of them would be missed.
        order, order_args = "score DESC, title", []
        if wanted:
            # A name typed in full should not sit below a better-documented
            # article that merely contains it.
            order = "CASE WHEN lower(title) LIKE ? ESCAPE '\\' THEN 0 ELSE 1 END, " + order
            order_args.append(like_escape(wanted) + "%")

        # A page past the end is not an error — it is a search whose answer
        # shrank under a pager standing on page nine — so it returns no rows
        # and the true total, which is what the page needs to correct itself.
        page = terms.get("page", 0)

        conn = self._connect()
        try:
            total = conn.execute("SELECT COUNT(*) FROM species" + clause, args).fetchone()[0]
            rows = conn.execute(
                "SELECT * FROM species" + clause + " ORDER BY " + order
                + " LIMIT ? OFFSET ?",
                args + order_args + [CATALOG_LIMIT, page * CATALOG_LIMIT]).fetchall()
        finally:
            conn.close()

        # `limit` and `page` are sent back rather than assumed at the other
        # end: the page size is this file's to choose, and a page that has to
        # be told what it asked for cannot draw "page 3 of 359" from a reply
        # alone.
        return {"total": total, "limit": CATALOG_LIMIT, "page": page,
                "coverage": self.coverage(),
                "results": [self._shape(row) for row in rows]}

    def get(self, page_id):
        conn = self._connect()
        try:
            row = conn.execute("SELECT * FROM species WHERE page_id = ?",
                               (page_id,)).fetchone()
            if row is None:
                return None
            record = self._shape(row, full=True)
            record["aliases"] = [r[0] for r in conn.execute(
                "SELECT key FROM alias WHERE page_id = ? ORDER BY key", (page_id,))]
            # Every photo of it at 320 px, best first, each with whose it is,
            # which every licence but cc0 and pd requires shown beside it.
            # Only here: a row in a list is a thumbnail leading to this page,
            # and this page is where they are shown and credited.
            record["photos"] = (self.thumbs.photos(page_id)
                                if record["thumb"] else [])
            return record
        finally:
            conn.close()

    def coverage(self):
        """How many rows record each figure at all.

        Sent with every search so the page can say why a filter found little:
        two rows in three still have no temperature, and that is a fact about
        the sources rather than about the search. Counted from the file rather
        than written down here, so the same code tells the truth about either
        build. Cached because replacing the file means copying a new one over
        and restarting.
        """
        if self._coverage is not None:
            return self._coverage

        conn = self._connect()
        try:
            count = lambda sql: conn.execute(
                "SELECT COUNT(*) FROM species WHERE " + sql).fetchone()[0]
            self._coverage = {
                "total": conn.execute("SELECT COUNT(*) FROM species").fetchone()[0],
                "temp": count("temp_abs_min IS NOT NULL OR temp_avg_min IS NOT NULL"
                              " OR temp_avg_max IS NOT NULL OR temp_abs_max IS NOT NULL"),
                "ph": count("ph_min IS NOT NULL OR ph_max IS NOT NULL"),
                "light": count("light_min IS NOT NULL"),
                "height": count("height_min_cm IS NOT NULL OR height_max_cm IS NOT NULL"),
                "notes": count("notes IS NOT NULL AND notes != ''"),
                # Every row with a pfaf.org page behind it, and the ceiling
                # on every rating question: nothing outside these carries one.
                # Matched on the name rather than as "not Wikipedia alone",
                # which the edibleplantdb.org rows broke — see `search`.
                "pfaf": count("source LIKE '%pfaf%'"),
                # The browsing axis, and the only filter below whose own
                # coverage is worth quoting back at an empty result.
                "form": count("growth_form IS NOT NULL"),
                "drought": count("drought_tolerant = 1"),
            }
            for name, column in self.FLAGS.items():
                self._coverage[name] = count(column + " = 1")
            # Counted per kind rather than taken from `pfaf` above, because a
            # future build may rate one kind and not another, and because the
            # page quotes these back at somebody whose filter found nothing.
            for name, (flag, rating) in self.USES.items():
                self._coverage["rated" + name[0].upper() + name[1:]] = \
                    count(rating + " IS NOT NULL")
        finally:
            conn.close()
        return self._coverage


class Thumbs:
    """Photos for 9,382 of the catalogue's entries, from ../plants_db/thumbs.py.

    Cut from edibleplantdb.org's galleries, most of them iNaturalist uploads
    and the rest GBIF — mostly herbarium sheets — and Wikimedia Commons, with
    the source, licence and credit each was captioned with. Two tables: `photo`
    has every one at 320 px on the long edge, keyed by `(page_id, rank)`, for
    the entry page; `thumb` has the rank-0 one again at 160 px, one per
    `page_id`, for lists. Every licence but cc0 and pd requires the credit
    shown beside the picture, which the entry page does.

    A file of its own rather than a table in the catalogue, because the two
    change at different rates — the catalogue whenever a rule in plants_db
    moves, the photos only when the ZIM does — and at 480 MB this would dwarf
    what goes over the Pi's Wi-Fi for each of those rebuilds. A file cut before
    there was a `photo` table still serves its thumbnails, and the entry page
    simply has no photo.
    Optional for the same reason: without it every `thumb` is null and the
    catalogue is what it was before there were photos.
    """

    def __init__(self, path):
        self.path = os.path.abspath(path)
        self._index = None

    def available(self):
        return os.path.exists(self.path)

    def _connect(self):
        uri = "file:%s?mode=ro" % urllib.parse.quote(self.path)
        conn = sqlite3.connect(uri, uri=True)
        conn.row_factory = sqlite3.Row
        return conn

    def _load(self):
        """Which entries have a photo, and the token that versions them all.

        9,382 integers, held for the life of the process so a search needs no
        second file opened to say which of its twenty rows have one. Cached
        like `Catalog.coverage` and for the same reason: a new file is copied
        in with a restart behind it. The token is when and at what size the
        file was cut, so the page can cache photos hard and still see a new
        cut — at another size, too — the moment one is installed.
        """
        if self._index is None:
            if not self.available():
                return frozenset(), "", False
            conn = self._connect()
            try:
                ids = frozenset(r[0] for r in conn.execute("SELECT page_id FROM thumb"))
                meta = dict(conn.execute("SELECT key, value FROM meta").fetchall())
                gallery = conn.execute("SELECT 1 FROM sqlite_master"
                                       " WHERE type = 'table' AND name = 'photo'").fetchone()
            finally:
                conn.close()
            version = "-".join(filter(None, (meta.get("built"), meta.get("size"),
                                             meta.get("gallery_size"))))
            self._index = ids, version, gallery is not None
        return self._index

    def url(self, page_id):
        """The photo's address relative to the page, as every other address
        the page builds is, or None where the entry has no photo."""
        ids, version, _ = self._load()
        if page_id not in ids:
            return None
        return "api/catalog/%d/thumb?v=%s" % (page_id, urllib.parse.quote(version))

    def photos(self, page_id):
        """Every 320 px photo of an entry, best first, each with its address
        and its credit — none from a file cut before there were any."""
        _, version, gallery = self._load()
        if not gallery:
            return []
        conn = self._connect()
        try:
            rows = conn.execute("SELECT rank, width, height, source, licence, credit"
                                " FROM photo WHERE page_id = ? ORDER BY rank",
                                (page_id,)).fetchall()
        finally:
            conn.close()
        out = []
        for row in rows:
            photo = dict(row)
            photo["url"] = "api/catalog/%d/photo/%d?v=%s" % (
                page_id, photo.pop("rank"), urllib.parse.quote(version))
            out.append(photo)
        return out

    def jpeg(self, page_id, rank=None):
        """The thumbnail, or with a rank the 320 px photo at that rank."""
        conn = self._connect()
        try:
            if rank is None:
                row = conn.execute("SELECT jpeg FROM thumb WHERE page_id = ?",
                                   (page_id,)).fetchone()
            else:
                row = conn.execute("SELECT jpeg FROM photo WHERE page_id = ? AND rank = ?",
                                   (page_id, rank)).fetchone()
        finally:
            conn.close()
        return row[0] if row else None


def pick_catalog(folder):
    """Which of the three builds to serve, given a folder.

    The first one there wins, and the order puts the deployable build ahead of
    the one carrying the crawls: they hold the same catalogue, so serving the
    15 MB file rather than the 61 MB one costs nothing and is what the Pi has.
    Falling back rather than failing is the point: the repo carries only the
    Wikipedia-only build, so a fresh clone that has never copied a catalogue
    across still gets a working one, and the last name in the list is what the
    startup line reports as missing.
    """
    for name in CATALOG_NAMES:
        path = os.path.join(folder, name)
        if os.path.exists(path):
            return path
    return os.path.join(folder, CATALOG_NAMES[-1])


def catalog_terms(query):
    """Read a query string into search terms, or return a complaint about it.

    Returns (terms, "") or (None, message).
    """
    raw = urllib.parse.parse_qs(query)
    first = lambda name: (raw.get(name) or [""])[0].strip()
    terms = {}

    wanted = first("q").lower()
    if wanted:
        terms["q"] = wanted[:80]

    for name in Catalog.figures():
        text = first(name)
        if not text:
            continue
        try:
            # The comma, because a phone keypad offers one and the app accepts
            # it everywhere else a decimal is typed.
            value = float(text.replace(",", "."))
        except ValueError:
            return None, "'%s' is not a number" % name
        if value != value or value in (float("inf"), float("-inf")):
            return None, "'%s' is not a number" % name
        terms[name] = value

    form = first("growthForm")
    if form:
        if form not in Catalog.FORMS:
            return None, ("'growthForm' must be one of: "
                          + ", ".join(Catalog.FORMS))
        terms["growthForm"] = form

    kind = first("kind")
    if kind:
        if kind not in Catalog.KINDS:
            return None, "'kind' must be one of: " + ", ".join(Catalog.KINDS)
        terms["kind"] = kind

    # A flag is on or absent. Strict about the value rather than treating
    # anything non-empty as yes, because the page writes these itself and a
    # typo there should show up here rather than quietly filter the table.
    for name in ("aquatic", "drought", "pfaf"):
        text = first(name)
        if not text or text == "0":
            continue
        if text != "1":
            return None, "'%s' must be 1 or absent" % name
        terms[name] = True

    # Which page of the results to send back, counted from nought. A page
    # rather than a row offset so that how big one is stays this file's
    # business alone — CATALOG_LIMIT above — and the page asking never has to
    # know the number, only that it wants the next one. Six digits is 20
    # million rows past the end of a catalogue of 14,244; beyond that the
    # request is a typo rather than a search.
    text = first("page")
    if text:
        if not re.fullmatch(r"[0-9]{1,6}", text):
            return None, "'page' must be a whole number, counted from 0"
        terms["page"] = int(text)

    # A use is asked about either as the mark ("mentioned") or as a floor on
    # pfaf.org's 0-5 rating. A floor of 0 is not offered: every rated entry
    # clears it, so it would be the same question as "rated at all" wearing a
    # number, and the control has "any" for that already.
    for name, (flag, rating) in Catalog.USES.items():
        text = first(name)
        if not text:
            continue
        if text == "mentioned":
            if flag is None:
                return None, "'%s' is only rated, never merely mentioned" % name
            terms[name] = "mentioned"
        elif text in ("1", "2", "3", "4", "5"):
            terms[name] = int(text)
        else:
            return None, ("'%s' must be 'mentioned', 1-5, or absent" % name)

    return terms, ""


class Asker:
    """Turns a request in plain words into catalogue filters.

    One short call to a language model, made only when somebody taps Ask. The
    model never sees the catalogue and never names a plant that would suit: it
    fills in the filters the page already has, `catalog_terms` checks them like
    anybody else's, and the ordinary search does the rest. So the worst a bad
    answer can do is set a wrong filter, in a form where it can be seen.

    Off unless PLANTS_LLM_URL is set, and then the page shows no Ask box. The
    address is that of any OpenAI-style API, up to and including the /v1.
    """

    # The two ends of the same wait. The connection is quick or it is not
    # coming (the machine is off); the answer may have to queue behind a chat,
    # because the model serves one request at a time. Under the 60 s after
    # which nginx, in front of one of the installs, gives up by itself.
    CONNECT_WAIT = 5
    ANSWER_WAIT = 50
    MAX_QUESTION = 300

    PROMPT = """\
You turn a request for a plant, usually in Italian or English, into filters for a catalogue of 14,244 species. \
Answer in JSON on a single line: a value for each filter the request calls for, null for all the others.

name: the plant the request names, whatever else it says about it. Its botanical name, or the genus alone when any of \
its species will do (basilico: Ocimum basilicum, una lavanda blu: Lavandula), without variety or cultivar. Of two \
plants, the first; put the other in unmatched. If it names none, null: never suggest a plant yourself, and "similar \
to" a plant does not name it. With a name, growthForm \
stays null (put a word like "rampicante" in unmatched), and so does every other filter the request does not ask for.
temp: the coldest it must survive, in °C: the figure given, or if there is none, frost: -5, very cold winters or \
mountains: -15.
heightMin, heightMax: how tall it grows, converted to cm: the figure given (at least 12 metres: heightMin 1200), or if \
there is none, small or low: heightMax 50, tall: heightMin 200. About a height: heightMax alone.
growthForm: annual, bamboo, biennial, bulb, climber, corm, fern, lichen, perennial, shrub or tree.
light: the light the place gets. shade: no sun, a north-facing balcony. indirect: a bright room without direct sun. \
partial: sun for part of the day. direct: full sun.
ph: soil pH. Acid soil: 5. Alkaline or chalky soil: 8.
edible: how good it is to eat, the lowest rating to accept, 1 to 5. Any fruit, vegetable or kitchen herb: 3. A fruit tree is \
growthForm tree and edible 3.
medicinal: the same for medicine. Healing plants in general: 3.
otherUses: the same for things made from the plant. It lumps them all together, so also put the one asked for \
(dye, fibre, oil, soap) in unmatched.
aquatic: true for plants that live in water, a pond.
drought: true for plants that get by on little water, dry places, or being forgotten.
unmatched: every wish that no filter above covers, in the words and the language of the request, such as flower colour, \
safe for cats, evergreen, fast growing, succulent. Never drop one silently. Leave out what a filter already covers.

Examples:
"erbe profumate da cucina per un terrazzo al sole"
{"name":null,"temp":null,"heightMin":null,"heightMax":null,"growthForm":null,"light":"direct","ph":null,"edible":3,\
"medicinal":null,"otherUses":null,"aquatic":null,"drought":null,"unmatched":["profumate"]}
"un pesco nano"
{"name":"Prunus persica","temp":null,"heightMin":null,"heightMax":null,"growthForm":null,"light":null,"ph":null,\
"edible":null,"medicinal":null,"otherUses":null,"aquatic":null,"drought":null,"unmatched":["nano"]}
"a shrub for making soap"
{"name":null,"temp":null,"heightMin":null,"heightMax":null,"growthForm":"shrub","light":null,"ph":null,"edible":null,\
"medicinal":null,"otherUses":3,"aquatic":null,"drought":null,"unmatched":["making soap"]}"""

    # Where the model's word for a filter differs from the query string's.
    NAMES = {"name": "q", "light": "kind"}

    def __init__(self, url, key="", model=""):
        self.url = urllib.parse.urlsplit(url.rstrip("/")) if url else None
        self.key = key
        self.model = model

    def available(self):
        return self.url is not None

    @staticmethod
    def schema():
        # Every filter is required, and null when not asked for. Left optional,
        # the model skips them: "basilico" came back with nothing set at all.
        number = {"type": ["number", "null"]}
        rating = {"enum": [None, 1, 2, 3, 4, 5]}
        fields = {
            "name": {"type": ["string", "null"]},
            "temp": number, "heightMin": number, "heightMax": number,
            "growthForm": {"enum": [None, *Catalog.FORMS]},
            "light": {"enum": [None, *Catalog.KINDS]},
            "ph": number,
            "edible": rating, "medicinal": rating, "otherUses": rating,
            "aquatic": {"enum": [None, True]},
            "drought": {"enum": [None, True]},
            "unmatched": {"type": "array", "items": {"type": "string"}},
        }
        return {"type": "object", "additionalProperties": False,
                "properties": fields, "required": list(fields)}

    def ask(self, question):
        """The filters for a question, as the strings a query string would
        carry, and what in it no filter covers. OSError when the model cannot
        be reached, ValueError when it answers nonsense."""
        answer = json.loads(self._call(question))
        unmatched = [str(wish) for wish in answer.pop("unmatched", [])]
        # A plant asked for by name is whatever the catalogue says it is, which
        # is seldom what anybody would: a lemon is a shrub there, so "tree" on
        # top of its name finds nothing.
        # And a word like "fern" is no plant's name but a growth form itself.
        name = str(answer.get("name") or "").strip()
        if name.lower() in Catalog.FORMS:
            answer["name"], answer["growthForm"] = None, name.lower()
        elif name:
            answer["growthForm"] = None
        filters = {}
        for name, value in answer.items():
            if value is None:
                continue
            if value is True:
                value = 1
            text = "%g" % value if isinstance(value, (int, float)) else str(value).strip()
            if text:
                filters[self.NAMES.get(name, name)] = text
        _, complaint = catalog_terms(urllib.parse.urlencode(filters))
        if complaint:
            raise ValueError(complaint)
        return {"filters": filters, "unmatched": unmatched}

    def _call(self, question):
        body = json.dumps({
            "model": self.model,
            "messages": [{"role": "system", "content": self.PROMPT},
                         {"role": "user", "content": question}],
            # Reading a sentence, not writing one: no thinking first and no
            # chance in it, so the same words always give the same filters.
            "reasoning_effort": "off", "temperature": 0, "max_tokens": 400,
            "response_format": {"type": "json_schema", "json_schema": {
                "name": "filters", "strict": True, "schema": self.schema()}},
        }).encode("utf-8")
        kind = (http.client.HTTPSConnection if self.url.scheme == "https"
                else http.client.HTTPConnection)
        conn = kind(self.url.netloc, timeout=self.CONNECT_WAIT)
        try:
            conn.connect()
            conn.sock.settimeout(self.ANSWER_WAIT)
            conn.request("POST", self.url.path + "/chat/completions", body,
                         {"Content-Type": "application/json",
                          "Authorization": "Bearer " + self.key})
            reply = conn.getresponse()
            data = reply.read()
        except http.client.HTTPException as exc:
            raise OSError(repr(exc)) from exc
        finally:
            conn.close()
        if reply.status != 200:
            raise OSError("it answered %d" % reply.status)
        try:
            return json.loads(data)["choices"][0]["message"]["content"]
        except (KeyError, IndexError, TypeError) as exc:
            raise ValueError("no answer in the reply") from exc


class Handler(SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"     # keep-alive: fewer round trips over Wi-Fi
    store = None
    catalog = None
    asker = None
    _own_cache = False                # set when a route sends its own Cache-Control

    extensions_map = dict(SimpleHTTPRequestHandler.extensions_map)
    extensions_map[".webmanifest"] = "application/manifest+json"
    extensions_map[".md"] = "text/markdown; charset=utf-8"

    # ---------- routing ----------

    def do_GET(self):
        self._own_cache = False
        path = self._path()

        if path == API_PATH:
            return self._plants_get()

        catalog = CATALOG_API.match(path)
        if catalog:
            return self._catalog_get(catalog.group(1))

        if path == CATALOG_ASK:
            return self._catalog_ask()

        thumb = CATALOG_THUMB.match(path)
        if thumb:
            return self._thumb_get(int(thumb.group(1)))

        photo = CATALOG_PHOTO.match(path)
        if photo:
            return self._thumb_get(int(photo.group(1)), int(photo.group(2)))

        photo = PHOTO_FILE.match(path)
        if photo:
            return self._photo_get(photo.group(1))

        if self._is_hidden():
            return self._fail(404, "Not found")
        return super().do_HEAD() if self.command == "HEAD" else super().do_GET()

    def do_HEAD(self):
        # Same routes as GET; _send_json and _photo_get omit the body themselves.
        return self.do_GET()

    def do_PUT(self):
        self._own_cache = False
        path = self._path()

        if path == API_PATH:
            return self._plants_put()

        photo = PHOTO_API.match(path)
        if photo:
            return self._photo_put(photo.group(1))

        return self._fail(405, "Method not allowed")

    do_POST = do_PUT

    def do_DELETE(self):
        self._own_cache = False
        photo = PHOTO_API.match(self._path())
        if photo:
            return self._photo_delete(photo.group(1))
        return self._fail(405, "Method not allowed")

    def _path(self):
        return urllib.parse.urlsplit(self.path).path.rstrip("/") or "/"

    def _is_hidden(self):
        path = self._path()
        return "/." in path or any(path == h or path.startswith(h + "/") for h in HIDDEN)

    # ---------- the plant list ----------

    def _plants_get(self):
        with _lock:
            try:
                doc = self.store.load()
            except Exception as exc:                       # corrupt file: fail loudly
                return self._fail(500, "Cannot read the data file: %s" % exc)
        self._send_json(200, doc)

    def _plants_put(self):
        raw = self._read_body(MAX_BODY)
        if raw is None:
            return

        try:
            payload = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            return self._fail(400, "Body is not valid JSON: %s" % exc)

        incoming = payload.get("plants") if isinstance(payload, dict) else payload
        if not isinstance(incoming, list):
            return self._fail(400, "Expected a JSON object with a 'plants' array")

        # A client that predates species or sowings simply does not mention
        # them, which has to leave the ones on disk alone rather than wipe them.
        # An empty list merges to exactly what is already there.
        extra = {}
        for name in ("species", "sowings"):
            value = payload.get(name) if isinstance(payload, dict) else None
            if value is None:
                value = []
            if not isinstance(value, list):
                return self._fail(400, "'%s' must be an array if it is given" % name)
            extra[name] = value

        with _lock:
            try:
                current = self.store.load()
                merged = merge(current["plants"], incoming)
                merged_species = merge(current["species"], extra["species"])
                merged_sowings = merge(current["sowings"], extra["sowings"])
                doc = self.store.save(merged, merged_species, merged_sowings)
            except Exception as exc:
                return self._fail(500, "Cannot write the data file: %s" % exc)
            # Only once the list is safely on disk, and still under the lock so
            # this cannot overtake a photo upload arriving at the same moment.
            self.store.sweep_photos(merged)

        self._send_json(200, doc)

    # ---------- the reference catalogue ----------

    def _catalog_get(self, page_id):
        """Search the catalogue, or return one entry in full.

        No lock: the file is opened read-only and nothing in this process ever
        writes to it, so there is nothing for a reader to be caught between.
        """
        if self.catalog is None or not self.catalog.available():
            return self._fail(503, "No catalogue on this server")

        try:
            if page_id is not None:
                record = self.catalog.get(int(page_id))
                if record is None:
                    return self._fail(404, "No such entry in the catalogue")
                return self._send_json(200, record)

            terms, complaint = catalog_terms(urllib.parse.urlsplit(self.path).query)
            if complaint:
                return self._fail(400, complaint)
            found = self.catalog.search(terms)
            # Sent with every search, which the page makes on opening anyway,
            # so that it knows whether to offer the box at all.
            found["ask"] = self.asker.available()
            return self._send_json(200, found)
        except sqlite3.Error as exc:
            return self._fail(500, "Cannot read the catalogue: %s" % exc)

    def _catalog_ask(self):
        """A request in plain words, turned into filters for the search."""
        if not self.asker.available():
            return self._fail(503, "No model set up on this server")
        query = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
        question = (query.get("q") or [""])[0].strip()[:Asker.MAX_QUESTION]
        if not question:
            return self._fail(400, "Nothing was asked")
        try:
            answer = self.asker.ask(question)
            # A right name need not be one the catalogue has: it lists no
            # Petunia hybrida, and Sansevieria trifasciata only as a Dracaena.
            # Of 70 common plants 8 were missing like that, and the genus found
            # relatives of all 8, so that is what is searched — and the name is
            # handed back as not covered.
            name = answer["filters"].get("q", "")
            genus = name.split(" ")[0]
            if genus != name and not self.catalog.search({"q": name.lower()})["total"]:
                answer["filters"]["q"] = genus
                answer["unmatched"].insert(0, name)
            return self._send_json(200, answer)
        except sqlite3.Error as exc:
            return self._fail(500, "Cannot read the catalogue: %s" % exc)
        except ValueError as exc:
            self.log_message("ask: %s", exc)
            return self._fail(502, "the model gave no usable answer")
        except OSError as exc:
            self.log_message("ask: %s", exc)
            return self._fail(503, "the model did not answer: it may be off or busy")

    def _thumb_get(self, page_id, rank=None):
        """A thumbnail, or with a rank one of the entry's 320 px photos."""
        thumbs = self.catalog.thumbs if self.catalog else None
        if thumbs is None or not thumbs.available():
            return self._fail(404, "No photos on this server")

        # A thumbnail asked for without its version, by a page that knows only
        # the entry's id — a species of your own linked to it. Sent on to the
        # address a search would have given, uncached, so the photo itself can
        # still be cached for good and a new cut is still seen. A 320 px photo
        # is only ever linked from the entry, which gives its version.
        query = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
        if "v" not in query and rank is None:
            try:
                url = thumbs.url(page_id)
            except sqlite3.Error as exc:
                return self._fail(500, "Cannot read the photos: %s" % exc)
            if url is None:
                return self._fail(404, "No photo for that entry")
            self.send_response(302)
            # Relative to this address, which is the same one with a ?v=.
            self.send_header("Location", url.rsplit("/", 1)[1])
            self.send_header("Content-Length", "0")
            self.end_headers()
            return

        try:
            data = thumbs.jpeg(page_id, rank)
        except sqlite3.Error as exc:
            return self._fail(500, "Cannot read the photos: %s" % exc)
        if data is None:
            return self._fail(404, "No photo for that entry")

        self._own_cache = True
        self.send_response(200)
        self.send_header("Content-Type", "image/jpeg")
        self.send_header("Content-Length", str(len(data)))
        # Safe to cache for good: the URL carries ?v=, which changes with every
        # new cut of the file (see `Thumbs._load`).
        self.send_header("Cache-Control", "public, max-age=31536000, immutable")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)

    # ---------- photos ----------

    def _photo_get(self, plant_id):
        try:
            with open(self.store.photo_path(plant_id), "rb") as handle:
                data = handle.read()
        except FileNotFoundError:
            return self._fail(404, "No photo for that plant")
        except Exception as exc:
            return self._fail(500, "Cannot read the photo: %s" % exc)

        self._own_cache = True
        self.send_response(200)
        self.send_header("Content-Type", "image/jpeg")
        self.send_header("Content-Length", str(len(data)))
        # Safe to cache hard: the client appends ?v=<version> and changes it
        # whenever the photo is replaced.
        self.send_header("Cache-Control", "public, max-age=604800")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)

    def _photo_put(self, plant_id):
        data = self._read_body(MAX_PHOTO)
        if data is None:
            return
        if not data.startswith(b"\xff\xd8\xff"):
            return self._fail(400, "Expected a JPEG")

        with _lock:
            try:
                self.store.save_photo(plant_id, data)
            except Exception as exc:
                return self._fail(500, "Cannot write the photo: %s" % exc)

        self._send_json(200, {"photo": plant_id + ".jpg", "bytes": len(data)})

    def _photo_delete(self, plant_id):
        with _lock:
            try:
                removed = self.store.delete_photo(plant_id)
            except Exception as exc:
                return self._fail(500, "Cannot remove the photo: %s" % exc)
        self._send_json(200, {"removed": removed})

    # ---------- plumbing ----------

    def _read_body(self, limit):
        """Returns the body, or None after having already sent an error."""
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            self._fail(400, "Bad Content-Length")
            return None
        if length <= 0:
            self._fail(400, "Empty body")
            return None
        if length > limit:
            self._fail(413, "Body too large (limit %d bytes)" % limit)
            return None
        return self.rfile.read(length)

    def _send_json(self, code, payload):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self._own_cache = True
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def _fail(self, code, message):
        # Anything left unread on the socket would desync the next keep-alive
        # request, so a failure part-way through a body has to close. A request
        # that never had a body has nothing to desync, and closing after one is
        # not free: the next request races the FIN onto the pooled connection
        # and loses often enough to show up as "no connection to the Pi" the
        # moment you correct a mistyped figure in the catalogue search.
        try:
            unread = int(self.headers.get("Content-Length") or 0) > 0
        except ValueError:
            unread = True          # unparseable: assume the worst and close
        self.close_connection = unread
        self._send_json(code, {"error": message})

    def end_headers(self):
        # Static assets: always revalidate, so an app update is picked up on the
        # next launch instead of being pinned by a stale iOS cache.
        if not self._own_cache:
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def log_message(self, fmt, *args):
        print("%s %s" % (self.address_string(), fmt % args), flush=True)


def main():
    here = os.path.dirname(os.path.abspath(__file__))
    parser = argparse.ArgumentParser(description="Serve the Plants page and its JSON store.")
    parser.add_argument("--host", default="0.0.0.0", help="address to bind (default: all)")
    parser.add_argument("--port", type=int, default=8080, help="port to listen on (default: 8080)")
    parser.add_argument("--web", default=here, help="directory holding index.html")
    parser.add_argument("--data", default=None,
                        help="path to plants.json (default: <web>/data/plants.json)")
    parser.add_argument("--catalog", default=None,
                        help="path to the catalogue (default: the first of "
                             + ", ".join(CATALOG_NAMES) + " alongside plants.json)")
    args = parser.parse_args()

    data = args.data or os.path.join(args.web, "data", "plants.json")
    if os.path.isdir(data):
        data = os.path.join(data, "plants.json")

    catalog = args.catalog or pick_catalog(os.path.dirname(os.path.abspath(data)))

    Handler.store = Store(data)
    thumbs = Thumbs(os.path.join(os.path.dirname(os.path.abspath(catalog)), THUMBS_NAME))
    Handler.catalog = Catalog(catalog, thumbs)
    # From the environment rather than the command line, because one of the
    # three is a secret: `ps` shows arguments to everybody on the machine.
    Handler.asker = Asker(os.environ.get("PLANTS_LLM_URL", ""),
                          os.environ.get("PLANTS_LLM_KEY", ""),
                          os.environ.get("PLANTS_LLM_MODEL", "qwen4-35b-a3b"))
    server = ThreadingHTTPServer((args.host, args.port), partial(Handler, directory=args.web))

    print("plants: http://%s:%d  web=%s  data=%s" % (args.host, args.port, args.web, data), flush=True)
    print("plants: catalogue %s (%s)" %
          (catalog, "ready" if Handler.catalog.available() else "not installed"), flush=True)
    print("plants: photos %s (%s)" %
          (thumbs.path, "ready" if thumbs.available() else "not installed"), flush=True)
    print("plants: ask %s" % (os.environ.get("PLANTS_LLM_URL") or "(not set up)"), flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("plants: stopping", flush=True)
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
