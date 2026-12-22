// vendored from obsidian-kit@0.161.0, src/apps/llm-lab/obsidian/app.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Ablauf von LLM Lab: Einstellungen, Trace- und Datensatz-Speicher, die oeffentliche `api` (LLM-Aufrufe anderer Plugins aufzeichnen), Statusleiste, Befehle, Bewerten-Ansicht und Einstellungs-Tab. */
import { setIcon, type Plugin, type WorkspaceLeaf } from "obsidian";
import { t } from "../../../kit/i18n";
import { createStatusBarItem, statusBarEnabled, type StatusBarItemHandle } from "../../../kit-obsidian/status-bar-item";
import type { CliRegistration } from "../../../kit-obsidian/cli-actions";
import { vaultFileSink } from "../../../kit-obsidian/vault-file-sink";
import { pluginDir } from "../../../kit-obsidian/plugin-dir";
import { openMainView } from "../../../kit-obsidian/sidebar-view";
import { DEFAULT_SETTINGS, loadLabSettings, type LabSettings } from "../core/settings";
import { TraceStore, type RotationPlan, type RotationResult } from "../core/trace-store";
import { DatasetStore } from "../core/dataset-store";
import { TraceReader } from "../core/trace-reader";
import { buildDatasetEntry, type RateInput } from "../core/dataset";
import { createPiiRedactor } from "../core/redact-pii";
import { createLlmLabApi, type LlmLabApi } from "../core/api";
import type { TraceRecord } from "../core/types";
import { LabSettingTab } from "./settings-tab";
import { LabView, VIEW_TYPE_LAB } from "./lab-view";
import { RatePanel, type RatePanelHost } from "./rate-panel";
import { registerLlmLabCli } from "./cli";

export class LlmLabApp {
  settings: LabSettings = DEFAULT_SETTINGS;
  api!: LlmLabApi;
  /** Was am Obsidian-CLI angemeldet wurde (auf Apps ohne die API: nichts). */
  cli!: CliRegistration;
  /** Sitzungszustand, bewusst nicht persistiert: eine Pause soll beim naechsten Start
   *  von selbst enden, damit niemand wochenlang stumm mitlaeuft, ohne es zu merken. */
  private paused = false;
  private statusItem!: StatusBarItemHandle;
  private store!: TraceStore;
  private dataset!: DatasetStore;
  private reader!: TraceReader;

  private settingTab: LabSettingTab | null = null;

  constructor(readonly plugin: Plugin) {}

  async load(): Promise<void> {
    const plugin = this.plugin;
    this.settings = loadLabSettings(await plugin.loadData());

    const base = pluginDir(plugin);
    const sink = vaultFileSink(plugin.app.vault.adapter);
    this.store = new TraceStore(
      sink,
      base,
      // Getter statt Snapshot: eine Aenderung an keepDays/maxBytes in den Einstellungen
      // greift damit sofort beim naechsten Rotationslauf statt erst nach einem Neustart.
      () => ({ keepDays: this.settings.keepDays, maxBytes: this.settings.maxBytes }),
      // UTC mit Absicht (nicht `localDate`): der Dateiname gehoert zu `record.ts` (ISO, UTC); `TraceReader.dayOf` und der Folgetag-Rueckfall
      // in `removeRecord` setzen denselben Kalender voraus, und vorhandene Dateien heissen so. Die Dateien liegen im Plugin-Ordner, niemand liest sie als Tagesnotiz.
      () => new Date().toISOString().slice(0, 10),
    );
    // Ein Rotationslauf beim Start, unabhaengig von jedem Schreibvorgang — sonst raeumt
    // ein pausiertes/deaktiviertes Plugin (oder eines, das schlicht eine Weile nicht
    // benutzt wird) nie etwas weg, egal wie kurz "Traces aufbewahren (Tage)" gesetzt ist.
    await this.store.rotate();

    this.dataset = new DatasetStore(sink, base);
    this.reader = new TraceReader(sink, base);

    this.api = createLlmLabApi({
      store: () => this.store,
      settings: () => this.settings,
      paused: () => this.paused,
      // Slice 1: keine eigenen Endpunkt-Schluessel. Die Bearer-Regel in redactSecrets
      // greift trotzdem und faengt durchgereichte Header-Echos.
      secrets: () => [],
      now: () => new Date().toISOString(),
      newId: () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    });

    this.statusItem = createStatusBarItem({
      plugin,
      visible: statusBarEnabled(this.settings.showStatusBar),
      render: (el) => { this.paintStatus(el); },
    });

    plugin.addCommand({
      id: "toggle-pause",
      name: t("command.togglePause"),
      callback: () => { this.setPaused(!this.paused); },
    });

    this.settingTab = new LabSettingTab(plugin.app, this);
    plugin.addSettingTab(this.settingTab);

    // Factory statt geteilter Instanz (Befund I2): registerView() wird von Obsidian fuer
    // JEDE Leaf des Typs neu aufgerufen (Layout-Wiederherstellung, Split, "in neues Fenster
    // verschieben" erzeugen mehrere Leaves desselben View-Typs). Eine einzelne, beim Laden
    // gebaute RatePanel-Instanz haette ihren Container (`private root!`) beim zweiten
    // mount() ueberschrieben — das erste Fenster bliebe mit totem DOM stehen, und ein
    // onClose() dort haette ueber die geteilte Instanz auch das zweite geleert.
    plugin.registerView(VIEW_TYPE_LAB, (leaf: WorkspaceLeaf) => new LabView(leaf, [new RatePanel(this.ratePanelHost())]));

    plugin.addRibbonIcon("flask-conical", t("command.openView"), () => void this.openView());

    plugin.addCommand({ id: "open-view", name: t("command.openView"), callback: () => void this.openView() });
    plugin.addCommand({ id: "rate-up", name: t("command.rateUp"), callback: () => this.activeRatePanel()?.rateCurrent("up") });
    plugin.addCommand({ id: "rate-down", name: t("command.rateDown"), callback: () => this.activeRatePanel()?.rateCurrent("down") });
    plugin.addCommand({ id: "delete-record", name: t("command.deleteRecord"), callback: () => this.activeRatePanel()?.deleteCurrent() });

    this.cli = registerLlmLabCli(plugin, this);
  }

