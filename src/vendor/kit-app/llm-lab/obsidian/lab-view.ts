// vendored from obsidian-kit@0.169.0, src/apps/llm-lab/obsidian/lab-view.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { ItemView, type WorkspaceLeaf, type ViewStateResult } from "obsidian";
import { t } from "../../../kit/i18n";
import { buildHubInto, type HubController, type HubPanel } from "../../../kit-obsidian/hub";
import { markChatHost } from "../../../kit-obsidian/chat-host";

export const VIEW_TYPE_LAB = "llm-lab-view";

export type LabTabId = "rate" | "compare" | "stats" | "export";

export class LabView extends ItemView {
  private ctrl: HubController<LabTabId> | null = null;
  private releaseHost: (() => void) | null = null;
  private panels: HubPanel<LabTabId>[];

  constructor(
    leaf: WorkspaceLeaf,
    private readonly buildPanels: () => HubPanel<LabTabId>[],
    private navState: LabTabId = "rate",
  ) {
    super(leaf);
    this.panels = buildPanels();
  }

  /** Nach dem Ein- oder Ausschalten eines Reiters: alte Panels beenden (sie brechen laufende Anfragen ab) und neu aufbauen. */
  rebuild(): void {
    if (!this.ctrl) { this.panels = this.buildPanels(); return; }
    const tab = this.ctrl.currentTab();
    this.ctrl.destroy();
    this.contentEl.empty();
    this.panels = this.buildPanels();
    this.navState = this.panels.some((p) => p.id === tab) ? tab : "rate";
    this.ctrl = buildHubInto(this.contentEl, this.panels, this.navState);
  }

  getViewType(): string { return VIEW_TYPE_LAB; }
  getDisplayText(): string { return t("view.title"); }
  getIcon(): string { return "flask-conical"; }

  /** Fuer die Commands aus main.ts, die auf dem Panel der AKTIVEN Leaf arbeiten sollen
   *  (Befund I2: `panels` gehoert dieser Leaf allein, keine geteilte Instanz mehr). */
  getPanel<Id extends LabTabId>(id: Id): HubPanel<LabTabId> | undefined {
    return this.panels.find((p) => p.id === id);
  }

  onOpen(): Promise<void> {
    // Reserve unter der schwebenden Navigationsleiste am Telefon (Regel: CHAT_HOST_CSS in
    // styles.css): ohne sie liegen Aktionsleiste und Fusszeile darunter.
    this.releaseHost = markChatHost(this.contentEl);
    this.ctrl = buildHubInto(this.contentEl, this.panels, this.navState);
    return Promise.resolve();
  }

  onClose(): Promise<void> {
    this.ctrl?.destroy();
    this.ctrl = null;
    this.releaseHost?.();
    this.releaseHost = null;
    this.contentEl.empty();
    return Promise.resolve();
  }

  /** Der aktive Tab ueberlebt einen Neustart ueber die Layout-Persistenz. Befund M4:
   *  `super.getState()` mitfuehren statt zu verwerfen — was die Basisklasse selbst
   *  persistieren will (heute nichts Bekanntes, potenziell kuenftige Obsidian-Felder). */
  getState(): Record<string, unknown> {
    return { ...super.getState(), tab: this.ctrl?.currentTab() ?? this.navState };
  }

  async setState(state: unknown, result: ViewStateResult): Promise<void> {
    const tab = (state as { tab?: LabTabId } | null)?.tab;
    if (tab) { this.navState = tab; this.ctrl?.setTab(tab); }
    return super.setState(state, result);
  }
}
