import { findAll } from '../dom.js';

// The item or repository that a control belongs to
function getOwner(control) {
  const { id, repo } = control.closest('[data-id], [data-repo]')?.dataset ?? {};
  return id ?? repo;
}

/**
 * Replaces a list without losing the place of someone who uses the keyboard. The
 * same control keeps the focus. When it is gone, the next one of its kind gets
 * it, or the one before.
 * @param {HTMLElement} list
 * @param {string} html
 * @param {string[]} controls - A selector for each kind of link or button in the list
 */
export function redraw(list, html, controls) {
  // A click leaves the focus on a button too, but giving that back would scroll to it
  const kind = controls.find((selector) => list.querySelector(`${selector}:focus-visible`));
  if (!kind) {
    list.innerHTML = html;
    return;
  }

  const oldControls = findAll(kind, list);
  const position = oldControls.findIndex((control) => control.matches(':focus-visible'));
  const owners = oldControls.map(getOwner);
  list.innerHTML = html;

  const newControls = new Map(findAll(kind, list).map((control) => [getOwner(control), control]));
  const nextOwner = [...owners.slice(position), ...owners.slice(0, position).reverse()].find((owner) =>
    newControls.has(owner)
  );
  const next = newControls.get(nextOwner) ?? findAll(controls.join(), list)[0];
  next?.focus();
}
