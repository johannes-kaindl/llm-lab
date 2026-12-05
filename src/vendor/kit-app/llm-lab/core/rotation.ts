// vendored from obsidian-kit@0.126.0, src/apps/llm-lab/core/rotation.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import type { SinkFile } from "../../../kit-obsidian/vault-file-sink";

export type TraceFile = SinkFile;

export interface RotationLimits {
  keepDays: number;
  maxBytes: number;
}

const DATED = /^(\d{4}-\d{2}-\d{2})\.jsonl$/;

/** Eine Tagesdatei der Traces (`YYYY-MM-DD.jsonl`); nur solche sieht die Rotation an. */
export function isTraceFile(name: string): boolean {
  return DATED.test(name);
}

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
}

/** Pure Entscheidung, welche Trace-Dateien weg muessen. `today` kommt als Parameter
 *  herein statt aus `Date`, damit die Regel ohne Zeitreise pruefbar ist.
 *
 *  Die heutige Datei wird nie geloescht: sie ist die, in die gerade geschrieben wird —
 *  sie unter der Groessengrenze wegzuraeumen hiesse, den laufenden Betrieb zu leeren. */
export function planRotation(
  files: TraceFile[],
  limits: RotationLimits,
  today: string,
): string[] {
  const dated = files
    .filter((f) => DATED.test(f.name))
    // Der Name ist genau `YYYY-MM-DD.jsonl` (DATED), die ersten zehn Zeichen sind der Tag.
    .map((f) => ({ ...f, day: f.name.slice(0, 10) }))
    .sort((a, b) => a.day.localeCompare(b.day));

  const doomed = new Set<string>();
  for (const f of dated) {
    if (f.day !== today && daysBetween(f.day, today) > limits.keepDays) doomed.add(f.name);
  }

  let total = dated.filter((f) => !doomed.has(f.name)).reduce((s, f) => s + f.bytes, 0);
  for (const f of dated) {
    if (total <= limits.maxBytes) break;
    if (doomed.has(f.name) || f.day === today) continue;
    doomed.add(f.name);
    total -= f.bytes;
  }

  return dated.filter((f) => doomed.has(f.name)).map((f) => f.name);
}
