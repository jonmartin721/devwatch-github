import { escapeHtml } from '../../shared/sanitize.js';
import { updateSyncItems } from '../../shared/storage-helpers.js';
import { NotificationManager } from '../../shared/ui/notification-manager.js';
import { findAll } from '../../shared/dom.js';

const notifications = NotificationManager.getInstance();

export function renderSnoozedRepos(snoozedRepos) {
  const container = document.getElementById('snoozedReposList');
  const now = Date.now();
  const activeSnoozes = snoozedRepos.filter((snooze) => snooze.expiresAt > now);

  if (activeSnoozes.length === 0) {
    container.innerHTML = '<p class="empty-snoozes">No snoozed repositories</p>';
    return;
  }

  container.innerHTML = activeSnoozes
    .map(
      (snooze) => `
    <div class="setting-row">
      <div class="setting-text">
        <h3>${escapeHtml(snooze.repo)}</h3>
        <p>Snoozed for ${formatTimeRemaining(snooze.expiresAt - now)} more</p>
      </div>
      <button type="button" class="button unsnooze-btn" data-repo="${escapeHtml(snooze.repo)}"
              aria-label="Unsnooze ${escapeHtml(snooze.repo)}">Unsnooze</button>
    </div>
  `
    )
    .join('');

  findAll('.unsnooze-btn', container).forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      unsnoozeRepo(btn.dataset.repo);
    });
  });
}

function formatTimeRemaining(milliseconds) {
  const hours = Math.floor(milliseconds / (1000 * 60 * 60));
  const minutes = Math.floor((milliseconds % (1000 * 60 * 60)) / (1000 * 60));

  if (hours > 24) {
    const days = Math.floor(hours / 24);
    const remainingHours = hours % 24;
    return `${days}d ${remainingHours}h`;
  } else if (hours > 0) {
    return `${hours}h ${minutes}m`;
  } else if (minutes > 0) {
    return `${minutes}m`;
  } else {
    return 'less than 1m';
  }
}

export async function unsnoozeRepo(repo) {
  try {
    const { snoozedRepos } = await updateSyncItems(['snoozedRepos'], (stored) => ({
      snoozedRepos: (stored.snoozedRepos || []).filter((snooze) => snooze.repo !== repo),
    }));

    renderSnoozedRepos(snoozedRepos);

    notifications.info(`Unsnoozed ${repo}`);
  } catch (error) {
    console.error(`Error unsnoozing ${repo}:`, error);
    notifications.error(`Failed to unsnooze ${repo}`);
  }
}
