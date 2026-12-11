// vendored from obsidian-kit@0.149.0, src/apps/llm-lab/core/trace-store.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import type { TraceRecord } from "./types";
import type { SinkFile, VaultFileSink } from "../../../kit-obsidian/vault-file-sink";
import { redactKeysInValue } from "../../../kit/redact";
import { errorMessage } from "../../../kit/error-message";
import { appendJsonl, removeJsonlRows } from "../../../kit/jsonl";
import { isDayFile, planRotation, type DayFile, type DayFileLimits } from "../../../kit/rotation";
import { redactPii } from "./redact-pii";

/** UTC-Folgetag als "YYYY-MM-DD" — Grundlage fuer den Mitternachts-Fallback in
 *  `removeRecord` (Befund M7). Reine Datumsarithmetik, kein `Date.now()`. */
function naechsterTag(tag: string): string {
  const d = new Date(`${tag}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** Der Datei-Port des Stores: die Schnittstelle aus dem Kit (`vault-file-sink`). Injiziert, damit der Store ohne Plattform-Laufzeit testbar ist. */
export type TraceSink = VaultFileSink;

/** Eine Datei im traces-Ordner und die beiden Grenzen aus den Einstellungen (Regel: code-kit `rotation`, nur Tagesdateien, nie die heutige). */
export type TraceFile = SinkFile & DayFile;
export type RotationLimits = DayFileLimits;

/** Was ein Rotationslauf entfernen wuerde. `files` zaehlt alle Eintraege des traces-Ordners, die die Regel ansieht. */
export interface RotationPlan {
  doomed: TraceFile[];
  files: number;
}

/** Was ein Rotationslauf getan hat. `error` steht, wenn er abgebrochen ist; `removed` nennt, was bis dahin weg war. */
export interface RotationResult {
  removed: string[];
  error?: string;
}

export interface WriteOptions {
  /** Endpunkt-Schluessel, die maskiert werden. Laeuft IMMER, auf jeder Schicht. */
  secrets?: string[];
  /** Zusaetzlich die PII-Redaktion ueber die Textfelder laufen lassen (strengere Politik). */
  redactPii?: boolean;
  /** Zusaetzliche Begriffe fuer die PII-Redaktion. Nur wirksam mit redactPii. */
  piiTerms?: string[];
}

/** Append-only JSONL-Log, eine Zeile je Aufruf.
 *
 *  Fehler werden geschluckt: der Aufruf, den wir protokollieren, ist stromaufwaerts
 *  bereits gelaufen — Telemetrie darf ihn nie nachtraeglich zu Fall bringen. */
export class TraceStore {
  constructor(
    private readonly sink: TraceSink,
    private readonly baseDir: string,
    /** Getter statt Wert: eine Aenderung an keepDays/maxBytes in den Einstellungen soll den
     *  naechsten Rotationslauf treffen, nicht erst einen Neustart. Passt zum Muster der
     *  anderen injizierten Abhaengigkeiten (`today` ist ebenfalls ein Getter). */
    private readonly limits: () => RotationLimits,
    private readonly today: () => string,
  ) {}

  private dir(): string {
    return `${this.baseDir}/traces`;
  }

  /** Alle Vorgaenge, die die Trace-Schicht veraendern, haengen an EINER Promise-Kette.
   *  Ohne sie ueberschreibt das zeilenweise Entfernen einen gleichzeitigen `append`
   *  — stiller Datenverlust, der schlimmste Fehler in einem Logging-System. */
  private tail: Promise<void> = Promise.resolve();

  /** Fehler brechen die Kette NICHT ab: ein gescheiterter Schreibvorgang darf den
   *  naechsten nicht mitreissen. Deshalb steht `job` in beiden Zweigen von `then`. */
  private serialize(job: () => Promise<void>): Promise<void> {
    this.tail = this.tail.then(job, job);
    return this.tail;
  }

  private readonly lauscher = new Set<() => void>();

  /** Meldet jede Aenderung am Bestand, NACHDEM sie auf der Platte steht: ein angehaengter Eintrag, ein
   *  geloeschter (auch ueber das CLI), eine Rotation, die Dateien entfernt hat. Fuer Ansichten, die sonst
   *  nur beim Oeffnen lesen (gemessen 2026-11-12: Bewerten-Ansicht zeigte 3 von 4 Zeilen, solange sie vor
   *  dem letzten Eintrag geoeffnet wurde; bis Welle 46 blieb eine per CLI geloeschte Zeile stehen). Gibt den Abbau zurueck. Ein werfender Lauscher stoert weder den Schreibvorgang
   *  noch die anderen — Telemetrie darf nie zu Fall bringen, was sie beobachtet. */
  onWritten(lauscher: () => void): () => void {
    this.lauscher.add(lauscher);
    return () => { this.lauscher.delete(lauscher); };
  }

  private meldeGeschrieben(): void {
    for (const l of [...this.lauscher]) {
      try { l(); } catch (e) { console.warn("LLM Lab: Lauscher des Trace-Stores gescheitert", e); }
    }
  }

  /** Fire-and-forget. Der Rueckgabetyp ist `void`, nicht `Promise<void>` — ein Aufrufer
   *  soll gar nicht erst in Versuchung kommen, darauf zu warten. */
  write(record: TraceRecord, opts?: WriteOptions): void {
    void this.writeNow(record, opts);
  }

  /** Dieselbe Arbeit, awaitbar — ausschliesslich fuer Tests.
   *
   *  Redaktionsreihenfolge: erst Schluessel-Maskierung (exakter String-Vergleich,
   *  laeuft immer), dann PII-Redaktion (Muster-Ersetzung ueber Textfelder, optional).
   *  Nicht "die haertere Zusage zuerst" — sondern: **wer exakt matcht, muss vor wem
   *  laeuft, der Muster umschreibt.** `redactPii`s PHONE-Muster ist ein blanker
   *  Ziffernlauf und trifft dabei auch auf die Ziffernfolge INNERHALB eines API-Schluessels;
   *  laeuft PII zuerst, zerreisst es den Schluessel in Fragmente, und die anschliessende
   *  exakte Suche von `redactKeysInValue` findet das Original-Literal nicht mehr — die
   *  Fragmente landen ungeschwaerzt auf der Platte. Umgekehrt ist unbedenklich: eine
   *  Muster-Ersetzung zerreisst nichts, was noch geschwaerzt werden muesste, denn nichts,
   *  was die Schluessel-Maskierung erzeugt (`••••`, `Bearer ••••`), matcht EMAIL/IBAN/
   *  PHONE/URLCRED. */
  async writeNow(record: TraceRecord, opts?: WriteOptions): Promise<void> {
    return this.serialize(async () => {
      try {
        const afterSecrets = redactKeysInValue(record, opts?.secrets ?? []);
        const safe = opts?.redactPii ? redactPii(afterSecrets, opts.piiTerms ?? []) : afterSecrets;
        await appendJsonl(this.sink, `${this.dir()}/${this.today()}.jsonl`, [safe]);
        this.meldeGeschrieben();
        await this.rotateNow();
      } catch (e) {
        console.warn("LLM Lab: Trace konnte nicht geschrieben werden", e);
      }
    });
  }

  /** Oeffentlich, damit ein Aufrufer (main.ts:onload) eine Rotation ausloesen kann, ohne
   *  zugleich etwas zu schreiben — sonst raeumt ein pausiertes oder ungenutztes Plugin
   *  nie etwas weg, egal wie kurz `keepDays` gesetzt ist. Fehler werden geschluckt, mit
   *  derselben Zusage wie bei `writeNow`: eine gescheiterte Rotation darf einen Aufrufer
   *  nie zu Fall bringen. */
  async rotate(): Promise<RotationResult> {
    let result: RotationResult = { removed: [] };
    await this.serialize(async () => { result = await this.rotateNow(); });
    return result;
  }

  /** Was `rotate()` jetzt entfernen wuerde, ohne etwas zu entfernen. Laeuft ueber dieselbe Kette, damit ein laufendes
   *  Schreiben nicht dazwischen gerat. Anders als `rotate()` wirft sie: ein Plan, der nicht lesen konnte, ist kein leerer Plan. */
  async planRotate(): Promise<RotationPlan> {
    let plan: RotationPlan = { doomed: [], files: 0 };
    let failure: { error: unknown } | undefined;
    await this.serialize(async () => {
      try {
        plan = await this.planNow();
      } catch (error) {
        failure = { error };
      }
    });
    if (failure) throw failure.error;
    return plan;
  }

  private async planNow(): Promise<RotationPlan> {
    const files = await this.sink.list(this.dir());
    const names = new Set(planRotation(files, this.limits(), this.today()));
    return { doomed: files.filter((f) => names.has(f.name)).sort((a, b) => a.name.localeCompare(b.name)), files: files.filter((f) => isDayFile(f.name)).length };
  }

  /** Die eigentliche Arbeit — NUR aufrufen, wenn man bereits in der Kette laeuft. */
  private async rotateNow(): Promise<RotationResult> {
    const removed: string[] = [];
    try {
      for (const { name } of (await this.planNow()).doomed) {
        await this.sink.remove(`${this.dir()}/${name}`);
        removed.push(name);
      }
      return { removed };
    } catch (e) {
      console.warn("LLM Lab: Rotation fehlgeschlagen", e);
      return { removed, error: errorMessage(e) };
    } finally {
      // Auch ein abgebrochener Lauf hat entfernt, was in `removed` steht.
      if (removed.length > 0) this.meldeGeschrieben();
    }
  }

  /** Entfernt genau eine Zeile aus der Tagesdatei. Laeuft ueber dieselbe Kette wie
   *  `append` — sonst geht ein gleichzeitiger Konsumenten-Aufruf verloren. */
  /** Liefert `true` nur bei tatsaechlichem Erfolg — fail-safe bleibt unangetastet (der
   *  Aufruf wirft weiterhin nie), aber ein Aufrufer wie `RatePanelHost.remove` bekommt
   *  jetzt einen echten Rueckkanal statt eines Erfolgs, der nur behauptet wird (Befund I4).
   *  `writeNow`/`write` bleiben bewusst bei `void` — ihre fire-and-forget-Zusage ist an
   *  anderer Stelle load-bearing (s. Kommentar dort) und wird hier nicht angetastet.
   *
   *  Befund M7 (Mitternachts-Kante): `day` kommt aus `record.ts` (Aufrufzeitpunkt), die
   *  Datei aber aus `this.today()` zum tatsaechlichen SCHREIBzeitpunkt — bei fire-and-forget
   *  koennen die beiden auseinanderfallen, wenn ein Record kurz vor Mitternacht geloggt und
   *  erst danach angehaengt wird. Ohne Fallback wuerde die Vortagsdatei unveraendert
   *  zurueckgeschrieben (kein Treffer, aber auch kein Fehler) und `ok` faelschlich `true`
   *  bleiben, obwohl der Record unangetastet in der Folgetagsdatei steht. Der Suchraum ist
   *  bewusst auf `day` und `day+1` begrenzt: `today()` liegt nie VOR dem Aufrufzeitpunkt. */
  async removeRecord(day: string, id: string): Promise<boolean> {
    let ok = false;
    await this.serialize(async () => {
      for (const kandidat of [day, naechsterTag(day)]) {
        try {
          const pfad = `${this.dir()}/${kandidat}.jsonl`;
          const roh = await this.sink.read(pfad);
          if (roh === "") continue;
          // Gefiltert werden die ROHEN Zeilen: eine unlesbare bleibt stehen (und eine leere), denn stilles
          // Wegwerfen waere genau der Datenverlust, den diese Kette verhindern soll.
          const ohne = removeJsonlRows(roh, (v) => (v as { id?: unknown } | null)?.id === id);
          if (ohne.removed === 0) continue;
          await this.sink.write(pfad, ohne.text);
          ok = true;
          this.meldeGeschrieben();
          break;
        } catch (e) {
          console.warn("LLM Lab: Record konnte nicht entfernt werden", e);
          ok = false;
          break;
        }
      }
    });
    return ok;
  }
}
