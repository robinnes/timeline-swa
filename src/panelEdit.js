import * as Calendar from './calendar.js';
import * as Util from './util.js';
import {DRAW, TIME} from './constants.js';
import {appState, draw, focusView, timelineCache, getNewCompoundDate} from './canvas.js';
import {positionLabels, positionViews} from './render.js';
import {closeTimeline, loadTimeline, saveTimeline, publishTimeline, initializeItem, initializeTitle} from './timeline.js';
import {openSaveAsTimelineDialog} from './fileDialog.js';
import {showModalDialog} from './confirmDialog.js';
import {clearImageBlobCache} from './image.js';
import {openImageThumbnailDialog, removeImageThumbnail} from './imageModal.js';
import {initTagsUI, renderTagsUI, initTagPickerUI, renderTagPickerUI} from './tagsEdit.js';
import {getAuthState, saveSessionState} from './session.js';
import {openSelectedView, openSidebar, closeSidebar, showPanel, setActiveEditTab, setSidebarViewReadOnly, setSidebarItemReadOnly} from './panel.js';
import {exportTimeline, exportView, importTimeline} from './importExport.js';
import {showShareLinkDialog} from './shareLink.js';

const subpanelTabs = document.querySelectorAll('.subpanel__tabs');

const timelineEditBtn = document.getElementById('timeline-edit');
const timelineCancelBtn = document.getElementById('timeline-cancel');
const timelineSaveBtn = document.getElementById('timeline-save');
const timelinePublishBtn = document.getElementById('timeline-publish');
const timelineShareBtn = document.getElementById('timeline-share');

const viewTimelineFooter = document.getElementById('view-timeline-footer');
const viewItemFooter = document.getElementById('view-item-footer');
const importTimelineBtn = document.getElementById('timeline-import');
const exportTimelineBtn = document.getElementById('timeline-export');

const itemDeleteBtn = document.getElementById('item-delete');
const itemShareBtn = document.getElementById('item-share');
const editItemLabel = document.getElementById('edit-item-label');
const itemCopyLinkBtn = document.getElementById('item-copy-link');
const editItemDetails = document.getElementById('edit-item-details');
const editTimelineTitle = document.getElementById('edit-timeline-title');
const editTimelineDetails = document.getElementById('edit-timeline-details');
const editTagDetails = document.getElementById('edit-tag-details');
const colorTargetRadios = Array.from(document.querySelectorAll('input[name="color-target"]'));
const colorButtons = Array.from(document.querySelectorAll('.color-btn'));
const itemTypeButtons = Array.from(document.querySelectorAll('input[name="item-type"]'));
const dateSpecificationButtons = Array.from(document.querySelectorAll('input[name="date-spec"]'));
const prominenceSlider = document.getElementById('item-prominence');
const prominenceOverride = document.getElementById('prominence-override');
const prominenceOverrideLabel = document.getElementById('prominence-override-label');
const prominenceResetBtn = document.getElementById('prominence-reset');

const selectItemThumbnailBtn = document.getElementById('select-item-thumbnail-btn');
const closeItemThumbnailBtn = document.getElementById('close-item-thumbnail-btn');
const selectTimelineThumbnailBtn = document.getElementById('select-timeline-thumbnail-btn');
const closeTimelineThumbnailBtn = document.getElementById('close-timeline-thumbnail-btn');
const selectTagThumbnailBtn = document.getElementById('select-tag-thumbnail-btn');
const closeTagThumbnailBtn = document.getElementById('close-tag-thumbnail-btn');


/* ------------------- Subpanel navigation (scoped per panel) -------------------- */

for (const tabsEl of subpanelTabs) {
  tabsEl.addEventListener('click', (e) => {
    const btn = e.target.closest('.subtab-btn');
    if (!btn || !tabsEl.contains(btn)) return;

    e.preventDefault();
    if (btn.disabled) return;

    const targetId = btn.dataset.target;  
    if (!targetId) return;

    showSubpanel(targetId);
  });
}

