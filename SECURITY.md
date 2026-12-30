# Security Policy

## Supported Versions

Security updates are provided for the most recently released version of LLM Lab. Older versions do not receive backported fixes — please update to the latest release.

| Version | Supported          |
| ------- | ------------------ |
| latest release | :white_check_mark: |

## Reporting a Vulnerability

Please do **not** report security vulnerabilities through public issues.

Instead, report them privately by email to **code@jkaindl.de** (PGP-encrypted mail is welcome). You will receive a prompt acknowledgement, and we will keep you informed as the fix progresses.

## Data Handling / Scope

LLM Lab is local-first by design, which is also its core security property:

- **Nothing is recorded unless a sibling plugin explicitly calls `plugin.api.log(...)`.** LLM Lab sends nothing on its own. It is a recorder that other installed plugins choose to call — a vault with LLM Lab installed but no calling plugin present, or with recording turned off, or paused for the session, records nothing.
- **Everything recorded stays on disk, inside your vault.** Traces are written to `.obsidian/plugins/llm-lab/traces/` as plain JSON Lines files. Recording sends nothing to any server, and LLM Lab has no telemetry of its own. Whether that folder is synced or backed up is entirely a function of your own vault sync/backup configuration — LLM Lab does not change that behavior.
- **The only place where content leaves the device is the Compare tab**, off by default. Requests are addressed to the endpoint and model chosen in its settings, only after you press **Compare** and confirm a dialog that names the address and the number of requests; recordings made against another machine (a local or LAN address recorded on another device counts as one) need a second confirmation naming both addresses. LLM Lab does not fall back to a different configured endpoint. **Redirects:** on desktop, a redirect to another server ends the request with an error and nothing is sent there. On mobile, a redirect ends with an error too, with one exception: if the endpoint has no API key and does not allow cross-origin requests (CORS), the request goes through Obsidian's own request function, which follows redirects without asking again. Only choose endpoints you trust. Recorded requests can contain note content. Outgoing messages pass the same secret masking as other plugins' chat requests. With the tab on, opening its settings asks the endpoint for its model list (no content). Endpoint keys are kept in the keychain.
- **An API key of the Compare endpoint list belongs to the server it was entered for.** If the address of an entry points to another server, for example after a sync from another device, the key is not sent there until you choose **Use it here too** in that row. While the LLM Endpoint Manager waits for readable settings, nothing is sent.
- **Bearer tokens appearing verbatim in recorded text are masked on every write** — that pattern match is real and unconditional. **Endpoint API keys are masked by exact match on every write as well:** a calling sibling plugin passes its own keys along with the call (`secrets` on the logging API); they are used solely as a masking list and never become part of the record. The boundary of that promise: LLM Lab keeps no key list of its own, so this covers exactly the keys a calling plugin hands over — a plugin that passes none is back to the `Bearer` pattern alone. A second, optional pass masks PII patterns (e-mail addresses, IBANs, phone numbers, credentials embedded in URLs, and the value of JSON or YAML fields whose name says it is a secret) with numbered placeholders that stay consistent across a whole record — off by default, only active when "redact PII in trace" is turned on. **The masking finds patterns, not meaning** — it does not find names, physical addresses, medical or other diagnoses, or relationships between people. Treat a recorded trace as being exactly as confidential as the notes and prompts that produced it.
- **Whole folders can be kept out of the log.** "Never record notes from these folders" (subfolders included) is evaluated *before* a record is built: a call that drew on a note from an excluded folder is never written, so there is nothing on disk to redact afterwards. "Strict folder exclusion" (on by default) means one excluded note is enough to skip the call; off, the call is skipped only when every note involved is excluded. Notes that only feed the system prompt, such as skills, a role or a memory note, then count only if no other note was involved. **The boundary, stated because it is a promise with a condition:** the filter only applies to calls whose plugin reports which notes went into them. A plugin that reports no paths is recorded as before — this is deliberate (fail-open), so that enabling an exclusion cannot silently silence a caller that has not been updated yet.
- **Single plugins can be switched off.** Every plugin that has sent a call has a switch in the settings; off means nothing new is recorded from it. Existing recordings stay. The switch goes by the name the calling plugin reports about itself.
- **An unreadable settings file stops the start.** If `data.json` is there but cannot be read, LLM Lab does not start, records nothing and leaves the file as it is. After **Start over with default settings** recording stays off until you turn it on again, and existing recordings are kept.
- **Uninstalling the plugin is the off switch.** There is no separate account, license server, or background process to disable — removing LLM Lab from a vault stops all recording immediately and permanently for that vault.
- **A failure to write is swallowed, not surfaced as a crash.** The call being logged has already completed upstream by the time LLM Lab writes it; a disk error is logged to the console and never propagates back to the caller.

If you have questions about the plugin's data handling beyond what is described here, the same private contact above applies.
