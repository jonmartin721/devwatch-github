/**
 * HTML sanitization utilities to prevent XSS attacks
 * All user-generated content from external sources (GitHub API, NPM, etc.)
 * should be sanitized before being inserted into the DOM.
 */

/**
 * Escapes HTML special characters to prevent XSS
 * @param {string} unsafe - Unsafe string that may contain HTML/JavaScript
 * @returns {string} - Safely escaped string
 */
export function escapeHtml(unsafe) {
  if (typeof unsafe !== 'string') {
    return '';
  }

  return unsafe
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/**
 * Unescapes HTML entities back to original characters
 * Used to decode data that was escaped for safe HTML insertion
 * @param {string} escaped - HTML-escaped string
 * @returns {string} - Unescaped string
 */
export function unescapeHtml(escaped) {
  if (typeof escaped !== 'string') {
    return '';
  }

  return escaped
    .replace(/&#039;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&');
}
