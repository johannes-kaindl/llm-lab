// vendored from obsidian-kit@0.173.0, src/apps/llm-lab/core/settings.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { filesystemPath, isInFolder } from "../../../kit/folder-scope";
import { mergeSettings } from "../../../kit/settings";
import type { EndpointConfig } from "../../../kit/endpoint_config";
import { sanitizeChoice, type EndpointChoice } from "../../../kit/endpoint-source";
import type { RequestSettings } from "../../../kit/sampling-profiles";

export interface LabSettings {
  enabled: boolean;
  keepDays: number;
  maxBytes: number;
  /** Feature-Kennungen, die nie mitgeschrieben werden (z.B. der Endpunkt-Testknopf). */
  excludedFeatures: string[];
  /** Manifest-ids der Plugins, deren Aufrufe nicht mitgeschrieben werden (Schalter je Plugin). Vorhandene Aufzeichnungen bleiben. */
  excludedPlugins: string[];
  /** Zusaetzliche Zeichenketten, die als PII behandelt werden. */
  customPiiTerms: string[];
  /** Strengere Politik: schon den rohen Trace PII-redigieren. Standard aus —
   *  das Debugging braucht, was wirklich gesendet wurde. */
  redactPiiInTrace: boolean;
  /** Vault-Ordner, deren Notizen nie protokolliert werden. Vergleich nach der Lesart des strengsten
   *  Dateisystems mit Ordnergrenze — greift nur bei Aufrufen, deren Plugin `contextPaths` oder `promptPaths` mitliefert. */
  excludedFolders: string[];
  /** true: ein einziger ausgeschlossener Pfad verhindert den Record (Default).
   *  false: nur wenn ALLE beteiligten Notizen ausgeschlossen sind; Notizen im System-Prompt zaehlen dann nur ohne andere (`pathsExcluded`). */
  strictFolderExclusion: boolean;
  /** Eintrag in der Statusleiste (Standard an; UI-STANDARD § 8). */
  showStatusBar: boolean;
  /** Reiter „Vergleichen“. Aus (Standard) heisst: kein Reiter, kein Netzzugriff, keine Prompt-Texte. */
  compareEnabled: boolean;
  /** Lokale Endpunkt-Liste, nur ohne LLM Endpoint Manager benutzt. */
  compareEndpoints: EndpointConfig[];
  compareChoice: EndpointChoice;
  compareRequest?: RequestSettings;
}

/** MB zur Basis 1000 wie die Groessenanzeige (code-kit `formatBytes`): die eine Stelle fuer Einstellungen und CLI. */
export const BYTES_PER_MB = 1000 * 1000;

export const DEFAULT_SETTINGS: LabSettings = {
  enabled: true,
  keepDays: 7,
  maxBytes: 20 * BYTES_PER_MB,
  excludedFeatures: ["settings-probe"],
  excludedPlugins: [],
  customPiiTerms: [],
  redactPiiInTrace: false,
  excludedFolders: [],
  strictFolderExclusion: true,
  showStatusBar: true,
  compareEnabled: false,
  compareEndpoints: [],
  compareChoice: {},
};

/** Nach einem Neubeginn mit Standardwerten: Aufbewahrung und ausgeschlossene Ordner sind verloren. Nichts wird mitgeschrieben, und beide Grenzen liegen so hoch, dass keine vorhandene Aufzeichnung darunter fällt.
 *  Hohe Zahlen statt eines eigenen Merkers: man sieht sie in den Einstellungen, und auch eine ältere Version auf einem anderen Gerät löscht damit nichts. */
export const AFTER_START_OVER = { enabled: false, keepDays: 3650, maxBytes: 100_000 * BYTES_PER_MB } satisfies Partial<LabSettings>;

/** Die gespeicherten Daten als Settings: Defaults darunter (Kit `mergeSettings`, Listen des Defaults werden kopiert), ein Schluessel, der in einer alten `data.json` fehlt, bekommt seinen Standard (die Statusleiste
 *  startet an, ein gespeichertes `false` bleibt aus); `showStatusBar` gilt nur als Boolean. */
export function loadLabSettings(raw: unknown): LabSettings {
  // Kein `validateSettings`: das verwirft unbekannte Schlüssel, ein Stand einer neueren Version (Sync) verlöre sie beim nächsten Speichern. Typfalsche Werte sind hier nur für die unten genannten Felder geprüft.
  const merged = mergeSettings(DEFAULT_SETTINGS, raw);
  // Die frühere Vorgabe (20 MiB) stünde im MB-Feld als 20.97: nur genau dieser unberührte Wert wird zur neuen Vorgabe, jeder andere bleibt.
  if (merged.maxBytes === 20 * 1024 * 1024) merged.maxBytes = DEFAULT_SETTINGS.maxBytes;
  const excludedPlugins: unknown = merged.excludedPlugins;
  merged.excludedPlugins = Array.isArray(excludedPlugins) ? excludedPlugins.filter((id): id is string => typeof id === "string") : [];
  return { ...merged, compareEnabled: merged.compareEnabled === true, compareChoice: sanitizeChoice(merged.compareChoice), showStatusBar: typeof merged.showStatusBar === "boolean" ? merged.showStatusBar : DEFAULT_SETTINGS.showStatusBar };
}

