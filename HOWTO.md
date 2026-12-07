# How to Use Standby

This guide covers how Standby operates day-to-day (CONOPS), every screen, button, and setting, and the caveats to understand before arming real transactions. For installation and configuration see [README.md](README.md); for the security model, login recovery, RPC whitelist, and backup format see [SECURITY.md](SECURITY.md).

---

## 1. Concept of Operations (CONOPS)

Standby does not hold private keys and cannot create, re-sign, or fee-bump transactions. It stores **already-signed Bitcoin transactions** and broadcasts them when the conditions you configure are met — or when you broadcast them by hand.

### How Standby runs in the background
- **Evaluation tick (`Check cadence`, default 60 s):** Evaluates all non-manual trigger sets (armed and disarmed) and broadcasts any **armed** set whose trigger fires. If all sets are `Manual only`, trigger evaluation is skipped (no node/outspend calls on this tick; only the BTC price cache still refreshes when stale).
- **Staged freshness sweep (every 5 minutes + at startup):** Re-checks every active staged transaction — **both armed and disarmed** — against your nodes to mark confirmed spent inputs `stale`, flag unconfirmed mempool `conflict`s (and clear them once resolved), heal externally broadcast transactions to `broadcast`, and fill in any missing fee calculations once parent transactions are reachable.
- **Hourly housekeeping (every 60 minutes + at startup):** Re-tests node connections, refreshes confirmation counts on pending broadcasts, checks Slipstream-pending transactions with MARA, triggers authorized Slipstream public fallbacks whose deadlines have passed, records an economy-fee observation for the 90-day peak, and refreshes current recommended fees.
- **Offline return sweep (> 24 hours without a node answer):** Runs a full dry run across all active transactions the first time a node answers again.

### Core caveats to keep in mind
- **Standby only acts while running.** If the device is powered off, asleep, stopped, or disconnected from the network, no triggers are evaluated and nothing broadcasts.
- **Broadcasts are real and irreversible.** Once a transaction confirms on Bitcoin, funds have moved permanently.
- **Signed transactions are static.** Outputs, locktimes, and fees are fixed when you sign. Standby cannot raise a fee if the mempool spikes later.
- **One copy per data folder.** Standby locks its data folder (`standby.lock`) so two copies cannot evaluate triggers or double-broadcast side by side.
- **Standby is a helper, not a complete inheritance plan.** Hardware fails, coins can be spent elsewhere, and mempool policy can change. Always keep a fallback plan that does not rely on one running device.

---

## 2. First-open setup & broken-state rescue

- **First-open setup wizard:** Walks through setting an app password (skippable, with a warning), choosing Bitcoin nodes, choosing BTC price sources, reviewing how triggers work, optionally adding your first transaction, and (on standalone builds) toggling start-at-login. You can click **Restore from a backup** directly from the welcome screen instead of configuring from scratch.
- **Broken-state recovery screen:** If `state.json` is damaged or missing on startup, Standby automatically recovers from the newest valid local backup (`state.json.bak` or one of the 7 daily snapshots) and starts a **7-day recovery grace period** (even if offline grace is turned off). If *no* valid backup exists, Standby refuses to silently wipe your setup and instead opens a rescue screen offering **Restore from a backup file** or **Start fresh**.

---

## 3. Top bar & navigation tabs

### Top bar buttons
- **Brand (`Standby`):** Jumps to the **Dashboard** tab.
- **Eye icon (`Hide amounts` / `Show amounts`):** One-tap toggle to mask BTC, sat, and dollar values across the UI (keeps current BTC price and transaction fees visible). Can be turned off or given an auto-rehide timer in **Settings → Safety → Hide BTC amounts**.
  - *Caveat:* Display-only privacy for shoulder-surfing or screen-sharing. It does not encrypt files on disk or hide amounts inside exported backups or raw hex.
