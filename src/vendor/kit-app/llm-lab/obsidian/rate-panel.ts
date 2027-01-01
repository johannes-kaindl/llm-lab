// vendored from obsidian-kit@0.178.0, src/apps/llm-lab/obsidian/rate-panel.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { Notice, setIcon, type App } from "obsidian";
import { localTime } from "../../../kit/local-stamp";
import { getLang, t } from "../../../kit/i18n";
import { confirmAction } from "../../../kit-obsidian/confirm";
import { collapsibleSection, type CollapsibleStorage } from "../../../kit-obsidian/collapsible";
import type { HubPanel } from "../../../kit-obsidian/hub";
import type { TraceRecord } from "../core/types";
import { applyFilter, TraceReader, type TraceFilter } from "../core/trace-reader";
import { type RateInput } from "../core/dataset";
import { RateDetailsModal } from "./rate-details-modal";

/** Schmaler Vertrag zum Plugin — das Panel kennt weder Plugin noch Ports (UI-STANDARD §4). */
export interface RatePanelHost {
  app: App;
  reader(): TraceReader;
  ratedIds(): Promise<Set<string>>;
  /** Speichert eine Bewertung. Der Host baut den Redaktor, weil er die Einstellungen kennt.
   *  Wirft bei einem Schreibfehler (der zugrundeliegende `dataset.add` faengt nichts ab) —
   *  das Panel faengt den Fehler und zeigt eine Notice, statt ihn als unhandled rejection
   *  verschwinden zu lassen (Befund I4). */
  rate(trace: TraceRecord, urteil: RateInput): Promise<void>;
  /** Entfernt den Record physisch aus der Trace-Datei. Liefert `true` nur bei tatsaechlichem
   *  Erfolg — der zugrundeliegende `TraceStore.removeRecord` faengt seinen eigenen Fehler
   *  bewusst ab (fail-safe) und wirft nie; ohne diesen Rueckkanal waere ein gescheitertes
   *  Loeschen fuer das Panel nicht von einem erfolgreichen zu unterscheiden (Befund I4). */
  remove(trace: TraceRecord): Promise<boolean>;
  /** Legt die Aufzeichnung als neue Notiz ab und meldet Erfolg wie Scheitern selbst. */
  exportNote(trace: TraceRecord): Promise<void>;
  /** Meldet jede Aenderung am Bestand: neuer Eintrag, geloeschter (auch ueber das CLI), Rotation
   *  (Abbau als Rueckgabe). Ohne ihn liest die Ansicht nur beim Oeffnen: ein waehrenddessen eintreffender
   *  Eintrag fehlt (gemessen 2026-11-12: 3 von 4 Zeilen), ein geloeschter bleibt stehen. */
  onTraceWritten?(lauscher: () => void): () => void;
}

/** Wie lange nach einer Meldung gesammelt wird, bevor die Ansicht neu liest: eine Folge von
 *  `log()`-Aufrufen (ein Lauf, ein Stapel) soll EIN Lesen und EIN Neuzeichnen kosten. */
const NACHLADEN_VERZOEGERUNG_MS = 250;

/** Was ein Melder schickt, ist nicht typgeprueft: alles andere als Text wird als JSON gezeigt. */
const alsText = (wert: unknown): string => (typeof wert === "string" ? wert : wert == null ? "" : JSON.stringify(wert));
const zeichen = (n: number): string => t("rate.chars", n.toLocaleString(getLang() === "de" ? "de-DE" : "en-US"));

export class RatePanel implements HubPanel<"rate"> {
  readonly id = "rate" as const;
  readonly icon = "thumbs-up";
  /** Getter, nicht Feld: setLang() laeuft in onload, nach der Modul-Auswertung.
   *  Ein Klassenfeld friere die Sprache still auf den Default ein — der i18n-Waechter
   *  meldet es zu Recht. */
  get label(): string { return t("view.tab.rate"); }

