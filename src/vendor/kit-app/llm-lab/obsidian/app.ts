// vendored from obsidian-kit@0.178.0, src/apps/llm-lab/obsidian/app.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Ablauf von LLM Lab: Einstellungen, Trace- und Datensatz-Speicher, die oeffentliche `api` (LLM-Aufrufe anderer Plugins aufzeichnen), Statusleiste, Befehle, Bewerten-Ansicht und Einstellungs-Tab. */
import { setIcon, type Plugin, type WorkspaceLeaf } from "obsidian";
import { getLang, t } from "../../../kit/i18n";
import { createStatusBarItem, statusBarEnabled, type StatusBarItemHandle } from "../../../kit-obsidian/status-bar-item";
import type { CliRegistration } from "../../../kit-obsidian/cli-actions";
import { vaultFileSink } from "../../../kit-obsidian/vault-file-sink";
import { pluginDir } from "../../../kit-obsidian/plugin-dir";
import { openMainView } from "../../../kit-obsidian/sidebar-view";
import { pluginManifestName } from "../../../kit-obsidian/plugin-host";
import { openWithDefaultApp } from "../../../kit-obsidian/share-export";
import { AFTER_START_OVER, DEFAULT_SETTINGS, loadLabSettings, type LabSettings } from "../core/settings";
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
import { exportRecord } from "./export-record";
import { ComparePanel, type ComparePanelHost } from "./compare-panel";
import { TestsetStore } from "../core/testset-store";
import { createLlmConnection, type LlmConnection } from "../../../kit-obsidian/llm-connection";
import { WIDE_REDACT_RULES } from "../../../kit/redact";
import { loadOrCreateDeviceId } from "../../../kit-obsidian/device-files";
import { startedOver } from "../../../kit-obsidian/external-settings";
import { rememberKeyServers } from "../../../kit-obsidian/endpoint-secrets";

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
  /** Manifest-ids, die etwas gemeldet haben: aus den Aufzeichnungen und aus den Meldungen dieser Sitzung. */
  private readonly seenPlugins = new Set<string>();
  private testset!: TestsetStore;
  private connection: LlmConnection | null = null;
  private readonly comparePanels = new Set<ComparePanel>();

  constructor(readonly plugin: Plugin) {}

  async load(): Promise<void> {
    const plugin = this.plugin;
    this.settings = loadLabSettings(await plugin.loadData());
    // Die Verbindung zum Vergleichen entsteht erst beim ersten Gebrauch; der Vermerk, für welchen Server ein Schlüssel gilt, darf nicht darauf warten.
    rememberKeyServers(plugin.app, plugin.manifest.id, this.settings.compareEndpoints);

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
    if (startedOver(plugin)) {
      // Prompt-Fassungen gibt es nur, solange „Vergleichen“ an ist: liegen welche da, war es an, und „aus“ löschte sie gleich. Lassen sie sich gerade nicht lesen, zählt das wie „da“.
      const compareEnabled = await this.store.prompts().then((texts) => texts.size > 0, () => true);
      this.settings = { ...this.settings, ...AFTER_START_OVER, compareEnabled };
      await plugin.saveData(this.settings);
    }
    // Ein Rotationslauf beim Start, unabhaengig von jedem Schreibvorgang — sonst raeumt
    // ein pausiertes/deaktiviertes Plugin (oder eines, das schlicht eine Weile nicht
    // benutzt wird) nie etwas weg, egal wie kurz "Traces aufbewahren (Tage)" gesetzt ist.
    await this.store.rotate();
    // Der Schalter kann bei geschlossener App ausgegangen sein (data.json per Sync).
    if (!this.settings.compareEnabled) await this.store.removePrompts();

    this.dataset = new DatasetStore(sink, base);
    this.reader = new TraceReader(sink, base);
    this.testset = new TestsetStore(sink, base);
    // Entladen bricht laufende Vergleichs-Anfragen ab, auch wenn die Ansicht stehen bleibt.
    plugin.register(() => { for (const panel of this.comparePanels) panel.abort(); });

    this.api = createLlmLabApi({
      store: () => this.store,
      settings: () => this.settings,
      paused: () => this.paused,
      // Slice 1: keine eigenen Endpunkt-Schluessel. Die Bearer-Regel in redactSecrets
      // greift trotzdem und faengt durchgereichte Header-Echos.
      secrets: () => [],
      device: () => this.deviceId(),
      reported: (id) => { this.seenPlugins.add(id); },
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
    plugin.registerView(VIEW_TYPE_LAB, (leaf: WorkspaceLeaf) => new LabView(leaf, () => this.panels()));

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

  /** Die Plugins fuer die Schalterliste: was gemeldet hat, dazu die ausgeschalteten (deren Aufzeichnungen koennen laengst wegrotiert sein). */
  reportingPlugins(): { id: string; name: string }[] {
    return [...new Set([...this.seenPlugins, ...this.settings.excludedPlugins])]
      .map((id) => ({ id, name: pluginManifestName(this.plugin.app, id) }))
      .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  }

  /** Nimmt die Plugins aus den vorhandenen Aufzeichnungen in die Liste; `true`, wenn eines dazukam. Liest nur. */
  async loadReportingPlugins(): Promise<boolean> {
    const before = this.seenPlugins.size;
    for (const row of (await this.reader.all()).rows) {
      if (typeof row.plugin === "string" && row.plugin !== "") this.seenPlugins.add(row.plugin);
    }
    return this.seenPlugins.size > before;
  }

  /** Oeffnet den Ordner der Aufzeichnungen im Dateimanager. `missing`: noch nichts aufgezeichnet, es gibt ihn nicht. */
  async openTraceFolder(): Promise<"opened" | "missing" | "failed"> {
    const dir = `${pluginDir(this.plugin)}/traces`;
    if (!(await this.plugin.app.vault.adapter.exists(dir))) return "missing";
    return (await openWithDefaultApp(this.plugin.app, dir)) ? "opened" : "failed";
  }

  /** Was ein Rotationslauf jetzt entfernen wuerde. Liest nur. */
  planRotation(): Promise<RotationPlan> {
    return this.store.planRotate();
  }

  /** Eine Aufzeichnung loeschen; Ansicht und CLI gehen diesen Weg. */
  async removeRecording(trace: TraceRecord): Promise<boolean> {
    const ok = await this.store.removeRecord(TraceReader.dayOf(trace), trace.id);
    // Wer löscht, meint den Inhalt: die Kopie im Testsatz geht mit (die Rotation lässt sie dagegen stehen).
    if (ok) await this.testset.removeByRecord(trace.id);
    return ok;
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
      exportNote: (trace: TraceRecord) => exportRecord(this.plugin.app, trace, this.settings.customPiiTerms),
      onTraceWritten: (lauscher: () => void) => this.store.onWritten(lauscher),
    };
  }

  private panels(): (RatePanel | ComparePanel)[] {
    // Die Menge dient nur dem Abbruch beim Entladen; ein zerstörtes Panel abzubrechen ist folgenlos.
    const rate = new RatePanel(this.ratePanelHost());
    if (!this.settings.compareEnabled) return [rate];
    const compare = new ComparePanel(this.comparePanelHost());
    this.comparePanels.add(compare);
    return [rate, compare];
  }

  private comparePanelHost(): ComparePanelHost {
    return {
      app: this.plugin.app,
      pluginId: this.plugin.manifest.id,
      records: async () => (await this.reader.all()).rows,
      prompts: () => this.store.prompts(),
      testset: this.testset,
      connection: () => this.compareConnection(),
      device: () => this.deviceId(),
      newId: () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      now: () => new Date().toISOString(),
    };
  }

  private deviceId(): string | null {
    return loadOrCreateDeviceId(this.plugin.app, `${this.plugin.manifest.id}-device`);
  }

  /** Erst beim ersten Gebrauch gebaut: ohne „Vergleichen“ entsteht keine Verbindung. `strictChoice`: kein Ausweichen auf einen anderen Endpunkt. */
  compareConnection(): LlmConnection {
    this.connection ??= createLlmConnection({
      app: this.plugin.app,
      pluginId: this.plugin.manifest.id,
      caller: this.plugin.manifest.id,
      capability: "chat",
      mode: "companion",
      strictChoice: true,
      // Die Antwort wird nur angezeigt und nie über vorhandenen Text geschrieben, deshalb der weite Regelsatz.
      redact: { rules: WIDE_REDACT_RULES },
      lang: () => (getLang() === "de" ? "de" : "en"),
      getSettings: () => ({
        endpoints: this.settings.compareEndpoints,
        choice: this.settings.compareChoice,
        ...(this.settings.compareRequest ? { request: this.settings.compareRequest } : {}),
      }),
      persist: async (patch) => {
        if (patch.endpoints) this.settings.compareEndpoints = patch.endpoints;
        if (patch.choice) this.settings.compareChoice = patch.choice;
        if (patch.request) this.settings.compareRequest = patch.request;
        await this.saveSettings();
      },
    });
    return this.connection;
  }

  private rebuildViews(): void {
    for (const leaf of this.plugin.app.workspace.getLeavesOfType?.(VIEW_TYPE_LAB) ?? []) {
      if (leaf.view instanceof LabView) leaf.view.rebuild();
    }
  }

  /** Löscht den Testsatz und baut offene Ansichten neu (die Rückfrage stellt der Einstellungs-Tab). */
  async clearTestset(): Promise<void> {
    await this.testset.clear();
    this.rebuildViews();
  }

  /** Schalter „Vergleichen“: baut offene Ansichten um; ausgeschaltet endet jede laufende Anfrage und die Prompt-Texte werden gelöscht. */
  async setCompareEnabled(on: boolean): Promise<void> {
    this.settings.compareEnabled = on;
    if (!on) this.connection = null;
    this.rebuildViews();
    await this.saveSettings();
    if (!on) await this.store.removePrompts();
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
    const compared = this.settings.compareEnabled;
    Object.assign(this.settings, loadLabSettings(data));
    this.connection?.invalidate();
    if (this.settings.compareEnabled !== compared) this.rebuildViews();
    if (compared && !this.settings.compareEnabled) void this.store.removePrompts();
    this.statusItem.setVisible(statusBarEnabled(this.settings.showStatusBar));
    this.settingTab?.update();
  }

  async saveSettings(): Promise<void> {
    await this.plugin.saveData(this.settings);
  }
}
