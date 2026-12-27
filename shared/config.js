export const API_CONFIG = {
  GITHUB_API_BASE: 'https://api.github.com',
};

export const OAUTH_CONFIG = {
  CLIENT_ID: 'Ov23li7Mi1dWEgmZTOzB',
  CLIENT_ID_STORAGE_KEY: 'githubOAuthClientId',
  // Never empty: GitHub answers a sign-in without scopes with every scope the
  // person granted before, so an earlier `repo` grant would come back.
  SCOPES: ['read:user'],
  PRIVATE_REPO_SCOPE: 'repo',
  DEVICE_CODE_URL: 'https://github.com/login/device/code',
  ACCESS_TOKEN_URL: 'https://github.com/login/oauth/access_token',
  DEVICE_VERIFY_URL: 'https://github.com/login/device',
};

export const STORAGE_CONFIG = {
  MAX_WATCHED_REPOS: 50,
  MAX_ACTIVITIES_STORED: 2000,
};

// "." and ".." would change which API address a request goes to
export const REPOSITORY_NAME_PATTERN = /^(?!\.{1,2}\/)[a-zA-Z0-9_.-]+\/(?!\.{1,2}$)[a-zA-Z0-9_.-]+$/;