- **`+` button (`Add a transaction`):** Opens the **Add transaction** modal from any tab.
- **Bell icon (`Alerts`):** Shows a badge count whenever something needs attention — check-ins due or coming due soon, failing nodes or price sources, transactions with `Node Failure`, `Conflict`, or `Failed` status, broadcasts waiting to confirm, or an available update. Clicking an alert jumps straight to where to fix it; alerts clear automatically once resolved.
- **Padlock icon (`Lock`):** Shown when app login is enabled. After confirmation, logs out **this browser only** and returns to the login screen.
  - *Caveat:* Standby keeps running in the background and other logged-in devices remain signed in. To end *all* sessions across every browser/device, use **Settings → Security and data → App login → Log out everywhere**.

### Navigation tabs
1. **Dashboard:** Overview of active grace hold (if any), **Check-in** card (`✓ Check in now` button + check-in progress bars), **Connections** status (primary/secondary nodes and price sources), and **Active transactions** readiness list.
2. **Transactions:** Full transaction/set index split into **Active**, **Pending**, and **Archived**, search box, **`Dry-run all`**, **`+ Add`**, and the detail panel for the selected set.
3. **Settings:** Grouped into **Safety**, **Connections**, **Checks and fees**, **Check-in**, **Security and data**, and **App**, with a top **Search settings** filter.
4. **Logs:** Read-only history of **Check-ins** (with method and **caller IP address** for every API-key check-in) and **Broadcasts / dry runs**.

---

## 4. Adding transactions & understanding warnings

Click **`+`** (top bar) or **`+ Add`** (Transactions tab) to add a transaction, or open a set's **Edit** modal and click **`+ Add transaction`** to add members to a multi-transaction set.

- **Input methods:** Paste raw signed hex, or drag-and-drop / select a `.hex`, `.txt`, or `.psbt` file.
- **PSBTs:** Standby accepts already-finalized PSBTs and automatically finalizes standard signed PSBTs (`P2PKH`, `P2WPKH`, `P2SH-P2WPKH`, `P2WSH`, `P2SH-P2WSH`, and `P2TR` key-path). Custom scripts or Taproot script-path spends must be finalized before importing.
- **Pre-save validation checklist:** Before saving, Standby checks the transaction against your node and categorizes warnings:
  - **Red (`Error` / `Core`):** Likely to fail on broadcast — e.g., an input is already confirmed spent, outputs exceed inputs (negative fee), a script/witness does not match the parent output, or Bitcoin Core's `testmempoolaccept` rejected it.
  - **Amber (`Warning` / `Policy`):** May delay or block relay/confirmation — e.g., sub-dust outputs, active `nLockTime` or BIP 68 relative timelock (`nSequence` / `OP_CSV`), unconfirmed input conflict, parent transaction not found on node, non-standard script/version/weight, unusually high fee (> 0.1 BTC), `SIGHASH_NONE` / `SIGHASH_SINGLE`, or an input with an empty witness stack or no recognizable ECDSA/Schnorr signature (such as a placeholder script).

### Caveats
- **Mempool APIs cannot verify cryptographic signatures.** Without a Bitcoin Core RPC node (which runs `testmempoolaccept`), Standby validates structure, parent outputs, script shape, and timelocks, but cannot prove a signature will pass consensus verification. Test against Bitcoin Core if you want full mempool-acceptance verification.
- **Shared inputs (competing transactions):** Standby allows storing multiple transactions that spend the same coin (such as RBF fee tiers or alternative destinations) and warns which transactions overlap. Only one transaction spending a given coin can ever confirm; once one confirms, the others automatically become **stale** and will never be sent.

---

## 5. Trigger sets, rules & transaction lifecycle

Every transaction belongs to a **trigger set** (a single transaction is simply a set of one). All transactions in a set share one label, one arm switch, one trigger rule set, and fire in order when the trigger holds.

### Lifecycle buckets (`Transactions` tab)
- **Active:** Watching/ready sets. You can edit labels, rules, routing, notes, arm state, reorder members, add/drop members, dry-run, or broadcast by hand.
- **Pending:** Sets with at least one broadcast in flight (unconfirmed public broadcast, `Slipstream Pending`, or partially sent).
  - *Caveat:* Pending sets are **label-only** on the server — you cannot edit triggers, routing, or membership once a set has started broadcasting, and **Arm all active / Disarm all active** leaves them untouched.
