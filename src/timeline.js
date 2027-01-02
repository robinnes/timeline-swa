import * as Util from './util.js';
import * as Calendar from './calendar.js';
import {TIME, DRAW} from './constants.js';
import {appState, timelineCache, draw} from './canvas.js';
import {positionViews} from './render.js';
import {loadTimelineFromStorage, loadTimelineFromStorageById, saveTimelineToStorage, saveImageToStorage, publishTimelineToPublic, deleteOrphanedImages} from './database.js';

import {parseLabel} from './label.js';
import {tickSpec} from './ticks.js';
import {clearCachedImagesForTimeline} from './image.js';


/******************************* Serialization *******************************/

export function serializeCompoundDate(d) {
  if (!d) return d;
  return {
    ts: typeof d.ts === 'number' ? Calendar.tsToIsoString(d.ts) : d.ts,
    prec: d.prec
  };
}

function deserializeCompoundDate(d) {
  if (!d) return d;
  return {
    ...d,
    ts: typeof d.ts === 'string' ? Calendar.isoStringToTs(d.ts) : d.ts
  };
}

export function serializeRelativeChronology(rc) {
  if (!rc) return undefined;

  return {
    enabled: rc.enabled,
    referenceDate: serializeCompoundDate(rc.referenceDate)
  };
}

function serializeImageForSave(image) {
  // saveTimeline will save to blob storage before the pending images are stripped away
  // ensure that _pendingData is not written blob storage
  if (!image) return image;

  const { _pendingData, ...persistedImage } = image;
  return persistedImage;
}

export function timelineString(tl) {
  // Additional properties have been added to the original timeline object;
  // reduce back to original form for export
  const txt = {
    id: tl.id,
    title: tl.title,
    details: tl.details,
    image: serializeImageForSave(tl.image),
    relativeChronology: serializeRelativeChronology(tl.relativeChronology),
    tags: tl.tags.map(({
      id,
      label,
      parentId,
      order,
      image,
      details,
      relativeChronology}) => ({
      id,
      label,
      parentId,
      order,
      image: serializeImageForSave(image),
      details,
      relativeChronology: serializeRelativeChronology(relativeChronology)
    })),
    items: tl.items.map(item => {
      return {
        id: item.id,
        itemType: item.itemType,
        dateSpecification: item.dateSpecification,
        prominence: item.prominence,
        tagProminence: item.tagProminence,
        label: item.label,
        date: serializeCompoundDate(item.date),
        dateFrom: serializeCompoundDate(item.dateFrom),
        dateTo: serializeCompoundDate(item.dateTo),
        fadeLeft: serializeCompoundDate(item.fadeLeft),
        fadeRight: serializeCompoundDate(item.fadeRight),
        color: item.color,
        colorLeft: item.colorLeft,
        colorRight: item.colorRight,
        details: item.details,
        image: serializeImageForSave(item.image),
        tagIds: item.tagIds,
        include: item.include
      }
    })
  };
  return JSON.stringify(
    txt,
    (key, value) => value === null ? undefined : value,
    2
  );
}


/******************************* Initialization *******************************/

