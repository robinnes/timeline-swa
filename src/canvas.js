import {TIME, TOUCH, ZOOM, DRAW} from './constants.js';
import * as Util from './util.js';
import * as Calendar from './calendar.js';
import {drawTicks, tickSpec, getTickSpec, startOfTick} from './ticks.js';
import {positionViews, positionLabels, drawItems, isMouseOver, drawEnvAlert, drawAboutFooter} from './render.js';
import {sidebarIsOpen, closeSidebar, openSelectedView, openSelectedItem} from './panel.js';
import {loadTimeline, loadPublicTimelineById, closeTimeline, initializeItem, initializeView} from './timeline.js';
import {showModalDialog} from './confirmDialog.js';
import {saveSessionState} from './session.js';

export const canvas = document.getElementById('canvas');
export const ctx = canvas.getContext('2d');
const sidebar = document.getElementById('sidebar');

export const appState = {
  mode: "app",
  msPerPx: TIME.MS_PER_DAY * 1,  // controls zoom; shifts timeline relative to EPOCH at x=0
  offsetMs: (Date.now() - TIME.EPOCH) - (window.innerWidth * 0.9) * TIME.MS_PER_DAY * 1,  // date at left of the window; center near "now",
  mouseX: 0, mouseY:0,  // to access mouse location outside of event handlers
  isTouchScreen: null,
  globalBusy: false,
  highlighted: {
    idx: -1,  // index in screenElements of currently highlighted item
    itemPos: null,
    view: null,
    linkIdx: -1
  },
  selected: {
    item: null,
    timeline: null,
    view: null
  },
  drag: {  // dragging handles to change item dates
    isDragging: false,
    attribute: null,
    start: {date: null, dateFrom: null, dateTo: null, fadeLeft: null, fadeRight: null, dirty: null}
  },
  pan: {  // using mouse to pan to the left and right
    isPanning: false,
    ignoreClick: false
  },
  fixedPanMode: null,  // points to tickSpec to control keyboard navigation
  momentum: {  // brief moment of continued panning after mouse up to simulate a momentum effect
    lastX: 0,
    vOffsetMs: 0,
    lastTick: performance.now(),
    tickQueue: []  // queue recording pointer speed, used to calc avg momentum
  },
  zoom: {  // automatic zoom/pan to a location
    isZooming: false,
    origOffset: null,
    origMsPerPx: null,
    newOffset: null,
    newMsPerPx: null
  },
  authentication: {
    userId: null
  },
  touch: {
    isTouchPanning: false,
    pinching: false,
    pinchStartDist: 0,
    pinchStartMsPerPx: 0,
    pinchMidX: 0,
    pinchMidT: 0,
    pinchEverOccurred: false
  },
  relChronMode: {
    active: false,
    referenceDate: {
      ts: null,
      prec: null
    },
    dayOfMonth: null,
    triggeredByView: false
  },
  relDateSelectMode: {
    active: false,
    subject: null,
    prefix: null
  },
  nextNowRedraw: Infinity,  // timestamp for next time-driven redraw
  views:[],
  configuration: null
}

export const timelineCache = new Map();
export const itemImageBlobCache = new Map();
export const screenElements = [];  // Elements currently rendered on screen that can be interacted with  


/* ------------------- Utilities -------------------- */

export function getCanvasViewport() {
  // the effective area of the canvas will shrink when the side panel is opened
  const sidebarEl = document.getElementById('sidebar');
  const sidebarRight = sidebarEl
    ? Math.max(0, sidebarEl.getBoundingClientRect().right)
    : 0;

  appState.canvasViewport = {
    left: sidebarRight,
    top: 0,
    width: window.innerWidth - sidebarRight,
    height: window.innerHeight,
    right: window.innerWidth,
    bottom: window.innerHeight
  };

  return appState.canvasViewport;
}

export function getCanvasMidX() {
  const vp = getCanvasViewport();
  return vp.left + (vp.width / 2);
}

