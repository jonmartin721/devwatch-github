# Security Policy

## Reporting a Vulnerability

If you find a security issue, please **don't open a public issue**. Instead, email me directly at jonmartin721@gmail.com with:

- Description of the vulnerability
- Steps to reproduce
- Potential impact
- Any suggested fixes (if you have ideas)

I'll respond within 48 hours and work with you to understand and address the issue.

## What Qualifies as a Security Issue

Things I want to know about:

- XSS vulnerabilities or ways to inject malicious code
- OAuth session leakage or insecure storage
- Ways to access other users' data
- Privilege escalation
- Dependencies with known CVEs

## What's Not a Security Issue

These are better suited for regular issues:

- Bugs that don't have security implications
- Feature requests
- UI/UX problems
- Performance issues

## Current Security Posture

The extension includes several concrete protections, but this project has not been through a formal external security audit.

### GitHub Sign-In Storage

- GitHub auth sessions are encrypted with AES-256-GCM in `chrome.storage.local` for the current browser profile until you disconnect GitHub or reset DevWatch
- The key is kept in IndexedDB as a non-extractable key, so scripts can use it but can't read or export it
- This doesn't protect against someone who can open your browser profile or run programs as you
- Legacy on-disk auth storage is cleared by current builds during sign-in handling
- Never transmitted to third-party servers

### GitHub Permissions

- Sign-in asks for `read:user` only, so the token can't open private repositories
- The `repo` permission is added only when you choose to include private repositories. It allows changes to them, because GitHub has no read-only version for OAuth apps
- Reconnecting without private repositories replaces the token stored in Chrome. GitHub keeps the earlier token valid until you revoke DevWatch in your [authorized applications](https://github.com/settings/applications)

### Content Security Policy

- Extension pages use a CSP that limits script sources and network destinations
- The current policy allows connections to GitHub, the npm registry and Google Fonts
- No inline scripts or eval()

### Input Validation

- The codebase includes sanitization for rendered content
- URLs are validated before opening
- Repository names are validated against GitHub's format

### API Security

- All requests use HTTPS
- OAuth access tokens are included in headers, never in URLs
- Rate limiting is respected to prevent abuse

## Supported Versions

Security fixes are targeted at the current `1.3.x` release line.

## Disclosure Policy

If you report a valid security issue:

1. I'll confirm the issue and work on a fix
2. Once fixed, I'll release a security update
3. After users have had time to update (usually 1 week), I'll publish details in CHANGELOG.md
4. You'll get credit in the release notes (if you want it)

Thanks for helping keep this extension secure.
