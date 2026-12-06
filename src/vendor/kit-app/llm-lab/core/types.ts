// vendored from obsidian-kit@0.136.0, src/apps/llm-lab/core/types.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface TraceRecord {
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
