---
description: First-time configuration. Scans for repo copies, sets up display groups, creates the config.
---

# Setup Session Manager

You are setting up the session-manager plugin for the user. This creates the configuration file at `~/.claude/session-manager/config.json`, which the dashboard uses for repo display names and for grouping parallel copies of the same repo.

PRD tracking itself does not require this config — `/session-manager:track` works in any git repo — but configuring groups makes the dashboard show parallel copies together.

## Steps

1. **Check if config already exists** at `~/.claude/session-manager/config.json`. If it does, ask the user whether to reconfigure or keep existing settings.

2. **Scan for repositories**: List directories in the user's current parent directory (and common code directories like `~/code`, `~/projects`, `~/repos`) that contain a `.git` directory.

3. **Present repos to the user**: Use AskUserQuestion with multiSelect to let them choose which repos to register. Highlight repos that appear to be copies (e.g. `my-app`, `my-app-2`, `my-app-3` — same base name with a `-N` suffix).

4. **Auto-detect groups**: For repos with `-1`, `-2`, `-3` (etc.) suffixes, suggest grouping them under the base name (e.g. "my-app"). Ask the user to confirm. Parallel copies in the same group are shown together in the dashboard.

5. **Create the config**: Write `~/.claude/session-manager/config.json` with this structure (use real absolute paths; the `group` field is optional):
   ```json
   {
     "schemaVersion": 1,
     "repos": {
       "my-app": { "path": "/home/user/code/my-app", "group": "my-app" },
       "my-app-2": { "path": "/home/user/code/my-app-2", "group": "my-app" },
       "my-app-3": { "path": "/home/user/code/my-app-3", "group": "my-app" },
       "other-project": { "path": "/home/user/code/other-project" }
     }
   }
   ```

6. **Confirm**: Tell the user setup is complete. Mention they can run `/session-manager:track` to start tracking a PRD and `/session-manager:dashboard` to view progress. The central store directories are created automatically the first time a PRD is registered — no manual directory setup is needed.