const isPathList = (v: unknown): v is string[] => Array.isArray(v);

/** Entscheidet, ob die beteiligten Notizen einen Record verhindern.
 *
 *  **fail-open, wenn keine Pfade kommen.** Fail-closed hiesse: sobald ein Ordner
 *  ausgeschlossen ist, verstummt jeder Konsument, der noch keine Pfade liefert.
 *  Der Preis ist eine Zusage mit Grenze — die steht deshalb im Settings-Tab.
 *
 *  **fail-closed, wenn etwas kommt, das keine Liste ist.** Der Aufruf stammt aus einem fremden Plugin, ohne Typprüfung: Ein einzelner Text nennt vielleicht genau die Notiz, die
 *  ausgeschlossen ist, und zerfiele beim Vergleich in Buchstaben. `null` zählt wie ein fehlendes Feld.
 *
 *  `promptPaths` (Notizen im System-Prompt) sind bei fast jedem Aufruf dabei. Zählten sie im nicht strengen Fall wie `paths`, würde eine offene
 *  Gedächtnis-Notiz ein Gespräch über eine private Notiz zur Aufzeichnung freigeben. Neben `paths` können sie deshalb nur ausschließen, nie freigeben; ohne `paths` entscheiden sie allein. */
export function pathsExcluded(paths: string[] | undefined, s: LabSettings, promptPaths?: string[]): boolean {
  // Die Ordner-Einstellung wird HIER getrimmt (das Kit trimmt nicht: sonst schlösse „Privat “ still nichts mehr aus), leere Zeilen fliegen raus,
  // BEVOR verglichen wird: ein leerer String wäre als Präfix auf jedem Pfad wahr und machte aus einem Tippfehler ein stummes Plugin.
  const folders = s.excludedFolders.map((f) => f.trim()).filter((f) => f.length > 0);
  if (folders.length === 0) return false;
  const context: unknown = paths ?? [];
  const prompt: unknown = promptPaths ?? [];
  if (!isPathList(context) || !isPathList(prompt)) return true;

  // Datenschutzgrenze: ein ausgeschlossener Ordner BEWACHT, also die Lesart des strengsten Dateisystems (Kit `folder-scope`): Leerraum und Punkt am
  // Segmentende, `:`-Suffix und Groß-/Kleinschreibung ändern nicht, welcher Ordner gemeint ist. `self`: der Ordner selbst zählt als ausgeschlossen.
  // Fail-closed bei Unlesbarem: ein Pfad mit `..` oder NUL liegt für das Kit „in keinem Ordner“, das hieße hier: wird mitgeschrieben. Für eine
  // Datenschutzgrenze ist das die falsche Richtung, also gilt er als ausgeschlossen. Randweißraum wird wie früher getrimmt (Pfade kommen aus fremden Plugins).
  const trifft = (roh: string): boolean => {
    const p = roh.trim();
    if (filesystemPath(p) === null) return true;
    return folders.some((f) => isInFolder(p, f, { self: true, reading: "filesystem" }));
  };
  if (s.strictFolderExclusion) return [...context, ...prompt].some(trifft);
  const deciding = context.length > 0 ? context : prompt;
  return deciding.length > 0 && deciding.every(trifft);
}

/** Was fuer die Ja/Nein-Entscheidung gebraucht wird — bewusst nicht der ganze
 *  `LabLogInput`: die Entscheidung gehoert in den obsidian-freien Kern. */
export interface LogDecisionInput {
  feature: string;
  plugin?: string;
  contextPaths?: string[];
  promptPaths?: string[];
}

/** `paused` ist Sitzungszustand, keine Einstellung: die Pause soll beim naechsten Start
 *  von selbst enden, damit niemand wochenlang stumm mitlaeuft, ohne es zu merken.
 *
 *  Beide Ausschlussarten stehen bewusst in EINER Funktion. Zwei getrennte, die jeder
 *  Aufrufer selbst kombinieren muss, sind die Fehlerklasse, bei der eine Schicht
 *  spaeter vergessen wird. Auswertung kurzschliessend in dieser Reihenfolge:
 *  enabled → paused → Plugin → feature → Pfade. */
export function shouldLog(input: LogDecisionInput, paused: boolean, s: LabSettings): boolean {
  if (!s.enabled || paused) return false;
  if (input.plugin !== undefined && s.excludedPlugins.includes(input.plugin)) return false;
  if (s.excludedFeatures.includes(input.feature)) return false;
  return !pathsExcluded(input.contextPaths, s, input.promptPaths);
}
