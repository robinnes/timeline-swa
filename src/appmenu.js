import * as Util from './util.js';
import {TOUCH} from './constants.js';
import {addNewTimeline} from './timeline.js';
import {appState, exitRelDateSelectMode} from './canvas.js';
import {openOpenTimelineDialog} from './fileDialog.js';
import {getAuthState, saveSessionState, clearSessionState} from './session.js';

const canvas = document.getElementById('canvas');
const appMenu = document.querySelector('.app-menu');
const appMenuButton = document.getElementById('app-menu-button');
const appMenuDropdown = document.getElementById('app-menu-dropdown');
const newTimelineItem = document.querySelector('.app-menu__item[data-action="new-timeline"]');
const openTimelineItem = document.querySelector('.app-menu__item[data-action="open-timeline"]');
const authMenuItem = document.querySelector('.app-menu__item[data-action="auth"]');

const newTimelineModal = document.getElementById('new-timeline-modal');
const newTimelineTitle = document.getElementById('new-timeline-title-input');
const newTimelineCreateBtn = document.getElementById('new-timeline-create-btn');

/******************************* appMenu (and elipsis button) *******************************/

// Elipsis button
appMenuButton.addEventListener('click', () => {
  if (appState.relDateSelectMode.active) exitRelDateSelectMode();

  if (appMenu.classList.contains('is-open')) closeAppMenu();
  else openAppMenu();
});

async function openAppMenu() {
  await updateAppMenu();
  appMenu.classList.add('is-open');
  appMenuButton.setAttribute('aria-expanded', 'true');
  appMenuDropdown.setAttribute('aria-hidden', 'false');
}

export function closeAppMenu() {
  appMenu.classList.remove('is-open');
  appMenuButton.setAttribute('aria-expanded', 'false');
  appMenuDropdown.setAttribute('aria-hidden', 'true');
  canvas.focus();
}

export async function updateAppMenu() {
  const userId = await getAuthState();

  // Display "New timeline" only if authenticated
  if (userId) {
    newTimelineItem.removeAttribute('hidden');
  } else {
    newTimelineItem.setAttribute('hidden', '');
  }

  // Update Sign In/Out item
  if (userId) {
    authMenuItem.textContent = 'Sign out';
    authMenuItem.onclick = async () => {
      await clearSessionState();
      window.location.href = '/.auth/logout';
    };
  } else {
    authMenuItem.textContent = 'Sign in';
    authMenuItem.onclick = async () => {
      await saveSessionState(true);
      window.location.href = '/.auth/login/auth0';
    };
  }
}

// "New timeline..."
newTimelineItem.addEventListener('click', () => {
  newTimelineTitle.value = '';
  newTimelineCreateBtn.disabled = true;
  openModal(newTimelineModal);
  newTimelineTitle.focus();
});

// "Open timeline..."
openTimelineItem.addEventListener('click', () => {
  openOpenTimelineDialog();
});


/******************************* Cancel events *******************************/

// Click the canvas
canvas.addEventListener('click', function (e) {
  if (e.pointerType==="mouse" && TOUCH.SIMULATE_MODE) return;  // when simulating touch, only allow simulated click
  
  if (appMenu.classList.contains('is-open'))
    closeAppMenu();
});

// Escape key
document.addEventListener('keydown', (ev) => {
  if (ev.key !== 'Escape') return;

  const openModalEl = document.querySelector('.modal:not([hidden])');
  if (openModalEl) {
    closeModal(openModalEl);
    return;
  }

  if (appMenu.classList.contains('is-open'))
    closeAppMenu();
});


/******************************* Modal helpers *******************************/

export function openModal(el) {
  if (!el) return;
  
  closeAppMenu();
  el.removeAttribute('hidden');
  document.body.classList.add('modal-open');
}

export function closeModal(el) {
  if (!el) return;
  el.setAttribute('hidden', '');
  document.body.classList.remove('modal-open');
  canvas.focus();
}

/******************************* New timeline modal *******************************/

// Title input field keyboard handler
newTimelineTitle.addEventListener('input', () => {
  const hasText = newTimelineTitle.value.trim().length > 0;
  newTimelineCreateBtn.disabled = !hasText;
});

// Close / cancel / create inside New Timeline modal
newTimelineModal.addEventListener('click', (e) => {
  const target = e.target;
  const modalId = target.getAttribute('data-modal-target');

  if (target.matches('[data-modal-close]')) {
    closeModal(newTimelineModal);
  }

  if (target.matches('[data-modal-action="cancel"]')) {
    const el = document.getElementById(modalId);
    if (el) closeModal(el);
  }

  if (target.matches('[data-modal-action="create"]')) {
    const el = document.getElementById(modalId);
    const title = newTimelineTitle.value.trim();
    addNewTimeline(title);
    if (el) closeModal(el);
  }
});

// Enter key handler
newTimelineModal.addEventListener('keydown', (ev) => {
  if (ev.key === 'Enter') {
    ev.preventDefault();

    // Only allow Create if text is entered
    if (!newTimelineCreateBtn.disabled) {
      newTimelineCreateBtn.click();
    }
  }
});

