// vendored from obsidian-kit@0.166.0, src/apps/llm-lab/core/testset-store.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import type { TraceSink } from "./trace-store";
import type { TestCase } from "./compare";
import type { ChatMessage } from "./types";
import { appendJsonl, parseJsonl, removeJsonlRows } from "../../../kit/jsonl";

const ROLES: ReadonlySet<unknown> = new Set(["system", "user", "assistant"]);
const isMessage = (m: unknown): m is ChatMessage => {
  const x = m as Partial<ChatMessage> | null;
  return ROLES.has(x?.role) && typeof x?.content === "string";
};

/** Der Testsatz von „Vergleichen“ (`testset.jsonl` neben `traces/`): überlebt die Rotation, verschwindet nur auf ausdrückliches Löschen,
 *  auch dann, wenn jemand die zugehörige Aufzeichnung löscht. */
export class TestsetStore {
  private tail: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly sink: TraceSink,
    private readonly baseDir: string,
  ) {}

  private path(): string {
    return `${this.baseDir}/testset.jsonl`;
  }

  private serialize<T>(job: () => Promise<T>): Promise<T> {
    const next = this.tail.then(job, job);
    this.tail = next.catch(() => undefined);
    return next;
  }

  private async read(): Promise<TestCase[]> {
    const { rows } = parseJsonl<TestCase>(await this.sink.read(this.path()), {
      accept: (v) => {
        const c = v as Partial<TestCase> | null;
        return typeof c?.id === "string" && Array.isArray(c.messages) && c.messages.length > 0 && c.messages.every(isMessage) ? (c as TestCase) : undefined;
      },
    });
    return [...new Map(rows.map((c) => [c.id, c])).values()];
  }

  list(): Promise<TestCase[]> {
    return this.serialize(() => this.read());
  }

  /** Hängt die Fälle an, deren id noch nicht im Satz steht. */
  add(cases: readonly TestCase[]): Promise<void> {
    return this.serialize(async () => {
      const known = new Set((await this.read()).map((c) => c.id));
      const fresh = cases.filter((c) => !known.has(c.id));
      if (fresh.length === 0) return;
      // Ohne Schluss-Zeilenumbruch (von Hand oder per Sync geschrieben) klebte die neue Zeile an der letzten.
      const raw = await this.sink.read(this.path());
      if (raw !== "" && !raw.endsWith("\n")) await this.sink.append(this.path(), "\n");
      await appendJsonl(this.sink, this.path(), fresh);
    });
  }

  private drop(match: (row: { id?: unknown; recordId?: unknown }) => boolean): Promise<void> {
    return this.serialize(async () => {
      const raw = await this.sink.read(this.path());
      const rest = removeJsonlRows(raw, (v) => v !== null && typeof v === "object" && match(v));
      if (rest.removed > 0) await this.sink.write(this.path(), rest.text);
    });
  }

  /** Löscht den ganzen Testsatz (Einstellungen „Testsatz löschen“). */
  clear(): Promise<void> {
    return this.serialize(async () => {
      if ((await this.sink.read(this.path())) !== "") await this.sink.remove(this.path());
    });
  }

  remove(id: string): Promise<void> {
    return this.drop((row) => row.id === id);
  }

  removeByRecord(recordId: string): Promise<void> {
    return this.drop((row) => row.recordId === recordId);
  }
}