export function resize(){
  const dpr = Math.max(1, window.devicePixelRatio || 1);
  const w = Math.floor(window.innerWidth);
  const h = Math.floor(window.innerHeight);
  canvas.style.width = w + 'px';
  canvas.style.height = h + 'px';
  canvas.width = Math.floor(w * dpr);
  canvas.height = Math.floor(h * dpr);
  ctx.setTransform(dpr,0,0,dpr,0,0); // draw in CSS pixels
  positionViews(false);
  draw(true);
}

export function setPointerCursor() {
  // change pointer is appropriate
  const idx = appState.highlighted.idx;
  const linkIdx = appState.highlighted.linkIdx;

  if (appState.drag.isDragging) canvas.style.cursor = 'ew-resize'
  else if (idx === -1) canvas.style.cursor = 'default'
  else if (linkIdx > -1) canvas.style.cursor = 'pointer'
  else if (screenElements[idx].type === 'button') canvas.style.cursor = 'pointer'
  else if (screenElements[idx].type === 'handle') canvas.style.cursor = 'ew-resize'
  else canvas.style.cursor = 'default';
}

export function draw(reposition){
  try {
    getCanvasViewport();  // establish canvas viewport once

    if (reposition) {
      positionLabels();
    }

    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    screenElements.length = 0;  // reset list of screen elements
    appState.highlighted.idx = -1;
    appState.highlighted.linkIdx = -1;
    drawEnvAlert();
    drawTicks();
    drawItems();
    drawAboutFooter();

  } catch (err) {
    console.error(err.message);
  }
  //Util.debugVars();
}

export function identifyHoverElement() {
  // assign indeces of interactive screen element that pointer/mouse is over (if any)
  let foundIdx = -1, foundLinkIdx = -1;
  for (let i = 0; i < screenElements.length; i++) {  
    const se = screenElements[i];
    if (isMouseOver(se.left, se.right, se.top, se.bottom))
      if (se.type !== "link") foundIdx = i;
      else foundLinkIdx = i;
  };
  appState.highlighted.idx = foundIdx;
  appState.highlighted.linkIdx = foundLinkIdx;
};


/* ------------------- Pan and momentum handling -------------------- */

export function tick(now) {
  requestAnimationFrame(tick);

  const dt = (now - appState.momentum.lastTick) / 1000;
  appState.momentum.lastTick = now;

  if (appState.zoom.isZooming) zoom(dt); 

  if (appState.pan.isPanning || appState.touch.isTouchPanning) {
    recordMomentumTick(0);  // record zero pointer movement
    return;
  }
 
  // carry on momentum, if there is velocity
  if (appState.momentum.vOffsetMs === 0) {
    if (Calendar.timeZoneNow() >= appState.nextNowRedraw)
      draw(false);

    return;
  }

  const drag = Math.exp(TIME.MU_FACTOR * dt);  // apply drag
  appState.momentum.vOffsetMs *= drag;
  appState.offsetMs -= appState.momentum.vOffsetMs * dt;

  if (Math.abs(appState.momentum.vOffsetMs) < (1 * appState.msPerPx)) appState.momentum.vOffsetMs = 0;
  else draw(false);
};

export function throwCanvas() {
  // Convert last drag frame delta into per-second velocity estimate using last frame dt
  const now = performance.now();
  const dt = Math.max(16.7, now - (appState.momentum.lastTick || now)) / 1000; // ~1 frame if unknown

  const avgMomentum = getMomentum();  // calculate momentum from recent recorded pointer speeds
  appState.momentum.tickQueue = [];

  // if momentum is above threshold, then "throw" the canvas
  if (Math.abs(avgMomentum) >= TIME.MIN_SPEED_FOR_THROW)
    appState.momentum.vOffsetMs = (avgMomentum * appState.msPerPx) / dt;
  
}

