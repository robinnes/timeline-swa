import * as Util from './util.js';
import * as Calendar from './calendar.js';
import {DRAW} from './constants.js';
import {loadItemImageFromStorage} from './database.js';
import {serializeCompoundDate, serializeRelativeChronology, initializeTimeline, initializeView} from './timeline.js';
import {appState, timelineCache, draw} from './canvas.js';
import {positionViews} from './render.js';
import {showModalDialog} from './confirmDialog.js';
import {clearCachedImagesForTimeline} from './image.js';
import {tickSpec} from './ticks.js';

/******************************* Export timeline *******************************/

export async function exportTimeline(tl) {

  if (!tl) return;

  Util.showGlobalBusyCursor();

  try {

    const text = await timelineExportString(tl);

    downloadExport(text, exportTimelineFilename(tl));

  } catch (err) {
    console.error("Export failed:", err);

  } finally {
    Util.hideGlobalBusyCursor();
  }
}

function downloadExport(text, filename) {

  const blob = new Blob(
    [text],
    { type: "application/json;charset=utf-8" }
  );

  const url = URL.createObjectURL(blob);

  const a = document.createElement("a");
  a.href = url;
  a.download = filename;

  document.body.appendChild(a);
  a.click();
  a.remove();

  setTimeout(() => URL.revokeObjectURL(url), 0);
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

    // Newly selected/replaced image that hasn't been saved yet.
    fullSizeData = subject.image._pendingData;

  } else if (subject.image.file) {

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

async function serializeItemForExport(item, tl) {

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
    image: await serializeImageForExport(item, tl),
    tagIds: item.tagIds,
    include: item.include
  };
}

async function timelineExportString(tl) {

  const tags = await Promise.all(
    tl.tags.map(async tag => ({
      id: tag.id,
      label: tag.label,
      parentId: tag.parentId,
      order: tag.order,
      image: await serializeImageForExport(tag, tl),
      details: tag.details,
      relativeChronology: serializeRelativeChronology(tag.relativeChronology)
    }))
  );

  const items = await Promise.all(
    tl.items.map(item => serializeItemForExport(item, tl))
  );

  const data = {
    openTL: {
      format: "timeline",
      version: 1
    },
    id: tl.id,
    title: tl.title,
    details: tl.details,
    image: await serializeImageForExport(tl, tl),
    relativeChronology: serializeRelativeChronology(tl.relativeChronology),
    tags,
    items
  };

  return stringifyExport(data);
}

function stringifyExport(data) {

  return JSON.stringify(
    data,
    (key, value) => value === null ? undefined : value,
    2
  );
}

function sanitizeExportFilename(name) {

  name = name
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, "_")
    .trim();

  return `${name || "timeline"}.json`;
}

function exportTimelineFilename(tl) {

  let name = tl._file;

  if (name) {

    // Public files may contain a username/path.
    name = name.split("/").pop();

    name = name
      .replace(/\.json\.gz$/i, "")
      .replace(/\.json$/i, "")
      .replace(/\.gz$/i, "");

  } else {
    name = tl.title || "timeline";
  }

  return sanitizeExportFilename(name);
}


/******************************* Export view *******************************/

export async function exportView(vw) {

  if (!vw) return;

  const tl = timelineCache.get(vw.tlKey);
  if (!tl) return;

  Util.showGlobalBusyCursor();

  try {

    const text = await viewExportString(vw, tl);

    downloadExport(text, exportViewFilename(vw, tl));

  } catch (err) {
    console.error("View export failed:", err);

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
    sourceItems.map(async item => {

      const exported = await serializeItemForExport(item, tl);

      // Export the effective prominence within this view.
      exported.prominence = tag
        ? (item.tagProminence?.[tag.id] ?? item.prominence)
        : item.prominence;

      // A view does not carry relationships to other source tags.
      delete exported.tagProminence;
      delete exported.tagIds;
      delete exported.include;

      return exported;
    })
  );

  const subject = tag ?? tl;

  const data = {
    openTL: {
      format: "view",
      version: 1
    },

    title: subject.label ?? tl.title,
    details: subject.details ?? tl.details,
    image: await serializeImageForExport(subject, tl),
    relativeChronology: serializeRelativeChronology(subject.relativeChronology),

    items
  };

  return stringifyExport(data);
}