  private root!: HTMLElement;
  private filter: TraceFilter = { nurUnbewertete: true };
  private rows: TraceRecord[] = [];
  private sichtbar: TraceRecord[] = [];
  private kaputt = 0;
  private ratedIds = new Set<string>();
  private auswahl = 0;
  /** Zaehlt die Lesevorgaenge: ein aelterer, spaeter fertiger darf den neueren nicht ueberschreiben. */
  private leseFolge = 0;
  /** Fingerabdruck der zuletzt gezeichneten Daten: eine Meldung ohne neuen Inhalt zeichnet nicht neu
   *  (ein offenes Filter-Dropdown wuerde sonst mitten in der Auswahl geschlossen). */
  private gezeichnet: string | null = null;
  private abbauLauscher: (() => void) | null = null;
  private nachladen: number | null = null;
  /** Welche Abschnitte zu sind: gilt beim Weiterblaettern weiter, wird nicht gespeichert. */
  private readonly zugeklappt = new Map<string, boolean>();
  private readonly klappSpeicher: CollapsibleStorage = {
    getCollapsed: (key) => this.zugeklappt.get(key),
    setCollapsed: (key, zu) => { this.zugeklappt.set(key, zu); },
  };

  constructor(private readonly host: RatePanelHost) {}

  mount(container: HTMLElement): void {
    this.root = container.createDiv({ cls: "llm-lab-rate", attr: { tabindex: "-1" } });
    this.root.addEventListener("keydown", (ev) => this.onKey(ev));
  }

  onShow(): void {
    this.root.focus();
    this.abbauLauscher ??= this.host.onTraceWritten?.(() => this.planeNachladen()) ?? null;
    void this.reload();
  }

  onHide(): void {
    this.beendeLauschen();
  }

  destroy(): void {
    this.beendeLauschen();
    this.root.empty();
  }

  private beendeLauschen(): void {
    this.abbauLauscher?.();
    this.abbauLauscher = null;
    if (this.nachladen !== null) window.clearTimeout(this.nachladen);
    this.nachladen = null;
  }

  private planeNachladen(): void {
    // Kein Entpreller: der erste Zeitgeber bleibt stehen (Sammelfenster), ein Dauerstrom von Änderungen schöbe das Nachladen sonst ewig auf.
    if (this.nachladen !== null) return;
    this.nachladen = window.setTimeout(() => {
      this.nachladen = null;
      void this.reload();
    }, NACHLADEN_VERZOEGERUNG_MS);
  }

  private async reload(): Promise<void> {
    const folge = ++this.leseFolge;
    const { rows, kaputt } = await this.host.reader().all();
    const rated = await this.host.ratedIds();
    // Ein neuerer Lesevorgang hat begonnen, waehrend dieser wartete: sein Ergebnis gilt.
    if (folge !== this.leseFolge) return;
    const stand = `${rows.map((r) => r.id).join(",")}|${kaputt}|${[...rated].sort().join(",")}`;
    if (stand === this.gezeichnet) return;
    this.gezeichnet = stand;
    this.rows = rows;
    this.kaputt = kaputt;
    this.ratedIds = rated;
    this.render();
  }

  /** DOM = reine Funktion des Zustands (UI-STANDARD §4): der sichtbare Inhalt wird
   *  stets aus den gehaltenen Feldern abgeleitet, nie aus dem DOM zurueckgelesen. */
  private render(): void {
    this.sichtbar = applyFilter(this.rows, this.filter, this.ratedIds);
    if (this.auswahl >= this.sichtbar.length) this.auswahl = Math.max(0, this.sichtbar.length - 1);

    // Vor `empty()` fragen: danach ist ein Fokus, der in der Ansicht lag, auf <body> gefallen.
    const fokusFrei = this.fokusFrei();
    this.root.empty();
    this.renderFilter();

    const gewaehlt = this.sichtbar[this.auswahl];
    if (!gewaehlt) {
      this.root.createDiv({ cls: "llm-lab-empty", text: t("rate.empty") });
    } else {
      const liste = this.root.createDiv({ cls: "llm-lab-liste" });
      this.sichtbar.forEach((r, i) => this.renderZeile(liste, r, i));
      this.renderDetail(gewaehlt);
      this.renderAktionen(gewaehlt);
      this.renderFuss();
    }

    // Befund M2: root.empty() reisst den Fokus auf <body>, wenn er vorher auf einem
    // Knopf/Zeile lag — j/k/g/b erreichen den keydown-Listener danach nicht mehr. Der
    // Container selbst ist fokussierbar (tabindex="-1" in mount()). Gilt fuer BEIDE
    // Zweige — ein fruehes `return` im Empty-Zweig haette genau diesen Fall uebersprungen
    // (im eigenen Test aufgefallen: nach dem Bewerten des letzten unbewerteten Records
    // wird die Liste leer). Liegt der Fokus ausserhalb (Editor nebenan), bleibt er dort:
    // auch ein Nachladen durch ein fremdes `log()` zeichnet hier neu.
    if (fokusFrei) this.root.focus();
  }

