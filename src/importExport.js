import * as Util from './util.js';
import {DRAW} from './constants.js';
import {loadItemImageFromStorage} from './database.js';
import {serializeCompoundDate, initializeTimeline, initializeView} from './timeline.js';
import {appState, timelineCache, draw} from './canvas.js';
import {positionViews} from './render.js';


/******************************* Export timeline *******************************/

export async function exportTimeline(tl) {

  if (!tl) return;

  Util.showGlobalBusyCursor();

  try {
    const text = await timelineExportString(tl);

    const blob = new Blob(
      [text],
      { type: 'application/json;charset=utf-8' }
    );

    const url = URL.createObjectURL(blob);

    const a = document.createElement('a');
    a.href = url;
    a.download = exportTimelineFilename(tl);

    document.body.appendChild(a);
    a.click();
    a.remove();

    setTimeout(() => URL.revokeObjectURL(url), 0);  // don't revoke object URL synchronously; this is safer

  } catch (err) {
    console.error('Export failed:', err);

  } finally {
    Util.hideGlobalBusyCursor();
  }
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);

    reader.readAsDataURL(blob);
  });
}

async function serializeImageForExport(subject, tl) {

  if (!subject?.image) return undefined;

  let fullSizeData;

  if (subject.image._pendingData) {
    // Newly selected/replaced image that hasn't been saved yet
    fullSizeData = subject.image._pendingData;

  } else if (subject.image.file) {
    // Existing saved image
    const imageFile = `${tl._file}/${subject.image.file}`;

    const blob = await loadItemImageFromStorage(
      tl._scope,
      imageFile
    );

    if (blob) {
      fullSizeData = await blobToDataUrl(blob);
    }
  }

  return fullSizeData
    ? { thumbnail: fullSizeData }
    : undefined;
}

async function timelineExportString(tl) {

  const tags = await Promise.all(
    tl.tags.map(async tag => ({
      id: tag.id,
      label: tag.label,
      parentId: tag.parentId,
      order: tag.order,
      image: await serializeImageForExport(tag, tl),
      details: tag.details
    }))
  );

  const items = await Promise.all(
    tl.items.map(async item => ({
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
      image: await serializeImageForExport(item, tl),
      tagIds: item.tagIds,
      include: item.include
    }))
  );

  const txt = {
    openTL: {
      format: "timeline",
      version: 1
    },
    id: tl.id,
    title: tl.title,
    details: tl.details,
    image: await serializeImageForExport(tl, tl),
    tags,
    items
  };

  return JSON.stringify(
    txt,
    (key, value) => value === null ? undefined : value,
    2
  );
}

function exportTimelineFilename(tl) {

  let name = tl._file;

  if (name) {
    // Public files may contain a username/path
    name = name.split('/').pop();

    // Remove the storage extensions
    name = name
      .replace(/\.json\.gz$/i, '')
      .replace(/\.json$/i, '')
      .replace(/\.gz$/i, '');
  } else {
    name = tl.title || 'timeline';
  }

  // Remove characters that are troublesome in filenames
  name = name.replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').trim();

  if (!name) name = 'timeline';

  return `${name}.json`;
}


/******************************* Export view *******************************/

export async function exportView(vw) {

  if (!vw) return;

  const tl = timelineCache.get(vw.tlKey);
  if (!tl) return;

  Util.showGlobalBusyCursor();

  try {
    const text = await viewExportString(vw, tl);

    const blob = new Blob(
      [text],
      { type: 'application/json;charset=utf-8' }
    );

    const url = URL.createObjectURL(blob);

    const a = document.createElement('a');
    a.href = url;
    a.download = exportViewFilename(vw, tl);

    document.body.appendChild(a);
    a.click();
    a.remove();

    setTimeout(() => URL.revokeObjectURL(url), 0);

  } catch (err) {
    console.error('View export failed:', err);

  } finally {
    Util.hideGlobalBusyCursor();
  }
}