function showSubpanel(targetId) {

  const targetEl = document.getElementById(targetId);  // the tab to show
  const panelEl = targetEl.closest('.panel');  // the edit item or timeline panel

  for (const b of panelEl.querySelectorAll('.subtab-btn')) {  // iterate subpanel buttons on the panel
    const isTarget = b.dataset.target === targetId;
    b.classList.toggle('is-active', isTarget);
    b.setAttribute('aria-selected', isTarget ? 'true' : 'false');
  }

  for (const sp of panelEl.querySelectorAll('.subpanel')) {  // iterate subpanels on the panel
    const isActive = sp === targetEl;
    sp.toggleAttribute('hidden', !isActive);
    sp.toggleAttribute('inert', !isActive);
  }

  // import/export button config varies by subpanel
  if (!document.getElementById("panel-edit-timeline").hidden) {
    updateImportExportButtons();
  }
}


/* ------------------- Open view/item: all fields -------------------- */

export function openSelectedViewAll(display) {
  const vw = appState.selected.view;
  const tl = timelineCache.get(vw.tlKey);
  appState.selected.timeline = tl;
  const editMode = (tl._mode==="edit");

  const panel = editMode ? "panel-edit-timeline" : "panel-view-timeline";
  showPanel(panel);
  setActiveEditTab('timeline');

  if (editMode && vw.tagFilter) showSubpanel('subpanel-edit-timeline-tag');

  setSidebarViewAll(vw);
  
  if (display) openSidebar();

  //if (editMode && !appState.isTouchScreen) editTimelineTitle.focus();
}

export function openSelectedItemAll(forceMainSubpanel) {
  const vw = appState.selected.view;
  const tl = timelineCache.get(vw.tlKey);
  const editMode = (tl._mode==="edit");

  setSidebarItemAll(appState.selected.item);
  setSidebarViewAll(vw);

  const panel = editMode ? "panel-edit-item" : "panel-view-item";
  showPanel(panel);
  setActiveEditTab('item');

  if (forceMainSubpanel) showSubpanel('subpanel-edit-item-main');  // go to main subtab for new item

  openSidebar();
  if (editMode && forceMainSubpanel && !appState.isTouchScreen) editItemLabel.focus(); 
}

function setSidebarItemAll(item) {
  
  setSidebarItemReadOnly(item);

  // update sidebar (all panels) to selected item
  const $ = (id) => document.getElementById(id);

  // edit item panel
  editItemLabel.value = item.label ?? '';
  editItemDetails.value = item.details ?? '';
  $('item-date-display').value = Calendar.formatItemDates(item);

  updateItemTypeButtons();
  updateDateSpecificationButtons();
  updateProminenceSlider();
  updateDateSpecificationState();
  
  updateColorSelectorState();
  updateColorButtons();

  //updateImageThumbnail(item, "item");
  updateThumbnailEdit(item, "item");

  renderTagPickerUI(appState.selected.timeline, item);

  updateSaveButton();  // disable if timeline is not 'dirty'
}

function setSidebarViewAll(vw) {
  const $ = (id) => document.getElementById(id);
  const tl = timelineCache.get(vw.tlKey);
  const tag = (vw.tagFilter) ? tl.tags.find(t => t.id === vw.tagFilter) : null;

  // Read-only fields
  setSidebarViewReadOnly(vw);

  // tag (that the view is filtered by)
  setSidebarTag(tag);

  // Edit Timeline
  editTimelineTitle.value = tl.title ?? '';       // title
  editTimelineDetails.value = tl.details ?? '';   // details

  // thumbnail
  updateThumbnailEdit(tl, "timeline");

  // Relative chronology
  updateRelativeChronologyEdit(tl, "timeline");

  // tags
  renderTagsUI(tl);         // definition

  // View panel footer configuration
  const isPublic = (tl._scope === 'public');
  const isLoggedIn = !!appState.authentication.userId;
  const canShare = isPublic && isLoggedIn;

  // Private timeline controls
  timelineEditBtn.hidden = isPublic;
  timelinePublishBtn.hidden = isPublic;

  // Public timeline Share controls
  timelineShareBtn.hidden = !canShare;
  viewItemFooter.hidden = !canShare;

  // Timeline footer is needed for either private controls or Share
  viewTimelineFooter.hidden = isPublic && !canShare;

  // enable/disable Publish button
  const canPublish = (appState.configuration?.canPublish ?? false);
  $("timeline-publish").disabled = !canPublish;

  updateSaveButton();
  updateImportExportButtons();
}

