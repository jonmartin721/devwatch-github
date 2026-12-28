export const welcomeStep = {
  nextLabel: 'Get started',

  async render() {
    return `
      <div class="onboarding-step welcome-step">
        <img class="welcome-icon" src="../icons/icon128.png" alt="" width="64" height="64">
        <h1>Set up DevWatch</h1>
        <p>See new pull requests, issues and releases from the repositories you pick.</p>
        <ol class="setup-outline">
          <li class="repo-color-1"><strong>Connect GitHub</strong><span>Optional for public repositories</span></li>
          <li class="repo-color-2"><strong>Add repositories</strong><span>By name, link or npm package</span></li>
          <li class="repo-color-3"><strong>Choose your activity</strong><span>What to track and when to notify</span></li>
        </ol>
      </div>
    `;
  },
};
