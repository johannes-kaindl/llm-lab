// vendored from obsidian-kit@0.178.0, src/apps/llm-lab/index.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** LLM Lab als App im Kit: nimmt LLM-Aufrufe anderer Plugins ueber `plugin.api` entgegen, legt sie als JSONL im Plugin-Ordner ab und bietet die Bewerten-Ansicht.
 *  Das Plugin im Repo traegt nur Manifest, `main.ts` (Klasse `extends Plugin`, ruft `mountLlmLab` und reicht `api` durch) und `styles.css` (aus den Kit-Konstanten, die der Kopf von `css.ts` nennt, und `LLM_LAB_CSS`).
 *  `LLM_LAB_CSS` (nur die eigenen Regeln) steht in `css.ts` und wird hier bewusst nicht re-exportiert: sonst landet das CSS ein zweites Mal in `main.js`.
 *  Kein Export ueber das Haupt-Barrel; vendort wird `src/apps/llm-lab/` ueber `tools/kit-sync` nach `src/vendor/kit-app/llm-lab/`. */
import type { Plugin } from "obsidian";
import { initPluginLanguage } from "../../kit-obsidian/plugin-language";
import { LLM_LAB_STRINGS, START_OVER } from "./strings";
import { LlmLabApp } from "./obsidian/app";
import { watchExternalSettings } from "../../kit-obsidian/external-settings";

export { LLM_LAB_STRINGS, LLM_LAB_STRINGS_EN, LLM_LAB_STRINGS_DE } from "./strings";
export { LlmLabApp } from "./obsidian/app";
export { LLM_LAB_API_VERSION, type LlmLabApi, type LabLogInput, type LabStatus } from "./core/api";

/** Registriert Texte, Einstellungen, Statusleiste, Befehle, Ribbon, Ansicht und Einstellungs-Tab. Rueckgabe ist die App; ihre `api` ist der oeffentliche Vertrag, den das Plugin als `plugin.api` anbietet.
 *  Aufrufort: `onload`. */
export async function mountLlmLab(plugin: Plugin): Promise<LlmLabApp> {
  initPluginLanguage({ strings: LLM_LAB_STRINGS });
  const lab = new LlmLabApp(plugin);
  // Vor dem ersten loadData: Sync vom anderen Gerät neu einlesen (Kit `external-settings`).
  const external = watchExternalSettings(plugin, () => lab.settings, (data) => lab.reloadSettings(data), { startOver: START_OVER });
  await external.start(async () => {
    await lab.load();
    // Auch nach einem Warten: `main.ts` liest `api` schon am Ende von `onload`.
    Object.assign(plugin, { api: lab.api });
  });
  return lab;
}