function setSidebarTag(tag) {
  const tagBtn = document.getElementById('subtab-btn-tag');

  // if no tag but tag button is active, return to Main subpanel
  if (!tag && tagBtn.classList.contains('is-active')) showSubpanel('subpanel-edit-timeline-main')

  // show/hide tag subpanel
  tagBtn.disabled = !tag;
  tagBtn.hidden = !tag;

  // tag details
  const details = tag?.details ?? '';
  editTagDetails.value = details;

  // tag label (put on the subpanel button)
  const tabLabel = tag?.label ?? 'tag';
  tagBtn.textContent = tabLabel;

  updateThumbnailEdit(tag, "tag");
  updateRelativeChronologyEdit(tag, "tag");
}

export function forceEditItemMain() {
  // open the Edit Item Main subpanel
  showPanel('panel-edit-item');
  setActiveEditTab('item');
  showSubpanel('subpanel-edit-item-main');
}


/* ------------------- Panel action buttons -------------------- */

itemCopyLinkBtn.addEventListener('click', (e) => {
  e.preventDefault();

  const vw = appState.selected.view;
  const item = appState.selected.item;
  const label = Util.htmlToPlainText(item.label);

  const params = (vw.tagFilter) ?
    `tag="${vw.tagFilter}" item="${item.id}"` :
    `item="${item.id}"`;
  const link = `<a href="#" ${params}>${label}</a>`;
  
  navigator.clipboard.writeText(link);
});

timelineShareBtn.addEventListener('click', (e) => {
  e.preventDefault();

  const tl = appState.selected.timeline;
  const vw = appState.selected.view;
  let label;
  let locator;

  if (vw.tagFilter) {
    const tag = tl.tags.find(t => t.id === vw.tagFilter);
    label = tag?.label;
    locator = {tl:tl.id, tag:tag.id};
  } else {
    label = tl.title;
    locator = {tl:tl.id};
  }

  showShareLinkDialog({label, locator, allowEmbed: true});
});

itemShareBtn.addEventListener('click', (e) => {
  e.preventDefault();

  const tl = appState.selected.timeline;
  const vw = appState.selected.view;
  const item = appState.selected.item;
  let locator;

  if (vw.tagFilter) {
    const tag = tl.tags.find(t => t.id === vw.tagFilter);
    locator = {tl:tl.id, tag:tag.id, item:item.id};
  } else {
    locator = {tl:tl.id, item:item.id};
  }
  
  showShareLinkDialog({label:item.label, locator, allowEmbed: false});
});

timelineEditBtn.addEventListener('click', (e) => {
  e.preventDefault();
  appState.selected.timeline._mode = 'edit';
  openSelectedView(false);
  positionViews(true);
  draw();
});

timelineCancelBtn.addEventListener('click', (e) => {
  e.preventDefault();
  cancelTimelineEdit();
});