function zoom(dt) {
  // to do: separate "zooming" from "animating" (bubbles)
  let hZoomComplete = false;
  if (appState.zoom.newOffset && appState.zoom.newMsPerPx) {
    // incrementally move window offset and zoom toward new values
    const dOffset = appState.zoom.newOffset - appState.offsetMs;
    const dMsPerPx = appState.zoom.newMsPerPx - appState.msPerPx;

    appState.offsetMs += dOffset * Math.min(dt * TIME.ZOOM_SPEED, 1);
    appState.msPerPx += dMsPerPx * dt * TIME.ZOOM_SPEED;
    appState.msPerPx = Math.max(appState.msPerPx, TIME.MIN_MS_PER_PX);

    hZoomComplete = (Math.abs(dOffset) < (appState.msPerPx * 2));  // still zooming (horizontally)
    if (hZoomComplete) {
      // set all to their target settings for good measure
      appState.msPerPx = appState.zoom.newMsPerPx;
      appState.offsetMs = appState.zoom.newOffset;
      endZoom();
    }
  } else {
    hZoomComplete = true;
  }

  // if views are repositioned, move those, too
  let vZoomComplete = true;
  for (const vw of appState.views) {
    if (vw.newYPos != null) {
      const dCeiling = vw.newCeiling - vw.ceiling;
      const dYPos = vw.newYPos - vw.yPos;
      vw.ceiling += dCeiling * dt * TIME.ZOOM_SPEED;
      vw.yPos += dYPos * dt * TIME.ZOOM_SPEED;

      if (Math.abs(dYPos) > 1) vZoomComplete = false;  // still repositioning views (vertically
    }
  }
  if (vZoomComplete) {
    for (const vw of appState.views) {
      if (vw.newYPos) {
        vw.ceiling = vw.newCeiling; vw.yPos = vw.newYPos;
        vw.newCeiling = null; vw.newYPos = null;
      }
    }
  }

  let bZoomComplete = true;  // bubble zooming, of course
  for (const vw of appState.views) {
    for (const ip of vw.itemPos) {
      if ("animate" in ip) {
        bZoomComplete = false;
        const dOffset = ip.animate.newYOffset - ip.yOffset;
        const adjust = dOffset * Math.min(dt * TIME.ANIMATION_SPEED, 1);
        ip.yOffset += adjust;
        if (Math.abs(ip.animate.newYOffset - ip.yOffset) <= 1) {
          ip.yOffset = ip.animate.newYOffset;
          delete ip.animate;
        }
      }
    }
  }

  // stop when horizontal, view and bubble zooming is done
  if (hZoomComplete && vZoomComplete && bZoomComplete) {
    appState.zoom.isZooming = false;
  }
  draw(true);
}

export function recordMomentumTick(m) {
  const a = appState.momentum.tickQueue;
  a.push(m);
  if (a.length > TIME.TICK_QUEUE_SIZE) a.splice(0, 1);
}

function getMomentum() {
  // return the average recorded in tickQueue
  const a = appState.momentum.tickQueue;
  if (a.length===0) return 0;
  let ttl = 0;
  for (let i=0; i<a.length; i++) {
    ttl += a[i];
  }
  return ttl / a.length;
}


/* ------------------- Mouse and keyboard events -------------------- */

export function initializeCanvas() {
  window.addEventListener('resize', resize);
  canvas.addEventListener('click', canvasClick);
  canvas.addEventListener('pointerdown', canvasPointerDown);
  canvas.addEventListener('pointermove', canvasPointerMove, {passive:false});
  canvas.addEventListener('pointerup', canvasPointerUp);
  canvas.addEventListener('wheel', canvasWheel, {passive:false});
  canvas.addEventListener('keydown', canvasKeyDown);
  document.addEventListener('keydown', documentKeyDown);
  sidebar.addEventListener('pointerdown', sidebarPointerDown);
}

