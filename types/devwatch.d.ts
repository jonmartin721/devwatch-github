// Shapes that several modules share. Only the type check reads this file.

/** An error with what the pages need to explain it. */
interface DevWatchError extends Error {
  /** GitHub's answer, when there was one */
  response?: Response;
  repo?: string;
  /** Why a sign-in or a save failed, such as `expired_token` or `repo_limit` */
  code?: string;
  /** What the extension was doing */
  context?: string;
  isNetworkError?: boolean;
  rateLimitExceeded?: boolean;
}
