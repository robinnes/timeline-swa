
export function showModalDialog({
  message = 'Are you sure?',
  showCancelBtn = true,
  buttons = null
} = {}) {

  // Preserve backward compatibility with OK/Cancel dialogs
  const legacyMode = (buttons === null);
  const labels = legacyMode
    ? (showCancelBtn ? ['OK', 'Cancel'] : ['OK'])
    : buttons;

  // Not defined outside the function - embed mode
  // will lack these DOM elements
  const confirmDialog = document.getElementById('confirm-dialog');
  const messageEl = document.getElementById('confirm-dialog-message');
  const actions = confirmDialog?.querySelector('.confirm-dialog__actions');

  if (!confirmDialog || !messageEl || !actions) {
    console.error('Confirmation dialog is not available.');
    return Promise.resolve(legacyMode ? false : null);
  }

  if (confirmDialog.open) {
    console.error('Confirmation dialog is already open.');
    return Promise.resolve(legacyMode ? false : null);
  }

  if (!Array.isArray(labels) || labels.length === 0 ||
      labels.some(label => typeof label !== 'string' || !label.trim()) ||
      new Set(labels).size !== labels.length) {
    throw new TypeError('Invalid confirmation dialog buttons.');
  }

  messageEl.textContent = message;
  actions.replaceChildren();
  confirmDialog.returnValue = '';

  // Generate buttons
  let defaultBtn = null;

  labels.forEach((label, idx) => {
    const btn = document.createElement('button');

    btn.type = 'submit';
    btn.textContent = label;
    btn.value = label;
    btn.className = (idx === 0)
      ? 'action-btn'
      : 'action-btn-secondary';

    actions.appendChild(btn);

    if (idx === 0) defaultBtn = btn;
  });

  return new Promise((resolve) => {

    const cleanup = () => {
      confirmDialog.removeEventListener('close', onClose);
      confirmDialog.removeEventListener('cancel', onCancel);
    };

    const onClose = () => {
      cleanup();

      const rv = confirmDialog.returnValue;

      resolve(legacyMode
        ? rv === 'OK'
        : (labels.includes(rv) ? rv : null));
    };

    const onCancel = () => {
      confirmDialog.returnValue =
        labels.find(label => label.toLowerCase() === 'cancel') ?? '';
    };

    confirmDialog.addEventListener('close', onClose, {once: true});
    confirmDialog.addEventListener('cancel', onCancel);

    confirmDialog.showModal();
    defaultBtn.focus();
  });
}
