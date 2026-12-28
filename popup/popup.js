import { showError } from '../shared/error-handler.js';
import { getSetup } from '../shared/onboarding.js';
import { checkGitHub, followConnection, loadFeed } from './controllers/activity-controller.js';
import { setupFilters } from './controllers/filter-controller.js';
import { setupKeyboardShortcuts } from './controllers/keyboard-controller.js';
import { setupMenu } from './controllers/menu-controller.js';
import { setupReconnectNotice } from './controllers/reconnect-controller.js';
import { setupTheme } from './controllers/theme-controller.js';
import { showSetup } from './setup/setup.js';
import { setupFeed } from './views/activity-list-view.js';

async function showFeed() {
  document.querySelector('header').classList.remove('hidden');
  document.getElementById('activityList').classList.remove('hidden');
  setupKeyboardShortcuts();
  followConnection();

  await Promise.all([setupReconnectNotice(), loadFeed()]);
}

async function showFirstPage() {
  const { completed } = await getSetup();
  await (completed ? showFeed() : showSetup(showFeed));
}

document.addEventListener('DOMContentLoaded', async () => {
  document.getElementById('refreshBtn').addEventListener('click', checkGitHub);
  setupFilters();
  setupMenu();
  setupFeed();

  try {
    await Promise.all([setupTheme(), showFirstPage()]);
  } catch (error) {
    console.error('Failed to start the popup:', error);
    showError('errorMessage', 'Failed to load extension data');
  }
});
