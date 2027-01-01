// vendored from obsidian-kit@0.178.0, src/apps/llm-lab/obsidian/compare-panel.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Reiter „Vergleichen“ (Stufe 1): Prompt ändern, Testfälle anhaken, Ziel bestätigen, blind wählen, am Ende auflösen. */
import { setIcon, type App } from "obsidian";
import { transportErrorSentence } from "../../../kit-obsidian/transport-error-texts";
import { getLang, t } from "../../../kit/i18n";
import { errorMessage } from "../../../kit/error-message";
import { wordDiffSegments, diffWords } from "../../../kit/word-diff";
import { confirmAction } from "../../../kit-obsidian/confirm";
import { copyToClipboard } from "../../../kit-obsidian/clipboard";
import { renderRedline } from "../../../kit-obsidian/redline";
import { openPluginSettings } from "../../../kit-obsidian/plugin-settings";
import type { LlmConnection } from "../../../kit-obsidian/llm-connection";
import type { HubPanel } from "../../../kit-obsidian/hub";
import {
  MAX_CASES, caseFromRecord, foreignOrigins, keepsContext, outcomeOf, ownCase, replayable,
  type Pick as Choice, type TestCase, type Trial,
} from "../core/compare";
import type { TraceRecord } from "../core/types";
import { resolveTarget, runComparison, type RunResult, type Target } from "./compare-run";

/** Höchstens so viele Aufzeichnungen stehen zur Auswahl (neueste zuerst). */
const RECORD_LIMIT = 50;

export interface ComparePanelHost {
  app: App;
  pluginId: string;
  records(): Promise<TraceRecord[]>;
  prompts(): Promise<Map<string, string>>;
  testset: {
    list(): Promise<TestCase[]>;
    add(cases: readonly TestCase[]): Promise<void>;
    remove(id: string): Promise<void>;
  };
  connection(): LlmConnection;
  device(): string | null;
  newId(): string;
  now(): string;
}

/** `plugin:feature` — die Funktion, deren Prompt verglichen wird. */
const featureKey = (c: { plugin?: string; feature?: string }): string => `${c.plugin ?? ""}: ${c.feature ?? ""}`;

const questionOf = (c: TestCase): string => [...c.messages].reverse().find((m) => m.role === "user")?.content ?? c.messages.at(-1)?.content ?? "";

export class ComparePanel implements HubPanel<"compare"> {
  readonly id = "compare" as const;
  readonly icon = "git-compare";
  get label(): string { return t("view.tab.compare"); }

  private root!: HTMLElement;
  private actionEl!: HTMLElement;
  private resultEl!: HTMLElement;
  private diffEl!: HTMLElement;

  private records: TraceRecord[] = [];
  private prompts = new Map<string, string>();
  private saved: TestCase[] = [];
  private feature = "";
  private oldPrompt = "";
  private newPrompt = "";
  private question = "";
  private selected = new Set<string>();
  private boxes: { id: string; box: HTMLInputElement }[] = [];
  private status = "";
  private running: AbortController | null = null;
  private run: (RunResult & { oldPrompt: string; newPrompt: string }) | null = null;
  private revealed = false;
  private revealRow: { button: HTMLButtonElement; note: HTMLElement } | null = null;
  private loads = 0;
  private dead = false;

  constructor(private readonly host: ComparePanelHost) {}

  mount(container: HTMLElement): void {
    this.root = container.createDiv({ cls: "llm-lab-compare" });
  }

  onShow(): void {
    void this.reload();
  }

  destroy(): void {
    this.dead = true;
    this.abort();
    this.root.empty();
  }

  /** Bricht laufende Anfragen und offene Nachfragen ab (Stopp, Schliessen, Entladen). */
  abort(): void {
    this.running?.abort();
  }

  async reload(): Promise<void> {
    const load = ++this.loads;
    const [records, prompts, saved] = await Promise.all([this.host.records(), this.host.prompts(), this.host.testset.list()]);
    if (load !== this.loads || this.dead) return;
    this.records = replayable(records).sort((a, b) => b.ts.localeCompare(a.ts));
    this.prompts = prompts;
    this.saved = saved;
    this.render();
  }

  // ── Aufbau ────────────────────────────────────────────────────────────────