function canvasClick(e) {
  if (e.pointerType==="mouse" && TOUCH.SIMULATE_MODE) return;  // when simulating touch, only allow simulated click
  
  appState.isTouchScreen = (!e.pointerType);
  if (appState.pan.ignoreClick) return;

  // mouse events handled by the dragging module when "relative date selection" mode
  if (appState.relDateSelectMode.active) {
    exitRelDateSelectMode();
    return;
  }

  if (appState.highlighted.linkIdx > -1) {
    // hyperlink clicked
    const vw = screenElements[appState.highlighted.idx]?.view;  // have to retrieve view from label beneath
    if (!vw) return;
    const link = screenElements[appState.highlighted.linkIdx].subType;  // format:"attr=value"

    // parse link
    const element = new DOMParser()
      .parseFromString(link, "text/html")
      .querySelector("a");
    const locator = {
      tl: element.getAttribute("tl"),
      tag: element.getAttribute("tag"),
      item: element.getAttribute("item")
    };
    const background = e.ctrlKey || e.metaKey;
    followHyperlink(locator, vw, background);
    return;
  }

  // clicked in open space
  if (appState.highlighted.idx === -1) {
    appState.selected.view = null;
    appState.selected.item = null;

    // if side panel is open then close it
    if (sidebarIsOpen()) {
      closeSidebar();
    } else {
      if (appState.selected.item) {  // there can be a selected item but sidebar not open
        appState.selected.item = null;
      }
      if (appState.relChronMode.active) exitRelChronMode();
    }
    positionViews(true);
    draw();
    return;
  }

  const elem = screenElements[appState.highlighted.idx];
  if (elem.type === 'tick' && !appState.relChronMode.active) {
    // enter 'fixed pan mode' where each arrow key press moves a year/month/etc.
    appState.fixedPanMode = tickSpec.get(elem.mode);
    zoomToTick(elem.t);

    // if clicked on the highlighted bubble/line/label then open it in the side panel
  } else if (elem.type === 'line' || elem.type === 'bubble' || elem.type === 'label') {
      if (e.shiftKey) {
        enterRelChronMode(elem.itemPos.item);
      } else {
        appState.selected.item = elem.itemPos.item; // appState.highlighted.itemPos.item;
        appState.selected.timeline = appState.selected.item._timeline;
        appState.selected.view = elem.view;
        openSelectedItem(false);
      }
      draw(false);

  } else if (elem.type === 'view') {
    const vw = appState.views[elem.view];
    const tl = timelineCache.get(vw.tlKey)
    appState.selected.view = vw;
    appState.selected.timeline = tl;
    focusView(vw, false);
    openSelectedView(true);

  } else if (elem.type === 'button') {
    if (elem.subType === 'close-timeline') closeView(elem.view); 
    else if (elem.subType === 'add-item') {
      const keyModifier = e.shiftKey;
      addNewItem(elem.view, keyModifier);
    }
    else if (elem.subType === 'About') window.open("./about/", "_blank", "noopener");
  }
}

function canvasPointerDown(e) {
  if (e.pointerType !== 'mouse' || TOUCH.SIMULATE_MODE) return;

  e.preventDefault();
  canvas.setPointerCapture(e.pointerId);
  canvas.focus();

  endZoom();

  // start panning
  appState.pan.isPanning = true;
  appState.momentum.vOffsetMs = 0;
  appState.momentum.lastX = e.clientX;
  appState.pan.ignoreClick = false;
}

function canvasPointerMove(e) {
  if (e.pointerType !== 'mouse' || TOUCH.SIMULATE_MODE) return;

  appState.mouseX = e.clientX;
  appState.mouseY = e.clientY;

  if (Math.abs(e.clientX - appState.momentum.lastX) >= TIME.MAX_CLICK_MOVE)
    appState.pan.ignoreClick = true;

  if (appState.pan.isPanning) {
    appState.fixedPanMode = null;

    const dx = e.clientX - appState.momentum.lastX;

    appState.momentum.lastX = e.clientX;
    appState.offsetMs -= dx * appState.msPerPx;

    recordMomentumTick(dx);
    draw(false);
    return;

  } else {
    const beforeIdx = appState.highlighted.idx;
    const beforeLinkIdx = appState.highlighted.linkIdx;

    identifyHoverElement();

    if (beforeIdx !== appState.highlighted.idx ||
        beforeLinkIdx !== appState.highlighted.linkIdx) {
      draw(false);
    }
  }
}

function canvasPointerUp(e) {
  if (e.pointerType !== 'mouse' || TOUCH.SIMULATE_MODE) return;

  if (appState.pan.isPanning) {
    appState.pan.isPanning = false;
    throwCanvas();
  }
}

function canvasWheel(e) {
  e.preventDefault();
  appState.fixedPanMode = null;
  endZoom();

  const direction = e.deltaY > 0 ? 1 : -1;
  const factor = Math.pow(TIME.ZOOM_FACTOR, direction);
  mouseZoom(e.clientX, factor);
}

