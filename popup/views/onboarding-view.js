import {
  createGitHubAuthSession,
  fetchGitHubUser,
  hasPrivateRepoAccess,
  openGitHubDevicePage,
  pollForGitHubAccessToken,
  requestGitHubDeviceCode
} from '../../shared/auth.js';
import { OnboardingManager } from '../../shared/onboarding.js';
import {
  fetchGitHubRepoSource,
  getGitHubRepoSourceConfig
} from '../../shared/github-repo-sources.js';
import { getAccessToken, getAuthSession, getWatchedRepos, setAuthSession, setWatchedRepos } from '../../shared/storage-helpers.js';
import { resolveWatchedRepoInput } from '../../shared/repo-service.js';
import { CATEGORY_SETTINGS, createCategorySettings } from '../../shared/settings-schema.js';
import { escapeHtml } from '../../shared/sanitize.js';
import { createSvg, getActivityTypeIcon, STAR_ICON } from '../../shared/icons.js';
import { getRepoDisplayParts, REPO_COLOR_COUNT } from '../../shared/repo-colors.js';

// Create onboarding manager instance
const onboardingManager = new OnboardingManager();
const SETUP_STEP_LABELS = ['GitHub', 'Repositories', 'Activity'];
const ONBOARDING_REPO_SOURCE_TYPES = ['mine', 'watched', 'starred', 'participating'];

function getStatusMarkup(type, message) {
  return `<div class="status-${type}">${escapeHtml(message)}</div>`;
}

function getConnectedStatusMarkup(username) {
  const connectedLabel = username
    ? `Connected as ${escapeHtml(username)}`
    : 'GitHub connected';

  return `
    <div class="token-connected-card">
      <div class="token-connected-title">${connectedLabel}</div>
      <p class="token-connected-copy">Continue to choose your repositories.</p>
    </div>
  `;
}

function getAnonymousRepoModeCopy() {
  return 'Public repositories work without GitHub. Connect it later in settings to add private ones.';
}

async function addWatchedRepoFromInput(rawInput) {
  const githubToken = await getAccessToken();
  const existingRepos = await getWatchedRepos();
  const resolution = await resolveWatchedRepoInput(rawInput, {
    githubToken,
    existingRepos
  });

  if (!resolution.valid) {
    return resolution;
  }

  await setWatchedRepos([...existingRepos, resolution.record]);

  return {
    ...resolution,
    alreadyExists: false
  };
}

async function copyTextToClipboard(text) {
  if (!text) {
    return false;
  }

  if (navigator?.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return true;
  }

  const activeElement = document.activeElement;
  const tempInput = document.createElement('input');
  tempInput.className = 'clipboard-temp-input';
  tempInput.value = text;
  tempInput.setAttribute('readonly', '');
  document.body.appendChild(tempInput);
  tempInput.select();

  let copied = false;
  try {
    copied = document.execCommand('copy');
  } finally {
    tempInput.remove();
    activeElement?.focus?.();
  }

  return copied;
}

function createPendingDeviceAuthState(deviceCodeData) {
  const issuedAt = Date.now();
  const expiresAt = issuedAt + ((deviceCodeData.expiresIn ?? 900) * 1000);

  return {
    deviceCode: deviceCodeData.deviceCode,
    userCode: deviceCodeData.userCode,
    verificationUri: deviceCodeData.verificationUri,
    verificationUriComplete: deviceCodeData.verificationUriComplete || null,
    interval: deviceCodeData.interval ?? 5,
    expiresIn: deviceCodeData.expiresIn ?? 900,
    issuedAt,
    expiresAt
  };
}

function getPendingDeviceCodeData(tokenData) {
  const pending = tokenData?.pendingDeviceAuth;
  if (!pending?.deviceCode) {
    return null;
  }

  return {
    deviceCode: pending.deviceCode,
    userCode: pending.userCode,
    verificationUri: pending.verificationUri,
    verificationUriComplete: pending.verificationUriComplete || null,
    interval: pending.interval ?? 5,
    expiresIn: pending.expiresIn ?? 900,
    expiresAt: pending.expiresAt ?? (Date.now() + ((pending.expiresIn ?? 900) * 1000))
  };
}

async function persistConnectedTokenState(result) {
  await setAuthSession(result.authSession);
  await onboardingManager.saveStepData('token', {
    validated: true,
    username: result.user.login,
    authType: result.authSession.authType || 'oauth_device'
  });
}