async function cancelTimelineEdit() {
  // check/ensure session is still active
  if (!await checkSession()) return;

  const tl = appState.selected.timeline;

  if (!tl._file) {
    const ok = await showModalDialog({message:'Abandon changes to timeline?'});
    if (!ok) return;

    // close timeline
    const tlKey = tl._key;
    closeTimeline(tlKey);

    // purge related view (there can be only one for an unsaved timeline)
    const view = appState.views.find(vw => vw.tlKey === tlKey);
    const viewIdx = appState.views.indexOf(view);
    appState.views.splice(viewIdx, 1);
    
    if (appState.views.length === 0)
      closeSidebar();
    else {
      const vwBelow = appState.views[Math.max(viewIdx-1, 0)];
      appState.selected.view = vwBelow;
      appState.selected.item = null;
      openSelectedView(false);
      focusView(vwBelow, true);  // closing the sidebar would conflict with the zoom animation
    }

  } else if (tl._dirty) {
    const ok = await showModalDialog({message:'Abandon changes to timeline and revert to saved version?'});
    if (!ok) return;
    /*const retVal = await showModalDialog({message:"Abandon changes to timeline and revert to saved version?", buttons:["OK", "Cancel"]});
      if (retVal !== "OK") return;*/
    // reload timeline from storage
    loadTimeline(tl._file).then((newTL) => {
      // update UI to new timeline object
      appState.selected.timeline = newTL;
      openSelectedView(false);
      draw(true);
    });
  } else {
    tl._mode = 'view';
    openSelectedView(false);
    draw();
  }
}

timelineSaveBtn.addEventListener('click', (e) => {
  if (appState.globalBusy) return;
  e.preventDefault();
  trySaveTimeline();
});

async function trySaveTimeline() {
  // check/ensure session is still active
  if (!await checkSession()) return;

  const tl = appState.selected.timeline;
  if (!tl._file) {
    // new timeline... open dialog
    openSaveAsTimelineDialog('');
  } else {
    saveTimeline(tl).then(() => {
      updateSaveButton();
    });
  }
}

async function checkSession() {
  const userId = await getAuthState();
  if (userId) return(true);
  
  const ok = await showModalDialog({message: 'Session timeout.  Click OK to sign in.'});
  if (ok) {
    await saveSessionState(true);
    window.location.href = '/.auth/login/auth0';
  };
}

export function updateSaveButton() {
  // Enable the Save button when selected timeline is dirty
  if (!appState.selected.timeline) return;
  const shouldDisable = (appState.selected.timeline._mode === 'view' || !appState.selected.timeline._dirty);
  timelineSaveBtn.disabled = shouldDisable;
}

export function markDirty(tl) {
  tl._dirty = true;
  updateSaveButton?.();
}

itemDeleteBtn.addEventListener('click', (e) => {
  e.preventDefault();
  deleteSelectedItem();
});

function deleteSelectedItem() {
  const item = appState.selected.item;
  const tl = appState.selected.timeline;
  const items = tl.items;
  const idx = items.indexOf(item);

  // handle thumbnail
  if (item.image) {
    clearImageBlobCache(item, tl);
    // deleteItemImage(item);  // can't delete here; user might cancel changes
  }

  items.splice(idx, 1);
  appState.selected.item = null;
  markDirty(tl);
  draw(true);
  openSelectedView(false);
}

timelinePublishBtn.addEventListener('click', (e) => {
  if (appState.globalBusy) return;
  e.preventDefault();
  tryPublishTimeline();
});

async function tryPublishTimeline() {
  const tl = appState.selected.timeline;

  const choice = await showModalDialog({
    message: 'Should this timeline be searchable by the public? ' +
             'If No, anyone with a link can still open it.',
    buttons: ['Yes', 'No', 'Cancel']
  });

  if (choice !== 'Yes' && choice !== 'No') return;

  await publishTimeline(tl, choice === 'Yes');
}


/* ------------------- Title/Label and Detail controls -------------------- */

editItemLabel.addEventListener('input', (e) => {
  const s = e.target.value;
  const item = appState.selected.item;
  item.label = s;
  markDirty(appState.selected.timeline);
  initializeItem(item);  // appearance of bubble label may change
  positionLabels();
  draw();
});

editItemDetails.addEventListener('input', (e) => {
  const v = e.target.value;
  const item = appState.selected.item;
  item.details = v;
  markDirty(appState.selected.timeline);
});