function exportViewFilename(vw, tl) {

  const tag = vw.tagFilter
    ? tl.tags.find(t => t.id === vw.tagFilter)
    : null;

  const name = tag?.label ?? tl.title ?? "timeline";

  return sanitizeExportFilename(name);
}


/******************************* Import timeline *******************************/

export async function importTimeline(tl) {

  if (!tl) return false;

  try {

    const file = await selectTimelineImportFile();

    if (!file) return false;

    Util.showGlobalBusyCursor();

    const text = await file.text();

    let data;

    try {
      data = JSON.parse(text);
    } catch {
      throw new Error("The selected file is not valid JSON.");
    }

    const format = validateTimelineImport(data);

    const isEmpty =
      tl.items.length === 0 &&
      tl.tags.length === 0;

    let result;

    if (format === "view") {

      result = await mergeImportedView(tl, data);

    } else {

      let mode = "Overwrite";

      if (!isEmpty) {

        Util.hideGlobalBusyCursor();

        mode = await selectImportMode();

        if (!mode) return false;

        Util.showGlobalBusyCursor();
      }

      result = await mergeImportedTimeline(tl, data, mode);
    }

    /*
     * All imported entities and images have now been prepared.
     * Validate the proposed result before modifying the destination.
     */
    validateImportResult(result);

    commitImport(tl, result);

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

async function selectImportMode() {

  const result = await showModalDialog({
    message: "Merge with or overwrite the existing timeline?",
    buttons: ["Merge", "Overwrite", "Cancel"]
    /*buttons: [
      { label: "Merge", value: "merge" },
      { label: "Overwrite", value: "overwrite" },
      { label: "Cancel", value: "cancel" }
    ]*/
  });

  if (result === "Merge" || result === "Overwrite") {
    return result;
  }

  return null;
}


/******************************* Import validation *******************************/

function validateImportedEntities(entities, entityType, ids) {

  for (const entity of entities) {

    if (
      !entity ||
      typeof entity !== "object" ||
      Array.isArray(entity)
    ) {
      throw new Error(`Invalid ${entityType} definition.`);
    }

    // IDs are also used in image filenames.
    if (
      typeof entity.id !== "string" ||
      !/^[A-Za-z0-9_-]+$/.test(entity.id) ||
      entity.id === "timeline"
    ) {
      throw new Error(
        `Every imported ${entityType} must have a filename-safe ID other than "timeline".`
      );
    }

    if (ids.has(entity.id)) {
      throw new Error(`Duplicate entity ID "${entity.id}".`);
    }

    if (
      typeof entity.label !== "string" ||
      !entity.label.trim()
    ) {
      throw new Error(
        `Every imported ${entityType} must have a label.`
      );
    }

    ids.add(entity.id);
  }
}

function validateTimelineImport(data) {

  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data)
  ) {
    throw new Error("The file does not contain an OpenTL timeline.");
  }

  /*
   * A missing format marker is treated as a full timeline.
   * This continues to accommodate AI-generated timeline files.
   */
  const format = data.openTL?.format ?? "timeline";

  if (data.openTL) {

    if (data.openTL.version !== 1) {
      throw new Error(
        `Unsupported OpenTL version: ${data.openTL.version ?? "unknown"}.`
      );
    }
  }

  if (format !== "timeline" && format !== "view") {
    throw new Error(`Unsupported OpenTL format: ${format}.`);
  }

  if (!Array.isArray(data.items)) {
    throw new Error('The timeline must contain an "items" array.');
  }

  if (
    data.tags !== undefined &&
    !Array.isArray(data.tags)
  ) {
    throw new Error('"tags" must be an array.');
  }

  if (format === "view" && data.tags?.length) {
    throw new Error("A view import cannot contain tag definitions.");
  }

  const ids = new Set();

  validateImportedEntities(data.tags ?? [], "tag", ids);
  validateImportedEntities(data.items, "item", ids);
  validateRelativeChronology(
    data.relativeChronology,
    "The imported timeline or view"
  );

  for (const tag of data.tags ?? []) {

    validateRelativeChronology(
      tag.relativeChronology,
      `Tag "${tag.label}"`
    );

    if (tag.parent != null) {
      throw new Error(
        `Tag "${tag.label}" must use parentId instead of parent.`
      );
    }

    if (
      tag.parentId != null &&
      typeof tag.parentId !== "string"
    ) {
      throw new Error(
        `Tag "${tag.label}" has an invalid parentId.`
      );
    }

    if (tag.parentId === tag.id) {
      throw new Error(
        `Tag "${tag.label}" cannot be its own parent.`
      );
    }

    if (
      tag.order != null &&
      !Number.isFinite(tag.order)
    ) {
      throw new Error(
        `Tag "${tag.label}" has an invalid order.`
      );
    }
  }

  for (const item of data.items) {

    if (item.tags != null) {
      throw new Error(
        `Item "${item.label}" must use tagIds instead of tags.`
      );
    }

    if (
      item.tagIds != null &&
      !Array.isArray(item.tagIds)
    ) {
      throw new Error(
        `Item "${item.label}" must have an array of tagIds.`
      );
    }

    if (
      item.tagIds?.some(id => typeof id !== "string")
    ) {
      throw new Error(
        `Item "${item.label}" contains an invalid tag ID.`
      );
    }

    if (
      item.tagProminence != null &&
      (
        typeof item.tagProminence !== "object" ||
        Array.isArray(item.tagProminence)
      )
    ) {
      throw new Error(
        `Item "${item.label}" has invalid tagProminence.`
      );
    }
  }

  return format;
}

