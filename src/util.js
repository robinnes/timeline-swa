import {TIME} from './constants.js';
import {appState, timelineCache} from './canvas.js';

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

export function debugVars() {
  const ctx = canvas.getContext('2d');
  const leftLabel = window.innerWidth - 300;
  const leftValue = window.innerWidth - 200;
  let top = window.innerHeight - 40;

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

  const vw = appState.selected.view;
  if (!vw) return
  const tl = timelineCache.get(vw.tlKey);
  let lbl;
  if (!vw.tagFilter) {
    lbl = tl.title;
  } else {
    lbl = tl.tags.find(t => t.id===vw.tagFilter).label;
  }

  display('', '');
  display('selected.view', lbl);  

  ctx.restore();
  
};