async function completePendingDeviceAuth(tokenData, elements, options = {}) {
  const pendingDeviceCodeData = getPendingDeviceCodeData(tokenData);
  if (!pendingDeviceCodeData) {
    return null;
  }

  const { tokenStatus, validateBtn, privateReposCheckbox, nextBtn } = elements;
  if (options.showCheckingStatus) {
    tokenStatus.innerHTML = getStatusMarkup('loading', 'Checking GitHub connection...');
  }
  validateBtn.disabled = true;
  privateReposCheckbox.disabled = true;

  try {
    const tokenDataResult = await pollForGitHubAccessToken(pendingDeviceCodeData);
    const user = await fetchGitHubUser(tokenDataResult.accessToken);
    const result = {
      tokenData: tokenDataResult,
      user,
      authSession: createGitHubAuthSession(tokenDataResult, user)
    };

    await persistConnectedTokenState(result);

    tokenStatus.innerHTML = getStatusMarkup('success', `Connected as ${result.user.login}`);
    validateBtn.textContent = 'Connected';
    if (nextBtn) {
      nextBtn.disabled = false;
    }

    return result;
  } catch (error) {
    if (error?.code === 'authorization_pending') {
      return null;
    }

    if (error?.code === 'access_denied' || error?.code === 'expired_token') {
      await onboardingManager.saveStepData('token', {
        validated: false,
        authType: 'oauth_device',
        includePrivate: tokenData.includePrivate
      });
    }

    throw error;
  }
}

function renderRepoSuggestion(repo, index = 0) {
  const normalizedFullName = repo?.fullName || '';
  const [fullNameOwner = '', fullNameName = ''] = normalizedFullName.split('/');
  const rawOwner = repo?.owner?.login || fullNameOwner || 'unknown';
  const rawName = repo?.name || fullNameName || 'unknown';
  const owner = escapeHtml(rawOwner);
  const name = escapeHtml(rawName);
  const description = escapeHtml(repo?.description || `${repo?.language || 'Popular'} project worth watching`);
  const language = escapeHtml(repo?.language || '');
  const repoFullName = `${rawOwner}/${rawName}`;
  const starCount = Number.isFinite(repo?.stargazers_count) ? repo.stargazers_count : repo?.stars;
  const stars = Number.isFinite(starCount)
    ? starCount.toLocaleString()
    : '';

  return `
    <div class="repo-suggestion repo-color-${(index % REPO_COLOR_COUNT) + 1}" data-owner="${owner}" data-name="${name}">
      <span class="repo-tile" aria-hidden="true">${escapeHtml(getRepoDisplayParts(repoFullName).initial)}</span>
      <div class="repo-info">
        <div class="repo-name">
          <span class="repo-owner">${owner}</span>/<span class="repo-name-text">${name}</span>
        </div>
        <div class="repo-desc">${description}</div>
        <div class="repo-meta">
          ${language ? `<span class="repo-language">${language}</span>` : ''}
          ${stars ? `<span class="repo-stars">${createSvg(STAR_ICON, 12, 12)}${stars}</span>` : ''}
        </div>
      </div>
      <button class="add-repo-btn" data-repo="${escapeHtml(repoFullName)}" aria-label="Add ${escapeHtml(repoFullName)}">Add</button>
    </div>
  `;
}

/**
 * Onboarding view functions for popup
 * Handles the multi-step onboarding wizard for first-time users
 */

export async function showOnboarding(loadActivitiesCallback) {
  const onboardingView = document.getElementById('onboardingView');
  const activityList = document.getElementById('activityList');
  const searchBox = document.getElementById('searchBox');

  // Hide main content and show onboarding
  if (onboardingView) {
    onboardingView.classList.remove('hidden');
  }
  if (activityList) activityList.classList.add('hidden');
  if (searchBox) searchBox.classList.add('hidden');

  // Hide entire header during onboarding
  const header = document.querySelector('header');
  if (header) {
    header.classList.add('hidden');
  }

  // Load current step
  await renderOnboardingStep(loadActivitiesCallback);
}

export async function renderOnboardingStep(loadActivitiesCallback) {
  const onboardingView = document.getElementById('onboardingView');
  const currentStep = await onboardingManager.getCurrentStep();
  const progress = await onboardingManager.getProgress();

  let stepContent = '';

  if (progress.showProgress) {
    stepContent = `
      <ol class="setup-track" aria-label="Step ${progress.current} of ${progress.total}">
        ${SETUP_STEP_LABELS.map((label, index) => {
          const isCurrent = index === progress.current - 1;
          const stepClass = isCurrent ? 'current' : (index < progress.current - 1 ? 'done' : '');
          return `<li class="${stepClass}"${isCurrent ? ' aria-current="step"' : ''}>${label}</li>`;
        }).join('')}
      </ol>
      <div class="onboarding-content">
    `;
  } else {
    stepContent = '<div class="onboarding-content">';
  }

  // Render current step content
  switch (currentStep) {
    case 'welcome':
      stepContent += renderWelcomeStep();
      break;
    case 'token':
      stepContent += await renderTokenStep();
      break;
    case 'repos':
      stepContent += await renderReposStep();
      break;
    case 'categories':
      stepContent += await renderCategoriesStep();
      break;
    case 'complete':
      stepContent += renderCompleteStep();
      break;
    default:
      stepContent += '<p>Error: Unknown step</p>';
  }

  stepContent += '</div>';

  // Navigation buttons
  const isFinalStep = progress.current === progress.total;
  const isTokenStep = currentStep === 'token';
  const nextButtonText = isTokenStep ? 'Continue' : (progress.current >= 1 ? 'Next' : 'Get started');
  const tokenStepData = isTokenStep ? await onboardingManager.getStepData('token') : null;
  // The GitHub step has its own way past it, "Continue without GitHub"
  const canSkipSetup = progress.showProgress && currentStep !== 'complete' && !isTokenStep;
  const nextButtonDisabled = isTokenStep && !tokenStepData?.validated ? 'disabled' : '';

  stepContent += `
    <div class="onboarding-nav">
      ${progress.current >= 1 ? '<button id="prevBtn" class="onboarding-btn secondary">Back</button>' : ''}
      ${canSkipSetup ? '<button id="skipSetupBtn" class="onboarding-btn link">Skip setup</button>' : ''}
      ${!isFinalStep ? `<button id="nextBtn" class="onboarding-btn primary" ${nextButtonDisabled}>${nextButtonText}</button>` : '<button id="finishBtn" class="onboarding-btn primary">Open feed</button>'}
    </div>
  `;

  onboardingView.innerHTML = stepContent;

  // Add event listeners for this step
  setupOnboardingStepListeners(currentStep, loadActivitiesCallback);
}