  /** Der Fokus liegt in der Ansicht oder nirgends (<body>, etwa nach einem geschlossenen Dialog). */
  private fokusFrei(): boolean {
    const doc = this.root.ownerDocument;
    const aktiv = doc?.activeElement;
    return !aktiv || aktiv === doc.body || this.root.contains(aktiv);
  }

  private renderFilter(): void {
    const bar = this.root.createDiv({ cls: "llm-lab-filter" });

    const schalter = (label: string, an: boolean, um: () => void): void => {
      const b = bar.createEl("button", { text: label });
      b.toggleClass("mod-cta", an);
      b.setAttr("aria-pressed", String(an));
      b.onclick = () => { um(); this.render(); };
    };

    schalter(t("rate.filter.unrated"), this.filter.nurUnbewertete === true, () => {
      this.filter = { ...this.filter, nurUnbewertete: !this.filter.nurUnbewertete, nurFehler: false };
    });
    schalter(t("rate.filter.errors"), this.filter.nurFehler === true, () => {
      this.filter = { ...this.filter, nurFehler: !this.filter.nurFehler, nurUnbewertete: false };
    });

    const werte = (feld: "plugin" | "model"): string[] =>
      [...new Set(this.rows.map((r) => r[feld]))].sort();

    const auswahlFeld = (feld: "plugin" | "model", alle: string): void => {
      const sel = bar.createEl("select");
      sel.createEl("option", { text: alle, value: "" });
      for (const w of werte(feld)) sel.createEl("option", { text: w, value: w });
      sel.value = this.filter[feld] ?? "";
      sel.onchange = () => {
        this.filter = { ...this.filter, [feld]: sel.value || undefined };
        this.render();
      };
    };

    auswahlFeld("plugin", t("rate.filter.allPlugins"));
    auswahlFeld("model", t("rate.filter.allModels"));
  }

  private renderZeile(liste: HTMLElement, r: TraceRecord, i: number): void {
    // data-id traegt keine sichtbare Bedeutung — sie erlaubt Automatisierung (GUI-Smoke,
    // Befund M5), eine Zeile ueber ihre id statt ueber ihre Position anzusteuern. Position
    // ist bei gleichem `ts` (Millisekunden-Kollision) kein stabiler Bezugspunkt.
    const z = liste.createDiv({ cls: "llm-lab-zeile", attr: { "data-id": r.id } });
    z.toggleClass("is-active", i === this.auswahl);
    z.onclick = () => { this.auswahl = i; this.render(); };

    z.createSpan({ text: localTime(new Date(r.ts)) });
    z.createSpan({ cls: "llm-lab-zeile-meta", text: `${r.plugin} · ${r.feature} · ${r.model}` });

    // Zustand nie ueber Farbe allein (WCAG 1.4.1): Icon UND Text.
    const status = z.createSpan({ cls: "llm-lab-urteil" });
    const bewertet = this.ratedIds.has(r.id);
    setIcon(status.createSpan(), bewertet ? "check" : "circle-dashed");
    status.createSpan({ text: t(bewertet ? "rate.rated" : "rate.unrated") });
  }

