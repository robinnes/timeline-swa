
import * as Util from './util.js';
import {appState, timelineCache, draw, centerOnView} from './canvas.js';
import {loadTimeline, initializeTimeline, initializeView} from './timeline.js';
import {positionViews} from './render.js';

/******************************* Authentication *******************************/

export async function getAuthState() {
  // do not assign the retrieved userId to appState here; we need to retain it
  // as the *intended* logged user in case the session expires

  try {
    let userId = null;

    // simulate logged-in state if running locally
    if (await Util.isLocalEnv()) {
      await Util.sleep(500);
      userId = "simulated";
      
    } else {
      // retrieve identity block from the ./auth/me URL 
      const res = await fetch('/.auth/me', {cache:'no-store'});

      if (res.ok) {
        const data = await res.json();
        userId = data?.clientPrincipal?.userId ?? null;
      }
    }
    return userId;

  } finally {
  }
}

/******************************* Session management *******************************/

export async function saveSessionState(complete = false) {
  const previous = readSessionProfile();
  const timelines = Array.from(timelineCache.values());
  const state = {
    userId: appState.authentication.userId,
    complete,
    snapshotId: complete ? crypto.randomUUID() : null,
    openTimelines: timelines.map(tl => ({
      file: tl._file,
      tlKey: tl._key,
      location: complete && (tl._dirty || !tl._file) ? 'session' : 'storage'
    })).filter(ot => ot.location === 'session' || ot.file),
    openViews: appState.views.map(v => ({
      tlKey: v.tlKey, scope: v.scope, tagFilter: v.tagFilter
    }))
  };

  if (complete) {
    state.msPerPx = appState.msPerPx;
    state.offsetMs = appState.offsetMs;
  }

  try {
    // Store objects directly, including any structured-cloneable image data.
    if (complete) {
      for (const tl of timelines) {
        if (tl._dirty || !tl._file) {
          await setSessionItem(sessionItemKey(state, tl._key), tl);
        }
      }
    }
    // Publish the profile only after every IndexedDB write has committed.
    sessionStorage.setItem('timelineSession', JSON.stringify(state));
  } catch (error) {
    await discardSnapshot(state).catch(console.error);
    throw error;
  }

  // The previous snapshot is no longer needed.
  await discardSnapshot(previous).catch(console.error);
}

export async function restoreSessionState() {
  const state = readSessionProfile();
  if (!state) return;

  const userId = appState.authentication.userId;
  if (state.userId != null && userId != null && state.userId !== userId) {
    await clearSessionState();
    return;
  }

  // Authenticate before restoring private data, including dirty timelines.
  if (state.userId != null && !userId) {
    if (state.sentToLogin) {
      // Retain complete recovery data if login did not succeed.
      if (!state.complete) await clearSessionState();
      return;
    }
    state.sentToLogin = 'yes';
    sessionStorage.setItem('timelineSession', JSON.stringify(state));
    window.location.href = '/.auth/login/auth0';
    return;
  }

  // Read all dirty records before changing the in-memory cache.
  const recovered = new Map();
  for (const ot of state.openTimelines ?? []) {
    if (ot.location === 'session') {
      const timeline = await getSessionItem(sessionItemKey(state, ot.tlKey));
      if (!timeline) throw new Error(`Missing session timeline: ${ot.tlKey}`);
      recovered.set(ot.tlKey, timeline);
    }
  }

  for (const ot of state.openTimelines ?? []) {
    if (ot.location === 'storage') {
      await loadTimeline(ot.file);
    } else {
      const timeline = recovered.get(ot.tlKey);
      initializeTimeline(timeline);
      timelineCache.set(timeline._key, timeline);
    }
  }

  for (const v of state.openViews) {
    if (!timelineCache.has(v.tlKey)) continue;
    const view = {
      tlKey: v.tlKey, file: v.file, scope: v.scope, tagFilter: v.tagFilter
    };
    initializeView(view);
    appState.views.push(view);
  }

  if (state.msPerPx != null && state.offsetMs != null) {
    appState.msPerPx = state.msPerPx;
    appState.offsetMs = state.offsetMs;
    positionViews(false);
    draw(true);
  } else {
    positionViews(false);
    if (appState.views.length > 0) centerOnView(appState.views[appState.views.length - 1]);
  }

  // Replace the recovery profile and delete its records only after restoration.
  await saveSessionState();
}

export async function clearSessionState() {
  const state = readSessionProfile();
  sessionStorage.removeItem('timelineSession');
  await discardSnapshot(state);
}

function readSessionProfile() {
  const raw = sessionStorage.getItem('timelineSession');
  return raw ? JSON.parse(raw) : null;
}

function sessionItemKey(state, tlKey) {
  return [state.snapshotId, tlKey];
}

async function discardSnapshot(state) {
  if (!state?.snapshotId) return;
  for (const ot of state.openTimelines ?? []) {
    if (ot.location === 'session') {
      await clearSessionItem(sessionItemKey(state, ot.tlKey));
    }
  }
}

/******************************* IndexedDB session storage *******************************/

const SESSION_DB = 'OpenTLSession';
const SESSION_STORE = 'dirtyTimelines';
let sessionDBPromise;

function openSessionDB() {
  if (!sessionDBPromise) {
    sessionDBPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(SESSION_DB, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(SESSION_STORE)) {
          db.createObjectStore(SESSION_STORE);
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          sessionDBPromise = undefined;
        };
        resolve(db);
      };
      request.onerror = () => reject(request.error);
    }).catch(error => {
      sessionDBPromise = undefined;
      throw error;
    });
  }
  return sessionDBPromise;
}

async function sessionTransaction(mode, operation) {
  const db = await openSessionDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(SESSION_STORE, mode);
    let request;
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error || new Error('Session transaction aborted'));
    try {
      request = operation(tx.objectStore(SESSION_STORE));
    } catch (error) {
      tx.abort();
      reject(error);
    }
  });
}

function setSessionItem(key, item) {
  return sessionTransaction('readwrite', store => store.put(item, key));
}

function getSessionItem(key) {
  return sessionTransaction('readonly', store => store.get(key));
}

function clearSessionItem(key) {
  return sessionTransaction('readwrite', store => store.delete(key));
}
