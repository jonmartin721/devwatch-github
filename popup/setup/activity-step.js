import { getInput } from '../../shared/dom.js';
import { createSvg, getActivityTypeIcon } from '../../shared/icons.js';
import { CATEGORY_SETTINGS, createCategorySettings } from '../../shared/settings-schema.js';
import { getSyncItems, updateSettings } from '../../shared/storage-helpers.js';

const ROWS = {
  prs: { type: 'pr', label: 'Pull requests' },
  issues: { type: 'issue', label: 'Issues' },
  releases: { type: 'release', label: 'Releases' },
};

function renderSwitch(id, label, isOn, isDisabled = false) {
  return `
    <label class="toggle-label${isDisabled ? ' disabled' : ''}">
      <input type="checkbox" id="${id}" class="toggle-checkbox" aria-label="${label}"${isOn ? ' checked' : ''}${isDisabled ? ' disabled' : ''}>
      <span class="toggle-switch"></span>
    </label>
  `;
}

function renderRow({ key, onboardingTrackId, onboardingNotifyId }, { filters, notifications }) {
  const { type, label } = ROWS[key];
  const isTracked = filters?.[key] !== false;
  const isNotified = isTracked && notifications?.[key] === true;

  return `
    <div class="category-item">
      <span class="category-icon">${createSvg(getActivityTypeIcon(type), 18, 18)}</span>
      <h2>${label}</h2>
      ${renderSwitch(onboardingTrackId, `Track ${label.toLowerCase()}`, isTracked)}
      ${renderSwitch(onboardingNotifyId, `Notify about ${label.toLowerCase()}`, isNotified, !isTracked)}
    </div>
  `;
}

function save() {
  const getChoices = (idName) =>
    Object.fromEntries(
      CATEGORY_SETTINGS.map((category) => [category.key, getInput(category[idName]).checked])
    );

  return updateSettings(
    createCategorySettings(getChoices('onboardingTrackId'), getChoices('onboardingNotifyId'))
  );
}

export const activityStep = {
  label: 'Activity',

  async render() {
    // Imported or synced choices can be there before setup gets to this step
    const saved = await getSyncItems(['filters', 'notifications']);

    return `
      <div class="onboarding-step categories-step">
        <h1>Choose your activity</h1>
        <div class="categories-list">
          <div class="category-heading" aria-hidden="true"><span>Track</span><span>Notify</span></div>
          ${CATEGORY_SETTINGS.map((category) => renderRow(category, saved)).join('')}
        </div>
        <p>You can change this later in settings.</p>
      </div>
    `;
  },

  // Every change is saved right away, because closing the popup doesn't wait for a button
  start() {
    CATEGORY_SETTINGS.forEach(({ onboardingTrackId, onboardingNotifyId }) => {
      const track = getInput(onboardingTrackId);
      const notify = getInput(onboardingNotifyId);

      track.addEventListener('change', () => {
        // There is nothing to notify about in a type that isn't tracked
        notify.disabled = !track.checked;
        notify.checked = notify.checked && track.checked;
        notify.closest('.toggle-label').classList.toggle('disabled', !track.checked);
        save();
      });
      notify.addEventListener('change', save);
    });
  },

  save,
};
