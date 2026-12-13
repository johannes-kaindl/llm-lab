// vendored from obsidian-kit@0.152.0, src/apps/llm-lab/obsidian/cli.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Die Befehle von LLM Lab am Obsidian-CLI (Vertrag: code-kit `cli-contract`, Anmeldung: obsidian-kit `cli-actions`). Jede Aktion uebersetzt nur:
 *  Pause, Liste, Rotation und das Loeschen einer Aufzeichnung sind dieselben Wege wie Befehl, Ansicht und Start. Die Texte sind Englisch und laufen nicht ueber die Sprachtexte des
 *  Plugins. Die Liste gibt nur Kopfdaten: Nachrichten, Antworten und Fehlertexte sind so vertraulich wie die Notizen, aus denen sie stammen.
 *  Bewerten ist das Urteil eines Menschen und bleibt der Ansicht vorbehalten; `log` nimmt Schluessel als Eingabe und bleibt bei der Plugin-API. */
import type { Plugin } from "obsidian";
import { registerCliActions, type CliAction, type CliCall, type CliRegistration } from "../../../kit-obsidian/cli-actions";
import { CliActionError, cliNumberParam, type CliOutcome } from "../../../kit/cli-contract";
import { visibleLine } from "../../../kit/visible-line";
import { LLM_LAB_API_VERSION } from "../core/api";
import type { LabSettings } from "../core/settings";
import { LISTEN_GRENZE, matchRecords, type TraceFilter } from "../core/trace-reader";
import type { RotationPlan, RotationResult } from "../core/trace-store";
import type { TraceRecord } from "../core/types";

/** Was die Befehle vom Ablauf brauchen (`LlmLabApp` erfuellt es). */
export interface LabCliHost {
  readonly settings: LabSettings;
  isPaused(): boolean;
  setPaused(on: boolean): void;
  recordings(): Promise<{ rows: TraceRecord[]; kaputt: number; ratedIds: Set<string> }>;
  planRotation(): Promise<RotationPlan>;
  rotate(): Promise<RotationResult>;
  /** Entfernt genau diese Aufzeichnung aus ihrer Tagesdatei, wie „Aktuelle Aufzeichnung loeschen“; `false`, wenn nichts entfernt wurde. */
  removeRecording(record: TraceRecord): Promise<boolean>;
}

const DEFAULT_LIMIT = 20;
/** MB zur Basis 1000 wie die Groessenanzeige (code-kit `formatBytes`). */
const BYTES_PER_MB = 1000 * 1000;

const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
/** Text aus einem Record kommt von fremden Plugins: eine Zeile ohne Steuer- und Richtungszeichen, begrenzt (mit `…`); alles andere als Text ist leer. */
const field = (value: unknown): string => (typeof value === "string" ? visibleLine(value, 200, { ellipsis: true }) : "");
const megabytes = (bytes: number): number => Math.round((bytes / BYTES_PER_MB) * 100) / 100;
const recordingNow = (host: LabCliHost, paused: boolean): boolean => host.settings.enabled && !paused;

async function list(host: LabCliHost, call: CliCall): Promise<CliOutcome> {
  const limit = cliNumberParam(call.values, "limit", { fallback: DEFAULT_LIMIT, min: 1, max: LISTEN_GRENZE, whole: true });
  const { plugin, model } = call.values;
  const unrated = call.flags.unrated === true;
  const errorsOnly = call.flags["errors-only"] === true;
  if (errorsOnly && unrated) {
    // Ein gescheiterter Aufruf ist nie bewertet; still verworfen wird hier nichts.
    throw new CliActionError("usage", "errors-only cannot be combined with unrated", "A failed call is never rated; drop one of the two.");
  }
  // Ein leerer Wert kommt durch die Pruefung des Vertrags und wuerde vom Filter uebergangen.
  const empty = plugin === "" ? "plugin" : model === "" ? "model" : null;
  if (empty !== null) throw new CliActionError("usage", `parameter "${empty}" is empty`);
  const filter: TraceFilter = { plugin, model, nurUnbewertete: unrated, nurFehler: errorsOnly };
  const { rows, kaputt, ratedIds } = await host.recordings();
  const matches = matchRecords(rows, filter, ratedIds);
  const failed = rows.filter((r) => r.error !== undefined).length;
  const items = matches.slice(0, limit).map((r) => ({
    id: field(r.id),
    time: field(r.ts),
    plugin: field(r.plugin),
    feature: field(r.feature),
    model: field(r.model),
    ...(typeof r.latencyMs === "number" && Number.isFinite(r.latencyMs) ? { latency_ms: r.latencyMs } : {}),
    failed: r.error !== undefined,
    rated: ratedIds.has(r.id),
  }));
  const kind = errorsOnly ? "failed call" : unrated ? "unrated answered call" : "answered call";
  const narrowed = [plugin === undefined ? "" : ` of plugin ${field(plugin)}`, model === undefined ? "" : ` with model ${field(model)}`].join("");
  const left = !errorsOnly && failed > 0 ? ` Failed calls are not listed here (${failed} recorded); errors-only lists them.` : "";
  const summary = matches.length === 0
    ? `No recorded ${kind}${narrowed}.${left}`
    : `Showing ${items.length} of ${count(matches.length, `recorded ${kind}`)}${narrowed}, newest first.${left}`;
  return {
    summary,
    effect: "none",
    details: [
      ...items.map((i) => `${i.time} ${i.plugin}/${i.feature} ${i.model}${i.latency_ms === undefined ? "" : ` ${i.latency_ms} ms`}${i.failed ? ", failed" : i.rated ? ", rated" : ", unrated"} (id ${i.id})`),
      ...(matches.length > items.length ? [`${matches.length - items.length} more not shown (limit=${limit}, at most ${LISTEN_GRENZE})`] : []),
      ...(kaputt > 0 ? [`${count(kaputt, "line")} in the trace files cannot be read`] : []),
    ],
    data: {
      total: matches.length,
      truncated: matches.length > items.length,
      recorded: rows.length,
      recorded_failed: failed,
      recorded_unrated: rows.filter((r) => r.error === undefined && !ratedIds.has(r.id)).length,
      unreadable_lines: kaputt,
      items,
    },
  };
}