function canvasKeyDown(e) {
  const midX = getCanvasMidX();
  const midT = Util.pxToTime(midX);

  if (sidebarIsOpen() && (e.key==='ArrowRight' || e.key==='ArrowLeft')) {
    if (e.key === 'ArrowRight') {
      
      const nextItem = !appState.selected.item ? 
        identifyFirstItem(appState.selected.view) :
        identifyNextItem(appState.selected.view, appState.selected.item, 1);
    
      if (nextItem) appState.selected.item = nextItem;

    } else if (e.key === 'ArrowLeft') {
      const previousItem = identifyPreviousItem(appState.selected.view, appState.selected.item, 1);
      if (previousItem) appState.selected.item = previousItem;
    }

    if (appState.selected.item) {
      openSelectedItem(false);
      zoomToItem(appState.selected.item, false);

      appState.fixedPanMode = null;
    }

  } else if (appState.fixedPanMode)  { // navigate by whole units of time (month, year, etc.)
    
    if (e.key === 'ArrowUp') {
      appState.fixedPanMode = tickSpec.get(appState.fixedPanMode.zoomIn);  // zoom in one level
      zoomToTick(appState.fixedPanMode.start(midT));
    } else if (e.key === 'ArrowDown') {
      appState.fixedPanMode = tickSpec.get(appState.fixedPanMode.zoomOut);  // zoom out one level
      const w = appState.fixedPanMode.step(midT, 1) - appState.fixedPanMode.start(midT);
      zoomToTick(midT - w/2, midT + w/2);
    } else if (e.key === 'ArrowRight') {
      zoomToTick(appState.fixedPanMode.step(appState.fixedPanMode.start(midT),1));
    } else if (e.key === 'ArrowLeft') {
      zoomToTick(appState.fixedPanMode.step(appState.fixedPanMode.start(midT),-1));
    }
  } else {  // zoom/pan by increments
    if (e.key === 'ArrowUp') mouseZoom(midX, Math.pow(TIME.ZOOM_FACTOR, -1))
    else if (e.key === 'ArrowDown') mouseZoom(midX, Math.pow(TIME.ZOOM_FACTOR, 1))
    else if (e.key === 'ArrowRight') appState.momentum.vOffsetMs -= TIME.PAN_FACTOR * appState.msPerPx
    else if (e.key === 'ArrowLeft') appState.momentum.vOffsetMs += TIME.PAN_FACTOR * appState.msPerPx;
  }
}

function documentKeyDown(ev) {
  if (ev.key !== 'Escape') return;

  if (appState.relDateSelectMode.active) {
    exitRelDateSelectMode();
    return;
  }

  // Ignore if modal dialog is displayed; it handles Escape itself
  if (document.getElementById('confirm-dialog')?.open) return;

  if (sidebar.classList.contains('open')) {
    closeSidebar();
    return;
  }
}

function sidebarPointerDown(e) {
  if (appState.relDateSelectMode.active) {
    exitRelDateSelectMode();
  }
}

/* ------------------- General navigation -------------------- */

function mouseZoom(x, factor) {
  const tAtMouse = Util.pxToTime(x);
  const newMsPerPx = appState.msPerPx * factor;
  
  if (appState.zoom.newOffset) {  // if zooming (to a new offset) then just flash to it first
    appState.offsetMs = appState.zoom.newOffset;
    endZoom();
  }
  
  // clamp zoom between min and max thresholds
  appState.msPerPx = Math.max(TIME.MIN_MS_PER_PX, Math.min(TIME.MAX_MS_PER_PX, newMsPerPx));

  // keep the date under the mouse fixed
  appState.offsetMs = tAtMouse - TIME.EPOCH - ((x - appState.canvasViewport.left) * appState.msPerPx);

  draw(true);
}

function compareItemsForSort(a, b) {
  // sort rule is: _date, _tFrom, _tTo (descending) then id
  if (a._date !== b._date) return a._date - b._date;
  if (a._tFrom !== b._tFrom) return a._tFrom - b._tFrom;
  if (a._tTo !== b._tTo) return b._tTo - a._tTo;
  if (a.id < b.id) return -1;
  if (a.id > b.id) return 1;
  return 0;
}