  private render(): void {
    this.root.empty();
    this.root.createEl("p", { cls: "llm-lab-hinweis", text: t("compare.intro") });
    this.renderPrompts();
    this.renderCases();
    this.actionEl = this.root.createDiv({ cls: "llm-lab-compare-aktion" });
    this.resultEl = this.root.createDiv({ cls: "llm-lab-compare-ergebnis" });
    this.renderAction();
    this.renderResult();
  }

  private renderPrompts(): void {
    // Auch aus gespeicherten Testfällen: sie überleben die Rotation und müssen wählbar und löschbar bleiben.
    const keys = [...new Set([...this.records, ...this.saved.filter((c) => c.kind === "recording")].map(featureKey))].sort();
    if (this.feature !== "" && !keys.includes(this.feature)) this.feature = "";
    const row = this.root.createEl("label", { cls: "llm-lab-compare-feld", text: t("compare.feature") });
    const select = row.createEl("select", { cls: "dropdown" });
    select.createEl("option", { text: t("compare.ownPrompt"), attr: { value: "" } });
    for (const k of keys) select.createEl("option", { text: k, attr: { value: k } });
    select.value = this.feature;
    select.addEventListener("change", () => this.pickFeature(select.value));

    this.textarea("compare.oldPrompt", this.oldPrompt, (v) => { this.oldPrompt = v; this.renderDiff(); this.renderAction(); });
    if (this.feature !== "" && this.templateOf(this.feature) === undefined) {
      this.root.createEl("p", { cls: "llm-lab-hinweis", text: t("compare.noStoredPrompt") });
    }
    this.textarea("compare.newPrompt", this.newPrompt, (v) => { this.newPrompt = v; this.renderDiff(); this.renderAction(); });
    this.diffEl = this.root.createDiv({ cls: "llm-lab-compare-diff" });
    this.renderDiff();
  }

  private textarea(labelKey: string, value: string, onInput: (v: string) => void): void {
    const row = this.root.createEl("label", { cls: "llm-lab-compare-feld", text: t(labelKey) });
    const area = row.createEl("textarea", { attr: { rows: "4" } });
    area.value = value;
    area.addEventListener("input", () => onInput(area.value));
  }

  private renderDiff(): void {
    this.diffEl.empty();
    if (this.oldPrompt === "" || this.newPrompt === "" || this.oldPrompt === this.newPrompt) return;
    const { changes } = diffWords(this.oldPrompt, this.newPrompt);
    renderRedline(this.diffEl, wordDiffSegments(this.oldPrompt, this.newPrompt, changes), { labels: { del: t("compare.removed"), ins: t("compare.added") } });
  }

  private templateOf(key: string): string | undefined {
    for (const r of this.records) {
      if (featureKey(r) !== key || !r.promptTemplateHash) continue;
      const text = this.prompts.get(r.promptTemplateHash);
      if (text !== undefined) return text;
    }
    return this.saved.find((c) => c.kind === "recording" && featureKey(c) === key && c.template)?.template;
  }

  private pickFeature(key: string): void {
    this.feature = key;
    this.oldPrompt = key === "" ? "" : this.templateOf(key) ?? "";
    this.newPrompt = this.oldPrompt;
    this.selected.clear();
    this.render();
  }

  /** Gespeicherte Fälle (eigene Fragen immer, Aufzeichnungen nur bei ihrer Funktion) und noch nicht gespeicherte Aufzeichnungen. */
  private offered(): { saved: TestCase[]; recordings: TestCase[] } {
    const saved = this.saved.filter((c) => c.kind === "own" || featureKey(c) === this.feature);
    const known = new Set(this.saved.map((c) => c.id));
    const now = this.host.now();
    const recordings = this.records
      .filter((r) => featureKey(r) === this.feature)
      .slice(0, RECORD_LIMIT)
      .map((r) => caseFromRecord(r, r.promptTemplateHash ? this.prompts.get(r.promptTemplateHash) : undefined, now))
      .filter((c) => !known.has(c.id));
    return { saved, recordings };
  }

  private chosen(): TestCase[] {
    const { saved, recordings } = this.offered();
    return [...saved, ...recordings].filter((c) => this.selected.has(c.id));
  }

