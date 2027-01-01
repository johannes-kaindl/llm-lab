# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html) (without a `v` prefix).

## [Unreleased]

## [0.19.0] — 2027-01-01

### Added

- **Export as note** saves one recording as a new note with system prompt, input, thinking, tool calls and answer. The note goes to the folder for new notes and opens in a new tab. All text is in code blocks, so nothing in it runs. Personal data is masked as in the dataset, also when masking of the raw log is off.

### Fixed

- A recording no longer shows rows of empty “Earlier answer · 0 characters” sections. These were tool rounds in which the model only called tools.
- If LLM Endpoint Manager answers in an unexpected form, the plugin reports that there is no usable endpoint instead of failing.

## [0.18.0] — 2026-12-30

### Security

- An API key in the endpoint list of the Compare tab belongs to the server it was entered for. If the address of an entry changes to another server, for example through sync, the key is not sent there, and the row says which server it belongs to and offers **Use it here too**. A key that is set up already counts for the address in the settings at the first start of this version. The row also says when its key is not stored on this device.
- The value of every field in JSON or YAML whose name says it is a secret (`"token": "…"`, `clientSecret`, `API_KEY`) is masked, whatever the value looks like. This applies to ratings you save, to recordings when **Mask personal data in raw traces too** is on, and to what the Compare tab sends.
- While the LLM Endpoint Manager waits for readable settings, the Compare tab sends nothing and does not fall back to its own list of endpoints.
- An error message about a failed request in the Compare tab names only the server, not the full address, which can contain a user name and a password.

### Changed

- If `data.json` is there but cannot be read (damaged or half synced), the plugin does not start. Until now it started with default settings. The file stays as it is. A notice names it and offers **Start over with default settings**, which keeps the damaged file under another name. As soon as a readable version arrives, for example from Obsidian Sync, the plugin starts by itself.
- After **Start over with default settings** no calls are recorded until you turn **Record LLM calls** on again, and existing recordings stay. The notice says so before you press the button.
- In the request settings of the Compare endpoint, the separate field for `reasoning_effort` is gone where there is a thinking level. A value stored there keeps working and stays visible until you choose another level or reset it. Each field says what it does.
- With an endpoint from the LLM Endpoint Manager, the values of the model profile assigned there apply to comparisons, below your own values.

### Added

- A recording is split into sections that open and close one by one (system prompt, input, thinking, each tool call, answer, request parameters), each with its length, and with buttons to jump to it. Only the answer or the error starts open. Thinking is shown for the first time.
- The settings list every plugin that has sent a call, each with a switch. Switching one off stops new recordings from it; existing ones stay. `llm-lab:status` reports how many are switched off.
- A switch **Record connection tests** (off by default). The free text field for function names only appears when it holds other entries.
- A button next to the storage location opens the folder of the recordings (desktop). The line names that folder and says that it is hidden.

### Fixed

- If a settings change cannot be saved, for example on a full disk, a notice says so. Until now it was lost without a message when Obsidian closed.
- Settings that arrive from another device while the plugin is still starting are no longer overwritten by what the plugin saves by itself during the start.
- With German as the language, the reason of a failed request in the Compare tab is in German.
- A server that accepts the connection but never answers holds up a comparison for at most 4 seconds while the kind of server is detected.
- A text cut in the middle of an emoji no longer makes a comparison request fail with HTTP 400.

## [0.17.0] — 2026-12-25

### Added

- New **Compare** tab, off by default (setting **Compare tab**): send up to ten recordings or questions of your own with your current and your changed prompt, and pick the better answer without knowing which is which. **Reveal** then shows the result.
- The Compare tab sends your prompts and test cases to the endpoint under **Endpoint for comparisons** after you confirm a dialog that names the address, the model and the number of requests. Before that, it only checks whether the endpoint answers. Recordings from another or an unknown machine need a second confirmation.
- With the tab on, each prompt version that a plugin reports is stored next to the recordings. It is removed together with its last recording, and all of them when you turn the tab off. Test cases stay until you remove them, delete the recording they came from, or use **Delete test set** in the settings.
- Plugin API: a plugin can report the notes behind its system prompt (`promptPaths`).

