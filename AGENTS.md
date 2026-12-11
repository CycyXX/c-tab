# C-Tab

Electron + React + alphaTab tab editor. See README.md for features and commands.

## After every change

1. `npm run typecheck` and `npm test` must pass.
2. Raise the last version number by one with `npm version patch --no-git-tag-version` (0.1.0 → 0.1.1 → 0.1.2). This updates package.json and package-lock.json, and the installer takes its version from there.
3. Rebuild the installer with `npm run dist`; it builds for the OS it runs on. The output is in `release/`: `C-Tab-Setup-<version>.exe` (Windows), `C-Tab-<version>-x86_64.rpm` and `C-Tab-<version>-x86_64.AppImage` (Linux), `C-Tab-<version>-<arch>.dmg` (macOS). The user installs from it, so it must always match the latest code. Do this after every change to the app, not only before a release. Report it if the build fails.

The code is shared by Windows, macOS and Linux: keep it free of OS-specific paths and shortcuts, put unavoidable differences behind `process.platform` in `src/main`, and note that CI (`.github/workflows/build.yml`) builds all three.
