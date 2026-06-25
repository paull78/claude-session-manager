---
description: Launch the web dashboard to view tracked PRDs and per-branch task progress.
---

# Dashboard

Launch the local web dashboard, which shows every tracked PRD with its roll-up progress and, on expanding a PRD, each branch's task checklist with completed steps marked, the captured decisions, and the PRD document.

## Steps

1. **Launch the server**:
   ```bash
   node "${CLAUDE_PLUGIN_ROOT}/scripts/open-dashboard.js"
   ```
   (or tell the user to run it manually if Bash is not available). This starts a local, zero-dependency server on a random port (localhost only) and opens the browser.

2. **Tell the user** the URL it prints and that they can press Ctrl+C to stop the server.

3. The dashboard's **PRDs** tab is the main view — it reads the central store (`~/.claude/session-manager/repos/*/prds/*/`) and renders per-branch progress across parallel copies. The Overview, Sessions, and Knowledge tabs remain available as a read-only view of legacy session data and the takeaway/knowledge index.