function renderWelcomeStep() {
  return `
    <div class="onboarding-step welcome-step">
      <img class="welcome-icon" src="../icons/icon128.png" alt="" width="64" height="64">
      <h2>Set up DevWatch</h2>
      <p>See new pull requests, issues and releases from the repositories you pick.</p>
      <ol class="setup-outline">
        <li class="repo-color-1"><strong>Connect GitHub</strong><span>Optional for public repositories</span></li>
        <li class="repo-color-2"><strong>Add repositories</strong><span>By name, link or npm package</span></li>
        <li class="repo-color-3"><strong>Choose your activity</strong><span>What to track and when to notify</span></li>
      </ol>
    </div>
  `;
}

async function renderTokenStep() {
  const tokenData = await onboardingManager.getStepData('token');
  const canSkipTokenStep = !tokenData?.validated;
  const isConnected = Boolean(tokenData?.validated);

  let statusHtml = '';
  let tokenStatusClass = 'token-status';
  const safeUserCode = escapeHtml(tokenData?.userCode || '');

  if (tokenData && tokenData.validated && tokenData.username) {
    statusHtml = getConnectedStatusMarkup(tokenData.username);
    tokenStatusClass += ' token-status-prominent';
  } else if (tokenData && tokenData.validated) {
    statusHtml = getConnectedStatusMarkup('');
    tokenStatusClass += ' token-status-prominent';
  } else if (tokenData?.userCode) {
    statusHtml = getStatusMarkup('loading', `If GitHub asks for a code, use ${tokenData.userCode}.`);
  }

  return `
    <div class="onboarding-step token-step">
      <h2>Connect your GitHub account</h2>
      ${isConnected ? '' : `
        <ol class="token-instructions">
          <li>Click <strong>Connect GitHub</strong>. GitHub opens in a new tab and your code is copied.</li>
          <li>Paste the code if GitHub asks for it, then approve access.</li>
          <li>Come back here once GitHub says you're done.</li>
        </ol>

        <div class="token-input-group">
          <div class="token-code-stack">
            <input
              type="text"
              id="tokenInput"
              placeholder="Code appears here"
              class="token-input"
              autocomplete="off"
              value="${safeUserCode}"
              readonly
            >
          </div>
          <p id="tokenCopyHint" class="token-copy-hint ${safeUserCode ? '' : 'hidden'}">Click the code field to copy it again.</p>
          <div class="private-repos-choice">
            <label class="checkbox-label"><input type="checkbox" id="includePrivateRepos" aria-describedby="privateReposHint"${tokenData?.includePrivate ? ' checked' : ''}>Include private repositories</label>
            <p id="privateReposHint">Uses GitHub's <code>repo</code> permission, which also allows changes.</p>
          </div>
          <div class="token-action-row">
            <button id="validateTokenBtn" class="validate-btn">Connect GitHub</button>
          </div>
          ${canSkipTokenStep ? '<button id="skipTokenStepBtn" class="onboarding-btn link token-skip-link" type="button">Continue without GitHub</button>' : ''}
        </div>
      `}

      <div id="tokenStatus" class="${tokenStatusClass}">${statusHtml}</div>
    </div>

    <p class="security-note">
      <svg class="info-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>
      </svg>
      Your GitHub sign-in stays in this Chrome profile until you disconnect it.
    </p>
  `;
}

function renderRepoSourceButton(type, selectedSource) {
  const sourceConfig = getGitHubRepoSourceConfig(type);
  const isSelected = type === selectedSource;

  return `
    <button
      type="button"
      class="repo-source-btn${isSelected ? ' active' : ''}"
      data-source="${escapeHtml(type)}"
      aria-pressed="${isSelected ? 'true' : 'false'}"
    >
      ${escapeHtml(sourceConfig.label)}
    </button>
  `;
}

function renderRepoSuggestionsContent(repos, { loadingMessage = 'Loading repositories...', emptyMessage = 'No repositories found.' } = {}) {
  if (!Array.isArray(repos)) {
    return `<div class="repo-loading" id="repoLoading">${escapeHtml(loadingMessage)}</div>`;
  }

  if (repos.length === 0) {
    return `<div class="repo-loading">${escapeHtml(emptyMessage)}</div>`;
  }

  return repos.map(renderRepoSuggestion).join('');
}