editTimelineTitle.addEventListener('input', (e) => {
  const s = e.target.value;
  const tl = appState.selected.timeline;
  tl.title = s;
  initializeTitle(tl);  // update titleWidth for drawing
  markDirty(tl);
  draw();
});

editTimelineDetails.addEventListener('input', (e) => {
  const v = e.target.value;
  const tl = appState.selected.timeline;
  tl.details = v;
  markDirty(tl);
});

editTagDetails.addEventListener('input', (e) => {
  const tl = appState.selected.timeline;
  const vw = appState.selected.view;
  const tag = (vw.tagFilter) ? tl.tags.find(t => t.id === vw.tagFilter) : null;
  if (!tag) return;

  const txt = e.target.value;
  tag.details = txt;
  
  markDirty(tl);
});


/* ------------------- Item type / date specification / prominence -------------------- */

for (const r of itemTypeButtons) {
  r.addEventListener('change', (e) => {
    const item = appState.selected.item;
    const tl = appState.selected.timeline;
    if (!item) return;

    item.itemType = e.target.value;

    if (item.itemType === 'period') {
      item.dateSpecification = 'range';
      item.color = DRAW.DEFAULT_LINE_COLOR;
    } else {
      item.color = 'white';
      item.colorLeft = 'black';
      item.colorRight = 'black';
    }

    initializeItem(item);
    if (tl?._mode === 'edit') markDirty(tl);

    setSidebarItemAll(item);
    draw(true);
  });
}

for (const r of dateSpecificationButtons) {
  r.addEventListener('change', (e) => {
    const item = appState.selected.item;
    const tl = appState.selected.timeline;
    if (!item) return;
    if (item.itemType === 'period') return;

    item.dateSpecification = e.target.value;

    initializeItem(item);
    if (tl?._mode === 'edit') markDirty(tl);

    setSidebarItemAll(item);
    draw(true);
  });
}

prominenceSlider?.addEventListener('input', (e) => {
  const item = appState.selected.item;
  const tl = appState.selected.timeline;
  const tagId = appState.selected.view?.tagFilter;
  if (!item) return;

  const prominence = parseInt(e.target.value, 10);

  if (tagId) {
    // Assign tag-specific prominence
    item.tagProminence ??= {};
    item.tagProminence[tagId] = prominence;
  } else {
    // Assign default prominence
    item.prominence = prominence;
  }

  if (tl?._mode === 'edit') markDirty(tl);

  updateProminenceSlider();

  draw(true);
});

function updateItemTypeButtons() {
  const item = appState.selected.item;
  if (!item) return;

  const value = item.itemType ?? 'event';
  const el = document.querySelector(`input[name="item-type"][value="${value}"]`);
  if (el) el.checked = true;
}

function updateDateSpecificationButtons() {
  const item = appState.selected.item;
  if (!item) return;

  const value = item.dateSpecification ?? 'point';
  const el = document.querySelector(`input[name="date-spec"][value="${value}"]`);
  if (el) el.checked = true;
}

function updateProminenceSlider() {
  const item = appState.selected.item;
  const tl = appState.selected.timeline;
  const tagId = appState.selected.view?.tagFilter;
  if (!item || !prominenceSlider) return;

  const override = tagId
    ? item.tagProminence?.[tagId]
    : undefined;

  const hasOverride = override !== undefined;

  // Display effective prominence
  prominenceSlider.value = String(
    override ?? item.prominence ?? 3
  );

  // Display override indicator only when applicable
  prominenceOverride.hidden = !hasOverride;

  if (hasOverride) {
    const tag = tl.tags.find(t => t.id === tagId);
    prominenceOverrideLabel.textContent =
      `Override for ${tag?.label ?? 'tag'}`;
  }
}