- **Archived:** Settled sets (confirmed at 6+ confirmations or all members stale). Also **label-only** (can still be deleted).

### Combining rules (up to 5 rules per set)
- **`Any rule fires` (`OR`):** Broadcasts when any one rule is met.
- **`All rules hold` (`AND`):** Broadcasts only when every rule is met at the same time.
- **Already-holding guard:** If you add or edit an **armed** set whose rule *already holds right now*, Standby requires explicit confirmation before saving so a typo cannot trigger an immediate broadcast on the next tick.

### Trigger types and caveats

| Trigger | How it fires | Caveats |
|---|---|---|
| **Check-in** | Fires after `N` days (default 35) without a check-in. | All check-in sets share one global check-in clock (each set keeps its own day threshold). Shortening a threshold to fewer days than have already elapsed resets the clock on save so it doesn't fire immediately. Gated by the **clock check** (see §6). |
| **BTC price** | Fires when BTC/USD is `>=` or `<=` your target. | Reads two price sources (default CoinGecko + Coinbase). Both must agree within **Price agreement** (default 5%) to be trusted, with the primary source deciding. If one source fails, the other decides alone. If they disagree past the tolerance, the rule waits. |
| **UTXO moved** | Fires when a watched `txid:vout` is spent, at `0` (mempool) or `N` confirmations (default `1`). | On Bitcoin Core RPC, **requires `txindex=1`** — without it, Core cannot tell when a historical output was spent in a block, so UTXO triggers cannot fire. `0` confirmations reacts fastest but can fire on an unconfirmed spend that is later dropped or replaced. |
| **Block height** | Fires when chain tip reaches or passes the target block height. | If the transaction itself carries an `nLockTime` or BIP 68 relative timelock beyond the trigger height, nodes will reject it until the lock clears. |
| **Set date** | Fires when the chosen date/time is reached. | Relies on your device clock, gated by the **clock check** (see §6). |
| **Fee market** | Fires when the node's economy fee rate is `<=` or `>=` your sat/vB target. | Mempool APIs and Bitcoin Core estimate fees differently and can lag sudden spikes. |
| **Manual only** | Never fires automatically. | Can still be dry-run and broadcast manually at any time. |

### Once a set fires (point of no return)
- Right before sending, Standby re-checks every member's inputs fresh (bypassing the outspend cache) and skips any member whose input was spent elsewhere (marking it `stale` without blocking the remaining live members of the set).
- **Failed sends keep retrying:** If a broadcast fails (node down, temporary mempool rejection), the set stays marked **fired** and retries automatically (after a 1-hour automatic backoff per failed member) — **even if the triggering condition stops holding** (for example, the BTC price moves back or a check-in lands afterward).
- To stop retries on a fired-but-unsent set, **disarm** it. Re-arming (or adding a new transaction to the set) clears the fired mark so it waits for its trigger again.

### Set & transaction action buttons
- **`Dry run` / `Dry-run all`:** Tests one set/transaction or every active transaction without broadcasting — checks input spend status, parent existence, absolute `nLockTime`, BIP 68 relative timelocks, script/policy checks, and (on Core RPC) `testmempoolaccept`.
  - *Caveat:* Detailed dry-run callouts live in browser memory and clear on page reload or after editing; only `stale`, `conflict`, and `broadcast` statuses are persisted server-side. A passing dry run today does not guarantee confirmation later if fees spike or inputs are spent.
- **`Broadcast` (manual):** Broadcasts that transaction/set immediately after a confirmation prompt — **works even when the set is disarmed** (disarming stops automatic release only).
- **`Broadcast publicly` (Slipstream escape hatch):** Shown on `Slipstream Pending` transactions to broadcast them immediately via your public node instead of waiting for MARA.
- **Edit / Delete:** Edit modifies label, arm state, members, member notes, triggers, and broadcast route (`Broadcast via` shows `Mixed — pick one for all` if members currently use different routes). Deleting a set deletes its transactions too.

---

## 6. Settings reference & caveats