function filterSuggestedRepos(repos, watchedRepos) {
  const watchedRepoNames = new Set(
    (Array.isArray(watchedRepos) ? watchedRepos : [])
      .map(repo => repo?.fullName?.toLowerCase())
      .filter(Boolean)
  );

  return (Array.isArray(repos) ? repos : []).filter((repo) => {
    const fullName = String(repo?.fullName || `${repo?.owner?.login || ''}/${repo?.name || ''}`).toLowerCase();
    return fullName && !watchedRepoNames.has(fullName);
  });
}

async function getSavedRepoSourceState() {
  const state = await onboardingManager.getStepData('repoSource');
  return state && typeof state === 'object'
    ? state
    : {};
}

async function saveRepoSourceState(nextState) {
  await onboardingManager.saveStepData('repoSource', nextState);
}

async function loadAuthenticatedRepoSourcePreview(sourceType, options = {}) {
  const githubToken = await getAccessToken();
  if (!githubToken) {
    return [];
  }

  const sourceState = await getSavedRepoSourceState();
  const cachedPreview = sourceState?.previews?.[sourceType];
  if (!options.force && Array.isArray(cachedPreview)) {
    return cachedPreview;
  }

  const existingRepos = await getWatchedRepos();
  const previewRepos = await fetchGitHubRepoSource(sourceType, githubToken, {
    perPage: 12,
    maxPages: 1,
    maxRepos: 12,
    timeLimitMs: 10000
  });

  const filteredPreview = previewRepos
    .filter((repo) => !existingRepos.some(existing => existing?.fullName?.toLowerCase() === repo.fullName.toLowerCase()))
    .slice(0, 3);

  // Another source may have been selected or loaded during the request
  const latestState = await getSavedRepoSourceState();
  const nextState = {
    ...latestState,
    selectedSource: latestState.selectedSource || sourceType,
    previews: {
      ...(latestState.previews || {}),
      [sourceType]: filteredPreview
    },
    loadedSources: Array.from(new Set([...(latestState.loadedSources || []), sourceType])),
    errors: {
      ...(latestState.errors || {}),
      [sourceType]: null
    }
  };

  await saveRepoSourceState(nextState);
  return filteredPreview;
}

async function getPopularRepoPreview(watchedRepos) {
  const saved = await onboardingManager.getStepData('popularRepos');
  const hasSavedRepos = Array.isArray(saved) && saved.length > 0;
  const popularRepos = hasSavedRepos ? saved : await onboardingManager.getPopularRepos();

  return filterSuggestedRepos(popularRepos, watchedRepos).slice(0, 3);
}

export async function renderReposStep() {
  const authSession = await getAuthSession();
  const watchedRepos = await getWatchedRepos();
  const publicOnlyMode = !authSession?.accessToken;
  const visiblePopularRepos = await getPopularRepoPreview(watchedRepos);

  if (!publicOnlyMode) {
    const sourceState = await getSavedRepoSourceState();
    const selectedSource = ONBOARDING_REPO_SOURCE_TYPES.includes(sourceState?.selectedSource)
      ? sourceState.selectedSource
      : 'mine';
    const sourceConfig = getGitHubRepoSourceConfig(selectedSource, {
      includesPrivate: hasPrivateRepoAccess(authSession)
    });
    const cachedPreview = Array.isArray(sourceState?.previews?.[selectedSource])
      ? filterSuggestedRepos(sourceState.previews[selectedSource], watchedRepos).slice(0, 3)
      : null;
    const isLoaded = Array.isArray(sourceState?.loadedSources) && sourceState.loadedSources.includes(selectedSource);
    const sourceError = sourceState?.errors?.[selectedSource];

    return `
      <div class="onboarding-step repos-step">
        <h2>Add repositories</h2>
        
        <div class="popular-repos repo-source-panel">
          <h3>From your GitHub account</h3>
          <div class="repo-source-tabs" id="repoSourceTabs">
            ${ONBOARDING_REPO_SOURCE_TYPES.map(type => renderRepoSourceButton(type, selectedSource)).join('')}
          </div>
          <div class="repo-suggestions" id="repoSuggestions" data-source="${escapeHtml(selectedSource)}" data-loaded="${isLoaded ? 'true' : 'false'}">
            ${sourceError
              ? `<div class="repo-loading repo-error">${escapeHtml(sourceError)}</div>`
              : renderRepoSuggestionsContent(
                cachedPreview,
                {
                  loadingMessage: `Loading ${sourceConfig.label.toLowerCase()} repositories...`,
                  emptyMessage: isLoaded
                    ? sourceConfig.emptyState
                    : `Loading ${sourceConfig.label.toLowerCase()} repositories...`
                }
              )}
          </div>
        </div>

        <div class="popular-repos popular-repos-panel">
          <h3>Popular repositories</h3>
          <div class="repo-suggestions" id="popularRepoSuggestions">
            ${renderRepoSuggestionsContent(visiblePopularRepos, {
              emptyMessage: 'No popular repositories available right now.'
            })}
          </div>
        </div>

        <div class="manual-repo">
          <h3>Add by name</h3>
          <div class="manual-input-group">
            <input
              type="text"
              id="manualRepoInput"
              placeholder="owner/repo, link or npm package"
              class="repo-input"
            >
            <button id="addManualRepoBtn" class="add-btn">Add</button>
          </div>
        </div>

        <div id="repoStatus" class="repo-status"></div>
      </div>
    `;
  }

  return `
    <div class="onboarding-step repos-step">
      <h2>Add repositories</h2>
      ${publicOnlyMode ? `<p class="step-subtitle">${getAnonymousRepoModeCopy()}</p>` : ''}

      <div class="popular-repos">
        <h3>Popular repositories</h3>
        <div class="repo-suggestions" id="repoSuggestions">
          ${visiblePopularRepos.length > 0 ?
            visiblePopularRepos.map(renderRepoSuggestion).join('') :
            '<div class="repo-loading" id="repoLoading">Loading popular repositories...</div>'
          }
        </div>
      </div>

      <div class="manual-repo">
        <h3>Add by name</h3>
        <div class="manual-input-group">
          <input
            type="text"
            id="manualRepoInput"
            placeholder="owner/repo, link or npm package"
            class="repo-input"
          >
          <button id="addManualRepoBtn" class="add-btn">Add</button>
        </div>
      </div>

      <div id="repoStatus" class="repo-status"></div>
    </div>
  `;
}