function wantedPause(call: CliCall): boolean {
  const { state } = call.values;
  if (state === "on") return true;
  if (state === "off") return false;
  throw new CliActionError("usage", `state "${field(state)}" is not one of on, off`, "state=on pauses recording, state=off resumes it.");
}

/** Probelauf (`apply` falsch) und Lauf berichten gleich; nur der Lauf setzt. */
function pause(host: LabCliHost, call: CliCall, apply: boolean): CliOutcome {
  const on = wantedPause(call);
  const was = host.isPaused();
  if (apply && was !== on) host.setPaused(on);
  const recording = recordingNow(host, on);
  const verb = was === on
    ? `Recording is already ${on ? "paused" : "not paused"} for this session.`
    : apply ? `Recording is ${on ? "paused" : "resumed"} for this session.` : `Would ${on ? "pause" : "resume"} recording for this session.`;
  const off = !host.settings.enabled ? ' Nothing is recorded either way: the setting "Record LLM calls" is off.' : "";
  return {
    summary: `${verb}${off}`,
    effect: was === on ? "unchanged" : "changed",
    data: { was_paused: was, paused: on, enabled: host.settings.enabled, recording },
  };
}

function limitsData(host: LabCliHost): { keep_days: number; max_trace_mb: number } {
  return { keep_days: host.settings.keepDays, max_trace_mb: megabytes(host.settings.maxBytes) };
}

const limitsText = (host: LabCliHost): string => `keep ${host.settings.keepDays} days, at most ${megabytes(host.settings.maxBytes)} MB`;

async function previewRotate(host: LabCliHost): Promise<CliOutcome> {
  const plan = await host.planRotation();
  const names = plan.doomed.map((f) => f.name);
  const data = { ...limitsData(host), trace_files: plan.files, would_delete: names, would_delete_bytes: plan.doomed.reduce((sum, f) => sum + f.bytes, 0) };
  if (names.length === 0) {
    return { summary: `No trace file of ${plan.files} is over the limits (${limitsText(host)}); nothing would be deleted.`, effect: "unchanged", data };
  }
  return { summary: `Would delete ${names.length} of ${count(plan.files, "trace file")} (${limitsText(host)}).`, effect: "deleted", details: names, data };
}

async function runRotate(host: LabCliHost): Promise<CliOutcome> {
  const result = await host.rotate();
  const data = { ...limitsData(host), deleted: result.removed };
  if (result.error !== undefined) {
    throw new CliActionError(
      "failed",
      `the rotation of the trace files stopped after ${count(result.removed.length, "deleted file")}: ${field(result.error)}`,
      "The developer console of the app names the error; data.deleted names what is gone.",
      // Kein `effect: "deleted"`: eine Fehlerantwort traegt kein `state_only`, ein `deleted` ohne Pfade waere ausserhalb des Vertrags. Die Hilfe setzt `unknown`.
      { data },
    );
  }
  if (result.removed.length === 0) return { summary: `No trace file is over the limits (${limitsText(host)}); nothing was deleted.`, effect: "unchanged", data };
  return { summary: `Deleted ${count(result.removed.length, "trace file")} over the limits (${limitsText(host)}).`, effect: "deleted", details: result.removed, data };
}