export function initializeItem(i) {

  // Initialize tags selection
  if (!Array.isArray(i.tagIds)) i.tagIds = [];

  // Check 'include' flag if not present or no tags are selected (force visibility)
  if (i.include===undefined || i.tagIds.length===0) i.include = true;
  
  // Establish properties for positioning labels
  const thumbnail = !!i?.image?.thumbnail;  // whether i has an image.thumbnail
  const parsed = parseLabel(i.label, thumbnail);
  i._labelSingle = parsed.singleRow;
  i._labelWidth = parsed.singleWidth;
  i._parsedLabel = parsed.multiRow;
  i._parsedWidth = parsed.multiWidth;
  i._parsedRows = parsed.multiRow[parsed.multiRow.length-1].row + 1;
  if (thumbnail && i._parsedRows < DRAW.THUMB_LABEL_ROWS) i._parsedRows = DRAW.THUMB_LABEL_ROWS;

  // Resolve single date vs date range
  if (i.dateSpecification === 'point') {
    if (!i.date) {  // switched from line to dot
      i.date = {...i.dateFrom};  
      delete i.dateFrom;
      delete i.dateTo;
      delete i.fadeLeft;
      delete i.fadeRight;
      delete i.colorLeft;
      delete i.colorRight;
    }

    // derived attributes for rendering
    const msPerTick = tickSpec.get(i.date.prec).msPerTick;
    i._date = i.date.ts + Math.round(msPerTick * 0.5);
    
    i._tFrom = i.date.ts;
    i._tTo = tickSpec.get(i.date.prec).step(i.date.ts, 1)
    i._fLeft = i._tFrom + Math.round(msPerTick * 0.35);
    i._fRight = i._tTo - Math.round(msPerTick * 0.35);
    i.date._mid = Math.round((i._tFrom + i._tTo) / 2);
    i._date = i.date._mid;

  } else {
    if (i.date) { // switched from dot to line
      i.dateFrom = {...i.date};
      i.fadeLeft = {...i.date};
      i.dateTo = tickSpec.get(i.date.prec).inclusive ? {...i.date} : {ts:tickSpec.get(i.dateFrom.prec).step(i.dateFrom.ts, 1), prec:i.dateFrom.prec};
      i.fadeRight = {...i.dateTo};
      delete i.date;
    }

    if (!i.fadeLeft) i.fadeLeft = {...i.dateFrom};
    if (!i.fadeRight) i.fadeRight = {...i.dateTo};

    // these properties direct the handle locations
    i.dateFrom._mid = Math.round((i.dateFrom.ts + tickSpec.get(i.dateFrom.prec).step(i.dateFrom.ts, 1)) / 2);
    i.fadeLeft._mid = Math.round((i.fadeLeft.ts + tickSpec.get(i.fadeLeft.prec).step(i.fadeLeft.ts, 1)) / 2);
    i.fadeRight._mid = Math.round((i.fadeRight.ts + tickSpec.get(i.fadeRight.prec).step(i.fadeRight.ts, tickSpec.get(i.fadeRight.prec).inclusive ? 1 : -1)) / 2); 
    i.dateTo._mid = Math.round((i.dateTo.ts + tickSpec.get(i.dateTo.prec).step(i.dateTo.ts, tickSpec.get(i.dateTo.prec).inclusive ? 1 : -1)) / 2);

    // these properties direct rendering
    if (tickSpec.get(i.dateFrom.prec).inclusive && i.colorLeft !== undefined && i.colorLeft !== "black") {
      i._tFrom = i.dateFrom._mid;
    } else {
      i._tFrom = i.dateFrom.ts;
    }
    
    i._fLeft = i.fadeLeft._mid;
    i._fRight = i.fadeRight._mid;

    if (tickSpec.get(i.dateTo.prec).inclusive && i.colorRight !== undefined && i.colorRight != "black") {
      i._tTo = i.dateTo._mid;
    } else {
      i._tTo = tickSpec.get(i.dateTo.prec).inclusive ? tickSpec.get(i.dateTo.prec).step(i.dateTo.ts, 1) : i.dateTo.ts;
    }

    i._date = Math.round((i._fLeft + i._fRight) / 2);
  }

};

export function initializeTitle(tl) {
  // establish labelWidth
  const ctx = canvas.getContext('2d');
  ctx.font = DRAW.TITLE_FONT;
  tl._labelWidth = ctx.measureText(tl.title).width;
}

export function initializeTag(tag) {
  // establish labelWidth
  const ctx = canvas.getContext('2d');
  ctx.font = TIME.TITLE_FONT;
  tag._labelWidth = ctx.measureText(tag.label).width;
}

function validateTagProminence(item) {
  if (item.tagProminence === undefined) return;

  if (
    item.tagProminence === null ||
    typeof item.tagProminence !== 'object' ||
    Array.isArray(item.tagProminence)
  ) {
    delete item.tagProminence;
    return;
  }

  // Remove invalid or orphaned prominence overrides
  for (const [tagId, prominence] of Object.entries(item.tagProminence)) {
    if (
      !item.tagIds.includes(tagId) ||
      !Number.isInteger(prominence) ||
      prominence < 1 ||
      prominence > DRAW.MAX_PROMINENCE
    ) {
      delete item.tagProminence[tagId];
    }
  }

  // Remove property if no valid overrides remain
  if (Object.keys(item.tagProminence).length === 0) {
    delete item.tagProminence;
  }
}

function initializeRelativeChronology(subject) {
  const rc = subject.relativeChronology;
  if (!rc) return;

  rc.enabled = rc.enabled === true;
  rc.referenceDate = deserializeCompoundDate(rc.referenceDate) ?? null;

  // Remove property if no meaningful settings remain
  if (!rc.enabled && !rc.referenceDate) {
    delete subject.relativeChronology;
  }
}

export function initializeTimeline(tl) {

  const tlKey = JSON.stringify({  // id/scope necessary to distinguish private/public copies of same tl
    id: tl.id,
    scope: tl._scope
  });
  tl._key = tlKey;

  initializeTitle(tl);
  initializeRelativeChronology(tl);

  const validTagIds = new Set(tl.tags.map(tag => tag.id));  // for use below

  for (const tag of tl.tags) {
    tag._timeline = tl;
    initializeTag(tag);
    initializeRelativeChronology(tag);
  }
  
  for (const item of tl.items) {
    item._timeline = tl;

    // convert string dates loaded from storage to timestamps
    item.date = deserializeCompoundDate(item.date);
    item.dateFrom = deserializeCompoundDate(item.dateFrom);
    item.dateTo = deserializeCompoundDate(item.dateTo);
    item.fadeLeft = deserializeCompoundDate(item.fadeLeft);
    item.fadeRight = deserializeCompoundDate(item.fadeRight);

    initializeItem(item);

    // Remove tag references that do not correspond to a timeline tag
    item.tagIds = item.tagIds.filter(tagId => validTagIds.has(tagId));

    // Validate tag-specific prominence overrides
    validateTagProminence(item);

    // If no valid tags remain, force the item into the base timeline
    if (item.tagIds.length === 0) item.include = true;
  }

}

