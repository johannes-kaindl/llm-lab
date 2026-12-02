import { Plugin } from "obsidian";
import { mountLlmLab, type LlmLabApi, type LlmLabApp } from "./vendor/kit-app/llm-lab";

/** Alles Fachliche liegt im Kit (`obsidian-kit` `src/apps/llm-lab/`, vendort unter `src/vendor/kit-app/`); dieses Plugin ruft nur den Einstieg und bietet die API an. */
export default class LlmLabPlugin extends Plugin {
  /** Zustand und Abläufe; der GUI-Smoke liest sie über `app.plugins.plugins["llm-lab"].lab`. */
  lab!: LlmLabApp;
  /** Öffentlicher Vertrag für Nachbarplugins (`app.plugins.plugins["llm-lab"]?.api`). */
  api!: LlmLabApi;

  async onload(): Promise<void> {
    this.lab = await mountLlmLab(this);
    this.api = this.lab.api;
  }
}