async function findRecording(host: LabCliHost, call: CliCall): Promise<{ record: TraceRecord; data: Record<string, unknown>; name: string }> {
  const { id } = call.values;
  if (id === undefined || id === "") throw new CliActionError("usage", "id= names the recording", "The action list shows the ids.");
  const record = (await host.recordings()).rows.find((r) => r.id === id);
  if (record === undefined) throw new CliActionError("not-found", "no recording with this id", "The action list shows the ids; errors-only lists the failed calls.");
  const data = { id: field(record.id), time: field(record.ts), plugin: field(record.plugin), feature: field(record.feature), model: field(record.model) };
  return { record, data, name: `the recording of ${data.time} (${data.plugin}/${data.feature}, ${data.model})` };
}

async function previewDelete(host: LabCliHost, call: CliCall): Promise<CliOutcome> {
  const { data, name } = await findRecording(host, call);
  return { summary: `Would delete ${name}. A rating of it stays in the dataset.`, effect: "deleted", data };
}

async function runDelete(host: LabCliHost, call: CliCall): Promise<CliOutcome> {
  const { record, data, name } = await findRecording(host, call);
  if (!(await host.removeRecording(record))) throw new CliActionError("failed", "the recording could not be removed", "The developer console of the app names the error.");
  return { summary: `Deleted ${name}. A rating of it stays in the dataset.`, effect: "deleted", data };
}

export function llmLabCliActions(host: LabCliHost): CliAction[] {
  return [
    {
      name: "list",
      description: "List the recorded LLM calls, newest first: id, time, calling plugin, feature, model, latency, failed, rated. Never messages, answers or error texts. Failed calls appear only with errors-only. Reads only.",
      writes: false,
      params: [
        { name: "plugin", value: "<id>", description: "Only calls of this plugin." },
        { name: "model", value: "<name>", description: "Only calls with this model." },
        { name: "unrated", description: "Only calls without a rating." },
        { name: "errors-only", description: "Only failed calls; combines with plugin= and model=, not with unrated." },
        { name: "limit", value: "<n>", description: `At most this many calls (default ${DEFAULT_LIMIT}, at most ${LISTEN_GRENZE}).` },
      ],
      run: (call) => list(host, call),
    },
    {
      name: "pause",
      description: "Pause (state=on) or resume (state=off) recording for this session, like the command that toggles it. Not saved: a pause ends at the next start. While recording runs, calls other plugins report go to the trace files in the folder of this plugin.",
      writes: true,
      dryRun: true,
      stateOnly: true,
      params: [{ name: "state", value: "<on|off>", description: "on pauses recording, off resumes it.", required: true }],
      preview: (call) => pause(host, call, false),
      run: (call) => pause(host, call, true),
    },
    {
      name: "rotate",
      description: "Delete the daily trace files that are older than the days to keep or that exceed the size limit of the settings, as the plugin does at start and after each recorded call. The file of today stays; ratings in the dataset stay. Touches only files in the folder of this plugin.",
      writes: true,
      dryRun: true,
      stateOnly: true,
      preview: () => previewRotate(host),
      run: () => runRotate(host),
    },
    {
      name: "delete-record",
      description: "Delete one recorded call (id=, as list shows it) from its trace file, like the command that deletes the current recording. A rating of it stays in the dataset. Needs the switch delete.",
      writes: true,
      dryRun: true,
      stateOnly: true,
      confirm: "delete",
      params: [{ name: "id", value: "<id>", description: "Id of the recording, as the action list shows it.", required: true }],
      preview: (call) => previewDelete(host, call),
      run: (call) => runDelete(host, call),
    },
  ];
}

/** Was der Statusbefehl zeigt: Schalter, Grenzen und Zahlen. Ausgeschlossene Ordner, Kennungen und eigene Begriffe nur als Anzahl oder gar nicht. */
export function llmLabCliState(host: LabCliHost): Record<string, unknown> {
  const s = host.settings;
  return {
    recording: recordingNow(host, host.isPaused()),
    paused: host.isPaused(),
    enabled: s.enabled,
    ...limitsData(host),
    redact_pii_in_trace: s.redactPiiInTrace,
    excluded_features: s.excludedFeatures.length,
    excluded_folders: s.excludedFolders.length,
    strict_folder_exclusion: s.strictFolderExclusion,
    lab_api_version: LLM_LAB_API_VERSION,
  };
}

export function registerLlmLabCli(plugin: Plugin, host: LabCliHost): CliRegistration {
  return registerCliActions(plugin, llmLabCliActions(host), { state: () => llmLabCliState(host) });
}
