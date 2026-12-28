import { getLocalItem, updateLocalItems } from './storage-helpers.js';

export const SETUP_KEY = 'onboarding_state';

const withDefaults = (saved) => ({ currentStep: 0, completed: false, data: {}, ...saved });

/**
 * How far someone is with setup, and what they chose there
 * @returns {Promise<{currentStep: number, completed: boolean, data: Object<string, any>}>}
 */
export async function getSetup() {
  return withDefaults(await getLocalItem(SETUP_KEY));
}

/**
 * Change setup based on what is saved now. Settings can have reset it since.
 * @param {(setup: Object<string, any>) => Object<string, any>} change - Gets the saved setup, returns what is different
 */
export async function updateSetup(change) {
  await updateLocalItems([SETUP_KEY], ({ [SETUP_KEY]: saved }) => {
    const setup = withDefaults(saved);
    return { [SETUP_KEY]: { ...setup, ...change(setup) } };
  });
}