function validateImportResult(result) {

  /*
   * Validate the complete resulting timeline, rather than just the
   * imported entities. This permits partial imports to reference
   * tags already present in the destination.
   */
  const ids = new Set();

  validateImportedEntities(result.tags, "tag", ids);
  validateImportedEntities(result.items, "item", ids);

  const tagsById = new Map(
    result.tags.map(tag => [tag.id, tag])
  );

  for (const tag of result.tags) {

    if (
      tag.parentId != null &&
      !tagsById.has(tag.parentId)
    ) {
      throw new Error(
        `Tag "${tag.label}" refers to an unknown parent ID "${tag.parentId}".`
      );
    }
  }

  validateTagHierarchy(tagsById);

  /*
   * Remove orphaned item tag references and prominence overrides.
   * Do this on the proposed result, not the destination timeline.
   */
  for (const item of result.items) {

    item.tagIds = [...new Set(
      (item.tagIds ?? []).filter(id => tagsById.has(id))
    )];

    if (item.tagProminence) {

      const tagProminence = Object.create(null);

      for (const [tagId, prominence] of Object.entries(item.tagProminence)) {

        if (!item.tagIds.includes(tagId)) continue;

        if (
          !Number.isInteger(prominence) ||
          prominence < 1 ||
          prominence > 5
        ) {
          continue;
        }

        tagProminence[tagId] = prominence;
      }

      item.tagProminence =
        Object.keys(tagProminence).length
          ? tagProminence
          : undefined;
    }

    if (item.tagIds.length === 0) {
      item.include = true;
    }
  }
}

function validateTagHierarchy(tagsById) {

  const validated = new Set();

  for (const tag of tagsById.values()) {

    const visited = new Set();

    let current = tag;

    while (current) {

      if (validated.has(current.id)) break;

      if (visited.has(current.id)) {
        throw new Error(
          `Circular tag hierarchy involving "${current.label}".`
        );
      }

      visited.add(current.id);

      current = current.parentId == null
        ? null
        : tagsById.get(current.parentId);
    }

    for (const id of visited) {
      validated.add(id);
    }
  }
}