### Safety
- **Vacation mode** (`Vacation mode` checkbox, `Vacation until` date or `Until I say I'm back`, **`Save vacation`**):
  - Freezes **check-in countdowns only** while travelling.
  - *Caveat:* Does **not** pause BTC price, UTXO, block-height, set-date, or fee-market triggers, and does **not** cancel an already-authorized Slipstream public fallback.
- **Grace period** (toggle switch, `Trigger grace after offline for`: 1–30 days [default 7], `Grace period lasts`: 1–30 days or Indefinite [default 7], **`Save grace period`**):
  - When Standby returns online after being offline longer than the threshold, it pauses **all trigger types** until the grace expires or you click **`Resume now`** on the Dashboard.
  - *Caveat:* Check-in countdowns are held during grace, **not** extended — if a check-in rule is already past due, check in *before* clicking **Resume now** or letting grace expire, or it will fire immediately.
  - *Caveat:* Automatic recovery from a missing or corrupt `state.json` always starts a 7-day recovery grace **even if offline grace is switched off**.
- **All transactions** (**`Arm all active`**, **`Disarm all active`**, **`Broadcast armed`**):
  - **`Arm all active` / `Disarm all active`** only affect sets in the **Active** bucket. Pending and Archived sets (including unsent siblings inside a Pending set) are left unchanged.
  - **`Broadcast armed`** (red danger button): Emergency button that immediately broadcasts **every armed Active set** regardless of whether its triggers hold (disarmed, Pending, Archived, and stale transactions are skipped; inputs are re-checked first). **Funds move permanently once confirmed.**
- **Hide BTC amounts** (`Hide amounts`, `Eye button in the top bar`, `Hide again after`: Never / 1m / 5m / 15m / 1h, **`Save`**):
  - Controls display masking and optional auto-rehide timer. Display-only; does not encrypt stored data.

