// vendored from obsidian-kit@0.149.0, src/apps/llm-lab/core/types.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

/** Anfrage-Parameter, wie der Melder sie an den Endpunkt geschickt hat (Sampling und Verwandtes, z.B. `temperature`, `max_tokens`,
 *  `chat_template_kwargs`): JSON-Werte unter den Namen der Anfrage. Werte unter geheim klingenden Namen werden beim Bauen geschwaerzt. */
export type TraceParams = Record<string, unknown>;

/** Ein Werkzeug-Aufruf des Modells samt dem, was das Werkzeug zurueckgab. So vertraulich wie die Nachrichten. */
export interface TraceToolCall {
  name: string;
  /** Die Argumente als Text (meist JSON, wie das Modell sie geschrieben hat). */
  arguments?: string;
  /** Das Ergebnis als Text; fehlt, solange es keines gibt. */
  result?: string;
  /** Das Werkzeug ist gescheitert; `result` traegt dann die Fehlermeldung. */
  failed?: boolean;
}

/** Was ein Melder seit Welle 46 zusaetzlich mitgeben kann. Beides optional: alte Melder und alte Aufzeichnungen bleiben gueltig. */
export interface TraceExtras {
  params?: TraceParams;
  toolCalls?: TraceToolCall[];
}

export interface TraceRecord extends TraceExtras {
  id: string;
  ts: string;
  /** manifest-id des aufrufenden Plugins, z.B. "vault-retrieval". */
  plugin: string;
  /** Trennschaerfe der Auswertung: "chat" | "reformat:table-to-list" | "smart-apply" | ... */
  feature: string;
  model: string;
  /** NUR Host und Port. Pfad und Query koennen Schluessel tragen. */
  endpointHost: string;
  /** FNV-1a ueber den STABILEN Anteil des System-Prompts, den der Aufrufer meldet
   *  (`promptTemplate`) — identifiziert eine Prompt-FASSUNG, nicht einen Aufruf.
   *  Fehlt, wenn der Aufrufer nichts gemeldet hat. Bewusst kein Rueckfall auf die
   *  ganze System-Nachricht: die traegt je nach Pfad Retrieval-Kontext oder eine
   *  Nutzereingabe, und ein Hash darueber gruppiert nichts. */
  promptTemplateHash?: string;
  /** Klammert mehrere Aufrufe, die zu EINER Nutzer-Handlung gehoeren (Agent-Loop mit
   *  Tool-Calls). Nur der Konsument kennt diese Zusammengehoerigkeit — aus Zeitnaehe
   *  laesst sie sich nur raten. Fehlt, wenn der Aufrufer nichts meldet. */
  turnId?: string;
  messages: ChatMessage[];
  response: { content: string; reasoning?: string };
  finishReason?: string;
  latencyMs: number;
  /** Zeit bis zum ersten Token — erklaert "gefuehlt langsam" getrennt von der Gesamtdauer. */
  ttftMs?: number;
  error?: string;
}
