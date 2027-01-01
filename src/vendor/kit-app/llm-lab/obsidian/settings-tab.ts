// vendored from obsidian-kit@0.178.0, src/apps/llm-lab/obsidian/settings-tab.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { App, Notice, Platform, PluginSettingTab, type Plugin, type Setting, type SettingDefinitionItem } from "obsidian";
import type { LlmConnection } from "../../../kit-obsidian/llm-connection";
import { settingBodyHost } from "../../../kit-obsidian/setting-body-host";
import { getLang, t } from "../../../kit/i18n";
import { statusBarEnabled, statusBarSettingDefinition } from "../../../kit-obsidian/status-bar-item";
import { pluginDir } from "../../../kit-obsidian/plugin-dir";
import { lineListSettingDefinition } from "../../../kit-obsidian/line-list-setting";
import { descRow } from "../../../kit-obsidian/setting-rows";
import { applyDestructive, confirmAction } from "../../../kit-obsidian/confirm";
import { installSettingsOverviewRefresh, settingsOverviewDefinitions, type SettingsArea } from "../../../kit-obsidian/settings-overview";
import { BYTES_PER_MB, DEFAULT_SETTINGS, type LabSettings } from "../core/settings";
import { parseNumeric } from "../../../kit/num";

/** Was der Tab vom Ablauf braucht (`LlmLabApp` erfuellt es). */
export interface SettingsTabHost {
  plugin: Plugin;
  settings: LabSettings;
  saveSettings(): Promise<void>;
  setStatusBarVisible(on: boolean): Promise<void>;
  setCompareEnabled(on: boolean): Promise<void>;
  compareConnection(): LlmConnection;
  clearTestset(): Promise<void>;
  reportingPlugins(): { id: string; name: string }[];
  loadReportingPlugins(): Promise<boolean>;
  openTraceFolder(): Promise<"opened" | "missing" | "failed">;
}