  private renderCases(): void {
    const { saved, recordings } = this.offered();
    const offeredIds = new Set([...saved, ...recordings].map((c) => c.id));
    for (const id of this.selected) if (!offeredIds.has(id)) this.selected.delete(id);
    this.boxes = [];

    const section = this.root.createDiv({ cls: "llm-lab-compare-faelle", attr: { role: "group", "aria-label": t("compare.cases") } });
    section.createEl("h4", { text: t("compare.cases") });
    if (saved.length === 0 && recordings.length === 0) section.createDiv({ cls: "llm-lab-empty", text: t("compare.noCases") });
    if (saved.length > 0) section.createDiv({ cls: "llm-lab-rolle", text: t("compare.testset") });
    for (const c of saved) this.renderCase(section, c, true);
    if (recordings.length > 0) section.createDiv({ cls: "llm-lab-rolle", text: t("compare.recordings") });
    for (const c of recordings) this.renderCase(section, c, false);
    this.syncBoxes();

    const add = section.createDiv({ cls: "llm-lab-compare-frage" });
    const area = add.createEl("textarea", { attr: { rows: "2", placeholder: t("compare.questionPlaceholder"), "aria-label": t("compare.question") } });
    area.value = this.question;
    area.addEventListener("input", () => { this.question = area.value; });
    const button = add.createEl("button", { text: t("compare.addQuestion") });
    button.addEventListener("click", () => void this.addQuestion());
  }

  private renderCase(parent: HTMLElement, c: TestCase, isSaved: boolean): void {
    const row = parent.createDiv({ cls: "llm-lab-compare-fall" });
    const label = row.createEl("label");
    const box = label.createEl("input", { attr: { type: "checkbox" } });
    box.checked = this.selected.has(c.id);
    box.addEventListener("change", () => {
      if (box.checked && this.selected.size < MAX_CASES) this.selected.add(c.id);
      else this.selected.delete(c.id);
      this.syncBoxes();
      this.renderAction();
    });
    this.boxes.push({ id: c.id, box });
    label.createSpan({ text: questionOf(c).slice(0, 120) });
    if (c.kind === "recording" && !keepsContext(c)) row.createSpan({ cls: "llm-lab-zeile-meta", text: t("compare.replacesSystem") });
    if (isSaved) {
      const del = row.createEl("button", { cls: "clickable-icon", attr: { "aria-label": t("compare.removeCase") } });
      setIcon(del, "trash-2");
      del.addEventListener("click", () => void this.removeCase(c.id));
    }
  }

  private syncBoxes(): void {
    for (const { id, box } of this.boxes) {
      box.checked = this.selected.has(id);
      box.disabled = !box.checked && this.selected.size >= MAX_CASES;
    }
  }

  private async addQuestion(): Promise<void> {
    const question = this.question.trim();
    if (question === "") return;
    const added = ownCase(question, `q-${this.host.newId()}`, this.host.now());
    await this.host.testset.add([added]);
    this.question = "";
    if (this.selected.size < MAX_CASES) this.selected.add(added.id);
    await this.reload();
  }

  private async removeCase(id: string): Promise<void> {
    const ok = await confirmAction(this.host.app, { title: t("compare.removeCase"), message: t("compare.removeCaseBody"), confirmLabel: t("rate.deleteConfirm.cta"), cancelLabel: t("modal.cancel") });
    if (!ok) return;
    await this.host.testset.remove(id);
    this.selected.delete(id);
    await this.reload();
  }

  // ── Lauf ──────────────────────────────────────────────────────────────────

  private renderAction(): void {
    this.actionEl.empty();
    const n = this.selected.size;
    this.actionEl.createDiv({ cls: "llm-lab-fuss", text: t("compare.count", n, n * 2) });
    const row = this.actionEl.createDiv({ cls: "llm-lab-aktionen" });
    const go = row.createEl("button", { cls: "mod-cta", text: t("compare.run") });
    go.disabled = this.running !== null || n === 0 || this.oldPrompt === this.newPrompt;
    go.addEventListener("click", () => void this.start());
    if (this.running) {
      const stop = row.createEl("button", { text: t("compare.stop") });
      stop.addEventListener("click", () => this.abort());
    }
    const settings = row.createEl("button", { text: t("compare.openSettings") });
    settings.addEventListener("click", () => { openPluginSettings(this.host.app, this.host.pluginId); });
    this.actionEl.createDiv({ cls: "llm-lab-fuss", text: this.status, attr: { role: "status", "aria-live": "polite" } });
  }