function renderCategoryRow({ type, trackId, notifyId, label }) {
  return `
    <div class="category-item">
      <span class="category-icon">${createSvg(getActivityTypeIcon(type), 18, 18)}</span>
      <h3>${label}</h3>
      <label class="toggle-label">
        <input type="checkbox" id="${trackId}" class="toggle-checkbox" aria-label="Track ${label.toLowerCase()}" checked>
        <span class="toggle-switch"></span>
      </label>
      <label class="toggle-label">
        <input type="checkbox" id="${notifyId}" class="toggle-checkbox" aria-label="Notify about ${label.toLowerCase()}">
        <span class="toggle-switch"></span>
      </label>
    </div>
  `;
}

function renderCategoriesStep() {
  return `
    <div class="onboarding-step categories-step">
      <h2>Choose your activity</h2>
      <div class="categories-list">
        <div class="category-heading" aria-hidden="true"><span>Track</span><span>Notify</span></div>
        ${renderCategoryRow({ type: 'pr', trackId: 'pullRequests', notifyId: 'pullRequestsNotifications', label: 'Pull requests' })}
        ${renderCategoryRow({ type: 'issue', trackId: 'issues', notifyId: 'issuesNotifications', label: 'Issues' })}
        ${renderCategoryRow({ type: 'release', trackId: 'releases', notifyId: 'releasesNotifications', label: 'Releases' })}
      </div>
      <p>You can change this later in settings.</p>
    </div>
  `;
}

function renderCompleteStep() {
  return `
    <div class="onboarding-step complete-step">
      <h2>Setup is done</h2>
      <p>New activity from your repositories will show up in the feed.</p>
    </div>
  `;
}

export async function setupOnboardingStepListeners(currentStep, loadActivitiesCallback) {
  // Navigation buttons
  const prevBtn = document.getElementById('prevBtn');
  const nextBtn = document.getElementById('nextBtn');
  const finishBtn = document.getElementById('finishBtn');
  const skipSetupBtn = document.getElementById('skipSetupBtn');

  prevBtn?.addEventListener('click', async () => {
    await onboardingManager.previousStep();
    await renderOnboardingStep(loadActivitiesCallback);
  });

  nextBtn?.addEventListener('click', async () => {
    await handleNextStep(loadActivitiesCallback);
  });

  skipSetupBtn?.addEventListener('click', async () => {
    await onboardingManager.completeOnboarding();
    exitOnboarding(loadActivitiesCallback);
  });

  finishBtn?.addEventListener('click', async () => {
    if (currentStep === 'categories') {
      await saveCategoriesStep();
    }
    await onboardingManager.completeOnboarding();
    exitOnboarding(loadActivitiesCallback);
  });

  if (currentStep === 'token') {
    const tokenData = await onboardingManager.getStepData('token');
    if (nextBtn) {
      nextBtn.disabled = !tokenData?.validated;
    }
  }

  // Step-specific listeners
  switch (currentStep) {
    case 'token':
      setupTokenStepListeners(loadActivitiesCallback);
      break;
    case 'repos':
      setupReposStepListeners();
      break;
    case 'categories':
      setupCategoriesStepListeners();
      break;
  }
}

