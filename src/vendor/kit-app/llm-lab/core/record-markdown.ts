// vendored from obsidian-kit@0.178.0, src/apps/llm-lab/core/record-markdown.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Eine Aufzeichnung als Markdown-Text fuer eine Notiz. Aller Text stammt von fremden Plugins oder vom Modell: er steht in Zaeunen, die laenger sind als jede
// Backtick-Folge darin, und wird so weder gerendert noch ausgefuehrt. Ueberschriften nennen nur eigene Woerter.
import { t } from "../../../kit/i18n";
import { localDate, localTime } from "../../../kit/local-stamp";
import { wrapInFence } from "../../../kit/fences";
import type { TraceRecord } from "./types";

const asText = (value: unknown): string => (typeof value === "string" ? value : value == null ? "" : JSON.stringify(value));

export function recordMarkdown(r: TraceRecord): string {
  const blocks: string[] = [];
  const section = (title: string, value: unknown, level = "##"): void => {
    blocks.push(`${level} ${title}`, wrapInFence("text", asText(value)));
  };

  const meta = [
    `${localDate(new Date(r.ts))} ${localTime(new Date(r.ts))} · ${r.plugin} · ${r.feature} · ${r.model}`,
    [`${r.latencyMs} ms`, r.ttftMs == null ? "" : `TTFT ${r.ttftMs} ms`, r.finishReason ?? "", r.turnId ? `turn ${r.turnId}` : ""].filter(Boolean).join(" · "),
  ];
  blocks.push(wrapInFence("text", meta.join("\n")));

  const names: Record<string, string> = { system: "rate.section.system", user: "rate.section.user", assistant: "rate.section.history" };
  for (const m of r.messages) {
    // Leere fruehere Antworten sind Runden, die nur Werkzeuge riefen.
    if (m.role === "assistant" && asText(m.content).trim() === "") continue;
    const key = names[m.role];
    section(key === undefined ? asText(m.role).replace(/[^\p{L}\p{N} _-]/gu, "") : t(key), m.content);
  }
  if (r.response.reasoning) section(t("rate.section.thinking"), r.response.reasoning);
  const calls = r.toolCalls ?? [];
  if (calls.length > 0) {
    blocks.push(`## ${t("rate.section.tools")}`);
    for (const [i, c] of calls.entries()) {
      const name = c.failed ? t("rate.toolFailed", c.name) : c.name;
      section(`${i + 1}`, [name, asText(c.arguments), asText(c.result)].filter(Boolean).join("\n\n"), "###");
    }
  }
  if (r.error !== undefined) section(t("rate.section.error"), r.error);
  else section(t("rate.section.answer"), r.response.content);
  const params = Object.entries(r.params ?? {});
  if (params.length > 0) section(t("rate.params"), params.map(([k, v]) => `${k}: ${asText(v)}`).join("\n"));

  return `${blocks.join("\n\n")}\n`;
}
