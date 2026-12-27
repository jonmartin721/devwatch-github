/**
 * Checks that a repository exists and can be watched
 */

import { API_CONFIG, REPOSITORY_NAME_PATTERN } from './config.js';
import { createHeaders, getRateLimitDelay, isPublicOnlyToken } from './github-api.js';

/**
 * Validate repository format (owner/repo)
 * @param {string} repo - Repository string to validate
 * @returns {boolean} True if format is valid
 */
export function isValidRepoFormat(repo) {
  return REPOSITORY_NAME_PATTERN.test(repo);
}

/**
 * Look a repository up on GitHub
 *
 * @param {string} repo - Repository identifier in format "owner/repo"
 * @param {string} [token] - Optional GitHub access token for authentication
 * @returns {Promise<Object>} Validation result
 * @property {boolean} valid - Whether repository is valid
 * @property {Object|null} metadata - Basic repository metadata if valid
 * @property {string} error - Error message if invalid
 */
export async function validateRepository(repo, token = null) {
  // Quick format validation first
  if (!isValidRepoFormat(repo)) {
    return {
      valid: false,
      error: 'Invalid repository format. Use "owner/repo" format.',
    };
  }

  try {
    const headers = token
      ? createHeaders(token)
      : {
          Accept: 'application/vnd.github.v3+json',
        };

    const response = await fetch(`${API_CONFIG.GITHUB_API_BASE}/repos/${repo}`, { headers });

    if (response.ok) {
      const data = await response.json();

      // Return only essential metadata needed for the UI
      return {
        valid: true,
        metadata: {
          fullName: data.full_name,
          name: data.name,
          description: data.description || 'No description provided',
          language: data.language || 'Unknown',
          stars: data.stargazers_count,
          forks: data.forks_count || 0,
          updatedAt: data.updated_at,
          private: data.private,
          archived: data.archived,
        },
      };
    }

    // Handle specific error cases
    switch (response.status) {
      case 404:
        return {
          valid: false,
          error: isPublicOnlyToken(response)
            ? `Repository "${repo}" not found. If it's private, reconnect GitHub with private repositories included.`
            : `Repository "${repo}" not found or access denied.`,
        };
      case 403:
        if ((await getRateLimitDelay(response)) !== null) {
          return {
            valid: false,
            error: 'GitHub rate limit exceeded. Please try again later.',
          };
        }
        return {
          valid: false,
          error: `Access denied to repository "${repo}". Its organization may restrict outside apps.`,
        };
      case 401:
        return {
          valid: false,
          error: 'GitHub sign-in expired or was revoked. Reconnect GitHub and try again.',
        };
      default:
        return {
          valid: false,
          error: `GitHub API error (${response.status}): ${response.statusText}`,
        };
    }
  } catch (error) {
    if (error.name === 'TypeError' && error.message.includes('fetch')) {
      return {
        valid: false,
        error: 'Network connection error. Please check your internet connection.',
      };
    }

    return {
      valid: false,
      error: 'An unexpected error occurred.',
    };
  }
}
