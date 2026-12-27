/**
 * Retry an assertion until it passes, for work that takes several async steps.
 */
export async function waitFor(assertion, timeout = 1000) {
  const deadline = Date.now() + timeout;

  for (;;) {
    try {
      return assertion();
    } catch (error) {
      if (Date.now() > deadline) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }
}
