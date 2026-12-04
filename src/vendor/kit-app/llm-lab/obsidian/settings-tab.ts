// vendored from obsidian-kit@0.122.0, src/apps/llm-lab/obsidian/settings-tab.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { App, PluginSettingTab, type Plugin, type SettingDefinitionItem } from "obsidian";
import { getLang, t } from "../../../kit/i18n";
import { helpSettingDefinitionFor } from "../../../kit-obsidian/help-setting";
import { statusBarEnabled, statusBarSettingDefinition } from "../../../kit-obsidian/status-bar-item";
import type { LabSettings } from "../core/settings";
import { parseNumeric } from "../../../kit/num";
import { splitList } from "../../../kit/split-list";

/** Was der Tab vom Ablauf braucht (`LlmLabApp` erfuellt es). */
export interface SettingsTabHost {
  plugin: Plugin;
  settings: LabSettings;
  saveSettings(): Promise<void>;
  setStatusBarVisible(on: boolean): Promise<void>;
}

const BYTES_PER_MB = 1024 * 1024;

/** Textarea → Zeilenliste: eine Kennung/ein Begriff je Zeile, Leerzeilen und Randweissraum weg (Kit `splitList`). Umkehrung von `list.join("\n")` beim Anzeigen. */
function parseLines(value: unknown): string[] {
  return splitList(String(value), "\n");
}

/** Eine positive Zahl, sonst `null` — die Bedingung, unter der `keepDays`/`maxBytes`
 *  ueberhaupt sinnvoll sind (0 Tage hiesse „sofort loeschen", negativ ist unsinnig). */
function positiveNumber(value: unknown): number | null {
  const n = parseNumeric(value);
  return n !== null && n > 0 ? n : null;
}

/**
 * Deklarativer Settings-Tab: `getSettingDefinitions()` IST die Struktur — Obsidian rendert daraus
 * selbst und nimmt die Zeilen in seine Einstellungs-Suche auf. Ein `display()` gibt es nicht
 * (Floor 1.15.1: der Host ruft es bei nichtleerer Liste nie).
 */
export class LabSettingTab extends PluginSettingTab {
  constructor(
    app: App,
    private readonly host: SettingsTabHost,
  ) {
    super(app, host.plugin);
  }

  getControlValue(key: string): unknown {
    const s = this.host.settings;
    switch (key as keyof LabSettings) {
      case "enabled":
        return s.enabled;
      case "keepDays":
        return s.keepDays;
      // Gespeichert wird in Bytes, angezeigt in MB — die Zeile heisst „(MB)".
      case "maxBytes":
        return s.maxBytes / BYTES_PER_MB;
      case "excludedFeatures":
        return s.excludedFeatures.join("\n");
      case "excludedFolders":
        return s.excludedFolders.join("\n");
      case "strictFolderExclusion":
        return s.strictFolderExclusion;
      case "redactPiiInTrace":
        return s.redactPiiInTrace;
      case "customPiiTerms":
        return s.customPiiTerms.join("\n");
      default:
        return undefined;
    }
  }

  async setControlValue(key: string, value: unknown): Promise<void> {
    const s = this.host.settings;
    switch (key as keyof LabSettings) {
      case "enabled":
        s.enabled = Boolean(value);
        break;
      // Die Zahl-Pruefung steht HIER und nicht nur in `validate`: `validate` ist die Anzeige im
      // Feld, die Wache am Schreibweg verhindert `NaN` in den Einstellungen fuer jeden Aufrufer.
      case "keepDays": {
        const n = positiveNumber(value);
        if (n === null) return;
        s.keepDays = n;
        break;
      }
      case "maxBytes": {
        const n = positiveNumber(value);
        if (n === null) return;
        s.maxBytes = n * BYTES_PER_MB;
        break;
      }
      case "excludedFeatures":
        s.excludedFeatures = parseLines(value);
        break;
      case "excludedFolders":
        s.excludedFolders = parseLines(value);
        break;
      case "strictFolderExclusion":
        s.strictFolderExclusion = Boolean(value);
        break;
      case "redactPiiInTrace":
        s.redactPiiInTrace = Boolean(value);
        break;
      case "customPiiTerms":
        s.customPiiTerms = parseLines(value);
        break;
      default:
        return;
    }
    await this.host.saveSettings();
  }

