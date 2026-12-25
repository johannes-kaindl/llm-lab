// vendored from obsidian-kit@0.169.0, src/apps/llm-lab/core/compare.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** „Vergleichen“ (Stufe 1): zwei Prompt-Fassungen blind gegeneinander. Hier liegt alles ohne Obsidian: welche Aufzeichnungen sich wiederholen
 *  lassen, wie aus einem Testfall die Nachrichten je Fassung werden, welcher Zielrechner „ein anderer“ ist und was die Urteile ergeben. */
import { isLoopbackHost } from "../../../kit/loopback";
import type { ChatMessage, TraceParams, TraceRecord } from "./types";

/** Höchstens so viele Testfälle je Lauf; jeder wird zweimal gesendet (alte und neue Fassung). */
export const MAX_CASES = 10;

export interface TestCase {
  id: string;
  kind: "recording" | "own";
  /** Nur bei `recording`: Herkunft der Aufzeichnung. */
  plugin?: string;
  feature?: string;
  recordId?: string;
  originHost?: string;
  originDevice?: string;
  /** Die Prompt-Fassung, mit der die Aufzeichnung entstand, soweit gespeichert. */
  template?: string;
  messages: ChatMessage[];
  params?: TraceParams;
  createdAt: string;
}

/** Felder, die den Aufruf selbst bestimmen und deshalb nicht aus der Aufzeichnung übernommen werden. */
export const DROPPED_PARAMS: ReadonlySet<string> = new Set([
  "model", "models", "provider", "route", "transforms", "plugins", "preset", "fallbacks", "messages", "n", "stream", "stream_options",
  "tools", "tool_choice", "parallel_tool_calls", "functions", "function_call", "user", "metadata", "store", "service_tier",
  "web_search_options", "prediction", "modalities", "audio", "extra_body", "base_url", "api_key", "endpoint",
]);

const TOOL_FINISH = new Set(["tool_calls", "tool_use", "function_call"]);

/** Zeichen einer Werkzeug-Runde, auch wenn die Aufzeichnung mit `toolCalls` fehlt (rotiert, gelöscht, ausgeschlossen): das Modell wollte Werkzeuge,
 *  oder die Anfrage folgt auf deren Ergebnisse. Die Ergebnisse selbst stehen nicht in den Nachrichten (der Melder lässt `tool` weg), die Anfrage
 *  endet dann mit `assistant` oder enthält eine leere Antwort, die nur Werkzeuge rief. */
function usedTools(r: TraceRecord): boolean {
  const last: string | undefined = r.messages.at(-1)?.role;
  return !!r.toolCalls?.length
    || TOOL_FINISH.has(r.finishReason ?? "")
    || last === "assistant" || last === "tool"
    || r.messages.some((m) => m.role === "assistant" && m.content === "");
}

/** Aufzeichnungen, die sich wiederholen lassen: ohne Werkzeug-Runden (auch nicht an anderer Stelle derselben Nutzer-Handlung) und ohne Fehler. */
export function replayable(records: TraceRecord[]): TraceRecord[] {
  const toolTurns = new Set(records.flatMap((r) => (r.turnId && usedTools(r) ? [`${r.plugin} ${r.turnId}`] : [])));
  return records.filter((r) =>
    !usedTools(r)
    && r.error === undefined
    && r.messages.length > 0
    && !(r.turnId && toolTurns.has(`${r.plugin} ${r.turnId}`)));
}

export function caseFromRecord(record: TraceRecord, template: string | undefined, now: string): TestCase {
  const params = record.params && Object.fromEntries(Object.entries(record.params).filter(([k]) => !DROPPED_PARAMS.has(k)));
  return {
    id: `r-${record.id}`,
    kind: "recording",
    plugin: record.plugin,
    feature: record.feature,
    recordId: record.id,
    originHost: record.endpointHost,
    ...(record.originDevice ? { originDevice: record.originDevice } : {}),
    ...(template ? { template } : {}),
    messages: record.messages.map((m) => ({ role: m.role, content: m.content })),
    ...(params && Object.keys(params).length > 0 ? { params } : {}),
    createdAt: now,
  };
}

export function ownCase(question: string, id: string, now: string): TestCase {
  return { id, kind: "own", messages: [{ role: "user", content: question }], createdAt: now };
}

/** Ob sich in diesem Testfall nur der Prompt-Anteil tauschen lässt. Sonst wird die ganze System-Nachricht ersetzt. */
export function keepsContext(testCase: TestCase): boolean {
  const template = testCase.template;
  return testCase.kind === "own" || (!!template && testCase.messages.some((m) => m.content.includes(template)));
}

/** Die Nachrichten eines Testfalls mit `prompt`. Steht die aufgezeichnete Fassung in einer Nachricht, wird nur sie getauscht (Kontext bleibt);
 *  sonst ersetzt `prompt` die System-Nachricht, oder er wird als erste eingefügt. Ein leerer Prompt ergibt keine System-Nachricht. */