### Connections
- **Bitcoin nodes** (Primary + optional Secondary fallback, Mempool/Esplora API or Bitcoin Core RPC toggle, **`Save nodes`**, **`Test connection`**):
  - **Mempool / Esplora API** (default `mempool.space` + `blockstream.info`): Zero extra setup, but public instances rate-limit and see the txids/outpoints you query and broadcast. Pointing at your own mempool/Esplora instance avoids both.
  - **Bitcoin Core RPC:** Best privacy and full `testmempoolaccept` validation.
    - *Caveats:* Enable **`txindex=1`** (without it, confirmed spends cannot be detected, breaking stale detection and UTXO triggers). Use a restricted RPC user (`rpcwhitelist` in [SECURITY.md](SECURITY.md#bitcoin-core-rpc)). Keep RPC on your LAN or Tailscale (plain HTTP unless wrapped in TLS).
  - **`Test connection`** checks broadcast, fee estimates, tip height, and output lookup and reports **OK**, **Caution** (works with a named limit, e.g., `txindex=0` or unrestricted RPC), or **Fail**.
- **Bitcoin price source** (Primary + Secondary provider or `Custom` JSON URL + dot-path such as `data.amount`, **`Save price sources`**, **`Test connection`**) & **Price agreement** (1–20%, default 5%, **`Save price agreement`**):
  - Tighter agreement protects against a bad feed; wider agreement avoids stalling during sharp price swings.

### Checks and fees
- **Check cadence** (10–3600 seconds, default 60 s, **`Save check cadence`**):
  - How often triggers are evaluated.
  - *Caveat:* Very short cadences increase requests to your nodes and price sources and can trigger rate-limiting on public APIs.
- **Broadcast Fee Risk** (`Low`: 1–10× 90-day peak [default 2×]; `Medium`: 0.5–5× [default 1×]; `Low` must stay above `Medium`; **`Save broadcast fee risk`**):
  - Rates each transaction as `Low`, `Medium`, `High`, or `Critical` (separate rule: below the current economy fee).
  - *Caveat:* **Informational only** — never blocks a broadcast, and Standby cannot bump fees on presigned transactions.

### Check-in
- **Check-in API keys** (`Accept check-ins from other devices` toggle on standalone/plain Node, **`Generate key`**, per-key revoke):
  - Keys are shown once and stored only as hashes; each key can *only* record a check-in (cannot read transactions, broadcast, or change settings).
  - Give each device/automation its own key (`POST http://<host>:3101/checkin` with `Authorization: Bearer <key>`) and check caller IPs in **Logs** to spot leaks.
  - *Caveats:* Port `3101` is plain HTTP — keep it on your LAN or Tailscale. Revoking a key immediately prevents it from resetting Standby's clock; if the separate receiver is stopped or unreachable, Standby reports **receiver confirmation pending** until the receiver acknowledges the updated key list.
  - **Clock check:** Set-date and check-in triggers require your device clock to agree within **10 minutes** of your Bitcoin nodes' HTTP `Date` headers (median over the last hour). If the clock is off or unverified (no node answered recently), due time-based triggers are **held** rather than firing early.

### Security and data
- **App login** (**`Set password`**, **`Change password`**, **`Remove password`**, **`Log out everywhere`**):
  - Sessions last 30 days. Ten wrong passwords in a minute lock login for 1 minute across all entry points.
  - *Caveat:* The app password guards the web UI and API — it does **not** encrypt `state.json` on disk (use OS disk encryption). Forgot an app-set password? Restart with `--reset-password` or delete `login.json` on the machine (see [SECURITY.md](SECURITY.md#login)).
- **Data backup** (**`Download Backup`**, **`Restore`**):
  - **Encrypted by default** (AES-256-GCM + scrypt, up to 16 MiB). Contains all signed transactions, sets, settings (including saved RPC credentials), check-in clock, key hashes, and recent logs.
  - **What happens on restore:** Standby drops the backup's old `broadcasted` / `stale` claims and dry-runs **every restored transaction — both armed and disarmed** (skipping only `Slipstream Pending` ones) — against your node without broadcasting, up to a 60-second time budget. Any transaction not checked before the timeout is reported as `unchecked` and is picked up by the next 5-minute staged freshness sweep. Restoring also keeps the *destination device's* local preferences (login, start-at-login, remote check-in toggle, update check) and shows what was restored vs. kept.
  - *Caveats:* A lost backup password **cannot** be recovered. An unencrypted backup exposes your signed transactions and RPC password in plain text.
- **Start fresh** (**`Download a backup first`**, **`Delete all data…`**):
  - Permanently deletes every transaction, set, log, API key, saved node login, automatic backup, and app-set password (requires current password + typing `DELETE`). Does not remove an externally managed Umbrel or `STANDBY_PASSWORD`.

### App
- **Appearance:** `System`, `Light`, or `Dark` theme (saved per browser).
- **This computer** *(standalone downloads)*:
  - **Start Standby when I sign in:** Enabled by default so triggers keep running after reboots. *Caveat:* Turn this **off** before deleting the Standby binary so the OS login entry is removed cleanly.
  - **`Stop Standby`** (red button): Shuts down the background process. *Caveat:* Triggers stop being checked until you start Standby again.
- **App version** (update-check toggle + **`Check now`**):
  - Checks GitHub's latest release API once a day (sends no personal/transaction data; GitHub sees your IP) and links to newer releases. Never auto-downloads or auto-installs anything.

---

## 7. Slipstream (private broadcast) & public fallback

In a set's **Broadcast via** dropdown, choose **Public mempool** (default) or **Slipstream (MARA)** with an optional **Public Fallback** (`Never`, or `1`, `3`, `7`, `14`, `30`, `60`, or `90` days).

- A Slipstream transaction stays private until MARA mines it, showing as **Slipstream Pending** until your public nodes see it.
- If **Public Fallback** is set and the transaction is still not visible publicly after the chosen number of days, Standby automatically broadcasts it through your public node instead.

### Caveats
- **Confirmation time:** MARA mines roughly ~5% of blocks, so confirmation can take hours or days.
- **Minimum fee:** Slipstream enforces its own minimum fee and rejects transactions below it.
- **Authorized fallbacks do not cancel on check-in or vacation:** Once a Slipstream transaction has been submitted (or failed submission) with public fallback enabled, a later check-in or enabling vacation mode does **not** hold or cancel the public fallback.
