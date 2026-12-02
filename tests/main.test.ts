import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { findVendoredCss, missingKitCss } from "./vendor/kit/kit-css";
import LlmLabPlugin from "../src/main";
import { findLabApi } from "../src/vendor/kit-obsidian/lab-client";

function host() {
  const files = new Map<string, string>();
  const adapter = {
    exists: async (p: string) => files.has(p),
    mkdir: async () => {},
    stat: async () => null,
    list: async () => ({ files: [], folders: [] }),
    read: async () => "",
    write: async () => {},
    append: async () => {},
    remove: async () => {},
  };
  return { vault: { configDir: ".obsidian", adapter }, workspace: { getActiveViewOfType: () => null } };
}

describe("LlmLabPlugin (Verdrahtung)", () => {
  it("mounts the kit app on load: commands, setting tab, view, api", async () => {
    const app = host();
    const plugin = new LlmLabPlugin(app as never, { id: "llm-lab", name: "LLM Lab", version: "0.0.0", dir: ".obsidian/plugins/llm-lab" } as never);
    await plugin.onload();
    expect((plugin as unknown as { commands: { id: string }[] }).commands.map((c) => c.id)).toEqual(["toggle-pause", "open-view", "rate-up", "rate-down", "delete-record"]);
    expect((plugin as unknown as { settingTabs: unknown[] }).settingTabs).toHaveLength(1);
    const found = findLabApi({ plugins: { plugins: { "llm-lab": plugin } } });
    expect(found.ok).toBe(true);
    expect(plugin.api.apiVersion).toBe(4);
  });
  it("styles.css carries every vendored kit stylesheet constant (LLM_LAB_CSS)", () => {
    expect(findVendoredCss("src/vendor").map((v) => v.name)).toContain("LLM_LAB_CSS");
    expect(missingKitCss("src/vendor", readFileSync("styles.css", "utf8"))).toEqual([]);
  });
});
