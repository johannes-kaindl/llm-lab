// vendored from obsidian-kit@0.121.0, src/apps/llm-lab/core/dataset-store.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import type { TraceSink } from "./trace-store";
import type { DatasetEntry } from "./dataset";
import { appendJsonl, parseJsonl } from "../../../kit/jsonl";

/** Die bleibende Schicht: nur Bewertetes, redigiert, ueberlebt die Rotation.
 *
 *  Liegt NEBEN traces/, nicht darin — `planRotation` sieht nur den traces-Ordner und
 *  kann den Datensatz damit strukturell nicht wegraeumen. */
export class DatasetStore {
  constructor(
    private readonly sink: TraceSink,
    private readonly baseDir: string,
  ) {}

  private path(): string {
    return `${this.baseDir}/dataset.jsonl`;
  }

  /** Append-only wie die Trace-Schicht. Eine Neubewertung haengt an; die
   *  Eindeutigkeit stellt `list()` her. */
  async add(entry: DatasetEntry): Promise<void> {
    await appendJsonl(this.sink, this.path(), [entry]);
  }

  /** Ein Eintrag je trace.id — der juengste gewinnt.
   *
   *  Verglichen wird `ratedAt`, nicht die Dateireihenfolge: eine spaeter geschriebene
   *  Zeile kann ein aelteres Urteil tragen (importierte oder nachgetragene Daten), und
   *  dann waere "letzte Zeile gewinnt" schlicht falsch. */
  async list(): Promise<DatasetEntry[]> {
    const { rows } = parseJsonl<DatasetEntry>(await this.sink.read(this.path()), {
      // Ohne trace.id gibt es nichts, worueber sich eindeutig machen liesse.
      accept: (v) => (typeof (v as Partial<DatasetEntry> | null)?.trace?.id === "string" ? (v as DatasetEntry) : undefined),
    });
    const neueste = new Map<string, DatasetEntry>();
    for (const e of rows) {
      const id = e.trace.id;
      const bisher = neueste.get(id);
      if (!bisher || e.ratedAt >= bisher.ratedAt) neueste.set(id, e);
    }
    return [...neueste.values()];
  }

  /** Welche Traces schon bewertet sind — Grundlage des Filters "nur unbewertete".
   *  Kein zweites Feld im Trace, kein Schreiben in die rohe Schicht. */
  async ratedIds(): Promise<Set<string>> {
    return new Set((await this.list()).map((e) => e.trace.id));
  }
}