  private say(status: string): void {
    this.status = status;
    if (!this.dead) this.renderAction();
  }

  /** Vorher steht da, wie viele Anfragen wohin gehen; ein anderer Rechner als der ursprüngliche wird eigens bestätigt. */
  async start(): Promise<void> {
    const cases = this.chosen().slice(0, MAX_CASES);
    if (this.running || cases.length === 0 || this.oldPrompt === this.newPrompt) return;
    const controller = new AbortController();
    this.running = controller;
    const { signal } = controller;
    const oldPrompt = this.oldPrompt;
    const newPrompt = this.newPrompt;
    let finalStatus = "";
    try {
      this.say(t("compare.preparing"));
      const connection = this.host.connection();
      const resolved = await resolveTarget(connection);
      if (signal.aborted) return;
      if (!resolved.ok) {
        finalStatus = resolved.reason === "no-model" ? t("compare.noModel") : t("compare.noEndpoint", resolved.detail);
        return;
      }
      if (!(await this.confirmSend(cases, resolved.target, signal))) return;
      // Zwischen Auswahl und Senden kann gelöscht worden sein; ein gelöschter Fall darf nicht zurück in den Testsatz.
      const present = await this.present(cases);
      const gone = cases.length - present.length;
      if (present.length === 0) {
        finalStatus = t("compare.gone", gone);
        await this.reload();
        return;
      }
      await this.host.testset.add(present.filter((c) => c.kind === "recording"));
      if (signal.aborted) return;
      this.run = null;
      this.revealed = false;
      this.renderResult();
      const result = await runComparison({
        connection, target: resolved.target, cases: present, oldPrompt, newPrompt, signal,
        exists: async (c) => (await this.host.testset.list()).some((x) => x.id === c.id),
        onProgress: (done, total) => this.say(t("compare.progress", done, total)),
      });
      if (this.dead) return;
      this.run = { ...result, oldPrompt, newPrompt };
      const lost = gone + result.gone.length;
      finalStatus = result.targetChanged ? t("compare.targetChanged") : signal.aborted ? t("compare.aborted") : lost > 0 ? t("compare.gone", lost) : "";
      if (lost > 0) await this.reload();
      else this.renderResult();
    } catch (e) {
      finalStatus = t("compare.failed", errorMessage(e));
    } finally {
      this.running = null;
      this.say(finalStatus);
    }
  }

  /** Die Fälle, die es noch gibt: gespeicherte im Testsatz, noch nicht gespeicherte als Aufzeichnung. */
  private async present(cases: readonly TestCase[]): Promise<TestCase[]> {
    const wasSaved = new Set(this.saved.map((c) => c.id));
    const saved = new Set((await this.host.testset.list()).map((c) => c.id));
    const recorded = new Set((await this.host.records()).map((r) => r.id));
    return cases.filter((c) => saved.has(c.id) || (!wasSaved.has(c.id) && c.recordId !== undefined && recorded.has(c.recordId)));
  }

  private async confirmSend(cases: TestCase[], target: Target, signal: AbortSignal): Promise<boolean> {
    const address = new URL(target.url).origin;
    const lines = [t("compare.confirm.count", cases.length, cases.length * 2), t("compare.confirm.target", address, target.model)];
    if (cases.some((c) => c.kind === "recording")) lines.push(t("compare.confirm.content"));
    const send = await confirmAction(this.host.app, {
      title: t("compare.confirm.title"), message: lines, confirmLabel: t("compare.confirm.cta"), cancelLabel: t("modal.cancel"), warning: false, signal,
    });
    if (!send) return false;
    const foreign = foreignOrigins(cases, target.url, this.host.device());
    if (foreign.length === 0) return true;
    return confirmAction(this.host.app, {
      title: t("compare.foreign.title"),
      message: [t("compare.foreign.from", foreign.join(", ")), t("compare.foreign.to", address), t("compare.foreign.body")],
      confirmLabel: t("compare.foreign.cta"), cancelLabel: t("modal.cancel"), signal,
    });
  }

  // ── Wahl und Auflösung ────────────────────────────────────────────────────