### Fixed

- If the plugin's `data.json` is damaged or half written when Obsidian starts, recordings are no longer deleted on their own, neither at the start nor after new ones. Before, everything older than the default seven days went. The settings show the defaults in this state: restore the file, or set **Keep traces for (days)** first, because the first setting you change makes the limits shown there apply again.
- A setting you change while settings from another device arrive through sync is no longer set back to the older value.
- The tabs in the LLM Lab view no longer show a button background on desktop.

### Security

- Notes whose text is in the system prompt, such as skills, a role or a memory note, now count for **Never record notes from these folders** if the calling plugin reports them. With **Strict folder exclusion** off, they count only if no other note was involved.
- Ratings you save, and recordings when **Mask personal data in raw traces too** is on, now also mask API keys of Google, Groq, Hugging Face, xAI and GitLab, passwords behind a label such as `password:`, `Authorization: Basic` headers, `api_key` and `client_secret` fields, and passwords after `curl -u` or `--password`. They are recognised by their form, so a short value or one without a digit can still be missed.

## [0.16.1] — 2026-12-23

### Changed

- Requires Obsidian 1.16.2 or later.

### Fixed

- Docs: the security policy names the latest release as the supported version.

## [0.16.0] — 2026-12-22

### Added

- The detail view now shows the request parameters and the model's tool calls with their results.

## [0.15.1] — 2026-12-13

### Fixed

- Errors-only now combines with the plugin and model filters; background updates of the rating view no longer take the cursor out of your note; the trace size limit counts 1 MB as 1,000,000 bytes; control characters are removed from command-line listings.

## [0.15.0] — 2026-12-11

### Added

- Recordings can include request parameters and tool calls with results (optional `params`/`toolCalls` in `log()`, masked like messages).
- The help row in the settings has a new button “Request a feature”.

### Fixed

- An open tab drops recordings deleted from the command line.

## [0.14.0] — 2026-12-10

### Added

- Command line action `llm-lab:delete-record id=<id> delete` deletes one recorded call; with `dry-run` it only says what it would delete. A rating of the call stays in the dataset.

### Fixed

- The rating list shows local time instead of UTC.

## [0.13.0] — 2026-12-06

### Changed

- The settings page is now an overview with sections (Recording, Privacy, Storage, Appearance) and a help line on top. The three lists are rows you can add to and remove from; retention and size limits are number fields. Stored values keep working; no keys change.

## [0.12.0] — 2026-12-05

### Added

- **Commands for the Obsidian CLI** (Obsidian 1.12.2 or newer): `llm-lab:status`, `llm-lab:list` (recorded calls, newest first, header data only: no messages, answers or error texts), `llm-lab:pause state=on|off` (pause or resume recording for this session) and `llm-lab:rotate` (delete the trace files over the age or size limit). `pause` and `rotate` take `dry-run`. Rating, deleting a single recording and the setting "Record LLM calls" stay in the app.

### Changed

- The whole implementation moved into obsidian-kit (`src/apps/llm-lab`); this repository now vendors it (obsidian-kit 0.126.0, code-kit 0.105.0). An error answer at the command line always follows the answer contract (a command that only changes plugin state says so, and no change is claimed without a path). The recorded data, settings, commands and the plugin API (version 4) are unchanged.

## [0.11.0] — 2026-12-02

### Changed

- **LLM Lab now requires Obsidian 1.15.1 or newer** (was 1.8.7). The settings tab is built from Obsidian's declarative settings only; the fallback rendering for older versions is gone.
- The two rating commands read **Rate current recording as good** and **… as poor** (DE „Aktuelle Aufzeichnung als gut bewerten“, „… als schlecht bewerten“), without a colon in the name.
- Reading and writing the JSON-lines files, the prompt hash, the language setup and the help row use the shared kit (obsidian-kit 0.116.0, code-kit 0.97.0). Stored prompt hashes are unchanged.
- Trace folders are created through the kit's `ensureDir` (also deeper folders) and the directory of a path comes from the kit's `vaultDirname` (no visible change).