/** Feature-Kennung, unter der ein Plugin den Aufruf seines Verbindungstests meldet (ab Werk ausgeschlossen). */
const PROBE_FEATURE = "settings-probe";
/** Schluessel der Schalter je Plugin: dahinter die manifest-id. */
const PLUGIN_KEY = "plugin:";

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
  /** Die Plugin-ids, die die zuletzt gelesenen Definitionen zeigen. */
  private listedPlugins = "";

  constructor(
    app: App,
    private readonly host: SettingsTabHost,
  ) {
    super(app, host.plugin);
    installSettingsOverviewRefresh(this, () => this.areas());
  }

  getControlValue(key: string): unknown {
    const s = this.host.settings;
    if (key.startsWith(PLUGIN_KEY)) return !s.excludedPlugins.includes(key.slice(PLUGIN_KEY.length));
    if (key === "recordProbes") return !s.excludedFeatures.includes(PROBE_FEATURE);
    switch (key as keyof LabSettings) {
      case "enabled":
        return s.enabled;
      case "keepDays":
        return s.keepDays;
      // Gespeichert wird in Bytes, angezeigt in MB — die Zeile heisst „(MB)". Auf zwei Stellen wie im CLI-Status: ein vor der
      // Umstellung auf 1000² gespeicherter Wert (20 MiB) bleibt, was er ist, und steht als 20.97 da. Die Grenze entscheidet ueber
      // das Loeschen, deshalb wird sie nicht still umgerechnet.
      case "maxBytes":
        return Math.round((s.maxBytes / BYTES_PER_MB) * 100) / 100;
      case "strictFolderExclusion":
        return s.strictFolderExclusion;
      case "redactPiiInTrace":
        return s.redactPiiInTrace;
      case "compareEnabled":
        return s.compareEnabled;
      default:
        return undefined;
    }
  }

  async setControlValue(key: string, value: unknown): Promise<void> {
    const s = this.host.settings;
    /** Der Schalter heisst „mitschreiben“, die Liste „nicht mitschreiben“. */
    const listed = (list: string[], entry: string, record: unknown): string[] =>
      [...list.filter((x) => x !== entry), ...(record ? [] : [entry])];
    if (key.startsWith(PLUGIN_KEY)) {
      s.excludedPlugins = listed(s.excludedPlugins, key.slice(PLUGIN_KEY.length), value);
      await this.host.saveSettings();
      return;
    }
    if (key === "recordProbes") {
      s.excludedFeatures = listed(s.excludedFeatures, PROBE_FEATURE, value);
      await this.host.saveSettings();
      return;
    }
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
        s.maxBytes = Math.round(n * BYTES_PER_MB);
        break;
      }
      case "strictFolderExclusion":
        s.strictFolderExclusion = Boolean(value);
        break;
      case "redactPiiInTrace":
        s.redactPiiInTrace = Boolean(value);
        break;
      case "compareEnabled":
        await this.host.setCompareEnabled(Boolean(value));
        this.update();
        return;
      default:
        return;
    }
    await this.host.saveSettings();
  }

  /** Feature-Kennungen außer dem Verbindungstest, die ein älterer Stand im früheren Freitextfeld eingetragen hat. Die Zeile steht nur, solange es welche gibt. */
  private featureRows(): SettingDefinitionItem[] {
    const others = (): string[] => (this.host.settings.excludedFeatures ?? []).filter((f) => f !== PROBE_FEATURE);
    if (others().length === 0) return [];
    return [lineListSettingDefinition({
      name: t("settings.excluded.name"), desc: t("settings.excluded.desc"), lang: getLang(),
      value: () => others().join("\n"),
      onChange: async (_text, entries) => {
        const probe = this.host.settings.excludedFeatures.includes(PROBE_FEATURE) ? [PROBE_FEATURE] : [];
        this.host.settings.excludedFeatures = [...probe, ...entries.filter((f) => f !== PROBE_FEATURE)];
        await this.host.saveSettings();
      },
    })];
  }

  /** Ein Schalter je Plugin, das etwas gemeldet hat. Als Liste: sie zählt für die Gestalt der Seite als eine Zeile, gleich wie viele Plugins es sind. */
  private pluginList(): SettingDefinitionItem {
    return {
      type: "list",
      emptyState: t("settings.plugins.empty"),
      items: this.reporting().map(({ id, name }) => ({
        name,
        ...(name !== id ? { desc: id } : {}),
        control: { type: "toggle" as const, key: `${PLUGIN_KEY}${id}` },
      })),
    };
  }

  private reporting(): { id: string; name: string }[] {
    const rows = this.host.reportingPlugins();
    this.listedPlugins = rows.map((r) => r.id).join();
    return rows;
  }

  /** Läuft beim Zeichnen, also bei jedem Zeigen der Seite: der Host liest die Definitionen dann nicht neu (gemessen an 1.15.1), und beim Start soll niemand alle Aufzeichnungen lesen.
   *  Neu gelesen wird nur, wenn die Liste nicht mehr stimmt, sonst liefe das im Kreis. */
  private refreshPlugins(): void {
    void this.host.loadReportingPlugins()
      .then(() => { if (this.host.reportingPlugins().map((r) => r.id).join() !== this.listedPlugins) this.update(); })
      .catch((e: unknown) => console.warn("LLM Lab: Aufzeichnungen nicht lesbar, Plugin-Liste unvollstaendig", e));
  }

  /** Pfad und Hinweis, dazu am Desktop der Knopf, der den Ordner öffnet. */
  private locationRow(): SettingDefinitionItem {
    return {
      name: t("settings.location.name"),
      render: (setting: Setting) => {
        this.refreshPlugins();
        setting.setDesc(t("settings.location.desc", `${pluginDir(this.host.plugin)}/traces`));
        if (Platform.isMobile) return;
        setting.addButton((button) => {
          button.setButtonText(t("settings.location.button")).onClick(async () => {
            const result = await this.host.openTraceFolder();
            if (result !== "opened") new Notice(t(result === "missing" ? "settings.location.missing" : "settings.location.failed"));
          });
        });
      },
    };
  }

  /** Eine Kit-Zeilenliste über einem Listenfeld der Einstellungen (einen Eintrag je Zeile, gespeichert beim Verlassen). */
  private list(key: "excludedFolders" | "customPiiTerms", name: string, desc: string): SettingDefinitionItem {
    return lineListSettingDefinition({
      name, desc, lang: getLang(),
      value: () => this.host.settings[key].join("\n"),
      onChange: async (_text, entries) => {
        this.host.settings[key] = entries;
        await this.host.saveSettings();
      },
    });
  }

  /** Die Zeilen nach Bereichen. Die Hinweiszeilen (Ort der Daten, Grenzen der Maskierung, Grenzen des Ordner-Filters) stehen bei dem, wovon sie handeln. */
  private areas(): SettingsArea[] {
    const positive = (v: number): string | void =>
      positiveNumber(v) !== null ? undefined : t("settings.positiveNumber");
    const note = (nameKey: "settings.plugins.note.name" | "settings.redactionLimits.name" | "settings.folderFilterLimits.name", desc: () => string): SettingDefinitionItem =>
      descRow(t(nameKey), desc);
    return [
      {
        kind: "fach", name: t("settings.areaTrace"), desc: t("settings.areaTraceDesc"),
        items: [
          { name: t("settings.enabled.name"), desc: t("settings.enabled.desc"), control: { type: "toggle", key: "enabled" } },
          { name: t("settings.probes.name"), desc: t("settings.probes.desc"), control: { type: "toggle", key: "recordProbes" } },
          ...this.featureRows(),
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
        kind: "fach", name: t("settings.areaPlugins"),
        items: [note("settings.plugins.note.name", () => t("settings.plugins.note")), this.pluginList()],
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
        kind: "fach", name: t("settings.areaCompare"), desc: t("settings.areaCompareDesc"),
        items: [
          { name: t("settings.compare.name"), desc: t("settings.compare.desc"), control: { type: "toggle", key: "compareEnabled" } },
          ...(this.host.settings.compareEnabled ? [this.connectionRow()] : []),
          this.testsetRow(),
        ],
      },
      {
        kind: "storage",
        items: [
          // K5: 0 ist bei beiden Feldern kein gueltiger Wert, also traegt die Deklaration die Vorgabe.
          { name: t("settings.keepDays.name"), control: { type: "number", key: "keepDays", validate: positive, defaultValue: DEFAULT_SETTINGS.keepDays } },
          { name: t("settings.maxBytes.name"), control: { type: "number", key: "maxBytes", validate: positive, defaultValue: DEFAULT_SETTINGS.maxBytes / BYTES_PER_MB } },
          // Inhaltlich verbindlich: sagt, WO die Daten liegen (im Vault, Sync/Backup ist Sache der eigenen Konfiguration) — kein Nebensatz, eine eigene Zeile.
          this.locationRow(),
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

  /** Auch bei ausgeschaltetem Reiter: der Testsatz bleibt sonst liegen, ohne dass man ihn erreicht. */
  private testsetRow(): SettingDefinitionItem {
    return {
      name: t("settings.testset.name"),
      desc: t("settings.testset.desc"),
      render: (setting: Setting) => {
        setting.addButton((button) => {
          applyDestructive(button);
          button.setButtonText(t("settings.testset.button")).onClick(async () => {
            const ok = await confirmAction(this.app, {
              title: t("settings.testset.name"), message: t("settings.testset.confirm"),
              confirmLabel: t("rate.deleteConfirm.cta"), cancelLabel: t("modal.cancel"),
            });
            if (ok) await this.host.clearTestset();
          });
        });
      },
    };
  }

  /** Quelle, Endpunkte und Anfrage-Werte des Kits; nur mit eingeschaltetem „Vergleichen“ (die Zeile fragt Modell-Listen ab). */
  private connectionRow(): SettingDefinitionItem {
    return {
      name: t("settings.compareEndpoint.name"),
      desc: t("settings.compareEndpoint.desc"),
      aliases: ["api key", "api-key", "apikey", "token", "bearer", "temperature", "thinking", "sampling"],
      render: (setting: Setting) => {
        this.host.compareConnection().renderSettings(settingBodyHost(setting), { lang: getLang() === "de" ? "de" : "en" });
      },
    };
  }

  hide(): void {
    if (this.host.settings.compareEnabled) this.host.compareConnection().hideSettings();
    super.hide();
  }

  getSettingDefinitions(): SettingDefinitionItem[] {
    // UI-STANDARD §8 „Hilfe-Zeile": als erstes Element; die Übersicht setzt sie vor die Bereiche.
    return settingsOverviewDefinitions({ help: { repo: "llm-lab" }, areas: this.areas(), lang: getLang() });
  }
}