function identifyFirstItem(view) {
  return view.itemPos.sort((a, b) => compareItemsForSort(a.item, b.item))[0]?.item;
}

function identifyNextItem(view, e) {
  let next = null;
  for (const ev of view.itemPos) {
    if (ev.item === e) continue;
    if (compareItemsForSort(ev.item, e) > 0) {
      if (next === null || compareItemsForSort(ev.item, next) < 0)   // keep the smallest candidate
        next = ev.item;
    }
  }
  return next;
}

function identifyPreviousItem(view, e) {
  let previous = null;
  for (const ev of view.itemPos) {
    if (ev.item === e) continue;
    if (compareItemsForSort(ev.item, e) < 0) {
      if (previous === null || compareItemsForSort(ev.item, previous) > 0)   // keep the smallest candidate
        previous = ev.item;
    }
  }
  return previous;
}


/* ------------------- Zoom -------------------- */

function positionForItem(i) {
  //const vp = getCanvasViewport();
  const width = i._tTo - i._tFrom;
    
  if (i.itemType==='period') {
    return {
      offsetMs: (i._tFrom - (width / 10)) - TIME.EPOCH,
      msPerPx: width / (appState.canvasViewport.width / 1.2)
    };
  }
  const zoomMaster = ZOOM.EVENT_MASTER[i.prominence-1];
  const msPerPx = Math.pow(10, zoomMaster.threshold);  // select zoom level based on item prominence
  return {
    offsetMs: i._tFrom - (appState.canvasViewport.width * msPerPx) / 2  - TIME.EPOCH,
    msPerPx: msPerPx
  };
}

function positionForView(vw) {
  if (!vw.tFrom || !vw.tTo) 
    return { offsetMs: appState.offsetMs, msPerPx: appState.msPerPx };

  const width = vw.tTo - vw.tFrom;

  return {
    offsetMs: (vw.tFrom - (width / 10)) - TIME.EPOCH,
    msPerPx: width / (appState.canvasViewport.width / 1.2)
  };
}

function zoomToItem(i, zoom) {
  // if zoom is true, change magnification to match the item, otherwise just move horizontally
  if (zoom) {
    const p = positionForItem(i);
    appState.zoom = {
      isZooming:true,
      origOffset:appState.offsetMs,
      newOffset:p.offsetMs,
      origMsPerPx:appState.msPerPx,
      newMsPerPx:p.msPerPx
    };

  } else {
    //const ts = i.dateSpecification==='point' ? i._date : i._tFrom;  // center on timestamp: center of point or left side of range
    const ts = i._date;  // center on timestamp: center of point or center of range
    const newOffset = ts - (appState.msPerPx * (appState.canvasViewport.width/2)) - TIME.EPOCH;  // center on canvas

    appState.zoom = {
      isZooming:true, 
      origOffset:appState.offsetMs, 
      newOffset:newOffset, 
      origMsPerPx:appState.msPerPx,   // don't change zoom level
      newMsPerPx:appState.msPerPx
    };
  }
}

export function centerOnView(view) {
  const p = positionForView(view);
  appState.offsetMs = p.offsetMs;
  appState.msPerPx = p.msPerPx;
  draw(true);
}

function zoomToTick(t, t2) {
  const tNext = (t2 === undefined) ? appState.fixedPanMode.step(t, 1) : t2;
  const width = tNext - t;
  const newOffsetMs = (t - (width / 10)) - TIME.EPOCH;
  const newMsPerPx = width / (appState.canvasViewport.width / 1.2);

  appState.zoom = {
    isZooming: true,
    origOffset: appState.offsetMs,
    newOffset: newOffsetMs,
    origMsPerPx: appState.msPerPx,
    newMsPerPx: newMsPerPx
  };
}

export function focusView(view, zoom) {
  appState.selected.view = view;
  appState.selected.item = null;
  positionViews(true);

  if (zoom) {
    const p = positionForView(view);
    appState.zoom = {isZooming:true, origOffset:appState.offsetMs, newOffset:p.offsetMs, origMsPerPx:appState.msPerPx, newMsPerPx:p.msPerPx};
  } else {
    appState.zoom = {isZooming:true};
  }
}

