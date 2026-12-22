// vendored from obsidian-kit@0.161.0, src/apps/llm-lab/core/trace-reader.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import type { TraceSink } from "./trace-store";
import type { TraceRecord } from "./types";
import { parseJsonl } from "../../../kit/jsonl";

/** Feste Zahl, bewusst keine Einstellung: eine Zahl, die man erklaeren muesste, ist
 *  teurer als eine, die reicht. Bei 20 MB Trace-Grenze und ~2 KB je Record liegen bis
 *  zu ~10.000 Records vor — die zu parsen ist ertraeglich, 10.000 DOM-Zeilen nicht. */
export const LISTEN_GRENZE = 200;

export interface TraceFilter {
  plugin?: string;
  feature?: string;
  model?: string;
  nurUnbewertete?: boolean;
  /** Fehler-Records sind NICHT bewertbar (sie wurden nie beantwortet) und deshalb ohne diesen
   *  Schalter aus jeder Liste ausgeschlossen — sonst staenden sie unter "nur unbewertete"
   *  bei jedem Durchgang wieder da. Dieser Filter macht sie fuer die Fehlersuche
   *  sichtbar; verstecken waere falsch, denn der interessante Debug-Fall ist der
   *  gescheiterte. `plugin`, `feature` und `model` gelten auch hier, nur `nurUnbewertete` nicht
   *  (ein Fehler hat nie ein Urteil). */
  nurFehler?: boolean;
}

/** Pur: Filter + Sortierung + Grenze der Ansicht. Ohne Sink testbar. */
export function applyFilter(
  rows: TraceRecord[],
  filter: TraceFilter,
  ratedIds: Set<string>,
): TraceRecord[] {
  return matchRecords(rows, filter, ratedIds).slice(0, LISTEN_GRENZE);
}

/** Dasselbe ohne die Grenze: alle Treffer, neueste zuerst (wer selbst kuerzt, braucht die Zahl der Treffer). */
export function matchRecords(
  rows: TraceRecord[],
  filter: TraceFilter,
  ratedIds: Set<string>,
): TraceRecord[] {
  const out = rows.filter((r) => {
    const hatFehler = r.error !== undefined;
    if (hatFehler !== (filter.nurFehler === true)) return false;
    if (filter.plugin && r.plugin !== filter.plugin) return false;
    if (filter.feature && r.feature !== filter.feature) return false;
    if (filter.model && r.model !== filter.model) return false;
    if (!hatFehler && filter.nurUnbewertete && ratedIds.has(r.id)) return false;
    return true;
  });
  out.sort((a, b) => {
    const tsCmp = a.ts < b.ts ? 1 : a.ts > b.ts ? -1 : 0;
    if (tsCmp !== 0) return tsCmp;
    // Tiebreaker bei gleichen Timestamps: nach id descending (neuere Eintraege zuerst)
    return a.id > b.id ? -1 : a.id < b.id ? 1 : 0;
  });
  return out;
}

const DATED = /^\d{4}-\d{2}-\d{2}\.jsonl$/;

export class TraceReader {
  constructor(
    private readonly sink: TraceSink,
    private readonly baseDir: string,
  ) {}

  private dir(): string {
    return `${this.baseDir}/traces`;
  }

  /** Alle Tagesdateien. Die Zahl kaputter Zeilen wird durchgereicht, nicht geschluckt —
   *  die Ansicht nennt sie in ihrer Fusszeile. */
  async all(): Promise<{ rows: TraceRecord[]; kaputt: number }> {
    const rows: TraceRecord[] = [];
    let kaputt = 0;
    for (const f of await this.sink.list(this.dir())) {
      if (!DATED.test(f.name)) continue;
      const teil = parseJsonl<TraceRecord>(await this.sink.read(`${this.dir()}/${f.name}`), {
        // Anwesenheit ist keine Gueltigkeit: eine Zeile wie `null` oder `{}` liesse sonst Filter und
        // Sortierung der ganzen Liste scheitern. Sie zaehlt als unlesbar.
        accept: (v) => {
          const r = v as Partial<TraceRecord> | null;
          return typeof r?.id === "string" && typeof r.ts === "string" ? (v as TraceRecord) : undefined;
        },
      });
      rows.push(...teil.rows);
      kaputt += teil.issues.length;
    }
    return { rows, kaputt };
  }

  /** Der Tag, in dessen Datei ein Record steht — `removeRecord` braucht ihn. */
  static dayOf(record: TraceRecord): string {
    return record.ts.slice(0, 10);
  }
}
