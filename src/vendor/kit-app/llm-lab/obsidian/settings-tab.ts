// vendored from obsidian-kit@0.145.0, src/apps/llm-lab/obsidian/settings-tab.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { App, PluginSettingTab, type Plugin, type SettingDefinitionItem } from "obsidian";
import { getLang, t } from "../../../kit/i18n";
import { statusBarEnabled, statusBarSettingDefinition } from "../../../kit-obsidian/status-bar-item";
import { lineListSettingDefinition } from "../../../kit-obsidian/line-list-setting";
import { installSettingsOverviewRefresh, settingsOverviewDefinitions, type SettingsArea } from "../../../kit-obsidian/settings-overview";
import { DEFAULT_SETTINGS, type LabSettings } from "../core/settings";
import { parseNumeric } from "../../../kit/num";

/** Was der Tab vom Ablauf braucht (`LlmLabApp` erfuellt es). */
export interface SettingsTabHost {
  plugin: Plugin;
  settings: LabSettings;
  saveSettings(): Promise<void>;
  setStatusBarVisible(on: boolean): Promise<void>;
}

const BYTES_PER_MB = 1024 * 1024;

/** Eine positive Zahl, sonst `null` — die Bedingung, unter der `keepDays`/`maxBytes`
 *  ueberhaupt sinnvoll sind (0 Tage hiesse „sofort loeschen", negativ ist unsinnig). */
function positiveNumber(value: unknown): number | null {
  const n = parseNumeric(value);
  return n !== null && n > 0 ? n : null;
}

/**
 * Deklarativer Settings-Tab: `getSettingDefinitions()` IST die Struktur — Obsidian rendert daraus
 * selbst und nimmt die Zeilen in seine Einstellungs-Suche auf. Ein `display()` gibt es nicht
 * (Floor 1.15.1: der Host ruft es bei nichtleerer Liste nie). Die Seite baut die Kit-Übersicht
 * (`settings-overview`): Fachbereiche „Mitschreiben“ und „Datenschutz“, dann fest Ablage und Darstellung
 * (zwölf Zeilen: Abschnitte, keine Unterseiten). K1: die drei Listen sind Kit-Zeilenlisten (ein Eintrag je Zeile).
 */
