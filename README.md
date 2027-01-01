# LLM Lab

**Record every local LLM call your Obsidian plugins make, so the good answers can be rated and turned into evaluation or fine-tuning material.**

[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue.svg)](https://github.com/johannes-kaindl/llm-lab/blob/main/LICENSE) [![Docs: CC BY-SA 4.0](https://img.shields.io/badge/docs-CC%20BY--SA%204.0-lightgrey.svg)](https://github.com/johannes-kaindl/llm-lab/blob/main/LICENSE-DOCS) [![Release](https://img.shields.io/github/v/release/johannes-kaindl/llm-lab?label=release)](https://github.com/johannes-kaindl/llm-lab/releases) ![Platform](https://img.shields.io/badge/platform-Obsidian%201.16.2%2B%20·%20desktop%20%26%20mobile-7c3aed)

> Deutsche Fassung: [README.de.md](https://github.com/johannes-kaindl/llm-lab/blob/main/README.de.md).

<p align="center"><img src="https://raw.githubusercontent.com/johannes-kaindl/llm-lab/main/docs/images/hero.png" width="820" alt="The Rate tab filled with four recordings, filtered to Unrated only, one row selected showing its sections below it (input closed, answer open) with jump buttons, and the Good/Poor/Add tags, note, correction/Delete recording action bar"></p>

## What it does

Several Obsidian plugins in this workspace talk to local LLMs (a RAG assistant, a chat plugin, a crew orchestrator, a search-and-replace plugin) — and none of them keep any record of how well those calls actually go. LLM Lab is a small, quiet recorder that a sibling plugin can call once per LLM interaction:

```ts
const lab = app.plugins.plugins["llm-lab"]?.api;
lab?.log({ plugin: "vault-retrieval", feature: "chat", model, endpointUrl, messages, content, latencyMs, /* … */ });
```

That single call writes one line to a rotating, append-only log — the model used, the full message history, the response, timing, and whether the call errored or was cut off by a token limit. Nothing more happens by itself: LLM Lab sends nothing on its own and does not read or write anything in your notes. The one exception to "nothing is sent" is the **Compare** tab, which is off by default and sends requests only when you press its button (see [Compare two prompts](#compare-two-prompts)).

## What it does **not** do

- **It does not send anything on its own.** It records what a *different* plugin already sent and received. Only the Compare tab (off by default) sends requests, and only when you press the button.
- **It records nothing on its own.** Installing LLM Lab with no other plugin calling its API records nothing at all. The Compare tab also works with test questions you type yourself.
- **It is not a dataset browser.** You can rate recordings in the **LLM Lab** view; the ratings are collected in `dataset.jsonl`, and **Export as note** saves a single recording as a note. Statistics and a dialog for exporting the dataset are not built yet — see the changelog for what is coming.
- **It does not find everything sensitive.** See the section below — this is the one place in this README that is not allowed to be soft about it.

## Compare two prompts

Turn on **Compare tab** in the settings and choose an endpoint and a model there. The tab then lets you take a system prompt, change it, and see whether the change helps:

1. Pick a function (taken from your recordings) or your own prompt, and edit the changed version; the differences are marked.
2. Tick up to ten test cases: recordings, or questions you type yourself. They stay in your test set after a recording has expired, until you remove them.
3. Press **Compare**. A dialog states how many requests go where (each test case is sent twice). If a recording was made against another machine, a second dialog names both addresses. The dialogs name the address the request is sent to. A redirect to another server ends the request with an error; the one exception on mobile is described in [SECURITY.md](SECURITY.md). An API key of an endpoint from the list in the settings belongs to the server it was entered for: if the address changes to another server, the row asks before the key is sent there.
4. Judge each pair of answers blind (left, equal, right), then press **Reveal**. A prompt is only called clearly better from a two-sided sign test at p < 0.05 (for ten comparisons, nine to one); otherwise the result is "undecided".
5. **Copy** puts a prompt into your clipboard. LLM Lab never changes another plugin's settings.

Requests with tool calls are not offered. Stopping, closing the view or unloading the plugin aborts the run (with the fallback connection that some servers need, a request already on its way may still finish on the server).

## How it works

**What is recorded, and where.** Every trace LLM Lab writes lands as one JSON line in `.obsidian/plugins/llm-lab/traces/YYYY-MM-DD.jsonl` — inside the vault the recording plugin is installed in, in plain text. There is no separate database, no cache directory outside the vault, and no network endpoint it phones home to. With the Compare tab on, the same folder also holds `prompts.jsonl` (each prompt version once, masked like the traces, removed when its last recording is, and all of it when you turn the tab off) and `testset.jsonl` (your test cases, kept until you remove them, delete their recording or use **Delete test set** in the settings, which works with the tab off too).

That has one direct consequence: **whether that folder gets synced or backed up is entirely your own vault's configuration, not LLM Lab's.** If your sync setup mirrors `.obsidian/plugins/` (or you back up the whole vault), the trace files go wherever that setup already sends everything else. LLM Lab does not add a sync mechanism and does not exempt itself from your existing one either way.

Before anything is written, a masking pass looks for **Bearer tokens that appear verbatim in recorded text** (`Bearer <token>`) and replaces them — that pattern is real and always runs. **Endpoint API keys are masked by exact match too, on every write** — a calling plugin passes its own keys along with the call (`secrets` on the logging API), they are used only for masking and never become part of the record. **The condition worth knowing:** LLM Lab has no key list of its own, so this only covers keys a calling plugin actually hands over. A plugin that passes none is back to the `Bearer` pattern alone. Separately — and only if the stricter "Mask personal data in raw traces too" setting is turned on (default: off) — a second pass runs over the message and response text:

**The masking finds patterns. It is deliberately not told to find meaning.** Concretely, it catches:

- e-mail addresses
- IBANs
- phone numbers
- credentials embedded in a URL (`user:pass@host`)
- keys and tokens (`sk-…`, `AKIA…`, `Bearer …`, private-key blocks), also glued to a word or underscore (`key_sk-…`), as `[redacted-token]`
- the value of a JSON or YAML field whose name says it is a secret (`"token": "…"`, `clientSecret`, `API_KEY`), whatever the value looks like

and replaces each with a numbered placeholder (`[EMAIL_1]`, `[IBAN_1]`, …) that stays consistent across every text field of one record — the same address gets the same number in the prompt and in the answer.

**It does *not* find, and will never find by pattern-matching:**

- names
- physical addresses
- medical or other diagnoses
- relationships between people ("my daughter", "our accountant")

If a conversation contains any of those — and a system prompt or RAG context assembled from your own notes very well might — they are recorded exactly as written, in the raw trace file, by default. Turning on the settings toggle extends the same pattern-only masking to the raw trace too, but the limitation above still applies: it is not a general anonymizer, and it is not audited to any compliance standard. Treat every recorded trace as being exactly as confidential as the notes and prompts that produced it — this section exists to prevent a false sense of safety, not to create one.

**You can also keep whole folders out of the log entirely.** List them under "Never record notes from these folders" and a call that drew on a note from one of them is not written at all — no record is even built, so there is nothing to redact afterwards. Subfolders count; "Strict folder exclusion" (on by default) means a *single* excluded note is enough to skip the call, while turning it off skips a call only when *every* note involved is excluded. Notes that only feed the system prompt, such as skills, a role or a memory note, then count only if no other note was involved. **The condition, stated plainly because it is a promise with a boundary:** the filter only applies to calls that tell LLM Lab which notes went into them — and **the boundary runs per call, not per plugin.** A call that reports no paths is recorded as before, even from a plugin that usually does report: in vault-rag's chat, a question sent without context notes attached reports nothing, because no note was involved. LLM Lab deliberately does not silence callers that cannot report paths.

**Nothing is recorded unless a sibling plugin calls the API, and uninstalling LLM Lab is the off switch.** There is no account, no license check, and no background service to disable — removing the plugin from a vault stops all recording for that vault immediately.

## Requirements

- **Obsidian 1.16.2 or newer.** Desktop and mobile — LLM Lab touches no Node API and is not marked desktop-only.
- **At least one other plugin that calls the API.** On its own, LLM Lab records nothing; it is infrastructure for plugin authors. The first consumer is [vault-rag](https://github.com/johannes-kaindl/vault-rag).
- **For recording: no network access, no account, no model.** Only the optional Compare tab needs a reachable chat endpoint (from the LLM Endpoint Manager or a list in the settings).

## Install

### From the Community plugins browser (recommended)

**Settings → Community plugins → Browse**, search for **"LLM Lab"**, select **Install**, then **Enable**. Updates arrive like any other community plugin update.

### From a release

Download `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/johannes-kaindl/llm-lab/releases/latest), put them into `<vault>/.obsidian/plugins/llm-lab/`, and enable the plugin under **Settings → Community plugins**.

### From source

```bash
git clone https://git.jkaindl.de/jkaindl/llm-lab
cd llm-lab
npm install
npm run build   # produces main.js
```

Copy `main.js`, `manifest.json` and `styles.css` into `<vault>/.obsidian/plugins/llm-lab/` and enable the plugin under **Settings → Community plugins**.

## Usage

Recording itself needs nothing to start and nothing to click. Once a sibling plugin calls the API, recording happens on its own. To review and rate what was recorded, open the **LLM Lab** tab (ribbon icon, or the "Open recordings" command) — it lists calls sorted newest first, shows the selected one in sections (system prompt, input, thinking, tool calls, answer, request parameters) with their length and buttons to jump to them, only the answer or the error open, and is keyboard-driven: `j`/`k` move the selection, `g`/`b` rate the current call good/poor, `Enter` opens tags/note/correction, `Delete` removes the recording. Beyond that view, the only three things you ever do with LLM Lab are these:

- **Check the status bar.** It shows a dot icon and *"Lab: recording"*, or a pause icon and *"Lab: paused"*. Icon **and** text, never colour alone.
- **Pause for this session.** Command palette → **"LLM Lab: Pause or resume recording"**. The pause is deliberately not persisted: it ends at the next restart, so nobody stays silently paused for weeks after a *"not right now."*
- **Read the traces.** They are plain JSONL in `<vault>/.obsidian/plugins/llm-lab/traces/YYYY-MM-DD.jsonl` — one call per line, readable with any editor, `jq`, or a script:

  ```bash
  jq -r 'select(.feature == "chat") | [.model, .latencyMs, .ttftMs] | @tsv' \
    "<vault>/.obsidian/plugins/llm-lab/traces/2026-08-23.jsonl"
  ```

Turning the plugin off — or removing it — stops all recording for that vault immediately.

<p align="center">
<a href="https://raw.githubusercontent.com/johannes-kaindl/llm-lab/main/docs/images/rate-empty.png"><img src="https://raw.githubusercontent.com/johannes-kaindl/llm-lab/main/docs/images/thumbs/rate-empty.png" width="380" alt="The Rate tab before any recording has arrived: the filter bar above an empty-state message, No recordings yet — LLM Lab only records what another plugin sends it, nothing has arrived so far"></a>
<a href="https://raw.githubusercontent.com/johannes-kaindl/llm-lab/main/docs/images/rate-details.png"><img src="https://raw.githubusercontent.com/johannes-kaindl/llm-lab/main/docs/images/thumbs/rate-details.png" width="380" alt="The Add detail to this rating modal open over a recording: Tags, Note, and the full-modal-width Better answer textarea"></a>
</p>
<p align="center"><sub>Click either preview for full size — left: before anything has been recorded; right: adding tags, a note or a correction to a rating</sub></p>

## Command line

The plugin adds commands to Obsidian's command line interface (it has to be switched on in Obsidian's general settings; the interface exists since Obsidian 1.12.2, and this plugin needs 1.16.2 anyway). They run as `obsidian <command>`, work against the running desktop app and answer in English. For a vault that is not the default one, put `vault=<name>` **in front of** the command (otherwise the answer is `Error: Command … not found`). Add `format=json` for scripts. The exit code of `obsidian` is 0 even on failure: an error is a line `Error: …` on standard output, or `"ok": false` in the JSON answer.

| Command | Parameters | What it does |
|---|---|---|
| `llm-lab:status` | | Lists the commands and shows the state: recording, paused, the switch **Record LLM calls**, limits, and how many plugins, features and folders are excluded (not their names) |
| `llm-lab:list` | `plugin=`, `model=`, `unrated`, `errors-only` (combines with `plugin=` and `model=`, not with `unrated`), `limit=` (default 20, at most 200) | Reads: recorded calls, newest first |
| `llm-lab:pause` | `state=on` or `state=off` (required); `dry-run` | Pauses or resumes recording for this session |
| `llm-lab:rotate` | `dry-run` | Deletes the trace files over the age or size limit of the settings |
| `llm-lab:delete-record` | `id=<id>` (required, as `list` shows it), `delete` (required switch that confirms); `dry-run` | Deletes one recorded call from its trace file, like the command **Delete current recording**. A rating of it stays in the dataset. An open **LLM Lab** tab drops the row at once |

`llm-lab:list` returns header data only: id, time, calling plugin, feature, model, latency, failed, rated. It never returns messages, answers or error texts. Failed calls are listed only with `errors-only`.

```text
$ obsidian llm-lab:list
Showing 2 of 2 recorded answered calls, newest first. Failed calls are not listed here (1 recorded); errors-only lists them.
2026-12-04T01:00:00.000Z probe-beta/chat model-b 12 ms, unrated (id seed-b)
2026-12-04T00:00:00.000Z probe-alpha/chat model-a 12 ms, rated (id seed-a)
1 line in the trace files cannot be read
```

```text
$ obsidian llm-lab:pause state=on dry-run format=json
{"contract":1,"ok":true,"command":"llm-lab:pause","effect":"none","paths":[],"dry_run":true,"planned":{"effect":"changed","paths":[]},"state_only":true,"data":{"was_paused":false,"paused":true,"enabled":true,"recording":false}}

$ obsidian llm-lab:pause state=off
Recording is resumed for this session.
```

```text
$ obsidian llm-lab:rotate dry-run format=json
{"contract":1,"ok":true,"command":"llm-lab:rotate","effect":"none","paths":[],"dry_run":true,"planned":{"effect":"deleted","paths":[]},"state_only":true,"data":{"keep_days":7,"max_trace_mb":20,"trace_files":3,"would_delete":["2026-10-24.jsonl","2026-10-25.jsonl"],"would_delete_bytes":590}}

$ obsidian llm-lab:rotate format=json
{"contract":1,"ok":true,"command":"llm-lab:rotate","effect":"deleted","paths":[],"state_only":true,"data":{"keep_days":7,"max_trace_mb":20,"deleted":["2026-10-24.jsonl","2026-10-25.jsonl"]}}
```

A parameter that would be ignored is an error:

```text
$ obsidian llm-lab:list errors-only unrated format=json
{"contract":1,"ok":false,"command":"llm-lab:list","error":{"code":"usage","message":"errors-only cannot be combined with unrated","hint":"A failed call is never rated; drop one of the two."}}
```

- **No notes are touched.** None of these commands creates, changes or deletes a note; `paths` is always empty. `pause` changes only the running session (not saved, it ends at the next start). `rotate` deletes files in `.obsidian/plugins/llm-lab/traces/` for good, the same ones the plugin deletes at start and after each recorded call, without asking, as in the app. The file of today and the rated dataset stay. `delete-record` removes a single recording for good and only with the switch `delete`.
- **Not available from the command line:** rating a recording (it is a person's judgement and stays in the view), the setting **Record LLM calls**, and logging a call (that is what the plugin API is for).

## Configuration

<p align="center">
<a href="https://raw.githubusercontent.com/johannes-kaindl/llm-lab/main/docs/images/settings.png"><img src="https://raw.githubusercontent.com/johannes-kaindl/llm-lab/main/docs/images/thumbs/settings.png" width="380" alt="The full LLM Lab settings tab with its sections Recording (including Record connection tests and the folder exclusion), Plugins (one switch per plugin), Privacy, Compare, Storage and Appearance"></a>
</p>
<p align="center"><sub>Click the preview for full size: the whole settings tab</sub></p>

| Setting | Default | Effect |
|---|---|---|
| **Record LLM calls** | on | Master switch. Off means no trace is ever written, regardless of what calls the API. |
| **Compare tab** | off | Adds the Compare tab and its endpoint settings. Off: no tab, no network access, no prompt texts stored. |
| **Status bar** | on | Shows the recording or paused state in the status bar. Turn it off if the bar gets too wide; recording is not affected. |
| **Keep traces for (days)** | 7 | Trace files older than this are deleted on rotation. Today's file is never deleted. |
| **Maximum trace size (MB)** | 20 | Once the kept trace files exceed this, the oldest are deleted first — today's file is exempt. 1 MB is 1,000,000 bytes. |
| **Record connection tests** | off | A calling plugin can mark the short test call behind its connection test button as `settings-probe`. Off: those calls are left out. |
| **Plugins** | all on | One switch per plugin that has sent a call. Off: nothing new is recorded from that plugin; existing recordings stay. |
| **Also never record these functions** | *(only shown with entries)* | Function keys you entered earlier, one per line. Delete a line to record it again. |
| **Never record notes from these folders** | *(empty)* | One folder path per line, subfolders included. A call that drew on a note from one of them is never written. Only applies to calls whose plugin reports which notes went into them. |
| **Strict folder exclusion** | on | On: a single excluded note prevents the whole call from being recorded. Off: the call is only skipped when every note involved is excluded. Notes that only feed the system prompt, such as skills, a role or a memory note, then count only if no other note was involved. |
| **Mask personal data in raw traces too** | off | Applies the PII masking pass to the raw trace as well, not only to the rated dataset. Off by default because debugging a bad answer needs to see what was actually sent. |
| **Additional terms to mask** | *(empty)* | One term per line, in addition to the built-in e-mail/IBAN/phone/URL-credential patterns — masked the same way, with the same numbered-placeholder consistency. Only takes effect while the switch above is on. |

Read-only lines in the settings state where the data is stored and what masking and the folder filter can and cannot see. On a computer, **Open folder** next to the storage location opens the folder of the recordings.

If the settings file (`data.json`) cannot be read, the plugin does not start and leaves the file as it is; see [Troubleshooting](https://github.com/johannes-kaindl/llm-lab/blob/main/docs/troubleshooting.md#llm-lab-does-not-start).

A status-bar item and the **"LLM Lab: Pause or resume recording"** command let you pause and resume for the current session without touching settings — the pause is intentionally not persisted, so nobody stays silently paused for weeks after a "not right now."

## For plugin authors

LLM Lab's only public surface for other plugins is `app.plugins.plugins["llm-lab"]?.api`:

```ts
interface LlmLabApi {
  readonly apiVersion: number;
  status(): { apiVersion: number; recording: boolean };
  log(input: LabLogInput): string; // returns the trace id synchronously
}
```

`log()` is fire-and-forget by design: it returns the assigned id immediately and writes to disk asynchronously, so a caller mid-stream is never slowed down or blocked by logging. Read the API defensively (LLM Lab may not be installed) and never `await` `log()` — it has nothing to await.

**`apiVersion` is `4`.** Check it against your own constant before relying on the shape — that version number is the contract, deliberately in place of a compile-time dependency between two independent repositories. Version 3 added `promptTemplate`, version 4 added `turnId`, on top of the two fields from version 2 — a consumer should fill in all it can:

- **`secrets?: string[]`** — the endpoint keys used for this call. They are used only as a masking list and never become part of the record. Without them, only verbatim `Bearer` tokens are caught.
- **`contextPaths?: string[]`** — the vault paths of the notes whose content went into this call. This is what the user's folder exclusion is evaluated against; a call that reports no paths is always recorded.
- **`promptPaths?: string[]`** — the vault paths of notes whose text is part of your system prompt (skills, a role, a memory note). They can only prevent a recording, never allow one. An older LLM Lab ignores the field.
- **`promptTemplate?: string`** — the stable part of your system prompt: the wording that identifies a prompt *version*, without retrieval context and without user input. LLM Lab hashes it into `promptTemplateHash`. Report nothing and no hash is recorded — deliberately, because a hash over a system prompt that carries per-call content groups nothing. If the reported wording is built from localized (i18n) strings, a change of Obsidian's display language changes the wording too — and with it the hash, correctly counting as a new version, since the wording did change.

- **`turnId?: string`** — one id shared by every call that belongs to a single user action (for example the several model calls of one agent turn). LLM Lab passes it through unchanged so recordings can be grouped later.

Two more optional fields record the request completely. They come on top of version 4: an older LLM Lab ignores them, and a caller that leaves them out stays valid.

- **`params?: Record<string, unknown>`** — the request parameters you sent, under their names in the request (`temperature`, `top_p`, `max_tokens`, `chat_template_kwargs`, …). Pass sampling settings, not headers; as a safety net every value under a secret-looking name (`api_key`, `Authorization`, `…token…`) is blanked, numbers such as `max_tokens` stay.
- **`toolCalls?: { name: string; arguments?: string; result?: string; failed?: boolean }[]`** — the tool calls of this answer together with what each tool returned.

Both are stored in the trace like messages, and the key masking and the PII masking apply to them in the same way.

See [`AGENTS.md`](https://github.com/johannes-kaindl/llm-lab/blob/main/AGENTS.md) for the full contract and the reasoning behind it.

## Documentation

- [Documentation index](https://github.com/johannes-kaindl/llm-lab/blob/main/docs/README.md) — the guides, organised after Diátaxis.
- [Getting started](https://github.com/johannes-kaindl/llm-lab/blob/main/docs/getting-started.md) — from the install to your first rated recording.
- [Troubleshooting](https://github.com/johannes-kaindl/llm-lab/blob/main/docs/troubleshooting.md) — what you see, what it means, what to do.
- [`README.de.md`](https://github.com/johannes-kaindl/llm-lab/blob/main/README.de.md) — German version of this file (the English README is authoritative).
- [`CHANGELOG.md`](https://github.com/johannes-kaindl/llm-lab/blob/main/CHANGELOG.md) — per-release notes.
- [`SECURITY.md`](https://github.com/johannes-kaindl/llm-lab/blob/main/SECURITY.md) — how to report a security issue.

## Contributing

Contributions are welcome. Please read [CONTRIBUTING.md](https://github.com/johannes-kaindl/llm-lab/blob/main/CONTRIBUTING.md) for the workflow (test-driven, `main` always green, feature work in `feat/<name>`, Conventional Commits) and [AGENTS.md](https://github.com/johannes-kaindl/llm-lab/blob/main/AGENTS.md) for the architecture and module conventions. The canonical repository lives on Forgejo (`git.jkaindl.de/jkaindl/llm-lab`); GitHub (`johannes-kaindl/llm-lab`) carries the releases and issues.

## License

- **Code:** [AGPL-3.0-or-later](https://github.com/johannes-kaindl/llm-lab/blob/main/LICENSE). A commercial dual-license is available on request if the AGPL copyleft does not fit your use case — see [`LICENSING.md`](https://github.com/johannes-kaindl/llm-lab/blob/main/LICENSING.md). Contributions are accepted under the [Contributor License Agreement](https://github.com/johannes-kaindl/llm-lab/blob/main/CLA.md).
- **Documentation and text:** [CC BY-SA 4.0](https://github.com/johannes-kaindl/llm-lab/blob/main/LICENSE-DOCS).

Copyright © 2026 Johannes Kaindl.