function endZoom() {
  appState.zoom.newMsPerPx = null;
  appState.zoom.newOffset = null;
}


/* ------------------- View/Timeline management -------------------- */

export async function getTimeline(file, reload) {
  // Locate timeline indicated by file in timelineCache.
  const existingTL = [...timelineCache.values()]
    .find(tl => tl._file === file);

  return await getTimelineCommon(
    existingTL,
    reload,
    () => loadTimeline(file)
  );
}

export async function getTimelineById(id, reload) {
  // ID lookup is specifically for the public version.
  const tlKey = JSON.stringify({
    id,
    scope: 'public'
  });

  const existingTL = timelineCache.get(tlKey);

  return await getTimelineCommon(
    existingTL,
    reload,
    () => loadPublicTimelineById(id)
  );
}

async function getTimelineCommon(existingTL, reload, loader) {

  if (existingTL) {
    if (!reload) return existingTL;

    // Check before reloading timeline that's being edited.
    if (existingTL._dirty) {
      const ok = await showModalDialog({
        message: 'Abandon changes to timeline and revert to saved version?'
      });
      if (!ok) return;
    }

    // Delete present timeline and all views pointing to it.
    const tlKey = existingTL._key;

    timelineCache.delete(tlKey);

    for (let i = appState.views.length - 1; i >= 0; i--) {
      if (appState.views[i].tlKey === tlKey) {
        appState.views.splice(i, 1);
      }
    }
  }

  return await loader();
}

export function getView(tl, tagID, origVw=null) {

  if (tagID) {
    // check that tagID exists in tl.tags
    const matchingTag = tl.tags.find(t => t.id === tagID);
    if (!matchingTag) return;
  }

  // return matching view if already present
  const existingView = appState.views.find(vw => vw.tlKey === tl._key && vw.tagFilter === tagID);
  if (existingView) return existingView;

  const newView = {
    tlKey: tl._key,
    scope: tl._scope,
    tFrom: null,
    tTo: null,
    tagFilter: tagID,
    itemPos: [],
    yPos: origVw?.yPos,
    ceiling: origVw?.ceiling
  }
  initializeView(newView);

  if (!origVw) {
    appState.views.push(newView);
    positionViews(false);
  } else {
    const origIdx = appState.views.indexOf(origVw);
    appState.views.splice(origIdx+1, 0, newView);  // insert above currently selected view
  }
  saveSessionState();
  
  return newView;
}

export function openView(tl, tagID=null, origVw=null, background=false) {
  const view = getView(tl, tagID, origVw);
  if (!view) return;
  
  if (!background) {
    const p = positionForView(view);
    appState.zoom = {isZooming:true, origOffset:appState.offsetMs, newOffset:p.offsetMs, origMsPerPx:appState.msPerPx, newMsPerPx:p.msPerPx};
    appState.selected.view = view;
    appState.selected.item = null;
    openSelectedView(false);
  } else {
    appState.zoom = {isZooming:true};
  }

  positionViews(true);
  return view;
}

