/**
 * Gives what was just started time to finish, to check that nothing came of it.
 * For something that should show up, use vi.waitFor() instead.
 */
export function settle() {
  return new Promise((resolve) => setTimeout(resolve, 20));
}