function validateRelativeChronology(rc, subjectLabel) {

  if (rc == null) return;

  if (
    typeof rc !== "object" ||
    Array.isArray(rc) ||
    typeof rc.enabled !== "boolean"
  ) {
    throw new Error(
      `${subjectLabel} has invalid relativeChronology.`
    );
  }

  const d = rc.referenceDate;

  if (d == null) return;

  if (
    typeof d !== "object" ||
    Array.isArray(d) ||
    !tickSpec.has(d.prec)
  ) {
    throw new Error(
      `${subjectLabel} has an invalid reference date.`
    );
  }

  let ts;

  try {
    ts = typeof d.ts === "string"
      ? Calendar.isoStringToTs(d.ts)
      : d.ts;
  } catch {
    ts = NaN;
  }

  if (
    !Number.isFinite(ts) ||
    !Number.isFinite(new Date(ts).getTime())
  ) {
    throw new Error(
      `${subjectLabel} has an invalid reference date timestamp.`
    );
  }

}

/******************************* Merge / Overwrite timeline *******************************/

async function mergeImportedTimeline(tl, data, mode) {

  const overwrite = mode === "Overwrite";

  /*
   * Work with temporary collections so validation or image-processing
   * failures do not modify the destination timeline.
   */
  const tagsById = new Map(
    overwrite
      ? []
      : tl.tags.map(tag => [tag.id, { ...tag }])
  );

  const itemsById = new Map(
    overwrite
      ? []
      : tl.items.map(item => [item.id, { ...item }])
  );

  const importedTags = data.tags ?? [];

  /*
   * Imported entities replace existing entities with matching IDs.
   * No properties are inherited from the replaced entities.
   */
  for (let index = 0; index < importedTags.length; index++) {

    const source = importedTags[index];

    const tag = await deserializeImportedTag(source, index);

    tagsById.set(tag.id, tag);
  }

  for (const source of data.items) {

    const item = await deserializeImportedItem(source);

    itemsById.set(item.id, item);
  }

  const result = {
    tags: [...tagsById.values()],
    items: [...itemsById.values()],

    title: tl.title,
    details: tl.details,
    image: tl.image,
    relativeChronology: tl.relativeChronology
  };

  normalizeImportedTagOrder(
    result.tags,
    overwrite ? [] : tl.tags,
    importedTags,
    mode
  );

  /*
   * The destination timeline retains its identity and storage location.
   *
   * Overwrite replaces its metadata.
   * Merge updates metadata only when explicitly supplied.
   */
  if (data.title !== undefined) {
    result.title = data.title;
  }

  if (overwrite || data.details !== undefined) {
    result.details = data.details ?? null;
  }

  if (overwrite || data.image !== undefined) {

    result.image = await deserializeImportedImage(
      data.image,
      "timeline"
    );
  }

  if (overwrite || data.relativeChronology !== undefined) {
    result.relativeChronology = data.relativeChronology ?? undefined;
  }

  return result;
}


/******************************* Merge imported view *******************************/