### Fixed

- A damaged line in a trace file or in `dataset.jsonl` that is valid JSON but not a recording (for example `null`) no longer breaks the whole list; it is counted with the unreadable lines.
- A recording on the first line of a trace file that starts with a byte order mark can be deleted.
- On phones the action buttons and the footer of the rating view no longer sit under Obsidian's floating navigation bar.

## [0.10.1] — 2026-11-24

### Fixed

- **A key or token pasted into a prompt is now blanked in the recording when "mask personal data" is on.** `sk-proj-…`, `AKIA…`, `Bearer …` and private-key blocks, also glued to a word or underscore (`key_sk-…`), became `[redacted-token]` in the prompt, the answer, the reasoning and the error text; before, only the tokens you had configured were found and a pasted key went into the recording (and into an exported dataset) in clear text.

### Changed

- **Two commands drop the plugin name from their names (UI-STANDARD §11).** The palette shows "LLM Lab: Open recordings" (was "Open LLM Lab") and "LLM Lab: Pause or resume recording" (was "LLM Lab: pause or resume recording", which showed the plugin name twice); German: "Aufzeichnungen öffnen" and "Mitschreiben pausieren oder fortsetzen". The ribbon tooltip of the flask icon now reads "Open recordings". The command ids stay, so bound hotkeys keep working.

## [0.10.0] — 2026-11-14

### Added

- Settings: a "Status bar" switch (on by default). Turn it off if the status bar gets too wide. Existing installs keep the entry; nothing disappears after the update.

## [0.9.4] — 2026-11-12

### Fixed

- **The Rate tab shows entries that arrive while it is open.** The tab used to read the trace files only when it was opened, so a call logged a moment later (or the last of several calls logged in a row) did not appear until you switched tabs and back. It now re-reads shortly after each new entry, and does not redraw if nothing changed.

## [0.9.3] — 2026-10-26

### Changed

- README images re-recorded without empty space: the Rate tab picture (`hero.png`) shows the whole detail without a blank band, and the empty-state picture (`rate-empty.png`) is taller because its text now wraps onto a second line. Nothing in the plugin changes.

## [0.9.2] — 2026-10-23

### Security

- The folders you exclude in "Never record notes from these folders" now hold a note under every spelling that lands in the same folder on disk. Before, the comparison was plain text, so `Private /note.md` or `Private./note.md` (Windows drops blanks and dots at the end of a name), `Private:x/note.md`, `PRIVATE/note.md` (macOS and Windows fold the case) or `Über` written with a combining diaeresis slipped past the exclusion and the note was recorded. A folder with a slash at the end (`Private/`) used to match nothing and now works as typed; the folder itself and everything below it count, whole names only (`Private2` is not `Private`). A path the plugin cannot read as a vault path (one with `..` or a NUL byte) counts as excluded, since a path that cannot be placed must not leak; blanks at either end of a path are ignored.

### Changed

- Vendored `code-kit` 0.34.0 (was 0.28.0), for the exclusion above. Nothing else you see in this plugin changes.
- Vendored `obsidian-kit` 0.61.0 (was 0.60.1) and `code-kit` 0.28.0 (was 0.27.1). Nothing you see in this plugin changes: the copied building blocks (`redact`, `i18n`, hub, settings walker, confirm dialog, folder suggest, help row) differ only in their origin header; the skipped kit releases (obsidian-kit 0.60.2, 0.60.3, 0.61.0; code-kit 0.27.2, 0.28.0) touch chat, thinking and request building blocks that this plugin does not use.
- Vendored `obsidian-kit` 0.60.1 (was 0.56.0) and `code-kit` 0.27.1 (was 0.23.0). Nothing you see in this plugin changes: the kit releases in between concern the endpoint list, the stream area, share export, the tool-provider contract and helper functions, none of which this plugin vendors (it uses the settings walker, folder suggest, confirm, help row, hub and redaction).

