// vendored from obsidian-kit@0.149.0, src/apps/llm-lab/core/api.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { buildTraceRecord } from "./record";
import { LAB_API_VERSION, type LabApi, type LabLogInput } from "../../../kit-obsidian/lab-client";
import { shouldLog, type LabSettings } from "./settings";
import type { TraceStore } from "./trace-store";
import type { TraceExtras } from "./types";

/** Version des oeffentlichen Vertrags. Die Zahl und die Formen (`LabLogInput`, `LabStatus`, `LlmLabApi`) stehen seit dem Umzug ins Kit nur noch in
 *  `obsidian/lab-client` (die Konsumenten vendoren dieselbe Datei): eine Wahrheit fuer Anbieter und Konsument. Wird bei jeder brechenden Aenderung dort erhoeht;
 *  Konsumenten pruefen sie, bevor sie sich auf die Form verlassen.
 *  2 (2026-08-23): `secrets` und `contextPaths` auf LabLogInput.
 *  3 (2026-08-30): `promptTemplate` auf LabLogInput; `systemPromptHash` im Record
 *  entfaellt zugunsten von `promptTemplateHash`.
 *  4 (2026-09-03): `turnId` auf LabLogInput — klammert mehrere Aufrufe einer
 *  Nutzer-Handlung (Agent-Loop). Erheben muss diese Fassung, gruppieren darf spaeter. */
export const LLM_LAB_API_VERSION = LAB_API_VERSION;

export type { LabLogInput };
/** Was `log()` annimmt: der Vertrag v4 aus `lab-client` und seit Welle 46 additiv `params` und `toolCalls` (keine neue Version:
 *  ein aelteres Lab uebergeht die Felder, ein aelterer Melder laesst sie weg). */
export type LabRecordInput = LabLogInput & TraceExtras;
export type LabStatus = ReturnType<LabApi["status"]>;

/** Vertrag, den llm-lab anderen Obsidian-Plugins als `plugin.api` anbietet.
 *  Zugriff: `app.plugins.plugins["llm-lab"]?.api` (defensiv lesen). */
export interface LlmLabApi extends Readonly<Pick<LabApi, "apiVersion">> {
  status(): LabStatus;
  /** Gibt die vergebene Record-id SYNCHRON zurueck und schreibt intern asynchron.
   *  Ein `Promise<string>` zwaenge jeden Konsumenten, der die id fuer einen spaeteren
   *  Bewertungsknopf braucht, zu einem `await` mitten im Antwortpfad — genau die
   *  Kopplung, die "Telemetrie bremst nie" ausschliessen soll. */
  log(input: LabRecordInput): string;
}

export interface ApiDeps {
  store: () => TraceStore;
  settings: () => LabSettings;
  paused: () => boolean;
  secrets: () => string[];
  now: () => string;
  newId: () => string;
}

export function createLlmLabApi(deps: ApiDeps): LlmLabApi {
  return {
    apiVersion: LLM_LAB_API_VERSION,

    status(): LabStatus {
      return {
        apiVersion: LLM_LAB_API_VERSION,
        recording: deps.settings().enabled && !deps.paused(),
      };
    },

    log(input: LabRecordInput): string {
      // Die Zusage ist "log() wirft nie" — ein Konsument ruft synchron mitten in seinem
      // eigenen Streaming-Pfad auf und darf dabei nie reissen, auch nicht bei fehlerhaftem
      // Input. Die Garantie gehoert der Seite, die sie verspricht, nicht jedem Aufrufer
      // einzeln (Details zum Guard direkt unten im try-Block).
      const id = deps.newId();
      try {
        // Fail-closed vor der Store-Grenze: ein Konsument kommt ohne Typpruefung durch die
        // Plugin-Grenze, und ein Record mit kaputtem `messages` waere nicht nur Datenmuell —
        // `redactPii` arbeitet feldweise ueber `messages[]` und liefe an einem Nicht-Array
        // ins Leere, statt zu schwaerzen. Bis 2026-08-30 ergab sich dieselbe Wirkung
        // zufaellig daraus, dass `buildTraceRecord` `messages.find(...)` unbewacht las; seit
        // der Hash ueber `promptTemplate` laeuft, tut es das nicht mehr. Jetzt steht es da,
        // wo die Zusage lebt.
        if (!Array.isArray(input.messages)) {
          throw new TypeError("LLM Lab: log() erwartet messages als Array");
        }
        if (!shouldLog(input, deps.paused(), deps.settings())) return id;
        const settings = deps.settings();
        // `secrets` und `contextPaths` sind Steuerdaten DIESES Aufrufs, kein
        // Record-Inhalt — explizit heraustrennen, statt darauf zu vertrauen, dass
        // buildTraceRecord sie ohnehin ignoriert, weil es Feld fuer Feld baut. Ein
        // spaeteres `...input`-Spread im Builder waere sonst ein stiller Leak.
        // (`_contextPaths` wird nur herausgetrennt, nie gelesen.)
        const { secrets: aufrufSchluessel, contextPaths: _contextPaths, ...traceInput } = input;
        deps.store().write(buildTraceRecord({ ...traceInput, id, ts: deps.now() }), {
          // Vereinigen, nicht ersetzen: `deps.secrets()` ist die Stelle, an der spaeter
          // eine im Lab konfigurierte Schluesselliste andockt.
          secrets: [...deps.secrets(), ...(aufrufSchluessel ?? [])],
          redactPii: settings.redactPiiInTrace,
          piiTerms: settings.customPiiTerms,
        });
      } catch (e) {
        console.warn("LLM Lab: log() mit fehlerhaftem Input, nichts geschrieben", e);
      }
      return id;
    },
  };
}
