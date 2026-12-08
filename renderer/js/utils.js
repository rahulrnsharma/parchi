function escapeHtml(s) {
  if (s == null) return '';
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function toTitleCase(str) {
  if (!str) return str;
  return str.toLowerCase().replace(/(^|\s|-)([a-z])/g, (m, sep, ch) => sep + ch.toUpperCase());
}
function attachTitleCase(input) {
  input.addEventListener('blur', () => { input.value = toTitleCase(input.value); });
}
function fmtMoney(n) {
  const v = typeof n === 'number' ? n : parseFloat(n) || 0;
  return 'Rs.' + v.toFixed(2);
}
function todayStr() {
  return new Date().toISOString().slice(0, 10);
}
function genLocalId() {
  return 'tmp' + Date.now() + Math.random().toString(36).slice(2, 7);
}

/** Reads a form's "Include QR" checkbox + amount input (Phase 2 Part G) —
 *  the amount field starts blank ("auto") and falls back to defaultAmount
 *  (that form's own notion of "amount currently owed") whenever left
 *  blank, but a manually-typed value always wins. */
function getQrOpts(includeId, amountId, defaultAmount) {
  const raw = document.getElementById(amountId).value;
  const qrAmount = raw !== '' ? parseFloat(raw) : Math.max(0, defaultAmount || 0);
  return { showQr: document.getElementById(includeId).checked, qrAmount };
}

/** Small non-blocking toast notification (replaces alert() for routine feedback). */
function toast(message, isError) {
  const el = document.createElement('div');
  el.className = 'toast' + (isError ? ' error' : '');
  el.textContent = message;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 3500);
}

/**
 * Wraps an async save function so a rapid double-click (or any re-entrant
 * call while the first one is still awaiting a save/PDF/print chain) is a
 * no-op instead of submitting the same bill twice. The guard flag lives in
 * this closure (not the DOM), so it works even before the button reference
 * exists / regardless of which button triggered it.
 *
 * Also visibly disables every `.save-trigger-btn` (every form's Print/Save
 * Only button) for the duration — not just the one that was clicked, since
 * print.js's printHtml() now stays pending until the native print dialog
 * actually closes (see print.js), so this is a real "an operation the shop
 * shouldn't interrupt is in progress" state, not just a debounce. Global
 * rather than scoped to one form because only one form is ever in use at a
 * time in practice, and it's simpler than threading button ids through
 * every one of the 5 call sites.
 */
function guardedSave(fn) {
  let saving = false;
  return async (...args) => {
    if (saving) return;
    saving = true;
    const buttons = document.querySelectorAll('.save-trigger-btn');
    buttons.forEach((b) => (b.disabled = true));
    try {
      await fn(...args);
    } catch (e) {
      // An uncaught error here previously meant total silence from the
      // user's point of view — button stayed clickable-looking but "did
      // nothing", which is indistinguishable from the button being broken.
      // Always surface it instead.
      console.error('[guardedSave]', e);
      toast((currentLang === 'hi' ? 'कुछ गलत हो गया: ' : 'Something went wrong: ') + e.message, true);
    } finally {
      saving = false;
      buttons.forEach((b) => (b.disabled = false));
    }
  };
}

/** Wraps an api.* call, showing a toast on failure and returning null. Every
 *  renderer call into the backend should go through this so failures never
 *  silently vanish and a bill can never appear "saved" when it wasn't. */
async function callApi(promise, errorPrefix) {
  const result = await promise;
  if (!result || !result.ok) {
    toast((errorPrefix ? errorPrefix + ': ' : '') + (result?.error || 'Unknown error'), true);
    return null;
  }
  return result.data;
}