export class LabSettingTab extends PluginSettingTab {
  constructor(
    app: App,
    private readonly host: SettingsTabHost,
  ) {
    super(app, host.plugin);
    installSettingsOverviewRefresh(this, () => this.areas());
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
      case "strictFolderExclusion":
        return s.strictFolderExclusion;
      case "redactPiiInTrace":
        return s.redactPiiInTrace;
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
      case "strictFolderExclusion":
        s.strictFolderExclusion = Boolean(value);
        break;
      case "redactPiiInTrace":
        s.redactPiiInTrace = Boolean(value);
        break;
      default:
        return;
    }
    await this.host.saveSettings();
  }

  /** Eine Kit-Zeilenliste über einem Listenfeld der Einstellungen (einen Eintrag je Zeile, gespeichert beim Verlassen). */
  private list(key: "excludedFeatures" | "excludedFolders" | "customPiiTerms", name: string, desc: string): SettingDefinitionItem {
    return lineListSettingDefinition({
      name, desc, lang: getLang(),
      value: () => this.host.settings[key].join("\n"),
      onChange: async (_text, entries) => {
        this.host.settings[key] = entries;
        await this.host.saveSettings();
      },
    });
  }

  /** Die Zeilen nach Bereichen. Die drei Hinweiszeilen (Ort der Daten, Grenzen der Maskierung, Grenzen des Ordner-Filters) stehen bei dem, wovon sie handeln. */
  private areas(): SettingsArea[] {
    const positive = (v: number): string | void =>
      positiveNumber(v) !== null ? undefined : t("settings.positiveNumber");
    // Zeilen ohne Regler bleiben `render`-Hatches, nicht reine name/desc-Definitionen: eine Zeile ohne Control
    // ueberspringt der native Renderer stillschweigend. (Belegt an yijing-oracle 2026-08-16.)
    const note = (nameKey: "settings.location.name" | "settings.redactionLimits.name" | "settings.folderFilterLimits.name", desc: () => string): SettingDefinitionItem => ({
      name: t(nameKey),
      render: (setting) => { setting.setDesc(desc()); },
    });
    return [
      {
        kind: "fach", name: t("settings.areaTrace"), desc: t("settings.areaTraceDesc"),
        items: [
          { name: t("settings.enabled.name"), desc: t("settings.enabled.desc"), control: { type: "toggle", key: "enabled" } },
          this.list("excludedFeatures", t("settings.excluded.name"), t("settings.excluded.desc")),
          this.list("excludedFolders", t("settings.excludedFolders.name"), t("settings.excludedFolders.desc")),
          // Steht UNTER der Liste, nicht darueber: dieser Schalter ist ihr Modifikator,
          // nicht ihr Aktivator — anders als redactPiiInTrace, das VOR customPiiTerms
          // stehen muss, weil es dessen einziger Aktivator ist.
          { name: t("settings.strictFolders.name"), desc: t("settings.strictFolders.desc"), control: { type: "toggle", key: "strictFolderExclusion" } },
          // Inhaltlich verbindlich: benennt die GRENZE des Ordner-Filters. Er greift nur bei Aufrufen, deren
          // Plugin Pfade meldet — wer das nicht weiss, haelt den Ausschluss fuer eine Zusage ueber alle Plugins hinweg.
          note("settings.folderFilterLimits.name", () => t("settings.folderFilterLimits")),
        ],
      },
      {
        kind: "fach", name: t("settings.areaPrivacy"), desc: t("settings.areaPrivacyDesc"),
        items: [
          // Muss VOR customPiiTerms stehen: es ist der einzige Aktivator dieses Felds
          // (WriteOptions.piiTerms wirkt nur mit redactPii:true) und ist per Default aus —
          // sonst tippt jemand einen Klientennamen ins Feld darunter und bekommt weder
          // Maskierung noch einen Hinweis, dass gerade nichts maskiert wird.
          { name: t("settings.redactTrace.name"), desc: t("settings.redactTrace.desc"), control: { type: "toggle", key: "redactPiiInTrace" } },
          this.list("customPiiTerms", t("settings.customPii.name"), t("settings.customPii.desc")),
          // Inhaltlich verbindlich: was die Maskierung findet UND was nicht — soll keine falsche Sicherheit
          // erzeugen, deshalb sichtbar im Tab statt in einer Beschreibung untergemischt (und ueber die Suche zu finden).
          note("settings.redactionLimits.name", () => t("settings.redactionLimits")),
        ],
      },
      {
        kind: "storage",
        items: [
          // K5: 0 ist bei beiden Feldern kein gueltiger Wert, also traegt die Deklaration die Vorgabe.
          { name: t("settings.keepDays.name"), control: { type: "number", key: "keepDays", validate: positive, defaultValue: DEFAULT_SETTINGS.keepDays } },
          { name: t("settings.maxBytes.name"), control: { type: "number", key: "maxBytes", validate: positive, defaultValue: DEFAULT_SETTINGS.maxBytes / BYTES_PER_MB } },
          // Inhaltlich verbindlich: sagt, WO die Daten liegen (im Vault, Sync/Backup ist Sache der eigenen Konfiguration) — kein Nebensatz, eine eigene Zeile.
          note("settings.location.name", () => t("settings.location.desc", this.host.plugin.manifest.dir ?? `${this.app.vault.configDir}/plugins/${this.host.plugin.manifest.id}`)),
        ],
      },
      {
        kind: "appearance",
        items: [
          statusBarSettingDefinition({
            value: statusBarEnabled(this.host.settings.showStatusBar),
            strings: { lang: getLang() },
            onChange: (v) => this.host.setStatusBarVisible(v),
          }),
        ],
      },
    ];
  }

  getSettingDefinitions(): SettingDefinitionItem[] {
    // UI-STANDARD §8 „Hilfe-Zeile": als erstes Element; die Übersicht setzt sie vor die Bereiche.
    return settingsOverviewDefinitions({ help: { repo: "llm-lab" }, areas: this.areas(), lang: getLang() });
  }
}