  private renderResult(): void {
    this.resultEl.empty();
    const run = this.run;
    if (!run) return;
    for (const f of run.failures) {
      this.resultEl.createDiv({ cls: "llm-lab-hinweis", text: t("compare.caseFailed", questionOf(f.testCase).slice(0, 60), transportErrorSentence(f.detail, getLang()) ?? f.detail) });
    }
    run.trials.forEach((trial, i) => this.renderTrial(trial, i));
    if (run.trials.length === 0) return;
    if (!this.revealed) {
      const button = this.resultEl.createEl("button", { cls: "mod-cta", text: t("compare.reveal") });
      button.addEventListener("click", () => {
        if (run.trials.some((x) => !x.pick)) return;
        this.revealed = true;
        this.renderResult();
      });
      this.revealRow = { button, note: this.resultEl.createDiv({ cls: "llm-lab-fuss", attr: { role: "status" } }) };
      this.syncReveal();
      return;
    }
    this.renderOutcome(run);
  }

  private renderTrial(trial: Trial, index: number): void {
    const card = this.resultEl.createDiv({ cls: "llm-lab-compare-paar", attr: { role: "group", "aria-label": t("compare.pair", index + 1) } });
    card.createDiv({ cls: "llm-lab-rolle", text: t("compare.pair", index + 1) });
    card.createDiv({ cls: "llm-lab-inhalt", text: questionOf(trial.testCase) });
    const columns = card.createDiv({ cls: "llm-lab-compare-spalten" });
    for (const side of ["left", "right"] as const) {
      const isNew = (side === "left") === trial.newOnLeft;
      const column = columns.createDiv({ cls: "llm-lab-compare-antwort" });
      const heading = t(side === "left" ? "compare.left" : "compare.right");
      column.createDiv({ cls: "llm-lab-rolle", text: this.revealed ? `${heading}: ${t(isNew ? "compare.isNew" : "compare.isOld")}` : heading });
      // Modelltext nur als Text: kein Markdown, keine Fernquellen.
      column.createDiv({ cls: "llm-lab-inhalt", text: isNew ? trial.newAnswer : trial.oldAnswer });
    }
    const row = card.createDiv({ cls: "llm-lab-aktionen" });
    const choices: [Choice, string][] = [["left", "compare.leftBetter"], ["same", "compare.same"], ["right", "compare.rightBetter"]];
    const buttons = choices.map(([pick, key]) => {
      const button = row.createEl("button", { text: t(key), attr: { "aria-pressed": String(trial.pick === pick) } });
      if (trial.pick === pick) button.addClass("is-active");
      button.disabled = this.revealed;
      return { pick, button };
    });
    for (const { pick, button } of buttons) {
      button.addEventListener("click", () => {
        if (this.revealed) return;
        trial.pick = pick;
        // In place statt neu zeichnen: der Fokus bleibt auf dem Knopf.
        for (const other of buttons) {
          other.button.setAttribute("aria-pressed", String(other.pick === pick));
          other.button.toggleClass("is-active", other.pick === pick);
        }
        this.syncReveal();
      });
    }
  }

  private syncReveal(): void {
    const row = this.revealRow;
    if (!row || !this.run) return;
    const open = this.run.trials.filter((x) => !x.pick).length;
    row.button.disabled = open > 0;
    row.note.setText(open > 0 ? t("compare.open", open) : "");
  }

  private renderOutcome(run: RunResult & { oldPrompt: string; newPrompt: string }): void {
    const o = outcomeOf(run.trials);
    const verdict = t(o.winner === "new" ? "compare.newWins" : o.winner === "old" ? "compare.oldWins" : "compare.undecided");
    const box = this.resultEl.createDiv({ cls: "llm-lab-compare-urteil", attr: { role: "status" } });
    box.createEl("strong", { text: verdict });
    box.createDiv({ text: t("compare.tally", o.newWins, o.oldWins, o.same) });
    const row = box.createDiv({ cls: "llm-lab-aktionen" });
    const copy = (key: string, text: string): void => {
      row.createEl("button", { text: t(key) }).addEventListener("click", () => void copyToClipboard(text, { copiedMessage: t("compare.copied"), failedMessage: t("compare.copyFailed") }));
    };
    if (o.winner !== "old") copy("compare.copyNew", run.newPrompt);
    if (o.winner !== "new") copy("compare.copyOld", run.oldPrompt);
  }
}
