# Crop Rounds

A synthetic morning field check for small vegetable farms. The browser ranks five example inspections and keeps a local record of what the grower saw. No login, build step, JavaScript packages, sensors or model access required. Use invented data only.

## Run the sample

From the root of a clean checkout, run the following command with Python 3.

```sh
python3 -m http.server 8765 --bind 127.0.0.1
```

Open <http://127.0.0.1:8765/> in a modern browser with local storage, Web Locks and Web Crypto. Use the same origin to return to the same record. Opening the HTML as a file will not load the modules. Stop the server with Ctrl+C.

1. Start at **Morning Round**. The first bed has both a fresh check and an open emitter problem. Open **Manage issue & history** to review evidence, defer or resolve it.
2. Choose **Check** for A1 South. Enter an explicit UTC observation instant or tap **Use current time**. Choose a result and optionally add a synthetic note.
3. **Confirm** freezes a draft for review. **Edit draft** returns to the inputs. **Save to record** commits the event. Closing or reloading before saving discards pending work. A competing tab's changes require a fresh review.
4. Reopen the history to correct a result or note. Corrections retain the original observation time and scope. A new observation is a new check. Resolving an issue leaves the inspection history intact.

## What sets the order

The browser passes a record and an explicit clock to `evaluate` in [evaluator.mjs](evaluator.mjs). It displays the returned ranks, reason codes as badges, observation times and expandable evidence. Open issues come first, then disputed coverage, stale checks, checks due and fresh checks. Ties use the ordered farm, stable bed ID, section, run and purpose. This is a transparent sample rule. It makes no prediction of crop loss.

The roster comes from the record's settings. Each target requires its own check. Criteria must match, except that water v2 accepts v1 because the inspection is unchanged. Pest v2 requires the additional underside inspection. A check expires at the configured age, initially 240 minutes. The view recomputes on load, visibility changes, storage events, manual refresh and a 15-second timer while active. Read the evaluation time, especially after suspending a tab. The browser clock is the time source.

A fault stays open across later good checks. Deferral requires a future revisit instant and expires back to open. Neither deferral nor resolution resets the original age. Each separate fault report is tracked under its own original check.

## Move records or explain a subset

| Action | Contents and limits |
| --- | --- |
| **Share excerpt** | Select rows, preview, then download. Only purpose, coverage status and a follow-up category are shared in evaluator order. Optional manual use with [chat-starter.txt](chat-starter.txt). The app never contacts chat or reads a reply. Excerpts can go stale and patterns may still identify a round. |
| **Records → Preview full backup** | Download a private JSON copy including identifiers, settings, notes, time holds and all historical variants. Keep this file out of chat. Browser storage is origin-specific and can be cleared. Neither the record nor the file is encrypted by the app. |
| **Preview restore over demo** | On an untouched installation, open a full backup with its own settings. Prefer restore on first use in a new browser. Separately seeded demos have different timestamps for the same sample IDs. |
| **Preview merge** | Compare related backups for the same farm and settings. Review new and repeated events, exceptions and resulting data before saving. A share excerpt, incompatible settings or unsupported format cannot replace the current record. |

To try reconciliation, download a synthetic backup, change the note on one check in a copy, and preview merging that copy. After saving the merge, open **Saved evidence & history** or **Manage issue & history**, inspect each candidate and choose **Keep**. Confirm and save the decision. Both variants remain in the backup. A later branch can reopen the conflict. An unresolved fault on either branch stays attached to its original scope.

### Portable format

[records.mjs](records.mjs) defines the accepted fields and creates the sample fixture. Version 2 stores the farm, target roster, freshness in minutes, events and held event hashes. The synthetic v1 upgrade converts whole hours to minutes without resetting settings or rewriting history. Timestamps use UTC with milliseconds, for example `2026-04-10T08:00:00.000Z`.

Event identity combines an ID with a canonical payload. Parent references use SHA-256 of the canonical event, with recursively sorted object keys and original array order. These references distinguish variants, including changed payloads with the same ID. They do not authenticate a file. Import only trusted synthetic backups.

- A reconciliation identifies its parents and chosen evidence. Missing parents stay pending until a later merge supplies them. Coverage cannot resume through an incomplete path.
- Impossible or ambiguous times grant no coverage. A future check on first import remains held after time catches up. A separate valid check can supply coverage. A time hold preserves follow-up for an otherwise valid past observation.
- A collision across unrelated histories, a reused ancestor ID or a malformed action stays flagged. The branch picker handles competing valid heads within a history. For structurally invalid histories, retain the backup and restore a known-good copy into a fresh browser profile. No automatic repair discards records.

## Verify

```sh
node --test
python3 test/browser.py
```

The first command uses only Node built-ins, tested on Node 24. The second is optional browser automation and requires Python Playwright and Chromium. It starts a temporary loopback server and uses isolated headless contexts. See [REVIEW.md](REVIEW.md) for reproduced failures and test results, and [PILOT.md](PILOT.md) for the proposed blinded comparison and synthetic scorecard.

This build is for software review. Physical phone usability, field accuracy, grower acceptance and time savings remain unmeasured.