async function viewExportString(vw, tl) {

  const tag = vw.tagFilter
    ? tl.tags.find(t => t.id === vw.tagFilter)
    : null;

  const sourceItems = tl.items.filter(item => {
    if (vw.tagFilter) {
      return item.tagIds.includes(vw.tagFilter);
    }
    return item.include;
  });

  const items = await Promise.all(
    sourceItems.map(async item => ({
      id: item.id,
      itemType: item.itemType,
      dateSpecification: item.dateSpecification,
      prominence: item.prominence,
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
      image: await serializeImageForExport(item, tl),

      // A view export becomes an independent timeline.
      // Do not preserve the source timeline's tag relationships.
      tagIds: [],
      include: true
    }))
  );

  const subject = tag ?? tl;

  const txt = {
    openTL: {
      format: "timeline",
      version: 1
    },

    // No timeline ID. Importing this as a new timeline should
    // cause OpenTL to assign its own identity.
    title: subject.label ?? tl.title,
    details: subject.details ?? tl.details,
    image: await serializeImageForExport(subject, tl),

    // Views deliberately do not carry tag definitions.
    tags: [],

    items
  };

  return JSON.stringify(
    txt,
    (key, value) => value === null ? undefined : value,
    2
  );
}

function exportViewFilename(vw, tl) {

  const tag = vw.tagFilter
    ? tl.tags.find(t => t.id === vw.tagFilter)
    : null;

  let name = tag?.label ?? tl.title ?? 'timeline';

  name = name
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
    .trim();

  if (!name) name = 'timeline';

  return `${name}.json`;
}


/******************************* Import timeline *******************************/

export async function importTimeline(tl) {

  if (!tl) return false;

  try {
    const file = await selectTimelineImportFile();
    if (!file) return false;  // user cancelled

    Util.showGlobalBusyCursor();

    const text = await file.text();

    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error("The selected file is not valid JSON.");
    }

    validateTimelineImport(data);

    /*
     * Treat a completely empty timeline as the destination for the
     * imported timeline. Otherwise merge the imported material into
     * the existing timeline.
     */
    const isEmpty =
      tl.items.length === 0 &&
      tl.tags.length === 0;

    await mergeImportedTimeline(tl, data, isEmpty);

    /*
     * Reinitialize the timeline because imported dates are strings,
     * labels need measuring, and _timeline references need establishing.
     */
    initializeTimeline(tl);

    /*
     * Existing views reference the same timeline object/key, so rebuild
     * their item positions after adding the imported material.
     */
    for (const vw of appState.views) {
      if (vw.tlKey === tl._key) {
        initializeView(vw);
      }
    }

    tl._dirty = true;

    positionViews(false);
    draw(true);

    return true;

  } catch (err) {
    console.error("Import failed:", err);
    alert(`Import failed: ${err.message}`);
    return false;

  } finally {
    Util.hideGlobalBusyCursor();
  }
}

function selectTimelineImportFile() {

  return new Promise(resolve => {

    const input = document.createElement("input");

    input.type = "file";
    input.accept = ".json,application/json";
    input.hidden = true;

    document.body.appendChild(input);

    function finish(file) {
      input.remove();
      resolve(file);
    }

    input.addEventListener("change", () => {
      finish(input.files?.[0] ?? null);
    }, { once: true });

    input.addEventListener("cancel", () => {
      finish(null);
    }, { once: true });

    input.click();
  });
}

function validateImportedEntities(entities, entityType, ids) {
  for (const entity of entities) {
    if (!entity || typeof entity !== "object" || Array.isArray(entity)) {
      throw new Error(`Invalid ${entityType} definition.`);
    }

    // IDs are also used in image filenames. UUIDs are not required.
    if (typeof entity.id !== "string" || !/^[A-Za-z0-9_-]+$/.test(entity.id) || entity.id === "timeline") {
      throw new Error(`Every imported ${entityType} must have a filename-safe ID other than "timeline".`);
    }

    if (ids.has(entity.id)) {
      throw new Error(`Duplicate entity ID "${entity.id}".`);
    }

    if (typeof entity.label !== "string" || !entity.label.trim()) {
      throw new Error(`Every imported ${entityType} must have a label.`);
    }

    ids.add(entity.id);
  }
}

