import { escapeHtml } from '../../shared/sanitize.js';
import { isValidGitHubUrl } from '../../shared/security.js';

const LATEST_RELEASE_API_URL = 'https://api.github.com/repos/jonmartin721/devwatch-github/releases/latest';
const RELEASES_URL = 'https://github.com/jonmartin721/devwatch-github/releases';

async function fetchLatestRelease() {
  const response = await fetch(LATEST_RELEASE_API_URL, {
    headers: { Accept: 'application/vnd.github+json' },
  });
  if (!response.ok) {
    throw new Error(`Failed to fetch latest release: ${response.status}`);
  }

  return response.json();
}

// The changelog that ships with the extension, for when GitHub can't be reached
async function loadInstalledRelease(version) {
  try {
    const response = await fetch(chrome.runtime.getURL('CHANGELOG.md'));
    const changelog = (await response.text()).replace(/\r\n/g, '\n');
    const body = changelog
      .split(/^(?=## )/m)
      .find((part) => part.startsWith(`## [${version}]`))
      ?.replace(/^.*\n/, '');

    return { tag_name: `v${version}`, body };
  } catch (error) {
    console.error('Failed to load the bundled changelog:', error);
    return {};
  }
}

function isReleaseTitle(heading) {
  return /^(changelog$|\[?v?\d+\.\d+\.\d+\b)/i.test(heading);
}

/**
 * Reads the headings, lists and paragraphs of release notes
 * @param {string} markdown
 * @returns {Array<{title: string, paragraphs: string[], items: string[]}>}
 */
function parseSections(markdown) {
  const sections = [{ title: '', paragraphs: [], items: [] }];

  markdown.split(/\r?\n/).forEach((rawLine) => {
    const line = rawLine.trim();
    const [, heading] = line.match(/^#{1,3}\s+(.+)$/) ?? [];
    const [, item] = line.match(/^(?:[-*]|\d+\.)\s+(.+)$/) ?? [];
    const section = sections.at(-1);

    if (heading) {
      const title = heading.replace(/\s+[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]+/gu, '').trim();
      if (!isReleaseTitle(title)) {
        sections.push({ title, paragraphs: [], items: [] });
      }
    } else if (item) {
      section.items.push(item);
    } else if (line) {
      section.paragraphs.push(line);
    }
  });

  return sections.filter(({ paragraphs, items }) => paragraphs.length > 0 || items.length > 0);
}

function renderInlineMarkdown(text) {
  return escapeHtml(text)
    .replace(
      /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g,
      '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>'
    )
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`]+)`/g, '<code>$1</code>');
}

function renderSection({ title, paragraphs, items }) {
  return `
    ${title ? `<h3>${escapeHtml(title)}</h3>` : ''}
    ${paragraphs.map((paragraph) => `<p>${renderInlineMarkdown(paragraph)}</p>`).join('')}
    ${items.length > 0 ? `<ul>${items.map((item) => `<li>${renderInlineMarkdown(item)}</li>`).join('')}</ul>` : ''}
  `;
}

/** @param {{body?: string, html_url?: string}} release */
function renderRelease({ body, html_url: url }) {
  const sections = parseSections(body || '');

  document.getElementById('changelogContent').innerHTML = `
    ${sections.map(renderSection).join('') || "<p>Couldn't load release notes.</p>"}
    <p class="changelog-footer">
      <a href="${escapeHtml(isValidGitHubUrl(url) ? url : RELEASES_URL)}" target="_blank" rel="noopener noreferrer">View on GitHub</a>
    </p>
  `;
}

/**
 * Shows the installed version, and the notes of the latest release
 */
export async function showReleaseNotes() {
  const { version } = chrome.runtime.getManifest();
  const versionInfo = document.getElementById('versionInfo');
  versionInfo.textContent = `v${version} installed`;

  try {
    const release = await fetchLatestRelease();
    if (release.tag_name && release.tag_name !== `v${version}`) {
      versionInfo.textContent = `v${version} installed, ${release.tag_name} available`;
    }
    renderRelease(release);
  } catch (error) {
    console.error('Error loading version/changelog:', error);
    renderRelease(await loadInstalledRelease(version));
  }
}
