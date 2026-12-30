---
plugin: llm-lab
bereich: how-to
summary: "Each entry starts with what you see — the wording is the plugin's own English text — then the cause and what to do."
---

# Troubleshooting

Each entry starts with what you see — the wording is the plugin's own English text — then the cause and what to do. If yours is not here, see [Getting help](#getting-help).

## No recordings yet

> No recordings yet. LLM Lab only records what another plugin sends it — nothing has arrived so far.

**Cause:** LLM Lab records nothing on its own. It only writes down calls that a *different* plugin reports through its API, and no such plugin has reported one (or none is installed).

**Fix:** install a plugin that reports to LLM Lab (the first one is [vault-rag](https://github.com/johannes-kaindl/vault-rag)) and use it, or play a consumer yourself — see [Getting started, step 3](getting-started.md#3-record-a-first-call). Also check the status bar (next entry).

## Lab: paused

> Lab: paused

**Cause:** you ran **LLM Lab: Pause or resume recording**. The pause is deliberately not saved and ends at the next restart of Obsidian.

**Fix:** run the same command again; the status bar returns to **Lab: recording**. If it says recording and still nothing arrives, check **Record LLM calls** under **Settings → LLM Lab** — when that is off, nothing is written at all.

## A call I expected is missing

**Cause:** one of these filters applies, and none of them shows a message:

- The calling plugin is switched off under **Plugins** in the settings.
- **Record connection tests** is off (the default) and the plugin marks the call as its connection test (`settings-probe`), or **Also never record these functions** lists its function key.
- **Never record notes from these folders** lists a folder of a note that went into the call. With **Strict folder exclusion** on, a single such note is enough to skip the whole call.
- The calling plugin passes no note paths. The folder filter then cannot see the call, so it is recorded — and when a plugin reports no API at all, nothing arrives.

**Fix:** check the plugin switches and the folder list under **Settings → LLM Lab**. To rule the filters out, switch everything on, empty the list and repeat the call.

## Old recordings disappeared

**Cause:** traces are rotated. Files older than **Keep traces for (days)** are deleted, and when the kept files exceed **Maximum trace size (MB)** the oldest go first. Today's file is never deleted. Ratings you saved are not affected.

**Fix:** raise the two values under **Settings → LLM Lab**.

## Rating could not be saved

> Rating could not be saved. Please try again.

**Cause:** writing to the plugin's folder failed, for example because a sync client holds the file or the disk is full.

**Fix:** try again; if it persists, check that `.obsidian/plugins/llm-lab/` is writable and has free space.

## Recording could not be deleted

> Recording could not be deleted. Please try again.

**Cause and fix:** the same as above — the trace file could not be rewritten.

## This call failed, so there is no answer to judge

> This call failed, so there is no answer to judge. Errors are kept for debugging, not for the dataset.

**Cause:** the recorded call ended in an error, so there is no answer to rate.

**Fix:** none needed. Use the **Errors only** filter to find such calls; delete them if you do not want them kept.

## N unreadable lines skipped

> 2 unreadable lines skipped.

**Cause:** a trace file contains lines that are not valid JSON (for example after a sync conflict or a hand edit). The Rate tab skips them and shows the rest.

**Fix:** open the day's `.jsonl` file under `.obsidian/plugins/llm-lab/traces/` and remove or repair the broken lines.

## LLM Lab does not start

> LLM Lab has not started, because its settings file cannot be read (…).

**Cause:** the plugin's `data.json` is damaged, only half synced or held by another program. Until it can be read, the view, the commands, the settings and the recording of calls are missing. The file stays as it is. If you closed the notice, **LLM Lab: Check settings file** in the command palette shows it again.

**Fix:** if a sync is still running or another program is using the file, let it finish. Otherwise restore the file from a backup or from the version history of Obsidian Sync. LLM Lab then starts by itself.

If there is no good version, press **Start over with default settings** in the notice. LLM Lab then records nothing until you turn that on again, and the existing traces stay. Before that, turn masking on again if you used it, and add your excluded folders and your own terms again. Your synced devices get the new settings too. The damaged file stays in the plugin folder as `data-unreadable-….json`. It can contain passwords or tokens, so delete it when you no longer need it.

> LLM Lab: The damaged settings file could not be renamed, so nothing was changed (…).

**Fix:** check whether the file is write-protected or in use by another program, then run **LLM Lab: Check settings file** and try again.

## The key of a Compare endpoint is not sent

**Cause:** the address of the endpoint row points to another server than the one the key was entered for, for example after a sync, or the key is not stored on this device. The row says which.

**Fix:** check the address. If it is right, choose **Use it here too** in that row; if the key is missing on this device, enter it in the row.

## Getting help

Open an issue at <https://github.com/johannes-kaindl/llm-lab/issues>. Say which Obsidian version and platform you use, which plugin should have reported the call, what you did, and the exact text of any message.
