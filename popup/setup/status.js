import { escapeHtml } from '../../shared/sanitize.js';

/**
 * @param {string} elementId
 * @param {'loading' | 'success' | 'error'} type
 * @param {string} message
 */
export function showStatus(elementId, type, message) {
  const element = document.getElementById(elementId);
  element.innerHTML = `<div class="status-${type}">${escapeHtml(message)}</div>`;
  element.scrollIntoView({ block: 'nearest' });
}