async function mergeImportedView(tl, data) {

  /*
   * A view import creates a new root tag representing the imported
   * view. Existing items retain their identities and relationships.
   */
  const tags = tl.tags.map(tag => ({ ...tag }));

  const itemsById = new Map(
    tl.items.map(item => [item.id, { ...item }])
  );

  const tagId = createViewTagId(tl, data);

  const viewTag = {
    id: tagId,
    label: data.title?.trim() || importedTagLabel(),
    parentId: null,
    order: nextRootTagOrder(tl),
    details: data.details ?? null,
    relativeChronology: data.relativeChronology ?? undefined,
    image: await deserializeImportedImage(data.image, tagId)
  };

  tags.push(viewTag);

  for (const source of data.items) {

    const existing = itemsById.get(source.id);

    const item = await deserializeImportedItem(source);

    if (existing) {

      /*
       * Preserve relationships and base-timeline presentation.
       * Ordinary item properties are replaced by the imported values.
       */
      item.tagIds = [...new Set([
        ...(existing.tagIds ?? []),
        tagId
      ])];

      item.include = existing.include ?? true;

      item.prominence = existing.prominence ?? 3;

      item.tagProminence = Object.assign(
        Object.create(null),
        existing.tagProminence ?? {}
      );

      /*
       * The prominence in the exported view becomes an override
       * for the newly created destination tag.
       */
      const viewProminence = source.prominence ?? 3;

      if (viewProminence !== item.prominence) {
        item.tagProminence[tagId] = viewProminence;
      }

      if (!Object.keys(item.tagProminence).length) {
        item.tagProminence = undefined;
      }

    } else {

      /*
       * New items are initially visible only within the imported view.
       */
      item.tagIds = [tagId];
      item.include = false;
      item.tagProminence = undefined;
    }

    itemsById.set(item.id, item);
  }

  return {
    tags,
    items: [...itemsById.values()],

    // A view import never changes timeline-level metadata.
    title: tl.title,
    details: tl.details,
    image: tl.image,
    relativeChronology: tl.relativeChronology
  };
}

function createViewTagId(tl, data) {

  /*
   * This is a genuinely new tag, not a replacement ID for an
   * imported entity.
   */
  const usedIds = new Set([
    "timeline",
    ...tl.tags.map(tag => tag.id),
    ...tl.items.map(item => item.id),
    ...data.items.map(item => item.id)
  ]);

  let id;

  do {
    id = Util.uuid();
  } while (usedIds.has(id));

  return id;
}

function importedTagLabel() {

  const stamp = new Date().toLocaleString("en-US", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "numeric",
    minute: "2-digit"
  });

  return `Imported ${stamp}`;
}

function nextRootTagOrder(tl) {

  const rootTags = tl.tags.filter(tag => !tag.parentId);

  if (!rootTags.length) return 0;

  return Math.max(
    ...rootTags.map(tag => tag.order ?? 0)
  ) + 1;
}


/******************************* Tag ordering *******************************/

function normalizeImportedTagOrder(
  tags,
  existingTags,
  importedTags,
  mode
) {

  const existingById = new Map(
    existingTags.map(tag => [tag.id, tag])
  );

  const importedById = new Map(
    importedTags.map((tag, index) => [
      tag.id,
      {
        order: tag.order ?? index,
        index
      }
    ])
  );

  // Group tags by their resulting parent.
  const siblingsByParent = new Map();

  for (const tag of tags) {

    const parentId = tag.parentId ?? null;

    if (!siblingsByParent.has(parentId)) {
      siblingsByParent.set(parentId, []);
    }

    siblingsByParent.get(parentId).push(tag);
  }

  for (const siblings of siblingsByParent.values()) {

    if (mode === "Overwrite") {

      // Honor the imported relative ordering.
      siblings.sort(
        (a, b) => (a.order ?? 0) - (b.order ?? 0)
      );

    } else {

      const retained = [];
      const appended = [];

      for (const tag of siblings) {

        const existing = existingById.get(tag.id);

        const sameParent =
          existing &&
          (existing.parentId ?? null) ===
          (tag.parentId ?? null);

        if (sameParent) {

          // Preserve the destination order of existing siblings.
          tag.order = existing.order ?? 0;

          retained.push(tag);

        } else {

          // New and reparented tags follow existing siblings.
          appended.push(tag);
        }
      }

      retained.sort(
        (a, b) => (a.order ?? 0) - (b.order ?? 0)
      );

      appended.sort((a, b) => {

        const aImport = importedById.get(a.id);
        const bImport = importedById.get(b.id);

        const aOrder = aImport?.order ?? a.order ?? 0;
        const bOrder = bImport?.order ?? b.order ?? 0;

        return (
          aOrder - bOrder ||
          (aImport?.index ?? 0) - (bImport?.index ?? 0)
        );
      });

      siblings.length = 0;
      siblings.push(...retained, ...appended);
    }

    // Normalize sibling order to consecutive integers.
    siblings.forEach((tag, index) => {
      tag.order = index;
    });
  }
}