  isPaused(): boolean {
    return this.paused;
  }

  /** Pause dieser Sitzung (nicht gespeichert); Befehl und CLI setzen sie hier. */
  setPaused(on: boolean): void {
    this.paused = on;
    this.statusItem.refresh();
  }

  /** Alle Aufzeichnungen samt der Zahl unlesbarer Zeilen und den schon bewerteten ids. Liest nur. */
  async recordings(): Promise<{ rows: TraceRecord[]; kaputt: number; ratedIds: Set<string> }> {
    const { rows, kaputt } = await this.reader.all();
    return { rows, kaputt, ratedIds: await this.dataset.ratedIds() };
  }

  /** Was ein Rotationslauf jetzt entfernen wuerde. Liest nur. */
  planRotation(): Promise<RotationPlan> {
    return this.store.planRotate();
  }

  /** Eine Aufzeichnung loeschen; Ansicht und CLI gehen diesen Weg. */
  removeRecording(trace: TraceRecord): Promise<boolean> {
    return this.store.removeRecord(TraceReader.dayOf(trace), trace.id);
  }

  /** Derselbe Rotationslauf wie beim Start und nach jedem Eintrag. */
  rotate(): Promise<RotationResult> {
    return this.store.rotate();
  }

  /** Host-Vertrag fuer eine frisch gebaute RatePanel-Instanz — Store/Dataset/Reader sind
   *  geteilte, zustandslose Ports (das ist unproblematisch), nur der DOM-Container einer
   *  RatePanel-Instanz darf nie geteilt werden (Befund I2). */
  private ratePanelHost(): RatePanelHost {
    return {
      app: this.plugin.app,
      reader: () => this.reader,
      ratedIds: () => this.dataset.ratedIds(),
      rate: async (trace: TraceRecord, urteil: RateInput) => {
        // EIN Redaktor fuer Record, Notiz und Korrektur — geteilter Platzhalter-Zaehler.
        const redaktor = createPiiRedactor(this.settings.customPiiTerms);
        await this.dataset.add(buildDatasetEntry(trace, urteil, redaktor, new Date().toISOString()));
      },
      remove: (trace: TraceRecord) => this.removeRecording(trace),
      onTraceWritten: (lauscher: () => void) => this.store.onWritten(lauscher),
    };
  }

  /** Commands sind global (Befehlspalette/Hotkeys), gehoeren aber der Leaf, die gerade
   *  aktiv ist — nicht mehr einer einzigen App-weiten Instanz. */
  private activeRatePanel(): RatePanel | undefined {
    const view = this.plugin.app.workspace.getActiveViewOfType(LabView);
    return view?.getPanel("rate") as RatePanel | undefined;
  }

  /** Zustand nie nur ueber Farbe: Icon UND Text (WCAG 1.4.1). */
  private paintStatus(el: HTMLElement): void {
    el.empty();
    const icon = el.createSpan();
    setIcon(icon, this.paused ? "pause-circle" : "circle-dot");
    el.createSpan({ text: " " + t(this.paused ? "status.paused" : "status.recording") });
  }

  /** Schalter „Statusleiste“ aus den Einstellungen: haengt den Eintrag ab oder legt ihn neu an (am Ende der Leiste) und speichert. */
  async setStatusBarVisible(on: boolean): Promise<void> {
    this.settings.showStatusBar = on;
    this.statusItem.setVisible(on);
    await this.saveSettings();
  }

  /** Im HAUPTBEREICH, nicht in der Seitenleiste: bewerten heisst System-Prompt und
   *  Antwort vergleichen, und eine 300px-Sidebar macht daraus eine Lese-Roehre.
   *  (Design 2026-09-02 §2, von Johannes am 2026-09-03 bestaetigt.) Deshalb `openMainView`, nicht `openSidebarView`. */
  private async openView(): Promise<void> {
    await openMainView(this.plugin.app.workspace, VIEW_TYPE_LAB);
  }

  /** data.json kam von außen (Sync): derselbe Prüfweg wie beim Start; abhängige Zustände und der Einstellungs-Tab ziehen nach. */
  reloadSettings(data: Record<string, unknown>): void {
    Object.assign(this.settings, loadLabSettings(data));
    this.statusItem.setVisible(statusBarEnabled(this.settings.showStatusBar));
    this.settingTab?.update();
  }

  async saveSettings(): Promise<void> {
    await this.plugin.saveData(this.settings);
  }
}
