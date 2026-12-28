import { getSetup, updateSetup } from '../../shared/onboarding.js';
import { activityStep } from './activity-step.js';
import { gitHubStep } from './github-step.js';
import { repositoriesStep } from './repositories-step.js';
import { welcomeStep } from './welcome-step.js';

/**
 * @typedef {Object} SetupStep
 * @property {string} [label] - Its name in the list of steps
 * @property {string} [nextLabel] - The button to the next step, on every step but the last
 * @property {boolean} [canSkipSetup] - Whether the rest of setup can be skipped here
 * @property {() => Promise<boolean>} [canContinue]
 * @property {() => Promise<string>} render
 * @property {(actions: {refresh: Function, goToNext: Function}) => void} [start] - When it is on the page
 * @property {() => Promise<void>} [save] - Before setup ends
 * @property {() => Promise<void>} [stop] - Before another step is shown
 */

/** @type {SetupStep[]} */
const STEPS = [welcomeStep, gitHubStep, repositoriesStep, activityStep];
const LAST_STEP = STEPS.length - 1;

let showFeed;

function renderTrack(current) {
  // The welcome isn't one of the steps that count
  return `
    <ol class="setup-track" aria-label="Step ${current} of ${LAST_STEP}">
      ${STEPS.slice(1)
        .map(({ label }, index) => {
          const position = index + 1;
          const stepClass = position === current ? 'current' : position < current ? 'done' : '';
          return `<li class="${stepClass}"${position === current ? ' aria-current="step"' : ''}>${label}</li>`;
        })
        .join('')}
    </ol>
  `;
}

function renderButtons(current, step, canContinue) {
  return `
    <div class="onboarding-nav">
      ${current > 0 ? '<button id="prevBtn" class="onboarding-btn secondary">Back</button>' : ''}
      ${current > 0 && step.canSkipSetup !== false ? '<button id="skipSetupBtn" class="onboarding-btn link">Skip setup</button>' : ''}
      ${
        current < LAST_STEP
          ? `<button id="nextBtn" class="onboarding-btn primary"${canContinue ? '' : ' disabled'}>${step.nextLabel}</button>`
          : '<button id="finishBtn" class="onboarding-btn primary">Open feed</button>'
      }
    </div>
  `;
}

async function goTo(position) {
  await updateSetup(() => ({ currentStep: position }));
  await showStep();
}

async function finish(step) {
  await step.save?.();
  await updateSetup(() => ({ completed: true }));
  document.getElementById('onboardingView').classList.add('hidden');
  await showFeed();
}

async function showStep() {
  await Promise.all(STEPS.map((step) => step.stop?.()));

  // Older versions had one more step at the end, and can have saved it
  const current = Math.min((await getSetup()).currentStep, LAST_STEP);
  const step = STEPS[current];
  const canContinue = (await step.canContinue?.()) ?? true;
  const content = await step.render();

  document.getElementById('onboardingView').innerHTML = `
    ${current > 0 ? renderTrack(current) : ''}
    <div class="onboarding-content">${content}</div>
    ${renderButtons(current, step, canContinue)}
  `;

  const goToNext = () => goTo(current + 1);
  const listen = (id, action) => document.getElementById(id)?.addEventListener('click', action);
  listen('prevBtn', () => goTo(current - 1));
  listen('nextBtn', goToNext);
  listen('skipSetupBtn', () => finish(step));
  listen('finishBtn', () => finish(step));
  step.start?.({ refresh: showStep, goToNext });
}

/**
 * Shows setup, at the step where someone left it
 * @param {() => Promise<void>} openFeed - Called when setup is done
 */
export async function showSetup(openFeed) {
  showFeed = openFeed;
  document.getElementById('onboardingView').classList.remove('hidden');
  await showStep();
}
