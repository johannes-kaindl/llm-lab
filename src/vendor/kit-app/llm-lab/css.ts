// vendored from obsidian-kit@0.161.0, src/apps/llm-lab/css.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// LLM Lab — die eigenen CSS-Regeln des Plugins (Praefix `llm-lab-`). Das Kit injiziert kein CSS: das Plugin schreibt `styles.css` aus `HUB_CSS`, `CHAT_HOST_CSS` (die Ansicht benutzt beide Bausteine)
// und `LLM_LAB_CSS`; sein Verdrahtungstest (`kit-css`) verlangt jede der Konstanten wortgleich, so driftet die Kopie nicht still. Reines Literal, nur Theme-Variablen (UI-STANDARD §3).

export const LLM_LAB_CSS = `

/* ── Bewerten-Panel ───────────────────────────────────────────────────────── */
.llm-lab-rate { display: flex; flex-direction: column; gap: var(--size-4-2); height: 100%; }

.llm-lab-filter { display: flex; flex-wrap: wrap; gap: var(--size-4-2); align-items: center; }

.llm-lab-liste {
  flex: 0 0 auto;
  max-height: 30vh;
  overflow-y: auto;
  border: 1px solid var(--background-modifier-border);
  border-radius: var(--radius-s);
}

.llm-lab-zeile {
  display: flex;
  gap: var(--size-4-2);
  align-items: center;
  padding: var(--size-4-1) var(--size-4-2);
  cursor: pointer;
}
.llm-lab-zeile:hover { background: var(--background-modifier-hover); }
.llm-lab-zeile.is-active { background: var(--background-modifier-active-hover); }
.llm-lab-zeile-meta { color: var(--text-muted); font-size: var(--font-ui-smaller); }

/* Zustand nie ueber Farbe allein (WCAG 1.4.1): Icon UND Text. */
.llm-lab-urteil { display: inline-flex; align-items: center; gap: var(--size-4-1); font-size: var(--font-ui-smaller); }

.llm-lab-detail {
  flex: 1 1 auto;
  overflow-y: auto;
  padding: var(--size-4-2);
  background: var(--background-secondary);
  border-radius: var(--radius-s);
}
.llm-lab-nachricht { margin-bottom: var(--size-4-3); }
.llm-lab-rolle { color: var(--text-muted); font-size: var(--font-ui-smaller); text-transform: uppercase; }
.llm-lab-inhalt { white-space: pre-wrap; word-break: break-word; }

.llm-lab-extras { margin-top: var(--size-4-2); }
.llm-lab-extras summary { color: var(--text-muted); font-size: var(--font-ui-smaller); cursor: pointer; }
.llm-lab-ergebnis { color: var(--text-muted); }

.llm-lab-aktionen { display: flex; flex-wrap: wrap; gap: var(--size-4-2); }

.llm-lab-fuss { color: var(--text-muted); font-size: var(--font-ui-smaller); }

.llm-lab-empty { color: var(--text-muted); padding: var(--size-4-4); text-align: center; }

/* RateDetailsModal, "Bessere Antwort": volle Modalbreite statt der schmalen
   Setting-Control-Spalte (UI-STANDARD-Anmerkung 2026-09-16). display: block hebt Obsidians
   Standard-Zeilenlayout (.setting-item ist sonst flex row, Info und Control nebeneinander)
   auf, Info und Control stapeln sich dadurch als normale Blockkinder. */
.llm-lab-correction-setting { display: block; }
.llm-lab-correction-setting .setting-item-control { width: 100%; margin-top: var(--size-4-2); }
.llm-lab-correction-setting .setting-item-control textarea { width: 100%; }
`;
