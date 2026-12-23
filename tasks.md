# Tasks

Use this file as the lightweight task board for this project unless the project explicitly uses GitHub Issues, Linear, Notion, or another tracker.

Current handoff: [review-handoff.md](docs/review-handoff.md). Phase 0/1 merged in [#20](https://github.com/yoyoCadence/Batch-file-renamer/pull/20); Phase 2 merged in [#21](https://github.com/yoyoCadence/Batch-file-renamer/pull/21) (`3e16d25`). Work stopped after Phase 2 at the user's request. Next items are queued for a future authorized session, not in progress. The [original plan](docs/Batch_File_Renamer_Review_Plan_V1.0.0.md) is archived; its baseline findings are historical, not current completion status.

## Next

## In Progress

## Backlog

- [ ] T055 / RV-14 (Phase 3) - Make preview the main workspace, simplify the header, collapse source/rules and clarify primary actions. At 1280/1440 the first screen must show useful populated preview; preserve execution semantics. Start after the Phase 2 follow-ups (T053/T054 done).
- [ ] T056 / RV-15 (Phase 3) - Add rule editing/copy, natural sort, manual override indicators and conflict-group navigation. Trace must agree with results; sorting/editing must preserve stable IDs, exclusions and overrides. Depends on T055; split into focused PRs.
- [ ] T057 / RV-16 (Phase 3) - Audit semantic theme tokens/contrast, dialog focus/trap/Escape, keyboard/ARIA and responsive layout. Verify four locales, 1440/1280/1024/768/390/360 and 200% zoom with populated/error/executing/completed states. Depends on T055; split by theme/dialog/layout where needed.
- [ ] T058 / RV-17 (Phase 3) - Isolate pets from controls, support reduced motion/pause and complete pet i18n. Verify no click interception, Chinese/raw keys in English UI or animation loops after disabling. Depends on T057.
- [ ] T059 / RV-18 (Phase 4) - Complete SW update/offline/multi-tab tests around the existing namespace and reload guards. Working previews/journals must survive controller changes; offline core must load. Existing minimal guards are already done.
- [ ] T060 / RV-19 (Phase 4) - Lazy-cache optional assets, bound regex with a terminable Worker and measure large-batch throttling; add virtualization only if measurements justify it. Core startup must not wait for all backgrounds. Depends on T055/T059; split caching/Worker/performance work.
- [ ] T061 / RV-20 (Phase 4) - Reconcile README/AGENTS/changelog/tasks with shipped capabilities and record release/version/cache verification. Depends on relevant fixes and the release matrix; do not claim native FS guarantees from mocks. Full acceptance details are in the archived plan §§7–8.

> T037-T042 come from the 2026-07-25 usability review of the shipped PWA. They are ordered
> for implementation: each one is independently shippable, and later tasks assume the earlier
> ones landed. T035/T036 predate the review and are sequenced last because T041 delivers part
> of what T036 asks for.


## Done

- [x] T054 / RV-12 follow-up (P2) - A standard-header CSV is parsed before the active plan is replaced, so an unsupported version or a spreadsheet view leaves rows, manual edits, exclusions and bindings as they were. A failed mapped apply re-renders so UI and state agree. Custom-header files still wait for explicit mapping, and valid mapping/record-error behavior is unchanged. Chromium regression in `tests/e2e/phase2.spec.mjs`. Cache v11. [Review](https://github.com/yoyoCadence/Batch-file-renamer/pull/21#discussion_r4313025834).

- [x] T053 / RV-11 follow-up (P2) - `statusCode()` no longer trusts a stored code once the row's English status names another code, and reset imported rows are normalized to `binding`. Switching modes now re-renders an imported plan at once (the live preview skips imported plans). Node regression plus a Chromium case covering folder re-pick, mode switch, the OK filter and execution refusal. Cache v10. Translated display strings still keep their stored code. [Review](https://github.com/yoyoCadence/Batch-file-renamer/pull/21#discussion_r4313025825).

- [x] T052 - Audit and strengthen agent handoff documentation after Phase 2. Archive the exact original review plan, add `docs/review-handoff.md`, record merged PR/CI/Pages results, correct the stale Phase 0/1 next step and expand Phase 3/4 tasks. Record two post-merge P2 findings separately as T053/T054; no runtime changes or Phase 3 work.

- [x] T048 / RV-10 - Normalize each rule type to its own fields and share one trace engine with the preview/sample/cards. Preserve multi-dot extensions, repair reserved first components, keep literal dollar tokens literal and regex capture replacements compatible.
- [x] T049 / RV-11 - Use stable status codes for execution, summaries, filters and fixes. Catch localStorage getter/read/write/quota failures; settings continue in memory with a persistent warning.
- [x] T050 / RV-12 - Add raw CSV schema 2, bounded strict parsing, explicit column mapping, source/directory binding, unused-source summaries and per-record errors. Mapping changes revoke binding; all duplicate operations/repeated Rename sources block. Separate spreadsheet-safe view output from exact raw round-trip plans.
- [x] T051 / RV-13 - Verify case-insensitive behavior with the Windows temporary-file adapter and test that case-only plans perform no operations. Native browser safety is not established, so keep execution blocked and show an explicit unsupported status.
  - Phase 2 validation: 89 Node tests and 85 Chromium tests passed; the 7 Phase 2 browser cases passed again after binding refinements. Desktop/mobile checks cover five widths and all four languages without overflow or console/page errors. Cache v9 includes the new modules. See `docs/review-phase-2.md` for contracts, evidence and remaining native-browser limits.
  - Stop after the Phase 2 PR is merged, per the user's instruction; Phase 3/4 remain in Backlog.

- [x] T045 / RV-01–03 - Establish strict fake filesystem regressions and a Node + Chromium PR gate.
  - Missing files/removes now throw; fake FS supports identity, case-insensitive names, read/permission/create/open/write/close/remove failures and deterministic pause points. Seven browser regressions first failed against the baseline with content assertions.
  - PR CI and Pages deployment now install Chromium and require both test suites; retain failure traces/screenshots. Port 4187 avoids an unrelated app previously reused on 4173.
- [x] T046 / RV-04–07 - Fail closed on unknown filesystem state, snapshot execution plans, journal partial operations, and retry safe undo.
  - Added `filesystem.js` and `execution.js`: real handle identities, SHA-256/metadata checks, immutable plans, synchronous preflight lock plus cross-tab Web Lock, cancellation boundaries and per-stage journals. Undo retains conflicts and retries unresolved rows; JSON reports retain all batches.
  - Strict preview is the default because browser creation is not exclusive. Session-only controlled-folder mode clearly discloses the remaining external race window; no atomic no-overwrite claim. Added minimal SW reload/cache guards needed to protect in-memory recovery records.
- [x] T047 / RV-08–09 - Preserve source identities, exclusions and manual overrides; bind CSV plans to real files and directories.
  - IDs are assigned on load; copy IDs include template context. All collision rows block, exclusions release other rows, manual edits survive rechecks/rule changes, async revisions reject stale results, and successful execute/undo reconciles source handles.
  - Target folders are read-only real bindings. Imported OK is ignored; explicit CSV binding requires exact source/template and directory matches. Versioned schema/mapping UI remains RV-12.
  - Validation: 77 Node tests; 78 Chromium tests; a targeted 23-case re-run after disk-check refinements; desktop/mobile screenshots and no page overflow at 1280/1024/768/390/360, plus four-language mobile safety-copy checks. Windows temporary-file adapter verifies Unicode/binary rename/undo/Copy and occupied originals. Native browser picker/sharing/lock-file behavior remains unverified, documented in `docs/review-phase-0-1.md`.

- [x] T044 - Add the project introduction illustrations to `README.md` so a first-time reader understands the purpose and the design.
  - Added six generated intro images under `docs/images/` (a 1200x630 banner plus five 16:9 concept slides) and wired them into the Traditional Chinese README.
  - Restructured only the top of the README: banner under the language switcher, `## 立即使用` moved above the visuals so the live link is reachable in one screen, then a new `## 設計重點` section built from slides 01-04 (preview-first, rule pipeline, blocked-row safety, local-first + undo/CSV log), then the existing `## 畫面` real screenshots as proof. Slide 05 heads `## 使用流程`.
  - The concept slides are labeled as 示意稿 in the README, immediately above the real-screenshot section, so nobody reads a mockup as shipped UI. Every claim on the slides was checked against the app (one-click fixes, reserved names, undo last batch, CSV log, 4 languages, 20+ backgrounds/themes).
  - No `pwa/` file changed, so `CACHE_NAME` was deliberately not bumped.
  - **Left open on purpose:** `README.en.md` / `README.ja.md` still have no visuals, because the slide text is Traditional Chinese only. T024 kept the three READMEs structurally in sync and this breaks that. Next step is either localized slide renders or a shared language-neutral subset.
  - **Known asset defect:** `docs/images/05-workflow-overview.png` has overlapping glyphs in its headline (the source render overflowed its text box). The image is usable but should be regenerated.

- [x] T043 - Refresh the three READMEs, fix the stale service worker cache version, and update the AGENTS.md technical state.
  - **Found and fixed a real shipping bug while doing the docs pass.** `CACHE_NAME` was still `batch-file-renamer-v6` after T035-T042 changed `index.html` and every file under `assets/`. The service worker's fetch handler is cache-first with no revalidation, and a browser only installs a new worker when `service-worker.js` itself changes bytes — so every returning user would have kept serving the old build and seen none of those eight changes. Bumped to v7 and verified in a real browser that the app registers and caches under the new name.
  - Added a comment at the `CACHE_NAME` declaration, a bolded rule in AGENTS.md §0.1, and a note in all three READMEs, because the failure is silent: everything looks fine locally and in a fresh browser profile.
  - Rewrote the READMEs' feature sections around the three questions the app now answers (which files, how names change, confirm before executing), added a workflow section, and documented what does and does not persist. All three kept structurally in sync (10 sections each).
  - Refreshed AGENTS.md §0.1: storage model (three localStorage keys plus the untrusted-input rule), test coverage (two suites, and why the e2e layer exists), and the cache-bump requirement.
- [x] T036 - Add preview-row search and batch exclusion of selected rows from execution.
  - Narrowed from the original wording: status-chip filtering landed in T041, so this task covered free-text search and explicit per-row exclusion only.
  - Added `filterVisibleRows()` (status bucket + free-text match on either name) and `toggleExclusion()`. Search and status filtering are view concerns; exclusion is deliberate intent and really does gate execution, via a status set in `applyExecutionLimits`.
  - Exclusion is checked before every other execution limit, so "I said not this one" is not buried behind another message. The underlying status is untouched, so putting a row back restores its real status.
  - The summary states the visible/total split whenever a view filter is active. Without it, someone could search, see three rows, press execute, and get the whole batch — the same class of hazard the T041 note guards against.
  - Made copy-mode row ids stable (`copy-${index}` instead of embedding `Date.now()`), because per-row state such as selection and exclusion is keyed by id and has to survive a re-preview. Rename ids were already stable.
  - Exclusions are cleared when a different source set is loaded, for the same reason the scope filter is (T039): carrying them into another folder would silently change what runs.
  - 12 new keys localized across all four languages. Added static wiring checks and `tests/e2e/row-search-exclusion.spec.mjs` (7 cases, including that execute really does skip an excluded row and that exclusions survive a rule change). `npm run test` 36 passing, `npm run test:e2e` 62 passing.
  - Worth knowing when writing preview tests: a case-only rename validates as "No change", because `normalizePathKey` lowercases paths to match Windows' case-insensitive filesystem. Two tests here were initially wrong for that reason.
- [x] T035 - Add named rule presets and remember the last-used rules/settings via localStorage.
  - Added `normalizeRule` / `normalizeRules` to `pwa/assets/rules.js`. Anything read back from storage is untrusted — hand-edited, corrupt, or written by a build with different targets — so every field is coerced and unknown targets are dropped. A bad saved preset degrades to "fewer rules" rather than throwing on every preview.
  - Added `loadRulePresets` / `saveRulePresets` / `loadSession` / `saveSession` to `pwa/assets/settings.js`, which already owned localStorage access. Separate keys from the appearance settings so a corrupt value in one cannot take the other down, and clearing presets never resets the theme. Writes are best-effort: a full or blocked storage (private mode) must never interrupt what the user is doing.
  - Presets are capped at `MAX_PRESETS` (50) so storage cannot grow without bound.
  - The rule stack, value list, and mode are restored on load. Source files and the scope filter are deliberately **not** persisted: file handles cannot be restored, and a filter carried into a different folder would silently narrow it — the exact failure T039 guards against.
  - Session writes ride the existing live-preview debounce, so typing in the value list cannot produce a storage write per keystroke.
  - Saving under an existing name overwrites it, since that is what "save" means to most people; silently creating a second entry with the same label would be worse.
  - 12 new keys localized across all four languages. Added `normalizeRule` unit tests (including that rules saved before T032 have no `enabled` field and must stay enabled), storage round-trip tests with a fake backend (corrupt JSON, wrong types, cap, blocked writes, key isolation), static wiring checks, and `tests/e2e/preset-memory.spec.mjs` (7 cases including a corrupt saved stack). `npm run test` 35 passing, `npm run test:e2e` 55 passing.
- [x] T042 - Add beginner rule presets that do not require understanding Segment/Character.
  - Added three targets to `pwa/assets/rules.js`: `Affix` (prefix/suffix, with date-token expansion like Static values), `Extension`, and `Cleanup` (trimSpaces / spacesToUnderscore / removeSpecial / collapseSeparators).
  - `applyRulesToName` previously bound the extension once and re-attached it at the end, so changing an extension was impossible to express. It is now a mutable binding the `Extension` target rebinds, which is why extension changes compose correctly with base-name rules in either order (covered by tests both ways round).
  - `removeSpecial` uses `\p{L}\p{N}` rather than `A-Za-z0-9`, so Chinese, Japanese, and other non-Latin filenames are not gutted by it. This matters for the project's primary users.
  - Adding a prefix was previously only possible via a Character rule with `charLength: 0` — correct but undiscoverable. That was the single most common need with the least obvious path.
  - The sample strip renders these three through the engine rather than re-implementing the transform. The existing Segment/Character branches keep their `<mark>` highlight because they show *which region* is targeted, which an engine result cannot convey.
  - 22 new keys localized across all four languages. Added rule-engine unit tests (including affix cleaning of path separators, optional leading dot on extensions, multi-dot names, CJK survival, and every error code), static wiring checks, and `tests/e2e/rule-presets.spec.mjs` (7 cases). `npm run test` 28 passing, `npm run test:e2e` 48 passing.
- [x] T041 - Make the preview table show what changed and how to fix blocked rows.
  - Added `diffSpan()` to `pwa/assets/rules.js` (common prefix + common suffix, with the suffix scan clamped so it cannot overlap the prefix). The preview's source column is now a `diffCell` rendering unchanged text plain, the replaced span in `<del>`, and the new span in `<ins>`; the column header became "檔名變化". Comparing two full names across columns does not scale past a handful of rows, which undercut the whole "preview before you execute" promise on a 100-row batch.
  - The static legend became `.legend-chip` buttons with per-bucket counts that narrow the table. Filtering is view-only: `state.statusFilter` affects rendering, never `executeRows`, which still reads `state.rows`. A static test asserts execution does not read the filtered list.
  - Every blocked status carries a plain-language reason (`STATUS_REASONS`). Statuses already explained by the T038 capability strip are deliberately excluded rather than repeating the same sentence on every row.
  - Added pure repairs to `rules.js` — `sanitizeFilename`, `stripTrailingDotOrSpace`, `escapeReservedName`, `nextAvailableName` — surfaced as one-click fixes for the five mechanically fixable statuses. Statuses needing a human decision (rule errors, permission problems) get no button.
  - Extended the shared e2e fake FS to accept a custom file map. Specs that need genuine validation statuses must load via a real directory handle, because preview-only sources are masked by the "Source folder only" execution limit — worth knowing before writing any future preview spec.
  - Updated two `scope-filter` assertions that read the source name as contiguous text; the column is a diff now, so rows are identified by the cell's `title`.
  - 18 new keys localized across all four languages. Added `diffSpan` and repair unit tests (including that a repair actually clears the status it fixes), static wiring checks, and `tests/e2e/preview-diff.spec.mjs` (8 cases). `npm run test` 27 passing, `npm run test:e2e` 41 passing.
  - Known limitation: the diff is computed per row on every render. Fine at the batch sizes tested; if very large batches become a target, this is the first thing to memoize.
- [x] T040 - Make the preview live and make each rule card show its own before/after.
  - Added `schedulePreview()` / `runLivePreview()` (200ms debounce) wired to every input that changes what the preview would produce: rule add/remove/reorder/enable, scope, source and template loading, mode, copy count, and the value list.
  - The live pass deliberately skips `revalidateWithFilesystem`, which needs real IO and would fire on every keystroke. The button keeps that check and was relabelled "重新檢查（含磁碟）" with a tooltip, because "檢查預覽" no longer describes what is left for it to do.
  - Extracted `previewOptions()` so the live pass and the button cannot drift apart in what they feed the engine.
  - Added `ruleChainPreviews()` / `rulePreviewNode()`: each card shows `before -> after` for the first in-scope file, starting from the previous rule's output. This replaces the misleading old behaviour where the sample strip only reflected the rule being edited, so a two-rule stack still showed one rule's effect. Disabled rules render "已停用，不會套用。" without advancing the chain; a rule that throws shows its localized reason and the chain continues from the last good name.
  - Engine guard results now carry `messageCode` (+ `messageParams`), localized as `guard.*`. Same split as T037: English `message` stays for logs, UI renders the translation. Live preview surfaces these constantly, so leaving them in English was no longer viable.
  - Fixed a real bug found by the e2e suite during this task: `SAMPLE_FALLBACK` was declared next to its use, but `init()` runs at module scope above it, so the first render hit the temporal dead zone and the whole app failed to boot. Both new constants moved to the top block, with a static test asserting they are declared before `init()`.
  - 9 new keys localized across all four languages. Added engine guard unit tests, static wiring checks, and `tests/e2e/live-preview.spec.mjs` (7 cases). `npm run test` 26 passing, `npm run test:e2e` 33 passing.
  - Known limitation: a live re-preview rebuilds rows, so manual edits to target name/folder are discarded when a rule or the scope changes. This matches the previous behaviour (those changes already cleared the table) but now happens automatically.
- [x] T039 - Add a "processing scope" filter strip so users can see and control which files are in scope.
  - Added pure scope helpers to `pwa/assets/rules.js` (`EMPTY_SCOPE`, `fileExtension`, `summarizeExtensions`, `isScopeActive`, `matchesScope`, `filterSources`). Scope answers "which files does this batch touch?", which is a different question from the rules' "how does each name change?"; keeping the two separate is what makes the UI explainable.
  - Added a scope strip to the source panel: extension chips with match counts (most common first), plus case-insensitive "name contains" / "name excludes" fields matching the whole filename.
  - `describeScope()` renders the active conditions as one plain-language sentence, e.g. "目前處理 8 個檔案中的 2 個。 條件：只看副檔名 .jpg；檔名包含「2024010」；檔名不含「hike」。"
  - Filtered-out files stay in the source list, dimmed and struck through, so a filter reads as "set aside" rather than "deleted".
  - `scopedSources()` feeds the preview rows and the live sample, so an out-of-scope file cannot be executed. Loading or clearing sources resets the scope, so a filter from a previous folder cannot silently narrow the next one.
  - When a filter excludes everything, the app reports that specifically instead of letting the engine emit the misleading "add source files first".
  - The strip is hidden in copy mode, which works from a single template file.
  - 15 new keys localized across all four languages. Added unit tests for all six helpers plus their composition with `buildPreviewRows`, static wiring checks, and `tests/e2e/scope-filter.spec.mjs` (6 cases). `npm run test` 25 passing, `npm run test:e2e` 26 passing.
  - Known limitations: the source list still shows only the first 18 files, so with a narrow filter every visible entry can be dimmed even though in-scope files exist further down (the summary line still reports the true count). Name matching is plain substring; regex was left out to keep the test surface small.
- [x] T038 - Make preview-only vs executable file sources obvious before the user builds rules.
  - Added a `capability-strip` above the mode panels driven by a new `sourceCapability()` in `app.js`, the single place that answers "can this setup write to disk?". It returns ready / preview / empty for both rename and copy mode.
  - The rule it encodes is the same one `applyExecutionLimits` already enforced per row (execution needs a handle from a directory picker); the difference is that the answer is now shown *before* the user invests time in building rules, instead of appearing as a wall of blocked rows afterwards.
  - "Execute OK rows" is disabled unless the state is ready, with the blocking reason as its `title`. The CSS is scoped to `#executeButton[disabled]` rather than all buttons, because rule reorder arrows already have their own disabled treatment.
  - Browsers without the File System Access API get `capability.browserLimitedDetail` instead of "pick a source folder", which is advice they cannot act on.
  - Rewrote the drag-and-drop hint in all four languages to state the preview-only limit up front.
  - 13 new keys localized across all four languages. Added static wiring checks and `tests/e2e/source-capability.spec.mjs` covering all four states (empty, preview-only via file input, ready via the shared fake FS, and copy mode). `npm run test` 24 passing, `npm run test:e2e` 20 passing.
- [x] T037 - Fix untranslated UI leaks: rule-card titles, rule-engine error messages, hardcoded folder labels.
  - Added `codedError` / `errorDetail` to `pwa/assets/rules.js`: every engine and execution failure now carries a stable `code` plus `params`. The English `message` is deliberately kept because it is what lands in CSV exports and execution logs, which must not change with the interface language.
  - Rows carry a new `statusDetail` field; `validateRows` clears it whenever a plain validation state replaces a rule error, so a stale reason cannot be shown.
  - `app.js` `translateStatus(row)` renders `error.<code>` from the catalog, falling back to the raw message for errors thrown by the browser (which have no code). Rule cards read the existing `option.*` labels via a new `ruleTargetLabel`.
  - Placeholder folder labels are now injected by the caller (`sourceFolderFallback` on `buildPreviewRows`, `importedFolderLabel` on `parsePreviewCsv`) so `rules.js` stays language-agnostic; the engine keeps English defaults.
  - Error wording is actionable rather than literal, e.g. "Segment 2 out of range. Parts=1" now reads "這個檔名用「-」切不出第 2 段（只有 1 段）。"
  - 18 new keys localized across all four languages. Added rule-engine unit tests for every error code, a static check that no `throw new Error(` remains in `rules.js`/`app.js`, and `tests/e2e/localized-errors.spec.mjs` verifying the rule card, the error status, and the folder label in zh-TW, en, and ja. `npm run test` 23 passing, `npm run test:e2e` 16 passing.
  - Known limitation: folder labels are resolved when files are loaded, so switching language does not relabel already-loaded sources. Rows re-render correctly on the next preview.
- [x] T000 - Initialize project context and initial task board from the project brief.
- [x] T001 - Extract and audit `batch_file_renamer_v4.zip` to document legacy PowerShell behavior, screens, rules, and file operations.
- [x] T002 - Confirm the PWA stack, supported browsers, and local file access strategy before implementation.
- [x] T003 - Write the refactor plan for the rule engine, preview grid, execution flow, CSV import/export, and redesigned UI.
- [x] T004 - Scaffold the PWA project after plan approval.
- [x] T005 - Port the rename/copy rule engine with focused unit tests.
- [x] T006 - Build the responsive preview/edit UI with validation states.
- [x] T007 - Implement local file selection, copy/rename execution, and permission handling.
- [x] T008 - Add CSV import/export compatible with the legacy columns.
- [x] T009 - Add PWA manifest, service worker, and cache update behavior.
- [x] T010 - Run visual polish and usability checks against the original pain point that the app is currently ugly.
- [x] T011 - Add settings page with language, template, and theme switching.
- [x] T012 - Generate and integrate visual background assets for distinct templates/themes.
- [x] T013 - Expand automated tests for i18n, settings, templates, CSV, and rule behavior.
- [x] T014 - Add GitHub Pages deployment workflow and publish the PWA.
  - Deployed by `Deploy PWA to GitHub Pages` run `28207461653`.
  - Published URL verified: `https://yoyocadence.github.io/Batch-file-renamer/`.
  - Verified deployed homepage, `assets/app.js`, `assets/settings.js`, and generated background assets return `200 OK`.
- [x] T015 - Add optional pet companion system with five selectable moving companions.
- [x] T016 - Product audit: identify and document the missing essentials for a safer renaming workflow.
  - Missing element found: users need clear browser capability feedback before trusting local file execution.
  - Missing element found: users need a visible workflow path from choosing files to previewing, then executing only valid rows.
  - Missing element found: users need execution-risk counts before irreversible rename/copy operations.
  - Missing element found: users need a status legend so OK / blocked / error rows are understandable at a glance.
  - Missing element found: aesthetic switching should be persistent and test-covered, not just decorative CSS.
- [x] T017 - Implement the audit gaps directly in the PWA UI and automated tests.
  - Implemented workflow guidance, support detail text, execution safety summary, and status legend.
  - Implemented persistent language, visual template, theme, and pet settings.
  - Covered settings, translations, generated backgrounds, service worker cache entries, pet hooks, and audit UI hooks in automated tests.
- [x] T018 - Improve settings, mode, preview, and copy/rename UX based on screenshot review.
  - Settings now apply immediately without a confirmation button and close when clicking outside the drawer.
  - Default appearance is Anime Desk with Sakura Soft.
  - Preview generation moved into the Preview panel and uses the workflow label "Check preview".
  - Rename/copy mode controls now have explanatory tooltips, and switching mode or changing inputs resets stale preview rows.
  - Copy mode now has a clear action and output-location selection from the preview area.
- [x] T019 - Replace simple-only pets with generated animated mascot assets.
  - Added generated detailed mascot sprites for five pets, each with idle, hop, cheer, stretch, spin, and panic-held states.
  - Simple geometric pets remain available as a separate settings category.
  - Pet actions now trigger at random intervals with reasonable durations, and dragging switches to the panic-held sprite.
- [x] T020 - Refresh README for the current deployed PWA.
  - Removed starter-template instructions.
  - Added the deployed GitHub Pages URL, current features, browser notes, local run command, tests, and deployment notes.
- [x] T021 - Improve source loading, preview clarity, theme scale, and pet dialogue UX.
  - Renamed preview-only file selection to "Select files" and reset actions to avoid implying data deletion.
  - Added automatic filtering for common system and temporary files such as `desktop.ini` and `Thumbs.db`.
  - Changed preview source wording to current filename, with hover full-path titles and an optional full-path display toggle.
  - Expanded generated background templates and color themes to 20+ selectable styles.
  - Added comic-style pet thought bubbles with 15 non-question lines per pet.
- [x] T022 - Replace blurry atlas-derived backgrounds with high-detail single-image templates.
  - Regenerated every selectable background as a standalone 16:9 raster image instead of cropping from a 5x4 atlas.
  - Replaced all project-bound background JPGs, including the default Anime Desk and Material Studio templates.
  - Raised static test coverage so backgrounds must remain high-detail assets.
- [x] T023 - Prototype the grounded smart pet movement system.
  - Added the generated Portal File Mender pet with idle, walk, portal, bamboo-copter, rope, and panic-held poses.
  - Added a settings toggle between grounded movement and the legacy free-drift movement.
  - Implemented floor/panel-ledge walking with portal, copter, and rope transitions.
  - Rewrote pet dialogue lines to sound more natural and less like UI/tool explanations.
- [x] T024 - Rewrite README as switchable Traditional Chinese, English, and Japanese documentation.
  - Made `README.md` the Traditional Chinese landing document with language-switch links.
  - Added `README.en.md` and `README.ja.md` with matching structure.
  - Reworked copy to lead with user value, safety cues, and clear workflow before technical architecture.
  - Preserved technical details for PWA structure, File System Access API limits, tests, deployment, and legacy source.
- [x] T025 - Add an in-app PWA update flow so users can leave stale caches.
  - Changed the service worker to wait for an explicit `SKIP_WAITING` message before activating an update.
  - Added an update banner with localized copy and an Update now action.
  - Registered service worker update checks on app startup and hourly while the app is open.
  - Documented the cache update behavior in all README language versions.
- [x] T026 - Fix grounded pet direction, platform eligibility, and speech bubble anchoring.
  - Corrected Portal File Mender's visual facing because its generated walk sprite faces left by default.
  - Limited panel/ledge travel to Portal File Mender; other pets now stay on the floor in grounded mode.
  - Stopped mirroring the full pet container so the speech bubble remains close to the character when walking left.
  - Added static regression checks for smart-travel gating and bubble transform behavior.
- [x] T027 - Add Windows reserved-name and trailing dot/space validation to the rule engine.
  - Added `isReservedFilename`, `hasTrailingDotOrSpace`, and a `WINDOWS_RESERVED_NAMES` set to `pwa/assets/rules.js`, wired into `validateRows` as new "Reserved name" and "Trailing dot or space" blocked statuses.
  - Localized both statuses across all four languages (zh-TW, zh-CN, en, ja) in `pwa/assets/settings.js`; the shared status legend already buckets unknown statuses as blocked/warn, so no `app.js` change was needed.
  - Added rule-engine unit tests and a static i18n-completeness check (`npm run test`, 15 passing).
  - Added Playwright browser verification (`npm run test:e2e`) that runs the shipped module in Chromium and drives the preview UI to show the reserved-name status for a `CON.*` target; service workers are blocked in tests to avoid the first-load self-reload wiping form state.
- [x] T028 - Add an "undo last batch" action that rolls back the previous rename batch.
  - Added `planUndoOperations` (pure: reverses each rename and applies them newest-first) to `pwa/assets/rules.js`.
  - `executeRows` now records successful renames as `{ from, to, directoryHandle }` in `state.lastBatch`; a new "Undo last batch" button (hidden until a rename batch runs) reverses them behind a confirm dialog. Copy-only batches clear any prior undo.
  - Localized the button label and undo status messages across all four languages.
  - Added a `planUndoOperations` unit test and static wiring checks, plus a Playwright test that injects a fake File System Access API and verifies a real execute -> undo round trip restores the original filenames.
- [x] T029 - Add a find-and-replace rule mode (literal + regex) to the rule engine.
  - Added a "Replace" target with an internal `applyReplace` helper to `pwa/assets/rules.js`: literal matches are regex-escaped, regex mode is opt-in, replacement is always global and cleaned of invalid filename characters, and invalid patterns / empty find surface as row errors.
  - Added Find / Replace with / Use regex / Ignore case fields to the rule builder, wired through `updateRuleControls`, `readRuleForm`, `describeRule`, and the live sample, localized across all four languages.
  - Added rule-engine unit tests (literal, global, escaping, regex + capture group + case-insensitive, cleaned replacement, error cases), static wiring checks, and Playwright tests for literal and regex replacement in the preview.
- [x] T030 - Add a case-transform rule mode (UPPERCASE / lowercase / Title Case).
  - Added a "Case" target with an internal `applyCaseTransform` helper to `pwa/assets/rules.js`; Title Case treats spaces, "-", "_", and "." as word boundaries and preserves the file extension.
  - Added a case-mode selector to the rule builder, wired through `updateRuleControls`, `readRuleForm`, `describeRule`, and the live sample, localized across all four languages.
  - Added rule-engine unit tests (upper / lower / title / default / error) plus static wiring checks and Playwright tests for Title Case and UPPERCASE in the preview.
- [x] T031 - Support date/time tokens (e.g. {yyyy-MM-dd}) inside Static rule values.
  - Added `expandDateTokens` to `pwa/assets/rules.js` (yyyy / yy / MM / dd / HH / mm / ss) and threaded a single `now` timestamp through `ruleValue`, `applyRulesToName`, and `buildPreviewRows` so every row in a batch shares one time; only `{...}` groups containing a recognized token are expanded.
  - Added a localized token hint under the Static value field (`.field-hint`).
  - Added unit tests (token formatting, batch threading, invalid-char cleaning), static wiring checks, and a Playwright test with a fixed clock; pinned Playwright to a single worker so the bundled static server is not starved under parallel load.
- [x] T032 - Allow individual rules to be enabled/disabled and reordered instead of remove-only.
  - Added an enable/disable checkbox, up/down reorder buttons, and HTML5 drag-and-drop to each rule row; disabled rules are excluded from the preview (`rule.enabled !== false`) and reordering changes the application order.
  - Fixed a real layout bug found while testing: the rule row used flex `space-between`, which let the action buttons overflow the `overflow: clip` panel and become unclickable; switched the row to a deterministic CSS grid.
  - Localized the new controls and status messages across all four languages.
  - Added static wiring checks and Playwright tests for reordering and disabling (verified via preview output), plus a shared e2e fixture that disables the floating pet so it cannot intercept clicks.
- [x] T033 - Add a post-execution report / log CSV export capturing per-row success and failure.
  - `executeRows` now records a per-row report ({action, source, target, result, message, timestamp}) into `state.lastExecutionReport`.
  - Added an "Export log" button (hidden until a batch runs) that downloads the report via a new pure `executionLogToCsv` helper in `pwa/assets/rules.js`.
  - Localized the button and status messages across all four languages.
  - Added an `executionLogToCsv` unit test, static wiring checks, and a Playwright test that runs a batch against the shared fake File System Access API and verifies the downloaded CSV; extracted the fake FS into a shared e2e helper reused by the undo spec.
- [x] T034 - Support drag-and-drop of files onto the app to add source files.
  - Extracted a shared `addSourceFiles` path and added dragover / dragleave / drop handlers on the source panel; dropped files become preview-only sources (same as "Select files").
  - Added a localized drop hint and an `is-dragover` highlight.
  - Added static wiring checks and a Playwright test that dispatches a DataTransfer drop and verifies the dropped files become usable sources (preview row produced).
