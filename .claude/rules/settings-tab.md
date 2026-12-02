---
paths:
  - "src/vendor/kit-app/llm-lab/obsidian/settings-tab.ts"
  - "scripts/gui-smoke.ts"
---

# Settings-Tab — deklarativ

> Der Code liegt in `obsidian-kit` (`src/apps/llm-lab/`, Tests `tests/apps/llm-lab/`) und ist hier nur vendort (`src/vendor/`): nie hier ändern, sondern im Kit, dann Tag, Pin und `sh tools/sync-kit.sh`. Pfade unten, die `src/core/…` oder `src/obsidian/…` nennen, meinen die Datei gleichen Namens im Kit (kebab-case).

Gotchas zum Einstellungs-Tab (`getSettingDefinitions()`, Floor 1.15.1, kein `display()`).

**Zwei Regeln, die beim Anfassen des Settings-Tabs gelten** (beide gemessen, nicht vermutet):

1. **Eine Zeile ohne Regler braucht im deklarativen Modell trotzdem einen Renderer.** Eine reine name/desc-Definition überspringt der native Renderer stillschweigend. Deshalb sind Ablageort, Maskierungs-Grenzen und die Grenze des Ordner-Filters `render`-Hatches. Prüfpunkt 23 im GUI-Smoke bewacht das (jede Definition hat eine Zeile).

2. **Die Wertprüfung gehört in `setControlValue`, nicht nur in `validate`.** `validate` ist die Anzeige im Feld; ohne die Wache am Schreibweg stünde `NaN` in den Einstellungen (Prüfpunkt 25).

**Neuzeichnen** ist `this.update()` (Rezept des Kits, Welle 40); der Walker `renderSettingDefinitions` wird hier nicht mehr vendort.
