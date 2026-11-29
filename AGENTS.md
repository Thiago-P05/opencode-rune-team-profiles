# Agent installation and safety

- Ask for explicit permission before installing. Do not initialize git, change a user's profiles, or modify an existing installation as a side effect of tests.
- Install the **entire** repository folder, named `opencode-rune-team-profiles`, for Rune dev:
  - Windows: `%APPDATA%\rune-opencode\plugins-override\opencode-rune-team-profiles`
  - macOS: `~/Library/Application Support/rune-opencode/plugins-override/opencode-rune-team-profiles`
  - Linux: `${XDG_CONFIG_HOME:-~/.config}/rune-opencode/plugins-override/opencode-rune-team-profiles`
- If the target already exists, stop and ask before replacing anything. For other channels/custom locations, obtain the actual config directory and configure `pluginDir` as documented in README; do not guess.
- Run `node --test bridge/profiles.test.js` and the headless fixture tests in README, with a fresh temporary root and temporary profile data. `--plugin-dir` is allowed only for the isolated test copy. The `real` case is read-only and requires explicit permission; do not print profile contents.
- The installed plugin prompts **Enable plugin**. Stop at that prompt and ask the person to inspect and approve it; never autoapprove, alter trust storage, or bypass trust for the installed copy. The Rune trust hash may exclude bridge `.js` files: review and protect them independently.
- No destructive cleanup: do not delete real profiles, app data, installations, or unrelated processes. Report the exact checks performed and any blockage.