function isTimelineId(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

export async function followHyperlink(locator, origVw, background=false) {
  /*
   * locator:      {tl, tag, item}
   * origVw:       if appropriate, which view the event originates from (for positioning)
   * select:       whether to select the view
   * zoom:         whether to reposition the canvas to the view
   */

  // identify/load timeline
  let tl;

  if (!locator.tl) {
    tl = timelineCache.get(origVw?.tlKey);

  } else if (isTimelineId(locator.tl)) {
    tl = await getTimelineById(locator.tl, false);

  } else {
    tl = await getTimeline(locator.tl, false);
  }

  if (!tl) return;

  if (!locator.item) {
    // identify and potentially load view
    const vw = openView(tl, locator.tag, origVw, background);

    if (vw && !background) {
      const display = sidebarIsOpen();
      openSelectedView(display);
    }

  } else {
    // zoom to the item
    const items = tl.items.filter(i => i.id === locator.item);
    if (items.length === 0) return;
    const item = items[0];

    const vw = getView(tl, locator.tag, origVw);
    if (!vw) return;

    positionViews(true);
    appState.selected.view = vw;
    appState.selected.timeline = tl;
    appState.selected.item = item;

    const zoom = (item.itemType==="period");
    zoomToItem(item, zoom);
    
    if (sidebarIsOpen()) {
      openSelectedItem(false);
    }
  }
}

export async function followURLParams() {
  // parse URL parameters and open timeline/view (if appropriate) without zoom
  const params = new URLSearchParams(window.location.search);
  const tl = params.get("tl");
  if (tl) {
    const locator = {
      tl,
      tag: params.get("tag"),
      item: params.get("item")
    };
    await followHyperlink(locator, null, true);
    if (appState.views.length > 0) centerOnView(appState.views[appState.views.length-1]);
  }
}


/* ------------------- Canvas button handling -------------------- */

async function closeView(viewIdx) {
  // determine whether there are other views on the same timeline
  const view = appState.views[viewIdx];
  const tlKey = view.tlKey;
  const otherVw = appState.views.find(vw => appState.views.indexOf(vw) != viewIdx && vw.tlKey === tlKey);
  if (!otherVw) {
    // it's the only one; check if it has unsaved changes
    const tl = timelineCache.get(tlKey);
    if (tl._dirty) {
      const ok = await showModalDialog({message:'Close timeline without saving changes?'});
      if (!ok) return;
    }
    // delete it from cache
    closeTimeline(tlKey);
  }
  // Remove view from the array
  appState.views.splice(viewIdx, 1);
  saveSessionState();
  if (appState.views.length === 0) {
    closeSidebar();
    draw(false);
  } else {
    const vwBelow = appState.views[Math.max(viewIdx-1, 0)];
    if (appState.selected.view === view) {  // if selected view is the one closed...
      focusView(vwBelow, true);
      openSelectedView(false);
    } else {
      focusView(appState.selected.view, false);
    }
  }
}

export function getNewCompoundDate() {
  // return a compound date {ts, prec} for current zoom level in the middle of the canvas
  const prec = getTickSpec().mode;
  const midT = Util.pxToTime(getCanvasMidX());
  const ts = startOfTick(midT);

  return {ts, prec};
}

function addNewItem(viewIdx, keyModifier) {
  const vw = appState.views[viewIdx];
  const tl = timelineCache.get(vw.tlKey);

  const factor = Math.log10(appState.msPerPx);
  let prom = DRAW.MAX_PROMINENCE;
  // smallest prominence that will fully render
  for (let p = DRAW.MAX_PROMINENCE; p > 0; p--) {
    if (ZOOM.EVENT_MASTER[p-1].threshold < factor) break;
    prom = p;
  }

  const cd = getNewCompoundDate();
  
  var item = {
    id: Util.uuid(),
    itemType: 'event',
    dateSpecification: 'point',
    prominence: prom, 
    label: "New item", 
    date: cd,
    color: "white",
    details: null,
    tagIds: vw.tagFilter ? [vw.tagFilter] : [],  // if clicked view is filtered, inherit the tag filter
    include: (!vw.tagFilter),  // if clicked view is filtered, don't include item in base timeline
    _timeline: tl
  };

  // holding shift key creates a range instead of a point
  if (keyModifier) item.dateSpecification = 'range';

  initializeItem(item);
  appState.selected.item = item;
  appState.selected.view = vw;
  appState.selected.timeline = tl;
  tl.items.push(item);
  tl._dirty = true;
  draw(true);
  openSelectedItem(true);
}

/* ------------------- Relative chronology mode -------------------- */

function enterRelChronMode(item) {
  const cd = item.dateSpecification === "point" ? item.date : item.dateFrom;  // compound date

  appState.relChronMode.referenceDate = {ts: cd.ts, prec: cd.prec};
  appState.relChronMode.dayOfMonth = new Date(cd.ts).getUTCDate();
  appState.relChronMode.active = true;
  // leave .triggeredByView alone in case it's already active 
}

function exitRelChronMode() {
  appState.relChronMode.active = false;
}

export function exitRelDateSelectMode() {
  appState.relDateSelectMode.active = false;
  positionViews(true);
  draw(false);
}
