// vendored from obsidian-kit@0.178.0, src/apps/llm-lab/obsidian/export-record.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { Notice, type App } from "obsidian";
import { t } from "../../../kit/i18n";
import { localFileStamp } from "../../../kit/local-stamp";
import { createNote } from "../../../kit-obsidian/create-note";
import { recordMarkdown } from "../core/record-markdown";
import { createPiiRedactor } from "../core/redact-pii";
import type { TraceRecord } from "../core/types";

/** Eine Aufzeichnung als neue Notiz ablegen (im Ordner fuer neue Notizen) und oeffnen. Geschwaerzt wird wie im Datensatz: die Notiz verlaesst das
 *  Protokoll und reist mit dem Vault. */
export async function exportRecord(app: App, record: TraceRecord, customPiiTerms: string[]): Promise<void> {
  const safe = createPiiRedactor(customPiiTerms).record(record);
  const made = await createNote(app, {
    folder: app.fileManager.getNewFileParent(app.workspace.getActiveFile()?.path ?? "").path,
    name: `LLM Lab ${localFileStamp(new Date(safe.ts))} ${safe.plugin}`,
    content: recordMarkdown(safe),
    caller: "llm-lab",
    origin: "foreign",
  });
  if (!made.ok) {
    console.warn("LLM Lab: Aufzeichnung konnte nicht exportiert werden", made.message);
    new Notice(t("rate.exportFailed"));
    return;
  }
  new Notice(t("rate.exported", made.path));
  await app.workspace.getLeaf("tab").openFile(made.file);
}