function validateTimelineImport(data) {

  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("The file does not contain an OpenTL timeline.");
  }

  /*
   * If an OpenTL format marker is present, it must be one we understand.
   *
   * The marker is not mandatory here so that AI-generated timeline files
   * can remain relatively easy to produce.
   */
  if (data.openTL) {
    if (data.openTL.format !== "timeline") {
      throw new Error(
        `Unsupported OpenTL format: ${data.openTL.format ?? "unknown"}.`
      );
    }

    if (data.openTL.version !== 1) {
      throw new Error(
        `Unsupported OpenTL timeline version: ${data.openTL.version ?? "unknown"}.`
      );
    }
  }

  if (!Array.isArray(data.items)) {
    throw new Error('The timeline must contain an "items" array.');
  }

  if (data.tags !== undefined && !Array.isArray(data.tags)) {
    throw new Error('"tags" must be an array.');
  }

  const ids = new Set();
  validateImportedEntities(data.tags ?? [], "tag", ids);
  validateImportedEntities(data.items, "item", ids);

  // Reject obsolete label-based relationships rather than silently losing them.
  for (const tag of data.tags ?? []) {
    if (tag.parent != null) {
      throw new Error(`Tag "${tag.label}" must use parentId instead of parent.`);
    }
  }
  for (const item of data.items) {
    if (item.tags != null) {
      throw new Error(`Item "${item.label}" must use tagIds instead of tags.`);
    }
    if (item.tagIds != null && !Array.isArray(item.tagIds)) {
      throw new Error(`Item "${item.label}" must have an array of tagIds.`);
    }
  }
}

async function mergeImportedTimeline(tl, data, isEmpty) {

  const importedTags = data.tags ?? [];
  const importedItems = data.items ?? [];

  /*
   * Preserve existing IDs where possible, but never permit an imported
   * entity to collide with something already in the destination.
   */
  const usedIds = new Set([
    "timeline", // reserved for the timeline thumbnail
    ...tl.tags.map(tag => tag.id),
    ...tl.items.map(item => item.id)
  ]);

  // Translate source tag IDs to destination IDs after collision handling.
  const importedTagIdMap = new Map();

  let importTag = null;

  if (!isEmpty) {

    importTag = {
      id: uniqueImportedId(null, usedIds),
      label: importedTagLabel(),
      parentId: null,
      order: nextRootTagOrder(tl),
      image: null,
      details: null
    };

    usedIds.add(importTag.id);
    tl.tags.push(importTag);
  }


  /*
   * First pass: create every imported tag and assign its ID.
   * Parent relationships are resolved in a second pass so tag ordering
   * in the JSON file doesn't matter.
   */
  const newTags = [];

  for (let index = 0; index < importedTags.length; index++) {

    const source = importedTags[index];

    const id = uniqueImportedId(
      source.id,
      usedIds
    );

    usedIds.add(id);

    const tag = {
      id,
      label: source.label.trim(),
      parentId: null,
      order: source.order ?? index,
      details: source.details ?? null
    };

    importedTagIdMap.set(source.id, id);

    tag.image = await deserializeImportedImage(
      source.image,
      id
    );

    newTags.push({
      source,
      tag
    });
  }


  // Second pass: resolve parent IDs after all tags have been assigned IDs.
  for (const { source, tag } of newTags) {
    if (source.parentId) {
      const parentId = importedTagIdMap.get(source.parentId);
      if (!parentId) {
        throw new Error(`Tag "${tag.label}" refers to an unknown parent ID.`);
      }
      tag.parentId = parentId;
    } else {
      tag.parentId = importTag?.id ?? null;
    }
  }

  for (const { tag } of newTags) {
    tl.tags.push(tag);
  }


  /*
   * If the destination is empty, the imported timeline metadata becomes
   * its metadata. We deliberately retain tl.id: the blank timeline is the
   * destination object and may already have views/cache entries referring
   * to its identity.
   */
  if (isEmpty) {

    if (data.title !== undefined) {
      tl.title = data.title;
    }

    if (data.details !== undefined) {
      tl.details = data.details;
    }

    if (data.image?.thumbnail) {
      tl.image = await deserializeImportedImage(
        data.image,
        "timeline"
      );
    } else {
      tl.image = null;
    }
  }


  for (const source of importedItems) {

    const id = uniqueImportedId(
      source.id,
      usedIds
    );

    usedIds.add(id);

    const tagIds = resolveImportedItemTags(
      source,
      importedTagIdMap
    );

    /*
     * Every item merged into an existing timeline is also explicitly
     * associated with the generated Imported... tag.
     */
    if (importTag && !tagIds.includes(importTag.id)) {
      tagIds.push(importTag.id);
    }

    const item = {
      id,

      itemType:
        source.itemType ?? "event",

      dateSpecification:
        source.dateSpecification ??
        (source.dateFrom || source.dateTo ? "range" : "point"),

      prominence:
        source.prominence ?? 3,

      tagProminence:
        resolveImportedTagProminence(source, importedTagIdMap),

      label:
        source.label,

      date:
        source.date,

      dateFrom:
        source.dateFrom,

      dateTo:
        source.dateTo,

      fadeLeft:
        source.fadeLeft,

      fadeRight:
        source.fadeRight,

      color:
        source.color,

      colorLeft:
        source.colorLeft,

      colorRight:
        source.colorRight,

      details:
        source.details ?? null,

      tagIds,

      /*
       * An imported standalone/view timeline should appear normally.
       *
       * When merging into an existing timeline, keep the imported material
       * out of the base view initially; its Imported... tag provides an
       * immediate view of the entire imported set.
       */
      include:
        isEmpty
          ? (source.include ?? true)
          : false
    };

    item.image = await deserializeImportedImage(
      source.image,
      id
    );

    tl.items.push(item);
  }
}

