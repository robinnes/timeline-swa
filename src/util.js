import {TIME} from './constants.js';
import {appState, getCanvasViewport, timelineCache, draw} from './canvas.js';

// --- Helper functions

export const pxToTime = x => {
  return TIME.EPOCH + appState.offsetMs + ((x - appState.canvasViewport.left) * appState.msPerPx);
};

export const timeToPx = t => {
  return appState.canvasViewport.left + ((t - TIME.EPOCH - appState.offsetMs) / appState.msPerPx);
};

export function showGlobalBusyCursor() {
  const style = document.createElement('style');
  style.id = 'global-busy-cursor';
  style.textContent = `* { cursor: wait !important; }`;
  document.head.appendChild(style);

  appState.globalBusy = true;
}

export function hideGlobalBusyCursor() {
  const style = document.getElementById('global-busy-cursor');
  if (style) style.remove();

  appState.globalBusy = false;
}

export function htmlToPlainText(html) {
  const d = document.createElement('div');
  d.innerHTML = html || '';
  return d.innerText;
}

export async function isLocalEnv() {
  const isLocal = (location.hostname === "127.0.0.1");
  return isLocal;
}

export function uuid() {
  return crypto.randomUUID();
}

export function removeTimelineFileExt(file) {
  return String(file || '').replace(/\.json\.gz$/i, '');
}

export function addTimelineFileExt(file) {
  return `${file || ''}.json.gz`;
}

export function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// **********************************************************************************************************************

import {DRAW} from './constants.js';
import {zoomSpec} from './render.js';
import { getTickSpec } from './ticks.js';

export function debugVars() {
  const ctx = canvas.getContext('2d');
  const leftLabel = window.innerWidth - 300;
  const leftValue = window.innerWidth - 200;
  let top = window.innerHeight - 240;

  const round = (value) => {
    return Math.round(value*1000)/1000;    // need to test
  };

  const fmtDate = (timestamp) => {
    return new Date(timestamp).toLocaleString(undefined, {year:'numeric', month:'short', day:'numeric', hour:'numeric', minute:'2-digit', timeZone:'UTC'}) 
  };

  const display = (label, value) => {
    ctx.fillText(label, leftLabel, top);
    ctx.fillText(value, leftValue, top);
    top += 20;
  };

  ctx.save();
  ctx.font = DRAW.LABEL_FONT;
  ctx.fillStyle = 'rgba(9, 247, 49, 0.5)';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';

  /*
  const spec = getTickSpec();
  display('', '');
  display('', '');
  display('mode', spec.mode);
  display('cornerLabel', spec.cornerLabel);
  display('majorLabel', spec.majorLabel);
  
  const tl = timelineCache.values().next().value;  // the first timeline in the cache
  const i = tl?.items[0];
  if (!i) return;

  display('date', fmtDate(i.date?.ts));
  display('_date', fmtDate(i._date));
  display('', '');
  
  display('dateFrom', fmtDate(i.dateFrom?.ts));
  display('fadeLeft', fmtDate(i.fadeLeft?.ts));
  display('fadeRight', fmtDate(i.fadeRight?.ts));
  display('dateTo', fmtDate(i.dateTo?.ts));
  display('', '');

  display('_tFrom', fmtDate(i._tFrom));
  display('_fLeft', fmtDate(i._fLeft));
  display('_fRight', fmtDate(i._fRight));
  display('_tTo', fmtDate(i._tTo));
  

  const tl = timelineCache.values().next().value;
  const i = tl?.items[0];
  if (!i) return;
  const spec = zoomSpec(i);
  const factor = Math.log10(appState.msPerPx);
  display('factor', round(factor));
  display('', '');
  display('itemType', i.itemType);
  display('dateSpecification', i.dateSpecification);
  display('prominence', i.prominence);
  display('', '');
  display('size', round(spec.size));
  display('fade', round(spec.fade));
  display('displayLabel', spec.displayLabel);
  */

  if (appState.views.length === 0) return;
  const vw = appState.views[0];
  const ip = vw.itemPos.filter(i => i.item.id === "a40d5721-90ea-40e0-bf96-c5f5127a9519")[0];

  display('', '');
  display('', '');
  display('yOffset', ip.yOffset);
  display('origYOffset', ip.animate?.origYOffset);
  display('newYOffset', ip.animate?.newYOffset);
  

  ctx.restore();
  
};