prominenceResetBtn?.addEventListener('click', (e) => {
  e.preventDefault();

  const item = appState.selected.item;
  const tl = appState.selected.timeline;
  const tagId = appState.selected.view?.tagFilter;

  if (!item || !tagId || !item.tagProminence) return;

  // Remove override for the active tag
  delete item.tagProminence[tagId];

  // Remove property if no overrides remain
  if (Object.keys(item.tagProminence).length === 0) {
    delete item.tagProminence;
  }

  if (tl?._mode === 'edit') markDirty(tl);

  updateProminenceSlider();
  draw(true);
});

function updateDateSpecificationState() {
  const item = appState.selected.item;
  if (!item) return;

  const disableDateSpec = item.itemType === 'period';

  dateSpecificationButtons.forEach(radio => {
    const label = radio.closest('.toggle-btn');
    radio.disabled = disableDateSpec;

    if (label) {
      label.classList.toggle('is-disabled', disableDateSpec);
      label.setAttribute('aria-disabled', disableDateSpec ? 'true' : 'false');
    }

    if (disableDateSpec && radio.value === 'range') {
      radio.checked = true;
    }
  });
}

function updateColorSelectorState() {
  const item = appState.selected.item;
  if (!item) return;

  const disableTargets = item.itemType === 'event';
  const targetRadios = document.querySelectorAll('input[name="color-target"]');

  targetRadios.forEach(radio => {
    const label = radio.closest('.color-sel-btn');
    radio.disabled = disableTargets;

    if (label) {
      label.classList.toggle('is-disabled', disableTargets);
      label.setAttribute('aria-disabled', disableTargets ? 'true' : 'false');
    }
  });

  if (disableTargets) {
    const mainRadio = document.querySelector('input[name="color-target"][value="main"]');
    if (mainRadio) mainRadio.checked = true;
  }
}


/* ------------------- Color buttons -------------------- */

// Color target radio change handler
for (const radio of colorTargetRadios) {
  radio.addEventListener('change', () => {
    updateColorButtons();
  });
}

// Color button click handler
for (const btn of colorButtons) {
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    const item = appState.selected.item;
    if (!item) return;
    const newColor = btn.dataset.color;
    const target = getSelectedColorTarget();
    
    switch (target) {
      case 'left':
        item.colorLeft = newColor;
        break;
      case 'right':
        item.colorRight = newColor;
        break;
      default: // 'main'
        item.color = newColor;
    }
    markDirty(item._timeline);
    updateColorButtons();
    draw();
  });
}

function getSelectedColorTarget() {
  // identify whether Color, Left or Right is currently selected
  const selected = document.querySelector('input[name="color-target"]:checked');
  return selected ? selected.value : 'main';
}

function updateColorButtons() {
  const e = appState.selected.item;
  if (!e) return;
  //const target = getSelectedColorTarget();
  const target = (e.itemType === 'event') ? 'main' : getSelectedColorTarget();

  // hide/show the 'black' swatch for left/right targets
  const blackBtn = document.querySelector('.color-btn[data-color="black"]');
  if (blackBtn) {
    blackBtn.style.display = (target === 'main') ? 'none' : '';
  }

  for (const btn of colorButtons) {
    let isActive = false;
    switch (target) {
      case 'left':
        isActive = btn.dataset.color === e.colorLeft;
        break;
      case 'right':
        isActive = btn.dataset.color === e.colorRight;
        break;
      default: // 'main'
        isActive = btn.dataset.color === e.color;
    }
    btn.classList.toggle('is-active', isActive);
  }
}


/* ------------------- Relative chronology -------------------- */

// event listeners
for (const prefix of ["timeline", "tag"]) {
  const checkbox = document.getElementById(`${prefix}-relative-chronology`);
  const selectBtn = document.getElementById(`select-${prefix}-reference-date-btn`);
  const closeBtn = document.getElementById(`close-${prefix}-reference-date-btn`);

  checkbox.addEventListener('change', e => {
    setRelativeChronologyEnabled(prefix, e.target.checked);
    //setRelDateSelectMode(false);
    positionViews(true);
    draw(false);
  });

  selectBtn.addEventListener('click', e => {
    e.preventDefault();
    enterRelDateSelectMode(prefix);
  });

  closeBtn.addEventListener('click', e => {
    e.preventDefault();
    setRelativeChronologyReferenceDate(prefix, null);
    //setRelDateSelectMode(false);
    positionViews(true);
    draw(false);
  });
}