  /** Eine Aufzeichnung in Abschnitten zum Auf- und Zuklappen, je mit Laenge, darueber die Sprungmarken. Alles ist zu bis auf die
   *  Antwort (oder den Fehler), damit das Bewerten ohne Klick bleibt. Aller Text stammt von fremden Plugins: nur `text`, nie HTML oder Markdown. */
  private renderDetail(r: TraceRecord): void {
    const marken = this.root.createDiv({ cls: "llm-lab-spruenge", attr: { "aria-label": t("rate.jump") } });
    const d = this.root.createDiv({ cls: "llm-lab-detail" });
    // Je Art eine Marke; gibt es die Art mehrfach (Verlauf), gilt der letzte Abschnitt: die aktuelle Eingabe.
    const ziele = new Map<string, { name: string; body: HTMLElement }>();
    const abschnitt = (art: string, key: string, name: string, titel: string, offen = false): HTMLElement => {
      const body = collapsibleSection(d, { title: titel, defaultCollapsed: !offen, key, storage: this.klappSpeicher });
      ziele.set(art, { name, body });
      return body;
    };
    const textAbschnitt = (art: string, key: string, name: string, wert: unknown, offen = false): void => {
      const text = alsText(wert);
      abschnitt(art, key, name, `${name} · ${zeichen(text.length)}`, offen).createDiv({ cls: "llm-lab-inhalt", text });
    };

    // Runden, die nur Werkzeuge riefen, melden eine leere Antwort: nichts zu lesen, also kein Abschnitt.
    const messages = r.messages.filter((m) => m.role !== "assistant" || alsText(m.content).trim() !== "");
    messages.forEach((m, i) => {
      // Gezaehlt von hinten: „die letzte Eingabe“ bleibt beim Weiterblaettern offen, gleich wie lang der Verlauf ist.
      const spaeter = messages.slice(i + 1).filter((x) => x.role === m.role).length;
      const namen: Record<string, string> = { system: t("rate.section.system"), user: t("rate.section.user"), assistant: t("rate.section.history") };
      textAbschnitt(m.role, `${m.role}:${spaeter}`, namen[m.role] ?? m.role, m.content);
    });
    if (r.response.reasoning) textAbschnitt("thinking", "thinking", t("rate.section.thinking"), r.response.reasoning);
    this.renderToolCalls(r, abschnitt);
    if (r.error !== undefined) textAbschnitt("error", "error", t("rate.section.error"), r.error, true);
    else textAbschnitt("answer", "answer", t("rate.section.answer"), r.response.content, true);

    const params = Object.entries(r.params ?? {});
    if (params.length > 0) {
      const text = params.map(([k, v]) => `${k}: ${alsText(v)}`).join("\n");
      abschnitt("params", "params", t("rate.params"), `${t("rate.params")} · ${zeichen(text.length)}`).createDiv({ cls: "llm-lab-inhalt", text });
    }

    for (const { name, body } of ziele.values()) {
      marken.createEl("button", { text: name }).onclick = () => this.springe(body);
    }

    const meta = [`${r.latencyMs} ms`];
    if (r.ttftMs != null) meta.push(`TTFT ${r.ttftMs} ms`);
    if (r.finishReason) meta.push(r.finishReason);
    if (r.promptTemplateHash) meta.push(`#${r.promptTemplateHash}`);
    if (r.turnId) meta.push(`turn ${r.turnId}`);
    d.createDiv({ cls: "llm-lab-zeile-meta", text: meta.join(" · ") });
  }

  /** Die Werkzeug-Aufrufe als ein Abschnitt, darin jeder Aufruf fuer sich auf- und zuklappbar. */
  private renderToolCalls(r: TraceRecord, abschnitt: (art: string, key: string, name: string, titel: string) => HTMLElement): void {
    const aufrufe = r.toolCalls ?? [];
    if (aufrufe.length === 0) return;
    const laenge = (c: (typeof aufrufe)[number]): number => alsText(c.arguments).length + alsText(c.result).length;
    const summe = aufrufe.reduce((n, c) => n + laenge(c), 0);
    const liste = abschnitt("tools", "tools", t("rate.section.tools"), `${t("rate.toolCalls", aufrufe.length)} · ${zeichen(summe)}`);
    for (const c of aufrufe) {
      // Scheitern steht als Text da, nicht nur als Farbe (WCAG 1.4.1).
      const name = c.failed ? t("rate.toolFailed", c.name) : c.name;
      const body = collapsibleSection(liste, { title: `${name} · ${zeichen(laenge(c))}` });
      if (c.arguments) body.createDiv({ cls: "llm-lab-inhalt", text: c.arguments });
      if (c.result !== undefined) body.createDiv({ cls: "llm-lab-inhalt llm-lab-ergebnis", text: c.result });
    }
  }