  getSettingDefinitions(): SettingDefinitionItem[] {
    const positive = (v: number): string | void =>
      positiveNumber(v) !== null ? undefined : t("settings.positiveNumber");

    return [
      // UI-STANDARD §8 „Hilfe-Zeile": als erstes Element, vor jeder Überschrift.
      helpSettingDefinitionFor({ repo: "llm-lab", lang: getLang() }),
      {
        name: t("settings.enabled.name"),
        desc: t("settings.enabled.desc"),
        control: { type: "toggle", key: "enabled" },
      },
      statusBarSettingDefinition({
        value: statusBarEnabled(this.host.settings.showStatusBar),
        strings: { lang: getLang() },
        onChange: (v) => this.host.setStatusBarVisible(v),
      }),
      {
        name: t("settings.keepDays.name"),
        control: { type: "number", key: "keepDays", validate: positive },
      },
      {
        name: t("settings.maxBytes.name"),
        control: { type: "number", key: "maxBytes", validate: positive },
      },
      {
        name: t("settings.excluded.name"),
        desc: t("settings.excluded.desc"),
        control: { type: "textarea", key: "excludedFeatures" },
      },
      {
        name: t("settings.excludedFolders.name"),
        desc: t("settings.excludedFolders.desc"),
        control: { type: "textarea", key: "excludedFolders" },
      },
      // Steht UNTER der Liste, nicht darueber: dieser Schalter ist ihr Modifikator,
      // nicht ihr Aktivator — anders als redactPiiInTrace, das VOR customPiiTerms
      // stehen muss, weil es dessen einziger Aktivator ist.
      {
        name: t("settings.strictFolders.name"),
        desc: t("settings.strictFolders.desc"),
        control: { type: "toggle", key: "strictFolderExclusion" },
      },
      // Muss VOR customPiiTerms stehen: es ist der einzige Aktivator dieses Felds
      // (WriteOptions.piiTerms wirkt nur mit redactPii:true) und ist per Default aus —
      // sonst tippt jemand einen Klientennamen ins Feld darunter und bekommt weder
      // Maskierung noch einen Hinweis, dass gerade nichts maskiert wird.
      {
        name: t("settings.redactTrace.name"),
        desc: t("settings.redactTrace.desc"),
        control: { type: "toggle", key: "redactPiiInTrace" },
      },
      {
        name: t("settings.customPii.name"),
        desc: t("settings.customPii.desc"),
        control: { type: "textarea", key: "customPiiTerms" },
      },
      // Die folgenden Zeilen tragen KEINEN Regler und sind trotzdem als `render`-Hatch
      // gebaut, nicht als reine name/desc-Definition: eine Zeile ohne Control
      // ueberspringt der native Renderer stillschweigend. (Belegt an yijing-oracle
      // 2026-08-16.)
      //
      // Inhaltlich verbindlich: sagt, WO die Daten liegen (im Vault, Sync/Backup ist
      // Sache der eigenen Konfiguration) — kein Nebensatz, eine eigene Zeile.
      {
        name: t("settings.location.name"),
        render: (setting) => {
          setting.setDesc(
            t(
              "settings.location.desc",
              this.host.plugin.manifest.dir ?? `${this.app.vault.configDir}/plugins/${this.host.plugin.manifest.id}`,
            ),
          );
        },
      },
      // Inhaltlich verbindlich: was die Maskierung findet UND was nicht — soll keine
      // falsche Sicherheit erzeugen, deshalb sichtbar im Tab statt in einer
      // Beschreibung untergemischt.
      // Die Zeile trug bis 2026-08-23 gar keine Ueberschrift (ein blosses <p>). Das
      // deklarative Modell verlangt einen `name` — was hier ein Gewinn ist: mit
      // Ueberschrift ist der Hinweis auch ueber die Einstellungs-Suche zu finden.
      {
        name: t("settings.redactionLimits.name"),
        render: (setting) => {
          setting.setDesc(t("settings.redactionLimits"));
        },
      },
      // Dritte inhaltlich verbindliche Zeile, gleiche Bauart wie die beiden darueber:
      // benennt die GRENZE des Ordner-Filters. Er greift nur bei Aufrufen, deren
      // Plugin Pfade meldet — wer das nicht weiss, haelt den Ausschluss fuer eine
      // Zusage ueber alle Plugins hinweg.
      {
        name: t("settings.folderFilterLimits.name"),
        render: (setting) => {
          setting.setDesc(t("settings.folderFilterLimits"));
        },
      },
    ];
  }
}