function getRelativeChronologySubject(prefix) {
  // helper function returns either the timeline or tag object associated with the selected view
  const tl = appState.selected.timeline;
  if (!tl) return null;

  if (prefix === "timeline") return tl;

  const tagId = appState.selected.view?.tagFilter;

  return tagId
    ? tl.tags.find(t => t.id === tagId) ?? null
    : null;
}

function setRelativeChronologyEnabled(prefix, enabled) {
  const subject = getRelativeChronologySubject(prefix);
  if (!subject) return;

  subject.relativeChronology ??= {
    enabled: false,
    referenceDate: null
  };

  subject.relativeChronology.enabled = enabled;

  // Remove the property if no meaningful settings remain
  if (!enabled && !subject.relativeChronology.referenceDate) {
    delete subject.relativeChronology;
  }

  markDirty(appState.selected.timeline);
  updateRelativeChronologyEdit(subject, prefix);
}

 function setRelativeChronologyReferenceDate(prefix, date) {
  const subject = getRelativeChronologySubject(prefix);
  if (!subject) return;

  subject.relativeChronology ??= {
    enabled: false,
    referenceDate: null
  };

  subject.relativeChronology.referenceDate = date
    ? {ts: date.ts, prec: date.prec}
    : null;

  // Remove the property if no meaningful settings remain
  if (!subject.relativeChronology.enabled &&
      !subject.relativeChronology.referenceDate) {
    delete subject.relativeChronology;
  }

  markDirty(appState.selected.timeline);
  updateRelativeChronologyEdit(subject, prefix);
}

function updateRelativeChronologyEdit(subject, prefix) {
  const rc = subject?.relativeChronology;
  const enabled = rc?.enabled ?? false;
  const referenceDate = rc?.referenceDate ?? null;

  const checkbox = document.getElementById(`${prefix}-relative-chronology`);
  const selectBtn = document.getElementById(`select-${prefix}-reference-date-btn`);
  const closeBtn = document.getElementById(`close-${prefix}-reference-date-btn`);
  const dateDisplay = document.getElementById(`${prefix}-reference-date`);

  // Checkbox
  checkbox.checked = enabled;
  checkbox.disabled = !subject;

  // Select button
  selectBtn.disabled = !enabled;

  // Reference date display
  dateDisplay.textContent = referenceDate
    ? Calendar.formatItemDate(referenceDate)
    : "Not set";

  dateDisplay.classList.toggle("is-empty", !referenceDate);

  // Remove reference date button
  closeBtn.hidden = !referenceDate;
  closeBtn.disabled = !enabled || !referenceDate;
}

function enterRelDateSelectMode(prefix) {
  const subject = getRelativeChronologySubject(prefix);
  appState.relDateSelectMode.subject = subject;
  appState.relDateSelectMode.prefix = prefix;

  // get its relativeChronology.referenceDate
  const rc = subject.relativeChronology;

  if (!rc.referenceDate) {
    // if it doesn't exist, place it in the middle of the screen
    rc.referenceDate = getNewCompoundDate();
    updateRelativeChronologyEdit(subject, prefix);
  } else {
    // if it does exist, zoom the display to it
    const newOffset = rc.referenceDate.ts - (appState.msPerPx * (appState.canvasViewport.width/2)) - TIME.EPOCH;  // center on canvas

    appState.zoom = {
      isZooming:true, 
      origOffset:appState.offsetMs, 
      newOffset:newOffset, 
      origMsPerPx:appState.msPerPx,   // don't change zoom level
      newMsPerPx:appState.msPerPx
    };
  }

  appState.relChronMode.active = false;  // todo: restore this after...
  appState.relDateSelectMode.active = true;
  draw();
  canvas.focus({preventScroll: true});
}