  /** Sprungmarke: den Abschnitt oeffnen (ueber seinen Kopf, damit sich der Zustand merkt), an den Anfang rollen und den Fokus dorthin setzen. */
  private springe(body: HTMLElement): void {
    const section = body.parentElement;
    const kopf = section?.querySelector<HTMLElement>(".okit-collapsible-header");
    if (!section || !kopf) return;
    if (body.hasClass("is-collapsed")) kopf.click();
    kopf.focus({ preventScroll: true });
    section.scrollIntoView?.({ block: "start" });
  }

  private renderFuss(): void {
    const f = this.root.createDiv({ cls: "llm-lab-fuss" });
    f.createDiv({ text: t("rate.count", this.sichtbar.length, this.rows.length) });
    if (this.kaputt > 0) f.createDiv({ text: t("rate.broken", this.kaputt) });
  }

  private renderAktionen(r: TraceRecord): void {
    const bar = this.root.createDiv({ cls: "llm-lab-aktionen" });

    // Aktionen gehoeren in den INHALT, nicht in den View-Kopf: in einer Seitenleiste
    // blendet Obsidian den Kopf per app.css aus, eine addAction()-Aktion waere dort
    // null Pixel hoch (UI-STANDARD §4).
    const knopf = (label: string, icon: string, aus: boolean, tun: () => void): void => {
      const b = bar.createEl("button");
      setIcon(b.createSpan(), icon);
      b.createSpan({ text: label });
      b.disabled = aus;
      b.onclick = tun;
    };

    const fehler = r.error !== undefined;
    knopf(t("rate.up"), "thumbs-up", fehler, () => void this.bewerte(r, "up"));
    knopf(t("rate.down"), "thumbs-down", fehler, () => void this.bewerte(r, "down"));
    knopf(t("rate.details"), "pencil", fehler, () => this.vertiefe(r, "up"));
    knopf(t("rate.export"), "file-down", false, () => void this.host.exportNote(r));
    knopf(t("rate.delete"), "trash-2", false, () => void this.loesche(r));

    if (fehler) bar.createDiv({ cls: "llm-lab-fuss", text: t("rate.errorNotRateable") });
  }

  private async bewerte(r: TraceRecord, verdict: "up" | "down"): Promise<void> {
    if (r.error !== undefined) return;
    const vorherigeSichtbar = this.sichtbar;
    const vorherigerIndex = vorherigeSichtbar.indexOf(r);
    try {
      await this.host.rate(r, { verdict, tags: [] });
    } catch (e) {
      console.warn("LLM Lab: Bewertung konnte nicht gespeichert werden", e);
      new Notice(t("rate.rateFailed"));
      return;
    }
    this.ratedIds.add(r.id);
    this.weiter(vorherigeSichtbar, vorherigerIndex);
  }

  /** Vertiefung: Urteil MIT Tags, Notiz und Korrektur. Ohne Urteil kein Dialog —
   *  die Vertiefung ergaenzt eine Bewertung, sie ersetzt sie nicht. */
  private vertiefe(r: TraceRecord, verdict: "up" | "down"): void {
    if (r.error !== undefined) return;
    const vorherigeSichtbar = this.sichtbar;
    const vorherigerIndex = vorherigeSichtbar.indexOf(r);
    new RateDetailsModal(this.host.app, verdict, (urteil) => {
      if (!urteil) return;
      void (async () => {
        try {
          await this.host.rate(r, urteil);
        } catch (e) {
          console.warn("LLM Lab: Bewertung konnte nicht gespeichert werden", e);
          new Notice(t("rate.rateFailed"));
          return;
        }
        this.ratedIds.add(r.id);
        this.weiter(vorherigeSichtbar, vorherigerIndex);
      })();
    }).open();
  }

