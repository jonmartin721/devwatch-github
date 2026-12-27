/**
 * Element lookups that say what kind of element they return, so the type check
 * knows what a page can do with it.
 */

/**
 * @param {string} id
 * @returns {HTMLInputElement}
 */
export function getInput(id) {
  return /** @type {HTMLInputElement} */ (document.getElementById(id));
}

/**
 * @param {string} id
 * @returns {HTMLButtonElement}
 */
export function getButton(id) {
  return /** @type {HTMLButtonElement} */ (document.getElementById(id));
}

/**
 * @param {string} selector
 * @param {ParentNode} [root]
 * @returns {Array<HTMLElement>}
 */
export function findAll(selector, root = document) {
  return Array.from(root.querySelectorAll(selector));
}
