# Synthetic build review

Base main was `9eeef78544e0ae12837b2382d64c93adaa9bc51b`. All checks used original synthetic inputs in Cloud. No deployment, real records, physical phone, farmer trial or external model connection.

The implementation team split off the share projection and pilot helper. Three separate read-only Codex agents inspected the initial build for A, B and C in parallel. They did not implement those files. Their findings overlapped, especially on open issues and scope. The implementing agent reproduced cases, made the fixes and ran the suites sequentially. D and E were implementing-agent self-review. These are AI reviews within one session. There was no independent human review or empirical validation.

## Reproduction log

Counts are passed / run. The failing probes were added to the appropriate test files before fixes. Run the named suites on the resulting revision to exercise the retained regressions.

| Pass | Reproduction and change | Verification after the change |
| --- | --- | --- |
| Baseline · 35282b9 | Initial implementation including all six gates. | Node 16/16, browser 3/3 |
| A · 198c960 | Four new round tests failed, 8/12 passed. Competing, missing or future children hid an open fault. Choosing a different section moved it. A reused correction ID hid in its own ancestry. A held check blocked later independent evidence. Fold valid paths, preserve scoped findings and original age, reject reused ancestor IDs and separate valid observations from time holds. | Round 12/12, Node 20/20, browser 3/3 |
| B · 11a8437 | Browser 3/7. Reconciliation choices lacked observation times, an expired confirmed deferral could save, and an excerpt could start or remain stale. Show selected evidence and deadlines, recheck on save, clear previous success at draft start, recompute before preview and withdraw changed previews. A had already unified expired issue state and retained disputed faults. Also fixed a wrapped Refresh label seen at 375 px. | Node 20/20, browser 7/7 |
| C · 22fd3e1 | Node 21/23. Replaying known events during a clock rollback permanently held trusted facts. Zero-walk mornings were excluded before auditing skips. Hold newly received impossible times, retain evaluator time checks and allow zero walk for an explicit all-skipped log. An unseen v1 roster with a linked correction upgraded without a failure. | Round and pilot 20/20, Node 23/23, browser 7/7 |
| D · c0b4d2e | Node 24/25. Merging a slow peer's hold hid a known fault. Preserve follow-up separately from held coverage once the timestamp is in the past. Exercised corrected-note canaries, restore and unsupported versions, and competing saves. The first two-tab test produced a harness error because Playwright's single-page convenience context disallows another page. Switched to an explicit browser context. | Round and share 19/19, focused browser 2/2, Node 25/25, browser 9/9 |
| E · 24b9719 | Added all 120 arrival orders of a late third correction after a two-branch decision, including replay. Rechecked defer, revisit, reload and resolve in the browser. The dispute reopened consistently and the original date survived. No new material failure in this pass. | Node 26/26, browser 10/10 |

## Recheck the tested files

Last code and test revision was `24b971906a02ec08b8dc5dab3206a8f178c5b564`. The review log and README are documentation only. Reproduce from the repository root with Node 24.22.3 and, for browser checks, Python 3.12.14, Playwright 1.62.0 and Chromium 156.0.8078.79.

```sh
node --test
python3 test/browser.py
sha256sum *.mjs *.html *.css *.svg chat-starter.txt test/* | sha256sum
```

The aggregate SHA-256 of the listed files was `390d90687d3180b860e3cd9d7ac3b0cb3381275ab1071cb45c67334ada26ce24`. Run in a clean tree without generated files in test/.

- Round tests cover scope, compatibility, freshness, age, deadlines, ancestry, replay, corrected payloads, late forks and upgrades.
- Browser tests cover pending and saved states, changed evidence, deadlines, restore, second-tab writes, actual file downloads, note text and layout widths of 320, 375, 600, 768 and 1280 CSS pixels.
- Share tests exercise exact output shape, scope, opaque data omissions and repeated projections across corrected history.
- Pilot tests include 20,736 combinations of decisions, true outcomes and missing labels, plus the zero-walk case. A planted skipped miss never earns verified credit.

The remaining release questions concern usability under real interruptions, independent ascertainment of missed problems, assessor reliability and total time relative to both alternatives. The protocol defines how to study them. Synthetic success cannot answer them.
