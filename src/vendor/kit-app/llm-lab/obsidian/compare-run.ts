// vendored from obsidian-kit@0.166.0, src/apps/llm-lab/obsidian/compare-run.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Der eine Ort in LLM Lab, an dem Inhalte das Gerät verlassen: ein Vergleichslauf an genau den Endpunkt, den die Nachfrage genannt hat. */
import { errorMessage } from "../../../kit/error-message";
import type { LlmConnection } from "../../../kit-obsidian/llm-connection";
import { DROPPED_PARAMS, messagesFor, type TestCase, type Trial } from "../core/compare";

export interface Target {
  url: string;
  model: string;
}

export type TargetResult = { ok: true; target: Target } | { ok: false; reason: "no-endpoint" | "no-model"; detail: string };

/** Wohin ein Lauf ginge. Sendet keine Inhalte (höchstens eine Erreichbarkeits-Probe). */
export async function resolveTarget(connection: LlmConnection): Promise<TargetResult> {
  const source = await connection.resolve({ force: true });
  if (!source.config) return { ok: false, reason: "no-endpoint", detail: source.reason ?? "no-endpoint" };
  const model = source.sentModel || source.model;
  if (model === "") return { ok: false, reason: "no-model", detail: "no-model" };
  return { ok: true, target: { url: source.config.url, model } };
}

export interface RunRequest {
  connection: LlmConnection;
  target: Target;
  cases: readonly TestCase[];
  oldPrompt: string;
  newPrompt: string;
  signal: AbortSignal;
  onProgress(done: number, total: number): void;
  random?: () => number;
  /** Ob der Testfall noch besteht; vor jeder Anfrage gefragt (Löschen über CLI oder eine zweite Ansicht). */
  exists?: (testCase: TestCase) => Promise<boolean>;
}

export interface RunResult {
  trials: Trial[];
  /** Testfälle ohne vollständiges Antwortpaar. */
  failures: { testCase: TestCase; detail: string }[];
  /** Die Verbindung zeigte während des Laufs auf ein anderes Ziel als bestätigt: nichts davon wurde gesendet. */
  targetChanged: boolean;
  /** Inzwischen gelöschte Testfälle: nichts davon wurde danach gesendet. */
  gone: TestCase[];
}

class TargetChanged extends Error {}
class Gone extends Error {}

/** Nacheinander, je Testfall beide Fassungen in zufälliger Reihenfolge. Ein Abbruch beendet den Lauf; fertige Paare bleiben. */
export async function runComparison(req: RunRequest): Promise<RunResult> {
  const random = req.random ?? Math.random;
  const result: RunResult = { trials: [], failures: [], targetChanged: false, gone: [] };
  const total = req.cases.length * 2;
  let done = 0;

  const ask = async (testCase: TestCase, prompt: string): Promise<string> => {
    if (req.exists && !(await req.exists(testCase))) throw new Gone();
    if (req.signal.aborted) throw new Error("aborted");
    const params = testCase.params && Object.fromEntries(Object.entries(testCase.params).filter(([k]) => !DROPPED_PARAMS.has(k)));
    const answer = await req.connection.complete({
      buildMessages: (source) => {
        if (source.config?.url !== req.target.url || (source.sentModel || source.model) !== req.target.model) throw new TargetChanged();
        return messagesFor(testCase, prompt);
      },
    }, { signal: req.signal, notices: false, ...(params && Object.keys(params).length > 0 ? { overrides: params } : {}) });
    if (!answer.ok) throw new Error(`${answer.kind}: ${answer.detail}`);
    return answer.content;
  };

  for (const testCase of req.cases) {
    if (req.signal.aborted) break;
    const newFirst = random() < 0.5;
    const answers = { old: "", new: "" };
    try {
      for (const side of newFirst ? ["new", "old"] as const : ["old", "new"] as const) {
        req.onProgress(done, total);
        if (req.signal.aborted) return result;
        answers[side] = await ask(testCase, side === "new" ? req.newPrompt : req.oldPrompt);
        done++;
      }
    } catch (e) {
      if (req.signal.aborted) return result;
      if (e instanceof TargetChanged) return { ...result, targetChanged: true };
      if (e instanceof Gone) result.gone.push(testCase);
      else result.failures.push({ testCase, detail: errorMessage(e) });
      continue;
    }
    result.trials.push({ testCase, newOnLeft: random() < 0.5, oldAnswer: answers.old, newAnswer: answers.new });
  }
  req.onProgress(done, total);
  return result;
}