## [0.9.1] — 2026-10-12

### Changed

- Kit pins raised to `obsidian-kit` 0.56.0 and `code-kit` 0.23.0 (from 0.51.3 and 0.18.0). Nothing you can see changes: the trace log masks keys and personal data exactly as before. The plugin vendors only `redact` and the settings/hub modules from the kit; the broader `Bearer` rule of code-kit 0.21.0 (eight characters, any capitalization, also hits prose such as "Bearer authentication") belongs to the kit's text redaction, which the trace log does not use, so log entries are not masked more widely. The linear `<think>` removal of code-kit 0.22.0 is in a module this plugin does not vendor.
- The settings screenshot in the README now shows the current Settings page, including the Help row.

## [0.9.0] — 2026-10-10

### Changed

- **Masking of API keys and personal data in traces and datasets now comes from the shared code-kit module `redact` (code-kit 0.18.0).** The placeholders stay the same (`[EMAIL_1]`, `[IBAN_1]`, …) and so does the mask (`••••`). Visible differences: if one of your keys is the beginning of another, the longer one is now masked completely (before, the rest of it stayed readable in a trace); your own terms in the PII settings are de-duplicated and the longest is replaced first (with `Zitrone` and `Zitronenbaum`, the longer word is no longer cut in the middle); a mask is no longer expanded when it contains `$&`. E-mail detection is faster on very long runs of address characters, with the same matches.
- Shared kit modules (settings walker, hub tab bar, confirm dialog, help row, i18n) are now vendored by the central kit-sync tool from obsidian-kit 0.51.3 and code-kit 0.18.0, instead of hand-copied older versions. The folder picker of the settings walker is included.

## [0.8.1] — 2026-10-03

### Added
- The GitHub release now also carries a ready-to-unpack `llm-lab.zip` (the plugin folder with `main.js`, `manifest.json` and `styles.css`) and a `checksums.sha256` file. For a manual install, download the zip and unpack it into `.obsidian/plugins/` instead of creating the folder and saving three files by hand.

### Changed

- The changelog is now written entirely in English.

## [0.8.0] — 2026-09-26

### Added
- Help row at the top of the settings with links to the documentation and the issue tracker (English and German), from `obsidian-kit` 0.43.0 (`help-setting.ts`, copied on its own with its origin stamp).

### Fixed
- German settings texts now use proper umlauts ("Maximale Trace-Größe", "Zusätzliche Begriffe maskieren", "entfällt", "zählen" and four more) instead of the ASCII replacements.

## [0.7.1] — 2026-09-24

### Changed
- `authorUrl` in the manifest points to the GitHub profile again (return to the Community Store); no functional change.

## [0.7.0] — 2026-09-17

### Added
- **README illustrated** (`docs/images/hero.png`, `rate-empty.png`, `rate-details.png`, `settings.png` + thumbnails) — captured reproducibly via the capture contract `docs/images/README.md` and the recipe `scripts/shots.ts` (`npm run shots`/`shots:check`), embedded in `README.md` and `README.de.md`. The four old debug screenshots from `docs/images/welle3/` are removed: German UI, foreign edges, no contract.

### Changed
- **`authorUrl` points to `https://jkaindl.de`** instead of the abandoned GitHub profile (target value of the umbrella repo since 2026-09-03); `tests/manifest.test.ts` checks the new value.

## [0.6.0] — 2026-09-17