function setupTokenStepListeners(loadActivitiesCallback) {
  const tokenInput = document.getElementById('tokenInput');
  const tokenCopyHint = document.getElementById('tokenCopyHint');
  const validateBtn = document.getElementById('validateTokenBtn');
  const privateReposCheckbox = document.getElementById('includePrivateRepos');
  const skipTokenStepBtn = document.getElementById('skipTokenStepBtn');
  const tokenStatus = document.getElementById('tokenStatus');
  const nextBtn = document.getElementById('nextBtn');
  const tokenElements = { tokenInput, validateBtn, privateReposCheckbox, tokenStatus, nextBtn };
  let lastTokenCopyAttemptAt = 0;

  const tryCopyDisplayedCode = async () => {
    const userCode = tokenInput?.value?.trim();
    if (!userCode) {
      return false;
    }

    const now = Date.now();
    if (now - lastTokenCopyAttemptAt < 150) {
      return false;
    }
    lastTokenCopyAttemptAt = now;

    try {
      const copied = await copyTextToClipboard(userCode);
      if (copied) {
        tokenStatus.innerHTML = getStatusMarkup('success', `Code ${userCode} copied to clipboard in case GitHub asks for it.`);
        return true;
      }
    } catch (_error) {
      // Fall through to the shared fallback message below.
    }

    tokenStatus.innerHTML = getStatusMarkup('error', 'Could not copy the code automatically. Select it manually.');
    return false;
  };

  tokenInput?.addEventListener('click', () => {
    tokenInput.select();
    void tryCopyDisplayedCode();
  });

  tokenInput?.addEventListener('focus', () => {
    tokenInput.select();
    void tryCopyDisplayedCode();
  });

  // Resume the device flow if the popup was closed while GitHub was waiting
  // for approval in another tab.
  void (async () => {
    const existingTokenData = await onboardingManager.getStepData('token');
    if (!existingTokenData?.validated && existingTokenData?.pendingDeviceAuth) {
      tokenInput.value = existingTokenData.userCode || existingTokenData.pendingDeviceAuth.userCode || '';
      if (tokenCopyHint) {
        tokenCopyHint.classList.toggle('hidden', !tokenInput.value);
      }

      try {
        const result = await completePendingDeviceAuth(existingTokenData, tokenElements, {
          showCheckingStatus: true
        });
        if (result) {
          try {
            await loadAuthenticatedRepoSourcePreview('mine', { force: true });
          } catch (_prefetchError) {
            // Silent prefetch failure is fine here.
          }
          await renderOnboardingStep(loadActivitiesCallback);
        }
      } catch (error) {
        tokenStatus.innerHTML = getStatusMarkup('error',
          error?.code === 'client_id_missing'
            ? 'GitHub OAuth client ID is not configured for this build.'
            : error?.code === 'access_denied'
              ? 'GitHub connection was cancelled'
              : error?.code === 'expired_token'
                ? 'GitHub connection expired. Start again.'
                : 'GitHub connection failed'
        );
        validateBtn.disabled = false;
        validateBtn.textContent = 'Connect GitHub';
        privateReposCheckbox.disabled = false;
      }
    }
  })();

  validateBtn?.addEventListener('click', async () => {
    const includePrivate = privateReposCheckbox.checked;
    validateBtn.disabled = true;
    privateReposCheckbox.disabled = true;
    tokenStatus.innerHTML = getStatusMarkup('loading', 'Starting GitHub connection...');

    try {
      const deviceCodeData = await requestGitHubDeviceCode({ includePrivate });
      const pendingDeviceAuth = createPendingDeviceAuthState(deviceCodeData);

      tokenInput.value = deviceCodeData.userCode || '';
      if (tokenCopyHint) {
        tokenCopyHint.classList.toggle('hidden', !tokenInput.value);
      }

      const copied = await copyTextToClipboard(deviceCodeData.userCode).catch(() => false);
      tokenStatus.innerHTML = getStatusMarkup('loading',
        copied
          ? `Code ${deviceCodeData.userCode} copied to clipboard in case GitHub asks for it.`
          : `If GitHub asks for a code, enter ${deviceCodeData.userCode}.`
      );

      const pendingTokenData = {
        userCode: deviceCodeData.userCode,
        validated: false,
        authType: 'oauth_device',
        includePrivate,
        pendingDeviceAuth
      };
      await onboardingManager.saveStepData('token', pendingTokenData);

      openGitHubDevicePage(deviceCodeData);
      const result = await completePendingDeviceAuth(pendingTokenData, tokenElements, {
        showCheckingStatus: false
      });

      if (result) {
        try {
          await loadAuthenticatedRepoSourcePreview('mine', { force: true });
        } catch (_prefetchError) {
          // Silently handle prefetch errors - not critical
        }
        await renderOnboardingStep(loadActivitiesCallback);
      }
    } catch (error) {
      tokenStatus.innerHTML = getStatusMarkup('error',
        error?.code === 'client_id_missing'
          ? 'GitHub OAuth client ID is not configured for this build.'
          : error?.code === 'access_denied'
            ? 'GitHub connection was cancelled'
            : error?.code === 'expired_token'
              ? 'GitHub connection expired. Start again.'
            : 'GitHub connection failed'
      );
      validateBtn.disabled = false;
      validateBtn.textContent = 'Connect GitHub';
      privateReposCheckbox.disabled = false;
    }
  });

  skipTokenStepBtn?.addEventListener('click', async () => {
    await onboardingManager.saveStepData('token', {
      validated: false,
      skipped: true
    });
    await onboardingManager.skipStep();
    await renderOnboardingStep(loadActivitiesCallback);
  });
}

