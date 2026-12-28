import { dismissReconnectNotice, needsReconnectNotice } from '../../shared/storage-helpers.js';

/**
 * Asks people whose sign-in no longer works to connect GitHub again
 */
export async function setupReconnectNotice() {
  const notice = document.getElementById('reconnectNotice');

  document.getElementById('reconnectBtn').addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL('options/options.html#setup') });
  });
  document.getElementById('dismissReconnectBtn').addEventListener('click', async () => {
    await dismissReconnectNotice();
    notice.classList.add('hidden');
  });

  notice.classList.toggle('hidden', !(await needsReconnectNotice()));
}
