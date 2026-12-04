# C-Tab

Electron + React + alphaTab tab editor. See README.md for features and commands.

## After every change

1. `npm run typecheck` and `npm test` must pass.
2. Raise the last version number by one with `npm version patch --no-git-tag-version` (0.1.0 → 0.1.1 → 0.1.2). This updates package.json and package-lock.json, and the installer takes its version from there.
3. Rebuild the Windows installer with `npm run dist`. The output is `release/C-Tab-Setup-<version>.exe`, and the user installs from it, so it must always match the latest code. Do this after every change to the app, not only before a release. Report it if the build fails.
