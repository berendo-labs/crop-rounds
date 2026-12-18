# Morning Round pilot protocol

This is a proposed comparison and a synthetic scoring exercise. No grower outcomes or device results are available. The offline coordinator helper in `pilot.mjs` never reads the app or sends anything.

## Before observing a morning

1. Predeclare the target issue, observable threshold, decision deadline and reference method. For the synthetic example, a target is an emitter visibly failing to deliver during the observation window. A miss is a reference-positive opportunity with no correct issue report by the deadline, even after a visit. A false flag is a reported issue contradicted by a conclusive reference. A useful precautionary inspection may find nothing. Measure time spent on such visits in the walk time.
2. Freeze the complete eligible roster independently of the app. Assign one opaque ID per farm, stable bed, section, relevant run, purpose and criteria version. Include areas the tool might omit. Define **selected** as actually inspected for that purpose by the deadline and **skipped** as all other eligible opportunities. Record intended priorities and deviations separately so a workflow miss can be traced to ranking, execution or observation.
3. Set the number of matched three-morning blocks, audit quota per nonempty group, exclusions, acceptable error limits and minimum useful time saving in advance. Match grower, roster, crop stage, conditions, workload, time window and prior information within each block. Fix a reasonable comparability window before assignment. Train equally and log onboarding separately for inclusion in setup. Exclude a practice session from outcomes only if specified in advance.
4. Randomly order the usual unaided walk, a plain unranked checklist and Crop Rounds once per block. Reveal only the assigned method each morning. Use separate comparable mornings to avoid one walk cueing another. Log crossovers, learning, prior findings and changed conditions. Retain incomplete blocks and reasons in the study log. Report them separately and avoid a comparative claim if exclusions or carryover could drive the result.

## Collect and verify

- A neutral observer logs a decision and any issue report for **every** roster entry using the same cutoff across methods. Freeze the log before revealing the audit sample. A missing log is a protocol failure. Never infer a skip from absent data.
- Time setup including importing, onboarding and preparation, input including drafting, reviewing, copying and saving, and the walk including movement, inspection and interruptions. Use disjoint seconds and charge overlapping time once. Include retries and fallback effort. An all-skipped morning can have zero walk time. Record even a zero-cost no-visit decision explicitly and audit the skips. A logged visit requires positive walk time. Charge one-time overhead once to the relevant method and report both total and recurring time. Track research-only observation and auditing time separately.
- An independent coordinator draws up to the predeclared quota from **each** group, including skipped areas. Keep the draw, future rotations and prior audit results hidden from the operator. Pass only the shuffled IDs and reference rubric to a separate assessor blinded to method, priority, group and reports. Use the same window before conditions change or interventions occur. Never delay a necessary intervention for scoring. Record changed, inaccessible, disputed or late evidence as unknown.
- Preserve assignments, roster, draws and decisions in a dated study log. No discretionary replacements or redraws. The helper rotates a hidden shuffle per method and recurring group membership. It exhausts the group before a fresh shuffle, topping up a short final draw without same-day repeats. Changed membership starts a separate rotation. A stable group of N opportunities is covered within ceil(N / quota) occurrences. The rotation is in memory. A restart breaks continuity and must be logged.

## Read the scorecard

Run `node --test test/pilot.test.mjs` for the executable synthetic fixture. In a coordinator session use one `createPilot({ perGroup })` factory across blocks. Call its returned function with the roster to get a block. In `block.order` call `block.draw(method, log, seconds)` once per morning. Each log row carries `{ id, selected, found }`, where found records an issue report. Seconds require `{ setup, input, walk }`. Supply the assessor's rows to `block.scorecard({ usual, checklist, rounds })`, each an array of `{ id, issue }` with true, false or null. Omitted reference labels remain unknown.

| Synthetic full audit | Total seconds | Misses | False flags |
|---|---:|---:|---:|
| Usual walk | 210 | 0 | 0 |
| Plain checklist | 225 | 1 | 0 |
| Crop Rounds | 215 | 1 | 1 |

The synthetic app walk takes 180 seconds. Including 15 seconds of setup and 20 seconds of input reverses the apparent saving versus the usual walk. The app skips D, which has an issue. The checklist visits D but misses the issue. Neither earns credit for D.

Report selected and skipped denominators, draws, verified counts and unknowns. Error minima count verified errors. Maxima include every unverified opportunity that could produce that error, including unsampled areas. These are finite bounds conditional on the reference rubric. They do not quantify assessor error or forecast performance. Avoid extrapolating pooled sampled rates across groups of unequal size.

For each comparator separately, report paired time differences across blocks, their median, range and block count. Compare errors on the full matched roster. The possible excess runs from the app minimum minus the comparator maximum to the app maximum minus the comparator minimum. Show each block and pooled counts. If unknowns could reverse an error decision, report **inconclusive** and seek more independent coverage. Faster time alone cannot offset an unacceptable miss. No synthetic score or small convenience sample establishes a field benefit.