### Fixed
- **Two leaves of the same rating view shared one `RatePanel` instance** (I2). Restoring the layout, splitting or "move to new window" let the second leaf overwrite the first one's DOM container; an `onClose()` could thereby empty the other leaf. Each leaf now gets its own instance (factory instead of a shared field in `main.ts`).
- **Focus was lost after every click** (M2) — `render()` now refocuses the container again, in both branches (list AND empty state).
- **`Enter`/`j`/`k` in a filter control were intercepted by the keyboard handler** (M3) — `onKey` now skips events whose target is an `INPUT`/`SELECT`/`BUTTON`/`TEXTAREA`.
- **`LabView.getState()` discarded what `ItemView` itself would persist** (M4).
- **Deleting shortly before midnight could wrongly report success** (M7) — a record that, because of fire-and-forget, was written to the next day's file only after midnight is now found there too; with no match `removeRecord` now reports `false` instead of silently returning `true`.
- **`vaultSink` derived a directory without a slash incorrectly** (M10) — unreachable today, the assumption is now stated explicitly in a function of its own.

### Changed
- **"Better answer" in the details modal uses the full modal width** instead of the narrow setting-control column.
- **The GUI smoke now reads `apiVersion` directly from `src/plugin_api.ts`** instead of carrying it as a number (I5) — it had gone stale three times in a row. Check 22 (delete) picks its row via `data-id` instead of by position, so that a millisecond collision between two test records does not turn the check red by chance (M5). New check 16b opens two leaves and closes one of them — regression protection for I2.

## [0.5.0] — 2026-09-16

### Added
- **Rating view.** A tab in the main area lists recorded calls, shows prompt and response at reading width and accepts a verdict by keyboard (`j`/`k` to browse, `g` good, `b` bad, `Del` delete). Rated items are copied to `dataset.jsonl` in redacted form — the trace expires with the rotation, the dataset survives it. Every action is also reachable as a command.
- **`apiVersion` 4: `turnId` on `LabLogInput`.** Brackets several LLM calls that belong to one user action (agent loop with tool calls). Optional — a consumer that reports nothing behaves unchanged.

### Changed
- **GUI smoke: the subject under test comes from the run, not from the convention.** The deploy comparison read `stagingVaultDir("llm-lab")`, while the driver attaches via `--vault` to an arbitrary window — a run against a foreign vault would have checked the file in the staging vault and passed green. It now sits behind `attachTo` and takes `app.vault.adapter.basePath` + `app.vault.configDir` from the running instance. Plus `requireEigenerBuild` (central bridge) against the case `manifest.version` is blind to: store and repo builds carry the same number. Counter-check across all four outcomes and a run against a foreign window — see `docs/SMOKE.md`.

## [0.4.0] — 2026-08-30

### Added
- `npm run smoke:e2e` (`scripts/e2e-crossplugin.ts`) — proves the path across the real plugin boundary (vault-rag → `api.log()` → llm-lab → disk), which both GUI smokes structurally skip. Requires both plugins to be installed and is therefore not part of `gate`/`smoke:gui`.

### Changed
- **BREAKING (`apiVersion` 2 → 3):** The prompt hash in the trace now identifies a prompt **version** instead of a call. For this, consumers report the stable part of their system prompt as `promptTemplate`; in the record the field is called `promptTemplateHash` and replaces `systemPromptHash`. Without a reported `promptTemplate` no hash is created — a missing field instead of an ambiguous one. Consumers that check strictly for `apiVersion` 2 stay silent until they catch up.

## [0.3.0] — 2026-08-24

### Added
- `LabLogInput.secrets` — a calling plugin can pass along its endpoint keys; they are masked exactly and never end up in the record.
- `LabLogInput.contextPaths` plus the settings "Never record notes from these folders" and "Strict folder exclusion": an excluded path prevents a record from being created at all.

### Changed
- **BREAKING:** `apiVersion` 1 → 2. Consumers that check strictly for 1 stay silent until they catch up (vault-rag follows in the same effort).
- `shouldLog` takes a `LogDecisionInput` instead of a feature string.

