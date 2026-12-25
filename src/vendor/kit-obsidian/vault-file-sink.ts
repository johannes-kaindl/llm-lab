// vendored from obsidian-kit@0.169.0, src/obsidian/vault-file-sink.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** vault-file-sink — Dateien eines Plugins über Obsidians `DataAdapter` als schmaler Port: anhängen, auflisten, lesen, ersetzen, entfernen (Welle 41, Umzug llm-lab).
 *
 *  Vertrag: `vaultFileSink(adapter) → VaultFileSink`. Der Port wird in den reinen Kern injiziert; Tests laufen dort ohne Plattform mit einem Fake.
 *  - `append`/`write` legen fehlende Ordner an (auch tiefere); `append` allein tut das bei Obsidian nicht.
 *  - `append`/`write` werfen unter Windows bei einem Doppelpunkt im Pfad (`assertWritableName`); der Adapter meldete dort Erfolg, und der Inhalt wäre weg.
 *  - `list` liefert für einen Ordner, den es nicht gibt, eine leere Liste, `read` für eine Datei, die es nicht gibt, den leeren String: der erste Start ist kein Fehlerfall.
 *  - `list` nennt Dateiname und Größe in Bytes (0, wenn `stat` nichts liefert); Unterordner stehen nicht darin.
 *
 *  Herkunft: llm-lab `src/obsidian/vault_sink.ts`. */
import { Platform, type DataAdapter } from "obsidian";
import { ensureDir } from "../kit/ensure-dir";
import { baseName } from "../kit/rel-path";
import { assertWritableName, vaultDirname } from "../kit/vault-path";

export interface SinkFile {
  name: string;
  bytes: number;
}

export interface VaultFileSink {
  append(path: string, data: string): Promise<void>;
  list(dir: string): Promise<SinkFile[]>;
  remove(path: string): Promise<void>;
  /** Leerer String, wenn es die Datei nicht gibt. */
  read(path: string): Promise<string>;
  /** Ersetzt den Inhalt vollständig. */
  write(path: string, data: string): Promise<void>;
}

export function vaultFileSink(adapter: DataAdapter): VaultFileSink {
  return {
    async append(path, data) {
      assertWritableName(path, Platform.isWin);
      // vaultDirname: ein Pfad ohne Schrägstrich ergibt "", ensureDir legt dann nichts an.
      await ensureDir(adapter, vaultDirname(path));
      await adapter.append(path, data);
    },
    async list(dir) {
      if (!(await adapter.exists(dir))) return [];
      const listing = await adapter.list(dir);
      const files: SinkFile[] = [];
      for (const full of listing.files) {
        const stat = await adapter.stat(full);
        files.push({ name: baseName(full), bytes: stat?.size ?? 0 });
      }
      return files;
    },
    async read(path) {
      if (!(await adapter.exists(path))) return "";
      return adapter.read(path);
    },
    async write(path, data) {
      assertWritableName(path, Platform.isWin);
      await ensureDir(adapter, vaultDirname(path));
      await adapter.write(path, data);
    },
    async remove(path) {
      await adapter.remove(path);
    },
  };
}