async function loadPopularRepos() {
  const repoLoading = document.getElementById('repoLoading');
  const repoSuggestions = document.getElementById('repoSuggestions');

  try {
    const popularRepos = await onboardingManager.getPopularRepos();
    const watchedRepos = await getWatchedRepos();
    const visibleRepos = filterSuggestedRepos(popularRepos, watchedRepos).slice(0, 3);

    if (visibleRepos.length > 0) {
      // Success: render the repos
      repoSuggestions.innerHTML = visibleRepos.map(renderRepoSuggestion).join('');

      // Re-attach event listeners to new buttons
      attachRepoButtonListeners();
    } else {
      // No repos found
      repoLoading.innerHTML = 'No popular repositories available. Please add repositories manually below.';
      repoLoading.className = 'repo-loading repo-error';
    }
  } catch (_error) {
    repoLoading.innerHTML = 'Failed to load popular repositories. Please add repositories manually below.';
    repoLoading.className = 'repo-loading repo-error';
  }
}

let latestRepoSourceRequest = 0;

async function loadRepoSourcePreviewIntoDom(sourceType, options = {}) {
  const repoSuggestions = document.getElementById('repoSuggestions');
  if (!repoSuggestions) {
    return;
  }

  const request = ++latestRepoSourceRequest;
  const sourceConfig = getGitHubRepoSourceConfig(sourceType);
  repoSuggestions.dataset.source = sourceType;
  repoSuggestions.dataset.loaded = 'false';
  repoSuggestions.innerHTML = `<div class="repo-loading">Loading ${escapeHtml(sourceConfig.label.toLowerCase())} repositories...</div>`;

  try {
    const previewRepos = await loadAuthenticatedRepoSourcePreview(sourceType, options);
    const { emptyState } = getGitHubRepoSourceConfig(sourceType, {
      includesPrivate: hasPrivateRepoAccess(await getAuthSession())
    });
    if (request !== latestRepoSourceRequest) {
      return;
    }

    repoSuggestions.dataset.loaded = 'true';
    repoSuggestions.innerHTML = renderRepoSuggestionsContent(previewRepos, {
      emptyMessage: emptyState
    });
    attachRepoButtonListeners();
  } catch (error) {
    const sourceState = await getSavedRepoSourceState();
    await saveRepoSourceState({
      ...sourceState,
      errors: {
        ...(sourceState.errors || {}),
        [sourceType]: error?.message || 'Failed to load repositories'
      }
    });
    if (request !== latestRepoSourceRequest) {
      return;
    }

    repoSuggestions.dataset.loaded = 'true';
    repoSuggestions.innerHTML = `<div class="repo-loading repo-error">${escapeHtml(error?.message || 'Failed to load repositories')}</div>`;
  }
}

function attachRepoButtonListeners() {
  const addButtons = document.querySelectorAll('.add-repo-btn:not([data-listener-attached])');

  addButtons.forEach(btn => {
    btn.dataset.listenerAttached = 'true';
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const repo = btn.dataset.repo;

      // Add loading state
      btn.classList.add('loading');
      btn.textContent = 'Adding';

      try {
        const result = await addWatchedRepoFromInput(repo);

        if (result.valid || result.reason === 'duplicate') {
          btn.classList.remove('loading');
          btn.classList.add('added');
          btn.disabled = true;
          btn.textContent = 'Added';
        } else {
          btn.classList.remove('loading');
          btn.textContent = 'Failed';
          setTimeout(() => {
            btn.textContent = 'Add';
          }, 2000);
        }
      } catch (error) {
        console.error('Error adding repository:', error);
        btn.classList.remove('loading');
        btn.textContent = 'Failed';
        setTimeout(() => {
          btn.textContent = 'Add';
        }, 2000);
      }
    });
  });
}