### Fixed
- Key masking ran with a permanently empty list and was thus effectively ineffective (only the BEARER pattern took hold) — documented as "known gap in Slice 1", now closed.
- The folder filter required by the spec (§5.5) was missing entirely.
- The folder filter's limit was phrased per *plugin* (settings tab, both READMEs) and thereby suggested "plugin X reports paths, so X is covered". Measured, it applies per **call**: the same vault-rag chat reports nothing if no context note is attached. Wording clarified (not a behavior fix, a promise fix).
- Added three test cases for key masking (`\`, line break, tab) — until then only the quote case covered the JSON escaping.

## [0.2.0] — 2026-08-23

### Changed

- **Settings now use Obsidian's declarative settings API.** The settings tab implements `getSettingDefinitions()`, so on Obsidian 1.13 and later the host renders the settings itself and indexes them — **every LLM Lab setting is now findable through Obsidian's settings search**, which it previously was not. Measured against 1.13.7: 0 → 8 definitions taken over by the host, and a term from the plugin's own definitions now returns a hit in settings search where it returned none before.
- **`minAppVersion` stays at 1.8.7.** The tab renders the same single definition list through the classic settings API on anything below 1.13, so no user loses access. Nothing about this change requires a newer Obsidian.
- The two binding notice rows (where data is stored, what masking does and does not catch) are rendered explicitly rather than as plain definitions: a row without a control is silently skipped by the 1.13 renderer while the fallback draws it, which would make the two paths disagree. The masking-limits notice gained a heading as a result — it is now findable in settings search too, where before it was an unlabelled paragraph.

### Fixed

- An invalid number entered for "keep traces for (days)" or "maximum trace size (MB)" is now rejected on every render path instead of only the classic one.

## [0.1.0] — 2026-08-23

### Added

- **Slice 1: record, redact, rotate.** LLM Lab exposes `plugin.api.log(record)` to sibling Obsidian plugins — a synchronous call that returns a trace id immediately and writes to disk in the background, so a caller's chat stream or reformat run is never slowed down or blocked by logging. No plugin needs to install LLM Lab, and a caller that checks for the API and doesn't find it (`app.plugins.plugins["llm-lab"]?.api`) simply logs nothing.
- **Two-layer data model.** Every logged call lands as one line in a rotating `traces/YYYY-MM-DD.jsonl` (raw content, kept a configurable number of days and below a configurable size, today's file never rotated away). A verdict/rating layer (`dataset.jsonl`) is designed into the record shape for a later slice; Slice 1 ships the trace side only — there is no rating UI yet.
- **Redaction runs before anything touches disk, in a fixed order.** Bearer tokens that appear verbatim in recorded text are masked on every write, unconditionally — that pattern match is real. Endpoint API keys are **not** currently masked by exact match: the key-masking function is wired with a permanently empty key list, and there is no field on the logging API through which a calling plugin can supply one — a known Slice 1 gap, not a design choice (see `AGENTS.md` § "Bekannte Lücken in Slice 1"). PII patterns (e-mail, IBAN, phone numbers, credentials in URLs) are masked with placeholders that stay numbered and consistent across every text field of one record — off by default, only applied to the raw trace if the stricter "redact PII in trace" setting is turned on (debugging needs to see what was actually sent). Where both passes apply, key masking runs first and PII masking second — reversing the order would let a PII pattern fragment an API key before the exact-match key search ever sees it, leaving unmasked fragments on disk.
- **Fail-closed telemetry.** A write that cannot be serialized, or a disk error, is caught and logged to the console rather than crashing the caller — the call being logged has already completed upstream by the time it is written.
- **Rotation and exclusion settings**, a session-only pause switch (status bar icon + text, resets on restart so nobody stays silently paused for weeks), a feature exclusion list evaluated before a record is even built (folder-level exclusion is not implemented in Slice 1 — `log()` never receives a path, see `AGENTS.md` § "Bekannte Lücken in Slice 1"), and a settings-tab statement of exactly where the data lives and what the masking does and does not catch.
- **No UI beyond the settings tab.** Slice 1 deliberately ships no rating buttons, no dataset browser, no export — those depend on a dataset that does not exist yet in this slice.