function resolveImportedItemTags(item, importedTagIdMap) {
  if (!Array.isArray(item.tagIds)) return [];

  return [...new Set(
    item.tagIds
      .map(id => importedTagIdMap.get(id))
      .filter(Boolean)
  )];
}

function resolveImportedTagProminence(item, importedTagIdMap) {
  const source = item.tagProminence;

  if (
    !source ||
    typeof source !== "object" ||
    Array.isArray(source)
  ) {
    return undefined;
  }

  const result = Object.create(null);

  for (const [sourceId, prominence] of Object.entries(source)) {
    const id = importedTagIdMap.get(sourceId);

    // Ignore overrides referencing unknown tags
    if (!id) continue;

    result[id] = prominence;
  }

  return Object.keys(result).length > 0
    ? result
    : undefined;
}

function uniqueImportedId(requestedId, usedIds) {

  if (requestedId && !usedIds.has(requestedId)) {
    return requestedId;
  }

  let id;

  do {
    id = Util.uuid();
  } while (usedIds.has(id));

  return id;
}

function importedTagLabel() {

  const now = new Date();

  const stamp = now.toLocaleString("en-US", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "numeric",
    minute: "2-digit"
  });

  return `Imported ${stamp}`;
}

function nextRootTagOrder(tl) {

  const rootTags = tl.tags.filter(
    tag => !tag.parentId
  );

  if (rootTags.length === 0) return 0;

  return Math.max(
    ...rootTags.map(tag => tag.order ?? 0)
  ) + 1;
}

/*
 * Portable images contain the full-sized image as image.thumbnail.
 *
 * Internally OpenTL needs:
 *
 *   thumbnail     small image used on the canvas
 *   file          eventual blob filename
 *   _pendingData  full-sized image waiting to be committed
 *
 * Nothing is written to Blob Storage here.
 */
async function deserializeImportedImage(image, imageId) {

  const fullSizeData = image?.thumbnail;

  if (!fullSizeData) {
    return undefined;
  }

  if (
    typeof fullSizeData !== "string" ||
    !/^data:image\/(?:webp|png|jpeg);base64,/i.test(fullSizeData)
  ) {
    throw new Error("An imported image contains invalid image data.");
  }

  const thumbnail = await resizeImportedImage(
    fullSizeData,
    DRAW.THUMB_LABEL_SIZE,
    DRAW.THUMB_LABEL_SIZE
  );

  return {
    thumbnail,
    file: `${imageId}_thumb.webp`,
    _pendingData: fullSizeData
  };
}

function resizeImportedImage(dataUrl, width, height) {

  return new Promise((resolve, reject) => {

    const img = new Image();

    img.onload = () => {

      try {
        const canvas = document.createElement("canvas");

        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext("2d");

        ctx.drawImage(
          img,
          0,
          0,
          width,
          height
        );

        resolve(
          canvas.toDataURL("image/webp", 0.9)
        );

      } catch (err) {
        reject(err);
      }
    };

    img.onerror = () => {
      reject(
        new Error("An imported image could not be decoded.")
      );
    };

    img.src = dataUrl;
  });
}