/* ------------------- Image/thumbnail -------------------- */

selectItemThumbnailBtn.addEventListener('click', e => {
  e.preventDefault();
  editThumbnail("item");
});

closeItemThumbnailBtn.addEventListener('click', e => {
  e.preventDefault();
  deleteThumbnail("item");
});

selectTimelineThumbnailBtn.addEventListener('click', e => {
  e.preventDefault();
  editThumbnail("timeline");
});

closeTimelineThumbnailBtn.addEventListener('click', e => {
  e.preventDefault();
  deleteThumbnail("timeline");
});

selectTagThumbnailBtn.addEventListener('click', e => {
  e.preventDefault();
  editThumbnail("tag");
});

closeTagThumbnailBtn.addEventListener('click', e => {
  e.preventDefault();
  deleteThumbnail("tag");
});

function editThumbnail(target) {

  const tl = appState.selected.timeline;

  if (!tl._file) {
    showModalDialog({
      message: "Timeline must be saved first.",
      showCancelBtn: false
    });
    return;
  }

  openImageThumbnailDialog(target);
}

function deleteThumbnail(target) {
  removeImageThumbnail(target);
}

export function updateThumbnailEdit(subject, prefix) {

  const thumb = subject?.image?.thumbnail ?? null;

  const editImg  = document.getElementById(`${prefix}-thumb-edit-img`);
  const selectBtn = document.getElementById(`select-${prefix}-thumbnail-btn`);
  const closeBtn = document.getElementById(`close-${prefix}-thumbnail-btn`);

  // enable/disable thumbnail button
  const canUseThumbnails = (appState.configuration?.canUseThumbnails ?? false);
  selectBtn.disabled = !canUseThumbnails;
  closeBtn.disabled = !canUseThumbnails;

  if (editImg) {
    editImg.width = DRAW.THUMB_EDIT_SIZE;
    editImg.height = DRAW.THUMB_EDIT_SIZE;
    if (thumb) {
      editImg.src = thumb;
      editImg.hidden = false;
      if (closeBtn) closeBtn.hidden = false;
    } else {
      editImg.removeAttribute("src");
      editImg.hidden = true;
      if (closeBtn) closeBtn.hidden = true;
    }
  }

}

initTagsUI();
initTagPickerUI();


/* ------------------- Import/Export buttons -------------------- */

function getEditTimelineSubpanel() {
  // identify the active Edit Timeline subpanel
  const $ = (id) => document.getElementById(id);
  return(
    !$("subpanel-edit-timeline-main").hidden ? "main" :
    !$("subpanel-edit-timeline-tags").hidden ? "tags" : 
    !$("subpanel-edit-timeline-tag").hidden ? "tag" : "none"
  );
}

function updateImportExportButtons() {
  const subpanel = getEditTimelineSubpanel();

  // adjust visibility/hover to currently selected Edit Timeline tab
  const exportTitle = (subpanel === "tag") ? "Export view" : "Export timeline";
  exportTimelineBtn.title = exportTitle;
  exportTimelineBtn.setAttribute("aria-label", exportTitle);
  exportTimelineBtn.hidden = (subpanel === "tags" || subpanel === "none");
  importTimelineBtn.hidden = (subpanel != "main");
}

exportTimelineBtn.addEventListener('click', (e) => {
  if (appState.globalBusy) return;

  const subpanel = getEditTimelineSubpanel();
  if (subpanel === "tag") {
    exportView(appState.selected.view);
  } else {
    exportTimeline(appState.selected.timeline);
  }
});

importTimelineBtn.addEventListener('click', async (e) => {
  if (appState.globalBusy) return;

  e.preventDefault();

  const imported = await importTimeline(
    appState.selected.timeline
  );

  if (imported) {
    openSelectedView(false);
  }
});