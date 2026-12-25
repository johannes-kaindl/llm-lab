// vendored from obsidian-kit@0.169.0, src/apps/llm-lab/core/record.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import type { ChatMessage, TraceExtras, TraceParams, TraceRecord, TraceToolCall } from "./types";
import { fnv1a32Hex } from "../../../kit/fnv1a";
import { isRecord } from "../../../kit/is-record";
import { redactFields, SECRET_REDACT_RULES, type Json } from "../../../kit/redact";

export interface TraceInput extends TraceExtras {
  id: string;
  ts: string;
  plugin: string;
  feature: string;
  model: string;
  endpointUrl: string;
  messages: ChatMessage[];
  /** Der ueber Aufrufe hinweg STABILE Anteil des System-Prompts — ohne Retrieval-
   *  Kontext, ohne Nutzereingabe. Hash-Quelle: der Text selbst wandert nicht in
   *  den Record; mit eingeschaltetem „Vergleichen“ legt der Store ihn je Fassung einmal ab. */
  promptTemplate?: string;
  /** s. TraceRecord.turnId — wird unveraendert durchgereicht. */
  turnId?: string;
  /** s. TraceRecord.originDevice. */
  originDevice?: string;
  content: string;
  reasoning?: string;
  finishReason?: string;
  latencyMs: number;
  ttftMs?: number;
  error?: string;
}

/** Host+Port aus einer URL. Faellt auf "unbekannt" zurueck statt zu werfen:
 *  ein unparsbarer Endpunkt darf keinen Aufruf mitreissen. */
function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "unbekannt";
  }
}

/** `params` und `toolCalls` kommen ohne Typpruefung ueber die Plugin-Grenze: behalten wird, was als JSON bestehen kann. Was nicht
 *  geht (Zyklus, BigInt), faellt als Feld weg, nie der ganze Record. Kein `stringOr` aus code-kit: was kein Text ist, wird hier serialisiert, nicht ersetzt. */
function asText(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value); // bei Funktion, Symbol und undefined kommt undefined zurueck
  } catch {
    return undefined;
  }
}

/** JSON-Kopie ohne Werte unter geheim klingenden Namen (`api_key`, `Authorization`) und ohne Schluessel in Textwerten oder Feldnamen
 *  (`sk-…`, Bearer, PEM): ein Melder, der mehr als Sampling durchreicht, legt so keinen Schluessel in die Spur. Zahlen (`max_tokens`) bleiben. */
function paramsOf(value: unknown): TraceParams | undefined {
  if (!isRecord(value)) return undefined;
  const text = asText(value);
  if (text === undefined || text === "{}") return undefined;
  return redactFields(JSON.parse(text) as Json, { text: SECRET_REDACT_RULES }).value as TraceParams;
}

function toolCallsOf(value: unknown): TraceToolCall[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const calls = value.flatMap((entry: unknown): TraceToolCall[] => {
    if (!isRecord(entry) || typeof entry.name !== "string") return [];
    const args = asText(entry.arguments);
    const result = asText(entry.result);
    return [{
      name: entry.name,
      ...(args !== undefined ? { arguments: args } : {}),
      ...(result !== undefined ? { result } : {}),
      ...(entry.failed === true ? { failed: true } : {}),
    }];
  });
  return calls.length > 0 ? calls : undefined;
}

export function buildTraceRecord(input: TraceInput): TraceRecord {
  const params = paramsOf(input.params);
  const toolCalls = toolCallsOf(input.toolCalls);
  return {
    id: input.id,
    ts: input.ts,
    plugin: input.plugin,
    feature: input.feature,
    model: input.model,
    endpointHost: hostOf(input.endpointUrl),
    // Datenvertrag: die Hashes stehen in vorhandenen Records und im Datensatz. Der Hash unterscheidet
    // Prompt-Fassungen (kein Krypto-Anspruch) — das TUT er nur, wenn der Aufrufer einen stabilen Text meldet.
    ...(input.promptTemplate ? { promptTemplateHash: fnv1a32Hex(input.promptTemplate) } : {}),
    ...(input.turnId ? { turnId: input.turnId } : {}),
    ...(input.originDevice ? { originDevice: input.originDevice } : {}),
    messages: input.messages,
    response: {
      content: input.content,
      ...(input.reasoning ? { reasoning: input.reasoning } : {}),
    },
    ...(input.finishReason ? { finishReason: input.finishReason } : {}),
    latencyMs: input.latencyMs,
    ...(input.ttftMs != null ? { ttftMs: input.ttftMs } : {}),
    ...(input.error ? { error: input.error } : {}),
    ...(params ? { params } : {}),
    ...(toolCalls ? { toolCalls } : {}),
  };
}
