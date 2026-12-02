// vendored from obsidian-kit@0.116.0, src/apps/llm-lab/core/record.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import type { ChatMessage, TraceRecord } from "./types";
import { fnv1a32Hex } from "../../../kit/fnv1a";

export interface TraceInput {
  id: string;
  ts: string;
  plugin: string;
  feature: string;
  model: string;
  endpointUrl: string;
  messages: ChatMessage[];
  /** Der ueber Aufrufe hinweg STABILE Anteil des System-Prompts — ohne Retrieval-
   *  Kontext, ohne Nutzereingabe. Nur Hash-Quelle: der Text selbst wandert nicht in
   *  den Record (er steht ohnehin in `messages`). */
  promptTemplate?: string;
  /** s. TraceRecord.turnId — wird unveraendert durchgereicht. */
  turnId?: string;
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

export function buildTraceRecord(input: TraceInput): TraceRecord {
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
    messages: input.messages,
    response: {
      content: input.content,
      ...(input.reasoning ? { reasoning: input.reasoning } : {}),
    },
    ...(input.finishReason ? { finishReason: input.finishReason } : {}),
    latencyMs: input.latencyMs,
    ...(input.ttftMs != null ? { ttftMs: input.ttftMs } : {}),
    ...(input.error ? { error: input.error } : {}),
  };
}
