// vendored from obsidian-kit@0.149.0, src/apps/llm-lab/core/redact-pii.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** PII-Redaktion fuer TraceRecords: dünner Mantel um den Kit-Redaktor.
 *
 *  Die Muster, die Reihenfolge (EMAIL, IBAN, PHONE, URLCRED, dann eigene Begriffe), die
 *  record-weit konsistente Nummerierung (`[EMAIL_1]`) und die Zusage "dieselbe Adresse = derselbe
 *  Platzhalter in Prompt, Antwort und Korrekturtext" liegen in code-kit `redact`
 *  (`createPiiRedactor`; urspruenglich diese Datei). Hier bleibt, was einen plugin-eigenen Typ
 *  traegt: welche Felder eines TraceRecord Text sind.
 *
 *  Vor den PII-Mustern laufen die Geheimnis-Regeln des Kits (`SECRET_REDACT_RULES`): ein Schluessel,
 *  den jemand in einen Prompt eingefuegt hat, steht in keiner Token-Liste und bliebe sonst im Klartext.
 *
 *  Laeuft NUR ueber die text-tragenden Felder (messages[].content, response.content,
 *  response.reasoning, error, die Textwerte in params, toolCalls[].arguments und .result)
 *  — nie ueber den gesamten serialisierten Record. Metadaten wie `ts`,
 *  `latencyMs`, `model` oder `endpointHost` sind Zifferngruppen bzw. Bezeichner, die das
 *  PHONE-Muster faelschlich traefe und dabei den Record unbemerkt beschaedigen wuerde. */

import { createPiiRedactor as createKitPiiRedactor, redactText } from "../../../kit/redact";
import { isRecord } from "../../../kit/is-record";
import type { TraceParams, TraceRecord } from "./types";

/** Jeden Textwert in einem JSON-Wert ersetzen; Zahlen (`seed`) bleiben, das PHONE-Muster traefe sie sonst. */
function mapTexts(value: unknown, redact: (s: string) => string): unknown {
  if (typeof value === "string") return redact(value);
  if (Array.isArray(value)) return value.map((v) => mapTexts(v, redact));
  if (!isRecord(value)) return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, mapTexts(v, redact)]));
}

export interface PiiRedactor {
  /** Redigiert die Textfelder eines Records. */
  record(r: TraceRecord): TraceRecord;
  /** Redigiert einen einzelnen Text mit DEMSELBEN Zaehler — fuer Felder, die nicht
   *  Teil des Records sind (Korrekturtext, Notiz einer Bewertung). */
  text(s: string): string;
}

/** Ein Redaktor mit EINEM Platzhalter-Zaehler ueber alles, was durch ihn laeuft. */
export function createPiiRedactor(extra: string[]): PiiRedactor {
  const kit = createKitPiiRedactor({ extra });
  // Erst die Muster-Geheimnisse des Kits (Schluessel, Tokens, Bearer, PEM; sie stehen in keiner
  // Token-Liste), dann die PII-Muster mit ihrer record-weiten Nummerierung. Die Reihenfolge ist
  // gleichgueltig fuer die Nummern: die Geheimnis-Platzhalter tragen keine.
  const redact = (t: string): string => kit.text(redactText(t).text);
  return {
    text: redact,
    record: (record) => ({
      ...record,
      messages: record.messages.map((m) => ({ ...m, content: redact(m.content) })),
      response: {
        ...record.response,
        content: redact(record.response.content),
        ...(record.response.reasoning !== undefined
          ? { reasoning: redact(record.response.reasoning) }
          : {}),
      },
      ...(record.error !== undefined ? { error: redact(record.error) } : {}),
      ...(record.params !== undefined ? { params: mapTexts(record.params, redact) as TraceParams } : {}),
      ...(record.toolCalls !== undefined
        ? {
            toolCalls: record.toolCalls.map((c) => ({
              ...c,
              ...(c.arguments !== undefined ? { arguments: redact(c.arguments) } : {}),
              ...(c.result !== undefined ? { result: redact(c.result) } : {}),
            })),
          }
        : {}),
    }),
  };
}

/** Unveraenderte Fassade — `TraceStore.writeNow` und alle bestehenden Tests haengen daran. */
export function redactPii(record: TraceRecord, extra: string[]): TraceRecord {
  return createPiiRedactor(extra).record(record);
}
