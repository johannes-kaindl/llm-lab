import { describe, it, expect } from "vitest";
import { LabView } from "../../src/obsidian/lab_view";
import { makeFakeEl } from "../__mocks__/obsidian";

describe("LabView: Platz unter der schwebenden Navigationsleiste", () => {
  it("markiert den view-content beim Oeffnen als Host und gibt ihn beim Schliessen frei", async () => {
    const view = new LabView({} as never, []);
    const host = makeFakeEl();
    const content = (view as unknown as { contentEl: { closest?: unknown } }).contentEl;
    content.closest = (sel: string) => (sel === ".view-content" ? host : null);
    await view.onOpen();
    expect(host.className).toContain("okit-chat-host");
    await view.onClose();
    expect(host.className).not.toContain("okit-chat-host");
  });
});
