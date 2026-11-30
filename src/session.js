import * as Util from './util.js';
import {appState, timelineCache, draw, centerOnView} from './canvas.js';
import {loadTimeline, timelineString, initializeTimeline, initializeView} from './timeline.js';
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

export function saveSessionState(complete = false) {

  // record logged user, timelines, views, etc.
  let state = {
    userId: appState.authentication.userId,
    openTimelines: Array.from(timelineCache.values(), tl => {
      const location = (complete && tl._dirty) ? 'session' : 'storage';
      return {file:tl._file, location:location};
    }),
    openViews: appState.views.map(v => {
      return {
        tlKey: v.tlKey, 
        scope: v.scope,
        tagFilter: v.tagFilter
      }
    })
  }

  // if complete=true, also persist dirty timelines in their entirety
  if (complete) {
    state.msPerPx = appState.msPerPx;
    state.offsetMs = appState.offsetMs;

    // if directed to save 'complete' state then persist all dirty timelines
    timelineCache.values().forEach(tl => {
      if (tl._dirty) {
        const key = tl._file;
        const item = {
          file: tl._file,
          scope: tl._scope,
          mode: tl._mode,
          dirty: tl._dirty,
          timeline: timelineString(tl)
        };
        setSessionItem(key, item);
      }
    });
  }

  sessionStorage.setItem("timelineSession", JSON.stringify(state));
}

export async function restoreSessionState() {

  // retrieve session state
  const raw = sessionStorage.getItem("timelineSession");
  if (!raw) return;
  const state = JSON.parse(raw);

  // ignore if different user; don't persist saved session
  if (state.userId != null && appState.authentication.userId != null && appState.authentication.userId != state.userId) {
    clearSessionState();
    return;
  };

  // if saved session (not 'complete') has a userId and nobody logged in now, the user's
  // session timed out and they refreshed the browser
  if (state.userId != null && !appState.authentication.userId && !state.cachedTimelines) {
    if (state.sentToLogin) {  // user has already been sent to login but they're back here
      clearSessionState();
      return;
    } else {  // send user to login; give them a chance to log in and reload open views
      state.sentToLogin = 'yes';
      sessionStorage.setItem("timelineSession", JSON.stringify(state));
      window.location.href = '/.auth/login/auth0';
    }
  }

  // reload timelines from database or session storage (dirty)
  if (state.openTimelines) {
    for (const ot of state.openTimelines) {
      if (ot.location==='storage') {
        await loadTimeline(ot.file);
      } else {
        const item = getSessionItem(ot.file);
        const timeline = JSON.parse(item.timeline);
        timeline._file = item.file;
        timeline._scope = item.scope;
        timeline._mode = item.mode;
        timeline._dirty = item.dirty;
        initializeTimeline(timeline);
        timelineCache.set(timeline._key, timeline);

        clearSessionItem(ot.file);
      }
    }
  }

  // restore views (including tag-filtered timelines)
  state.openViews.forEach(v => {
    const view = {
      tlKey: v.tlKey,
      file: v.file,
      scope: v.scope,
      tagFilter: v.tagFilter
    };
    initializeView(view);
    if (timelineCache.has(view.tlKey))  // somehow we get orphaned views (?)
      appState.views.push(view);
  });

  // restore canvas state
  if (state.msPerPx && state.offsetMs) {
    appState.msPerPx = state.msPerPx;
    appState.offsetMs = state.offsetMs;
    positionViews(false);
    draw(true);
    
  } else {
    positionViews(false);
    if (appState.views.length > 0) centerOnView(appState.views[appState.views.length-1]);
  }

  // leave sessionStorage with light session profile
  saveSessionState();
}

export function clearSessionState() {
  sessionStorage.removeItem('timelineSession');
}


/******************************* Session storage *******************************/

function setSessionItem(key, item) {
  sessionStorage.setItem(key, JSON.stringify(item));
}

function getSessionItem(key) {
  const raw = sessionStorage.getItem(key);
  return JSON.parse(raw);
}

function clearSessionItem(key) {
  sessionStorage.removeItem(key);
}