export function messagesFor(testCase: TestCase, prompt: string): ChatMessage[] {
  const messages = testCase.messages.map((m) => ({ ...m }));
  const template = testCase.template;
  const hit = template ? messages.find((m) => m.content.includes(template)) : undefined;
  if (template && hit) {
    hit.content = hit.content.replace(template, () => prompt);
    return messages;
  }
  const rest = messages.filter((m) => m.role !== "system");
  return prompt.trim() === "" ? rest : [{ role: "system", content: prompt }, ...rest];
}

function hostnameOf(host: string): string | null {
  try {
    return new URL(`http://${host}`).hostname.toLowerCase();
  } catch {
    return null;
  }
}

type Reach = "loopback" | "lan" | "public";

/** Was ein Hostname aus `URL.hostname` meint: diesen Rechner, einen im lokalen Netz (dieselbe Adresse ist in einem anderen Netz ein anderer Rechner)
 *  oder einen öffentlichen. Bewusst weiter als `isLoopbackHost`: hier führt jeder Zweifel zur Nachfrage, nicht zu einer Erlaubnis. */
function reachOf(hostname: string): Reach {
  let h = hostname.replace(/\.$/, "");
  const mapped = /^\[::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})\]$/.exec(h);
  if (mapped) {
    const [hi, lo] = [parseInt(mapped[1] ?? "0", 16), parseInt(mapped[2] ?? "0", 16)];
    h = [hi >> 8, hi & 255, lo >> 8, lo & 255].join(".");
  }
  if (isLoopbackHost(h) || h.endsWith(".localhost") || h === "0.0.0.0" || h === "[::]") return "loopback";
  const v4 = /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(h);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    if (a === 127) return "loopback";
    return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127)
      ? "lan" : "public";
  }
  return /^\[f[cd]|^\[fe[89ab]/.test(h) || h.endsWith(".local") ? "lan" : "public";
}

/** Die ursprünglichen Adressen der Aufzeichnungen, die bei `targetUrl` den Rechner wechseln würden (ohne Dopplungen). Eigene Fragen zählen nie.
 *  Gleicher Rechner heißt gleicher Hostname (der Port zählt nicht). Eine Loopback-Adresse meint das Gerät, das aufgezeichnet hat, eine
 *  LAN-Adresse das Netz, in dem es stand: beide gelten nur dann als derselbe Rechner, wenn die Aufzeichnung von diesem Gerät stammt (alle
 *  Loopback-Schreibweisen sind derselbe Rechner). Unbekanntes zählt immer als anderer Rechner. */
export function foreignOrigins(cases: readonly TestCase[], targetUrl: string, device: string | null): string[] {
  let target: string | null;
  try {
    target = new URL(targetUrl).hostname.toLowerCase();
  } catch {
    target = null;
  }
  const foreign = new Set<string>();
  for (const c of cases) {
    if (c.kind !== "recording") continue;
    const origin = c.originHost ? hostnameOf(c.originHost) : null;
    const known = origin !== null && c.originHost !== "unbekannt";
    let same = false;
    if (known && target !== null) {
      const [to, was] = [reachOf(target), reachOf(origin)];
      const sameHost = (to === "loopback" && was === "loopback") || origin.replace(/\.$/, "") === target.replace(/\.$/, "");
      same = sameHost && ((to === "public" && was === "public") || (device !== null && c.originDevice === device));
    }
    if (!same) foreign.add(c.originHost ?? "unbekannt");
  }
  return [...foreign];
}

export type Pick = "left" | "right" | "same";

export interface Trial {
  testCase: TestCase;
  /** Zufällige Seite der neuen Fassung; bis zur Auflösung zeigt das niemand an. */
  newOnLeft: boolean;
  oldAnswer: string;
  newAnswer: string;
  pick?: Pick;
}

export interface Outcome {
  newWins: number;
  oldWins: number;
  same: number;
  /** Wahrscheinlichkeit eines so ungleichen Ergebnisses durch Zufall (zweiseitiger Vorzeichentest, „gleich“ zählt nicht). */
  p: number;
  winner: "new" | "old" | "undecided";
}

const SIGNIFICANCE = 0.05;

/** Zweiseitiger Vorzeichentest mit p = 1/2: `2 · P(X ≤ min(a, b))`, höchstens 1. */
function signTestP(a: number, b: number): number {
  const n = a + b;
  let term = 1;
  let sum = 1;
  for (let k = 1; k <= Math.min(a, b); k++) {
    term = (term * (n - k + 1)) / k;
    sum += term;
  }
  return Math.min(1, (2 * sum) / 2 ** n);
}

export function outcomeOf(trials: readonly Trial[]): Outcome {
  let newWins = 0;
  let oldWins = 0;
  let same = 0;
  for (const t of trials) {
    if (t.pick === "same") same++;
    else if (t.pick) {
      if ((t.pick === "left") === t.newOnLeft) newWins++;
      else oldWins++;
    }
  }
  const p = newWins + oldWins === 0 ? 1 : signTestP(newWins, oldWins);
  const winner = p < SIGNIFICANCE ? (newWins > oldWins ? "new" : "old") : "undecided";
  return { newWins, oldWins, same, p, winner };
}