  private async loesche(r: TraceRecord): Promise<void> {
    const ok = await confirmAction(this.host.app, {
      title: t("rate.deleteConfirm.title"),
      message: t("rate.deleteConfirm.body"),
      confirmLabel: t("rate.deleteConfirm.cta"),
      warning: true,   // Default ist ohnehin true; hier explizit, weil destruktiv
    });
    if (!ok) return;
    const entfernt = await this.host.remove(r);
    if (!entfernt) {
      new Notice(t("rate.deleteFailed"));
      return;
    }
    this.rows = this.rows.filter((x) => x.id !== r.id);
    this.render();
  }

  /** Nach einem Urteil zum naechsten Record — das ist der Durchratter-Rhythmus.
   *
   *  Nimmt die sichtbare Liste UND die Auswahl-Position von VOR der Bewertung entgegen
   *  (Befund I1): `this.sichtbar`/`this.auswahl` wuerden nach `render()` schon die neue,
   *  um den eben bewerteten Record verkuerzte Liste zeigen — eine blinde `+1` darauf
   *  ueberspringt bei aktivem "nur unbewertete"-Filter immer den naechsten Record. Der
   *  korrekte naechste Record ist der, der in der ALTEN Reihenfolge direkt auf den eben
   *  bewerteten folgte — dessen id wird in der NEUEN (gefilterten) Liste wiedergefunden. */
  private weiter(vorherigeSichtbar: TraceRecord[], vorherigerIndex: number): void {
    const naechsteId = vorherigeSichtbar[vorherigerIndex + 1]?.id;
    const neueSichtbar = applyFilter(this.rows, this.filter, this.ratedIds);
    const idx = naechsteId ? neueSichtbar.findIndex((x) => x.id === naechsteId) : -1;
    this.auswahl = idx >= 0 ? idx : Math.min(this.auswahl, Math.max(0, neueSichtbar.length - 1));
    this.render();
  }

  private onKey(ev: KeyboardEvent): void {
    // Ein Abschnittskopf hat die Taste schon verbraucht (Enter klappt ihn um): sonst oeffnete sie zugleich die Vertiefung.
    if (ev.defaultPrevented) return;
    // Befund M3: ohne diese Wache faengt der Listener (am Container, alle Kind-Events
    // bubblen hoch) auch Tasten ab, die einem fokussierten Filter-Control gehoeren —
    // Enter auf einem Filter-Knopf oeffnete das Vertiefungs-Modal statt den Filter
    // umzuschalten, j/k im <select> ersetzten dessen Typeahead-Suche.
    const ziel = ev.target as { tagName?: string } | null;
    if (ziel?.tagName && ["INPUT", "SELECT", "BUTTON", "TEXTAREA"].includes(ziel.tagName)) return;

    const r = this.sichtbar[this.auswahl];
    if (!r) return;
    const tasten: Record<string, () => void> = {
      j: () => { this.auswahl = Math.min(this.auswahl + 1, this.sichtbar.length - 1); this.render(); },
      k: () => { this.auswahl = Math.max(this.auswahl - 1, 0); this.render(); },
      g: () => void this.bewerte(r, "up"),
      b: () => void this.bewerte(r, "down"),
      Delete: () => void this.loesche(r),
      Enter: () => this.vertiefe(r, "up"),
    };
    const tun = tasten[ev.key];
    if (!tun) return;
    ev.preventDefault();
    tun();
  }

  // ── oeffentlich fuer die Commands aus main.ts ────────────────────────────
  rateCurrent(verdict: "up" | "down"): void {
    const r = this.sichtbar[this.auswahl];
    if (r) void this.bewerte(r, verdict);
  }
  deleteCurrent(): void {
    const r = this.sichtbar[this.auswahl];
    if (r) void this.loesche(r);
  }
}
