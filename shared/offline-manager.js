/**
 * Offline detection and status
 */

/**
 * Checks if the browser is offline
 * @returns {boolean} True if offline
 */
export function isOffline() {
  return !navigator.onLine;
}

/**
 * Shows offline status in the UI
 * @param {string} elementId - ID of element to show offline status in
 * @param {boolean} isOffline - Whether currently offline
 */
export function showOfflineStatus(elementId, offline = isOffline()) {
  const element = document.getElementById(elementId);
  if (!element) return;

  if (offline) {
    element.textContent = "You're offline. This is your saved activity.";
    element.classList.remove('hidden', 'toast-notification');
    element.classList.add('offline-message');
  } else {
    element.innerHTML = '';
    element.classList.remove('offline-message', 'toast-notification');
    element.classList.add('hidden');
  }
}

/**
 * Adds offline event listeners
 * @param {Function} onOnline - Callback when going online
 * @param {Function} onOffline - Callback when going offline
 */
export function setupOfflineListeners(onOnline, onOffline) {
  window.addEventListener('online', () => {
    if (onOnline) onOnline();
  });

  window.addEventListener('offline', () => {
    if (onOffline) onOffline();
  });
}