/******************************* Deserialize imported entities *******************************/

async function deserializeImportedTag(source, index) {

  return {
    id: source.id,
    label: source.label.trim(),
    parentId: source.parentId ?? null,
    order: source.order ?? index,
    details: source.details ?? null,
    relativeChronology: source.relativeChronology ?? undefined,
    image: await deserializeImportedImage(
      source.image,
      source.id
    )
  };

}

async function deserializeImportedItem(source) {

  return {
    id: source.id,

    itemType:
      source.itemType ?? "event",

    dateSpecification:
      source.dateSpecification ??
      (source.dateFrom || source.dateTo ? "range" : "point"),

    prominence:
      source.prominence ?? 3,

    tagProminence:
      source.tagProminence
        ? Object.assign(
            Object.create(null),
            source.tagProminence
          )
        : undefined,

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

    tagIds:
      [...(source.tagIds ?? [])],

    include:
      source.include ?? true,

    image:
      await deserializeImportedImage(
        source.image,
        source.id
      )
  };
}


/******************************* Commit import *******************************/

function commitImport(tl, result) {

  /*
   * Retain the previous state in case initialization fails.
   * The destination timeline object itself is never replaced.
   */
  const previous = {
    tags: tl.tags,
    items: tl.items,
    title: tl.title,
    details: tl.details,
    image: tl.image,
    relativeChronology: tl.relativeChronology,
    dirty: tl._dirty
  };

  const selected = appState.selected;

  const selectedItemId =
    selected?.timeline === tl
      ? selected.item?.id
      : null;

  const affectedViews = appState.views.filter(
    vw => vw.tlKey === tl._key
  );

  const previousViewFilters = affectedViews.map(vw => ({
    vw,
    tagFilter: vw.tagFilter
  }));

  try {

    /*
     * Only editable timeline properties are replaced.
     * tl.id, tl._key, tl._file, tl._scope and tl._mode remain intact.
     */
    tl.tags = result.tags;
    tl.items = result.items;

    tl.title = result.title;
    tl.details = result.details;
    tl.image = result.image;
    tl.relativeChronology = result.relativeChronology;

    initializeTimeline(tl);

    const validTagIds = new Set(
      tl.tags.map(tag => tag.id)
    );

    for (const vw of affectedViews) {

      /*
       * An Overwrite may remove a tag associated with an open view.
       * Convert such a view to the base timeline.
       */
      if (
        vw.tagFilter &&
        !validTagIds.has(vw.tagFilter)
      ) {
        vw.tagFilter = null;
      }

      initializeView(vw);
    }

    /*
     * Selected items may have been replaced or removed.
     * Resolve the selection to the resulting item object.
     */
    if (selected?.timeline === tl) {

      selected.item = selectedItemId
        ? tl.items.find(item => item.id === selectedItemId) ?? null
        : null;
    }

    /*
     * Existing image cache entries may refer to replaced images
     * belonging to the same entity IDs.
     */
    clearCachedImagesForTimeline(tl);

    tl._dirty = true;

    positionViews(false);
    draw(true);

  } catch (err) {

    // Restore the destination if initialization failed.
    tl.tags = previous.tags;
    tl.items = previous.items;
    tl.title = previous.title;
    tl.details = previous.details;
    tl.image = previous.image;
    tl.relativeChronology = previous.relativeChronology;
    tl._dirty = previous.dirty;

    initializeTimeline(tl);

    for (const { vw, tagFilter } of previousViewFilters) {

      vw.tagFilter = tagFilter;

      initializeView(vw);
    }

    if (selected?.timeline === tl) {

      selected.item = selectedItemId
        ? tl.items.find(item => item.id === selectedItemId) ?? null
        : null;
    }

    positionViews(false);
    draw(true);

    throw err;
  }
}


/******************************* Import images *******************************/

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