export function initializeView(vw) {
  const itemPos = filteredItemsForView(vw);
  var tFrom, tTo;
  
  // determine tFrom/tTo for the view from filtered items
  itemPos.forEach(ip => {
    if (!tFrom || ip.item._tFrom < tFrom) tFrom = ip.item._tFrom;
    if (!tTo || ip.item._tTo > tTo) tTo = ip.item._tTo;
  });
  vw.tFrom = tFrom;
  vw.tTo = tTo;
  vw.itemPos = itemPos;
}

export function filteredItemsForView(vw) {
  // return filtered array of items according to vw.tagFilter
  const tl = timelineCache.get(vw.tlKey);
  const tagFilter = vw.tagFilter;
  const items = tl.items;
  let itemPos = [];

  items.forEach(i => {
    // check item's tag assignments
    if ((!tagFilter && i.include) || i.tagIds.includes(tagFilter)) {
      itemPos.push({
        item: i,
        view: vw,
        _prominence: (tagFilter
          ? i.tagProminence?.[tagFilter] ?? i.prominence
          : i.prominence),
        yOffset: null
      })
    }
  });
  return itemPos;
}


/******************************* Timeline management *******************************/

export async function loadTimeline(file) {

  // Existing convention: no slash = private; slash = public.
  const scope = file.includes('/') ? 'public' : 'private';

  Util.showGlobalBusyCursor();

  const result =
    await loadTimelineFromStorage(scope, file);

  Util.hideGlobalBusyCursor();

  if (!result) return;

  return finishLoadedTimeline(
    result.timeline,
    result.file,
    scope
  );
}

export async function loadPublicTimelineById(id) {

  Util.showGlobalBusyCursor();

  const result =
    await loadTimelineFromStorageById(id);

  Util.hideGlobalBusyCursor();

  if (!result) return;

  return finishLoadedTimeline(
    result.timeline,
    result.file,
    'public'
  );
}

function finishLoadedTimeline(tl, file, scope) {

  if (tl.id === undefined) {
    tl.id = Util.uuid();
  }

  tl._file = file;
  tl._scope = scope;
  tl._mode = 'view';

  initializeTimeline(tl);

  timelineCache.set(tl._key, tl);

  return tl;
}

export function addNewTimeline(title) {
  // create blank timeline...
  const id = Util.uuid();
  const scope = "private";
  const tlKey = JSON.stringify({
    id:id, 
    scope:scope
  });
  const tl = {
    id:          id,
    title:       title, 
    details:     null, 
    items:      [],
    tags:        [],
    _key:        tlKey,
    _file:       null,
    _scope:      scope,
    _labelWidth: null,
    _mode:       'edit',
    _dirty:      true
  };
  initializeTitle(tl);
  timelineCache.set(tlKey, tl);

  // create view for timeline...
  const vw = {
    tlKey:     tl._key,
    scope:     tl._scope,
    tFrom:     null,
    tTo:       null,
    tagFilter: null,
    itemPos:  []
  }
  appState.views.push(vw);

  positionViews(false);
  draw(true);
}

export async function saveTimeline(tl) {
  Util.showGlobalBusyCursor();
  try {
    await savePendingImages(tl);

    const text = timelineString(tl);
    await saveTimelineToStorage("private", tl._file, text);

    await deleteOrphanedImages("private", tl._file);

    clearPendingImageData(tl);

    tl._dirty = false;

  } catch (err) {
    console.error('Save failed:', err.message);
  } finally {
    Util.hideGlobalBusyCursor();
  }
}

export async function publishTimeline(tl, searchable = true) {
  Util.showGlobalBusyCursor();

  try {
    await publishTimelineToPublic(tl._file, searchable);
  } catch (err) {
    console.error('Publish failed:', err.message);
  } finally {
    Util.hideGlobalBusyCursor();
  }
}

export function closeTimeline(tlKey) {
  const tl = timelineCache.get(tlKey);
  if (!tl) return;

  clearCachedImagesForTimeline(tl);

  timelineCache.delete(tlKey);
}


/******************************* Images *******************************/

async function savePendingImages(tl) {

  const subjects = [
    tl,
    ...tl.tags,
    ...tl.items
  ];

  for (const subject of subjects) {

    if (!subject.image?._pendingData) continue;

    const imageId =
      subject === tl
        ? 'timeline'
        : subject.id;

    // Convert the persisted data URL back into a Blob
    const response = await fetch(subject.image._pendingData);
    const blob = await response.blob();

    await saveImageToStorage(
      tl._scope,
      tl._file,
      imageId,
      blob
    );

    // Ensure the permanent image reference is present
    subject.image.file = `${imageId}_thumb.webp`;
  }
}

function clearPendingImageData(tl) {

  const subjects = [
    tl,
    ...tl.tags,
    ...tl.items
  ];

  for (const subject of subjects) {
    if (subject.image) {
      delete subject.image._pendingData;
    }
  }
}