function setupReposStepListeners() {
  const repoSourceButtons = document.querySelectorAll('.repo-source-btn');
  const activeRepoSource = document.getElementById('repoSuggestions')?.dataset.source || 'mine';

  if (repoSourceButtons.length > 0) {
    repoSourceButtons.forEach((button) => {
      button.addEventListener('click', async () => {
        const sourceType = button.dataset.source;
        if (!sourceType) {
          return;
        }

        repoSourceButtons.forEach((candidate) => {
          const isActive = candidate.dataset.source === sourceType;
          candidate.classList.toggle('active', isActive);
          candidate.setAttribute('aria-pressed', isActive ? 'true' : 'false');
        });

        const sourceState = await getSavedRepoSourceState();
        await saveRepoSourceState({
          ...sourceState,
          selectedSource: sourceType
        });

        await loadRepoSourcePreviewIntoDom(sourceType);
      });
    });

    if (document.getElementById('repoSuggestions')?.dataset.loaded !== 'true') {
      void loadRepoSourcePreviewIntoDom(activeRepoSource);
    }
  }

  // Handle loading state for popular repos
  const repoLoading = document.getElementById('repoLoading');

  if (repoLoading && repoSourceButtons.length === 0 && !document.querySelector('.repo-suggestion')) {
    // We're in loading state, try to fetch repos
    loadPopularRepos();
  }

  const manualInput = document.getElementById('manualRepoInput');
  const addManualBtn = document.getElementById('addManualRepoBtn');
  const repoStatus = document.getElementById('repoStatus');

  // Attach listeners to all repo buttons (including ones added dynamically)
  attachRepoButtonListeners();

  // Add manual repo
  const addManualRepo = async () => {
    const repo = manualInput.value.trim();
    if (!repo) return;

    repoStatus.innerHTML = getStatusMarkup('loading', 'Validating repository...');

    try {
      const result = await addWatchedRepoFromInput(repo);

      if (result.valid || result.reason === 'duplicate') {
        manualInput.value = '';
        repoStatus.innerHTML = getStatusMarkup('success', '✓ Repository added');
      } else {
        repoStatus.innerHTML = getStatusMarkup('error', result.error || 'Repository validation failed');
      }
    } catch (error) {
      console.error('Error adding repository:', error);
      repoStatus.innerHTML = getStatusMarkup('error', 'Network error. Please check your connection.');
    }
  };

  // Add click listener to button
  addManualBtn?.addEventListener('click', addManualRepo);

  // Add Enter key listener to input
  manualInput?.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
      addManualRepo();
    }
  });
}

function setupCategoriesStepListeners() {
  (async () => {
    const saved = await onboardingManager.getStepData('categories') || {};

    // Populate saved values and set up dependency logic
    CATEGORY_SETTINGS.forEach(({ onboardingTrackId, onboardingNotifyId }) => {
      const trackCheckbox = document.getElementById(onboardingTrackId);
      const notifyCheckbox = document.getElementById(onboardingNotifyId);
      const notifyLabel = notifyCheckbox?.closest('.toggle-label');

      if (trackCheckbox && notifyCheckbox) {
        // Set saved values (default: track=true, notify=false)
        trackCheckbox.checked = saved[onboardingTrackId] !== undefined ? saved[onboardingTrackId] : true;
        notifyCheckbox.checked = saved[onboardingNotifyId] !== undefined ? saved[onboardingNotifyId] : false;

        // Initial state: disable notify if track is unchecked
        if (!trackCheckbox.checked) {
          notifyCheckbox.disabled = true;
          notifyCheckbox.checked = false;
          notifyLabel?.classList.add('disabled');
        }

        // Add event listener to track checkbox
        trackCheckbox.addEventListener('change', () => {
          if (!trackCheckbox.checked) {
            // Disable and uncheck notify when track is disabled
            notifyCheckbox.disabled = true;
            notifyCheckbox.checked = false;
            notifyLabel?.classList.add('disabled');
          } else {
            // Enable notify when track is enabled
            notifyCheckbox.disabled = false;
            notifyLabel?.classList.remove('disabled');
          }
        });
      }
    });
  })();
}

async function saveCategoriesStep() {
  const stepData = {};
  const filters = {};
  const notifications = {};

  CATEGORY_SETTINGS.forEach(({ key, onboardingTrackId, onboardingNotifyId }) => {
    const trackingEnabled = document.getElementById(onboardingTrackId)?.checked || false;
    const notificationsEnabled = document.getElementById(onboardingNotifyId)?.checked || false;

    stepData[onboardingTrackId] = trackingEnabled;
    stepData[onboardingNotifyId] = notificationsEnabled;
    filters[key] = trackingEnabled;
    notifications[key] = notificationsEnabled;
  });

  await onboardingManager.saveStepData('categories', stepData);
  await chrome.storage.sync.set(createCategorySettings(filters, notifications));
}

export async function handleNextStep(loadActivitiesCallback) {
  const currentStep = await onboardingManager.getCurrentStep();

  // Save step data before proceeding
  switch (currentStep) {
    case 'token': {
      const existing = await onboardingManager.getStepData('token') || {};
      if (!existing.validated) {
        const tokenStatus = document.getElementById('tokenStatus');
        if (tokenStatus) {
          tokenStatus.textContent = 'Connect GitHub before continuing.';
          tokenStatus.className = 'token-status error';
        }
        document.getElementById('validateTokenBtn')?.focus();
        return;
      }
      break;
    }
    case 'categories':
      await saveCategoriesStep();
      break;
  }

  await onboardingManager.nextStep();
  await renderOnboardingStep(loadActivitiesCallback);
}

export function exitOnboarding(loadActivitiesCallback) {
  const onboardingView = document.getElementById('onboardingView');
  const activityList = document.getElementById('activityList');
  const header = document.querySelector('header');

  // Show main content and hide onboarding
  if (onboardingView) {
    onboardingView.classList.add('hidden');
  }
  if (activityList) activityList.classList.remove('hidden');
  if (header) header.classList.remove('hidden');

  // Load normal activities
  if (loadActivitiesCallback) {
    loadActivitiesCallback();
  }
}
