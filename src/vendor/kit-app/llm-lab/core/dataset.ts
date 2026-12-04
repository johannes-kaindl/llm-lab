// vendored from obsidian-kit@0.121.0, src/apps/llm-lab/core/dataset.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import type { TraceRecord } from "./types";
import type { PiiRedactor } from "./redact-pii";

export type Verdict = "up" | "down";

/** Was der Mensch beim Bewerten beisteuert. */
export interface RateInput {
  verdict: Verdict;
  tags: string[];
  note?: string;
  /** Die bessere Antwort, vom Menschen getippt. SFT-Material. */
  correction?: string;
}

/** Eine Zeile in dataset.jsonl: ein bewerteter, redigierter Trace.
 *
 *  Verschachtelt statt flach, weil ein Eintrag genau das IST. Der Export nimmt
 *  `entry.trace.messages` und muss kein zweites Feldset pflegen, das beim naechsten
 *  neuen TraceRecord-Feld still veraltet. */
export interface DatasetEntry {
  trace: TraceRecord;
  verdict: Verdict;
  tags: string[];
  note?: string;
  correction?: string;
  ratedAt: string;
}

/** Kopiert den Trace in die bleibende Schicht und redigiert ihn dabei.
 *
 *  Der Redaktor wird HEREINGEREICHT, nicht hier gebaut: Trace, Notiz und Korrektur
 *  muessen sich einen Platzhalter-Zaehler teilen (s. createPiiRedactor). Wer hier
 *  `createPiiRedactor` selbst aufriefe, bekaeme fuer jeden Aufruf einen neuen Zaehler. */
export function buildDatasetEntry(
  trace: TraceRecord,
  urteil: RateInput,
  redaktor: PiiRedactor,
  ratedAt: string,
): DatasetEntry {
  const note = urteil.note?.trim();
  const correction = urteil.correction?.trim();
  return {
    trace: redaktor.record(trace),
    verdict: urteil.verdict,
    tags: urteil.tags,
    ...(note ? { note: redaktor.text(note) } : {}),
    ...(correction ? { correction: redaktor.text(correction) } : {}),
    ratedAt,
  };
}
