# SessionPath private news

The browser can read public sources on its own. **Connect this PC** opens a loopback approval page for the private feed. The optional remembered credential only reads the local news service. The legacy session key still works with the original Discord listener on port 4186.

## Operation

Run the Node 22.12+ collector on the same PC as the FinancialJuice listener. Its listener directory contains the existing private relay settings. Use a private state directory outside the website and repository. Keep the relative paths to the shared modules under `docs`.

```sh
npm ci --ignore-scripts
node server.mjs --listener <listener-dir> --state <state-dir> --init
node server.mjs --listener <listener-dir> --state <state-dir>
node server.mjs --listener <listener-dir> --state <state-dir> --health
```

Initialization prints a **public** P-256 verification key. Set the assistant Worker's `NEWS_SIGNER` text binding to that JSON. Preserve the existing chart model, secret bindings, compatibility flags and quota namespace when deploying the rebuilt assistant. Never publish the state directory or either private key. The server binds only to 127.0.0.1 on port 4187. The scheduled task runs at sign-in. Ending it stops collection and paid analysis. Disconnecting a browser only stops that browser's private view.

Public sources poll independently once per minute and respect provider backoff. FinancialJuice uses the authorized push stream. All validated headlines appear in the feed. Paid content, unsafe links and invalid records remain excluded. Source and search selections affect browsing only. A fresh, urgent headline can trigger an in-page alert before analysis finishes. Baseline history, duplicate titles and stale stories stay quiet. Breaking detection uses local rules, so it can miss unusual wording.

The collector submits at most one batch for the last complete hour, allowing 75 seconds for final polls. It skips empty hours and never replays older hours after downtime. The batch contains publisher, time and headline only, with a 400-row / 48 KB limit and round-robin source selection. URLs and Discord identifiers are omitted. The private cache holds two hours of headline history and the latest brief and recent impact notes. No general-purpose prompt or browsing route is exposed.

The signed assistant route uses GPT-6.2 Sol at high effort. Breaking batches collect for about two seconds and contain up to 12 headlines. The server enforces a 20-second gap, six analyses per rolling hour and 24 per rolling day, independently of hourly summaries. It reserves before inference and skips paid retries. Raw headlines and popups continue during quota or provider failures. A tab must be open for in-page alerts. No forecasts or trading decisions use model output.

Run `node --test services/news-desk/*.test.mjs scripts/sessionpath-assistant/test/news-runtime.test.mjs` at the repository root with the collector and assistant development dependencies installed. Build the assistant with `node scripts/sessionpath-assistant/build.mjs` before runtime tests.

## Private Codex mode

Use Node 24 and the matching scripts/world-news/rank.js in the checkout. Keep the state directory private to the Windows user and outside the repository. Back up the original collector task action before changing it. Start the existing server with its original arguments plus `--codex`. This branch never starts the paid hourly or breaking engine. The existing local breaking alerts remain available. Use a separate test state and stop the production collector before binding the same port.

Run `node codex-run.mjs <state-dir> <absolute-path-to-codex.exe>` as the account signed into Codex with ChatGPT. The runner requires a native executable supporting --ignore-user-config and --ephemeral. It declines API-key login. Validate a paired browser and the authenticated health response before running `register-codex.ps1 -State <state-dir> -CodexExe <absolute-path-to-codex.exe>`. The Windows task runs at minute 02 while signed in and catches up after downtime. The listener, collector and network must be available. No browser is required for collection or analysis. A paired tab is needed for on-screen alerts. The CLI consumes subscription limits.

SQLite stores validated version 1 JSON and original collector rows. The local read-only relay sends a brief notification and serves the latest rankings and 48 summaries at /v1/news/codex with existing pairing authentication. The runner prioritizes the latest completed hour and can recover two more per invocation within seven days. Missing polls cannot restore headlines that have disappeared from upstream feeds. Late arrivals after the snapshot are excluded from that report. A failed job can be reclaimed after 45 minutes. Do not commit state or log prompt contents.

For an independent manual run, `node codex-job.mjs claim <state-dir>` emits the private TXT packet, or nothing if no work remains. Submit the matching JSON through standard input to `node codex-job.mjs submit <state-dir>`. Do not run both mechanisms for the same batch. To pause, disable the SessionPath World News Codex task and keep the collector in Codex mode. Removing --codex re-enables legacy paid analysis.
