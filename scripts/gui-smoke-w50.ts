/**
 * Prüfpunkte W50 des GUI-Smoke: je eine nutzersichtbare Änderung aus `CHANGELOG.md`, Schutz vor Datenverlust
 * und fremdem Zugriff zuerst. Teil von `gui-smoke.ts`; allein fahren mit `--nur w50`.
 *
 * Kein Modell: der Endpunkt ist der zentrale LLM-Stub im Treiber-Prozess. Jeder Punkt stellt seinen Stand
 * selbst her und räumt ihn ab; die Einstellungen schreibt `gui-smoke.ts` am Ende zurück.
 */

import { randomUUID } from "node:crypto";

import { Cdp, pollUntil, schliesseEinstellungen } from "../../../tools/obsidian-cdp/cdp.js";
import { startLlmStub } from "../../../tools/obsidian-cdp/llm-stub.js";

export const PUNKTE_W50 = [
  "W50-1 Unlesbare data.json: das Plugin startet nicht und laesst die Datei, wie sie ist",
  "W50-2 Neubeginn mit Standardwerten: nichts wird mitgeschrieben, alte Traces bleiben",
  "W50-3 Ein Endpunkt-Schluessel geht nicht an einen anderen Server",
  "W50-4 Ein Speichern, das die Datei nicht erreicht, wird gemeldet",
  "W50-5 Geheimnis-Felder in JSON werden mit Maskierung ersetzt",
  "W50-6 Schalter je Plugin: aus heisst nichts Neues von diesem Plugin",
  "W50-7 Schalter fuer Verbindungstests: an schreibt settings-probe mit",
  "W50-8 Aufzeichnung in Abschnitten: Sprungmarken, Denken sichtbar aufklappbar",
  "W50-9 Zeile zum Ablageort nennt den Trace-Ordner und hat einen Knopf zum Oeffnen",
] as const;

type Punkt = (typeof PUNKTE_W50)[number];

export interface W50Kontext {
  cdp: Cdp;
  pluginId: string;
  /** Plugin-Ordner relativ zum Vault. */
  base: string;
  tracesDir: string;
  heuteDatei: string;
  record: (name: Punkt, passed: boolean, detail?: string) => void;
  unmeasured: (name: Punkt, grund: string) => void;
}

const warte = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export async function pruefeW50(k: W50Kontext): Promise<void> {
  const { cdp } = k;
  const id = JSON.stringify(k.pluginId);
  const plugin = `app.plugins.plugins[${id}]`;
  const dataPfad = JSON.stringify(`${k.base}/data.json`);

  const neuLaden = async (): Promise<void> => {
    await cdp.evaluate(`
      await app.plugins.disablePlugin(${id});
      await app.plugins.enablePlugin(${id});
      await new Promise(r => setTimeout(r, 800));
      return true;
    `);
  };
  const bereit = (): Promise<unknown> => pollUntil(cdp, `return ${plugin}?.api ? true : null;`, 15_000, 300);
  const logge = (extra: Record<string, unknown>): Promise<string> => cdp.evaluate<string>(`
    return ${plugin}.api.log(Object.assign({
      plugin: "smoke-w50", feature: "chat", model: "stub-modell",
      endpointUrl: "http://127.0.0.1:1234/v1/chat/completions",
      messages: [{ role: "user", content: "hello" }], content: "hi", latencyMs: 1,
    }, ${JSON.stringify(extra)}));
  `);
  /** Die Trace-Zeile zur id, oder `null`, wenn sie auch nach der Wartezeit nicht da ist. */
  const zeile = async (traceId: string, ms = 4000): Promise<string | null> => {
    const bis = Date.now() + ms;
    for (;;) {
      const treffer = await cdp.evaluate<string>(`
        const p = ${JSON.stringify(k.heuteDatei)};
        if (!(await app.vault.adapter.exists(p))) return "";
        return (await app.vault.adapter.read(p)).split("\\n").find((l) => l.includes(${JSON.stringify(traceId)})) || "";
      `);
      if (treffer) return treffer;
      if (Date.now() >= bis) return null;
      await warte(300);
    }
  };
  const setze = async (key: string, wert: unknown): Promise<void> => {
    await cdp.evaluate(`
      const tab = (app.setting.pluginTabs || []).find((t) => t.id === ${id});
      await tab.setControlValue(${JSON.stringify(key)}, ${JSON.stringify(wert)});
      return true;
    `);
    await warte(300);
  };
  /** Ein Punkt, der im Treiber abbricht, ist nicht gemessen; die folgenden laufen weiter. */
  const punkt = async (name: Punkt, fn: () => Promise<void>): Promise<void> => {
    try { await fn(); } catch (e) { k.unmeasured(name, `Abbruch im Treiber: ${(e as Error).message}`); }
  };

  // --- W50-1 und W50-2: unlesbare data.json, dann Neubeginn -----------------
  // Vorher steht eine lesbare data.json auf der Platte und eine 30 Tage alte Trace-Datei: an ihr haengt, ob der Neubeginn etwas loescht.
  const alt = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
  const altDatei = JSON.stringify(`${k.tracesDir}/${alt}.jsonl`);
  const gut = await cdp.evaluate<string>(`
    await ${plugin}.lab.saveSettings();
    return await app.vault.adapter.read(${dataPfad});
  `);
  const KAPUTT = "{ \"enabled\": tru";
  try {
    await punkt(PUNKTE_W50[0], async () => {
      await cdp.evaluate(`
        await app.plugins.disablePlugin(${id});
        if (!(await app.vault.adapter.exists(${JSON.stringify(k.tracesDir)}))) await app.vault.adapter.mkdir(${JSON.stringify(k.tracesDir)});
        await app.vault.adapter.write(${altDatei}, '{"id":"w50-alt"}\\n');
        await app.vault.adapter.write(${dataPfad}, ${JSON.stringify(KAPUTT)});
        document.querySelectorAll(".notice").forEach((n) => n.remove());
        await app.plugins.enablePlugin(${id});
        await new Promise(r => setTimeout(r, 1500));
        return true;
      `);
      const lage = await cdp.evaluate<{ api: boolean; datei: string; hinweis: string }>(`
        return {
          api: Boolean(${plugin}?.api),
          datei: await app.vault.adapter.read(${dataPfad}),
          hinweis: [...document.querySelectorAll(".notice")].map((n) => n.textContent || "").find((t) => /has not started|nicht gestartet/.test(t)) || "",
        };
      `);
      k.record(PUNKTE_W50[0], !lage.api && lage.datei === KAPUTT && lage.hinweis !== "",
        `api ${lage.api ? "DA" : "fehlt"} · Datei ${lage.datei === KAPUTT ? "unveraendert" : "UEBERSCHRIEBEN"} · Hinweis ${lage.hinweis ? "da" : "fehlt"}`);
    });

    await punkt(PUNKTE_W50[1], async () => {
      const geklickt = await cdp.evaluate<boolean>(`
        const b = [...document.querySelectorAll(".notice button")].find((e) => /Start over with default settings|Mit Standardwerten neu beginnen/.test(e.textContent || ""));
        if (!b) return false;
        b.click(); return true;
      `);
      if (!geklickt) {
        k.record(PUNKTE_W50[1], false, "kein Knopf fuer den Neubeginn im Hinweis");
        return;
      }
      await bereit();
      await warte(800);
      const lage = await cdp.evaluate<{ recording: boolean; alt: boolean; kopie: boolean }>(`
        const dateien = (await app.vault.adapter.list(${JSON.stringify(k.base)})).files;
        return {
          recording: ${plugin}.api.status().recording,
          alt: await app.vault.adapter.exists(${altDatei}),
          kopie: dateien.some((f) => /data-unreadable-.*\\.json$/.test(f)),
        };
      `);
      const neu = await zeile(await logge({}), 1500);
      k.record(PUNKTE_W50[1], !lage.recording && neu === null && lage.alt && lage.kopie,
        `recording ${String(lage.recording)} · neue Zeile ${neu === null ? "keine" : "GESCHRIEBEN"} · alte Datei ${lage.alt ? "bleibt" : "WEG"} · Kopie ${lage.kopie ? "da" : "fehlt"}`);
    });
  } finally {
    await cdp.evaluate(`
      await app.plugins.disablePlugin(${id});
      await app.vault.adapter.write(${dataPfad}, ${JSON.stringify(gut)});
      for (const f of (await app.vault.adapter.list(${JSON.stringify(k.base)})).files) {
        if (/data-unreadable-.*\\.json$/.test(f)) await app.vault.adapter.remove(f);
      }
      if (await app.vault.adapter.exists(${altDatei})) await app.vault.adapter.remove(${altDatei});
      document.querySelectorAll(".notice").forEach((n) => n.remove());
      await app.plugins.enablePlugin(${id});
      return true;
    `);
    await bereit();
  }
  // Fuer die folgenden Punkte: Mitschreiben an, Standardgrenzen, nichts ausgeschlossen ausser dem Verbindungstest.
  await cdp.evaluate(`
    const lab = ${plugin}.lab;
    Object.assign(lab.settings, { enabled: true, keepDays: 7, maxBytes: 20000000, excludedFeatures: ["settings-probe"], excludedFolders: [], redactPiiInTrace: false });
    await lab.saveSettings();
    return true;
  `);

  // --- W50-3: Schluessel und Server ------------------------------------------
  await punkt(PUNKTE_W50[2], async () => {
    const stubA = await startLlmStub({ models: ["stub-modell"] });
    const stubB = await startLlmStub({ models: ["stub-modell"] });
    // Das Kit liest nur Eintraege der Form `<plugin>-ep-<uuid>`; jede andere id bleibt ungelesen. Je Lauf ein neuer Eintrag:
    // der Vermerk „Schluessel gehoert zu Server“ bleibt auf dem Geraet liegen.
    const secretId = `${k.pluginId}-ep-${randomUUID()}`;
    const schluessel = "smoke-key-not-real";
    const richte = async (url: string): Promise<void> => {
      await cdp.evaluate(`
        const lab = ${plugin}.lab;
        lab.settings.compareEndpoints = [{ id: "w50-stub", url: ${JSON.stringify(url)}, model: "stub-modell", secretId: ${JSON.stringify(secretId)} }];
        lab.settings.compareChoice = {};
        await lab.saveSettings();
        return true;
      `);
      await neuLaden();
      await bereit();
      await cdp.evaluate(`await ${plugin}.lab.compareConnection().resolve({ force: true }); return true;`);
    };
    const mitSchluessel = (stub: typeof stubA): boolean => stub.anfragen().some((a) => String(a.header.authorization ?? "").includes(schluessel));
    try {
      await cdp.evaluate(`app.secretStorage.setSecret(${JSON.stringify(secretId)}, ${JSON.stringify(schluessel)}); return true;`);
      await richte(stubA.urlV1);
      // Wie von einem anderen Geraet: dieselbe Zeile zeigt auf einen anderen Server.
      await richte(stubB.urlV1);
      const anA = mitSchluessel(stubA);
      const anB = mitSchluessel(stubB);
      if (!anA) k.unmeasured(PUNKTE_W50[2], `Vorbedingung: der erste Server bekam den Schluessel nicht (${stubA.anfragen().length} Anfragen)`);
      else k.record(PUNKTE_W50[2], !anB && stubB.anfragen().length > 0,
        `Server A mit Schluessel · Server B ${stubB.anfragen().length} Anfrage(n), ${anB ? "MIT" : "ohne"} Schluessel`);
    } finally {
      await cdp.evaluate(`
        app.secretStorage.setSecret(${JSON.stringify(secretId)}, "");
        const lab = ${plugin}.lab;
        lab.settings.compareEndpoints = [];
        await lab.saveSettings();
        return true;
      `);
      await stubA.stop();
      await stubB.stop();
    }
  });

  // --- W50-4: Speichern, das nicht ankommt -----------------------------------
  await punkt(PUNKTE_W50[3], async () => {
    try {
      const treffer = await cdp.evaluate<number>(`
        document.querySelectorAll(".notice").forEach((n) => n.remove());
        const a = app.vault.adapter;
        const w = { hits: 0, own: Object.prototype.hasOwnProperty.call(a, "write"), prev: a.write };
        window.__w50 = w;
        a.write = function (pfad, ...rest) {
          if (pfad === ${dataPfad}) { w.hits++; return Promise.resolve(); }
          return w.prev.call(a, pfad, ...rest);
        };
        const lab = ${plugin}.lab;
        lab.settings.keepDays = 9;
        await lab.saveSettings();
        return w.hits;
      `);
      const hinweis = await pollUntil<string>(cdp, `
        return [...document.querySelectorAll(".notice")].map((n) => n.textContent || "").find((t) => /could not be saved|nicht speichern/.test(t)) || null;
      `, 8000, 300).catch(() => null);
      if (treffer === 0) k.unmeasured(PUNKTE_W50[3], "das Speichern lief nicht ueber adapter.write, die Sperre griff nicht");
      else k.record(PUNKTE_W50[3], Boolean(hinweis), hinweis ? "Hinweis da" : "kein Hinweis, die Aenderung ging still verloren");
    } finally {
      await cdp.evaluate(`
        const a = app.vault.adapter; const w = window.__w50;
        if (w) { if (w.own) a.write = w.prev; else delete a.write; delete window.__w50; }
        const lab = ${plugin}.lab;
        lab.settings.keepDays = 7;
        await lab.saveSettings();
        document.querySelectorAll(".notice").forEach((n) => n.remove());
        return true;
      `);
    }
  });

  // --- W50-5: Geheimnis-Felder in JSON ---------------------------------------
  await punkt(PUNKTE_W50[4], async () => {
    // Wert ohne Ziffern: an ihm zaehlt allein der Feldname, die Form verraet nichts.
    const wert = "smokewertgeheim";
    await setze("redactPiiInTrace", true);
    try {
      const satz = await zeile(await logge({ content: JSON.stringify({ clientSecret: wert }) }));
      if (satz === null) k.unmeasured(PUNKTE_W50[4], "keine Trace-Zeile zur Probe");
      else k.record(PUNKTE_W50[4], !satz.includes(wert), satz.includes(wert) ? "Wert steht im Trace" : "Wert ersetzt");
    } finally {
      await setze("redactPiiInTrace", false);
    }
  });

  // --- W50-6: Schalter je Plugin ----------------------------------------------
  await punkt(PUNKTE_W50[5], async () => {
    const vorher = await zeile(await logge({ plugin: "smoke-w50-aus" }));
    await setze("plugin:smoke-w50-aus", false);
    try {
      const aus = await zeile(await logge({ plugin: "smoke-w50-aus" }), 1500);
      const andere = await zeile(await logge({}));
      const gelistet = await cdp.evaluate<boolean>(`
        const tab = (app.setting.pluginTabs || []).find((t) => t.id === ${id});
        return JSON.stringify(tab.getSettingDefinitions()).includes('"plugin:smoke-w50-aus"');
      `);
      if (vorher === null || andere === null) k.unmeasured(PUNKTE_W50[5], "Vorbedingung: ohne Schalter wird nichts geschrieben");
      else k.record(PUNKTE_W50[5], aus === null && gelistet,
        `ausgeschaltet ${aus === null ? "keine Zeile" : "GESCHRIEBEN"} · Schalter in der Liste ${gelistet ? "ja" : "nein"} · anderes Plugin schreibt weiter`);
    } finally {
      await setze("plugin:smoke-w50-aus", true);
    }
  });

  // --- W50-7: Verbindungstests ------------------------------------------------
  await punkt(PUNKTE_W50[6], async () => {
    const ab = await zeile(await logge({ feature: "settings-probe" }), 1500);
    await setze("recordProbes", true);
    try {
      const an = await zeile(await logge({ feature: "settings-probe" }));
      k.record(PUNKTE_W50[6], ab === null && an !== null,
        `ab Werk ${ab === null ? "nicht mitgeschrieben" : "MITGESCHRIEBEN"} · eingeschaltet ${an === null ? "keine Zeile" : "mitgeschrieben"}`);
    } finally {
      await setze("recordProbes", false);
    }
  });

  // --- W50-8: Abschnitte der Aufzeichnung --------------------------------------
  await punkt(PUNKTE_W50[7], async () => {
    const traceId = await logge({
      messages: [{ role: "system", content: "SMOKE-SYSTEM" }, { role: "user", content: "SMOKE-INPUT" }],
      content: "SMOKE-ANSWER", reasoning: "SMOKE-THINKING",
    });
    if ((await zeile(traceId)) === null) { k.unmeasured(PUNKTE_W50[7], "keine Trace-Zeile zur Probe"); return; }
    await cdp.evaluate(`app.commands.executeCommandById(${JSON.stringify(`${k.pluginId}:open-view`)}); await new Promise(r => setTimeout(r, 900)); return true;`);
    await pollUntil<boolean>(cdp, `return document.querySelector('.llm-lab-zeile[data-id="${traceId}"]') ? true : null;`, 10_000, 300);
    const lage = await cdp.evaluate<{ marken: number; denkenZu: boolean; denkenNachSprung: boolean; antwort: boolean }>(`
      document.querySelector('.llm-lab-zeile[data-id="${traceId}"]').click();
      await new Promise(r => setTimeout(r, 400));
      const detail = document.querySelector(".llm-lab-detail");
      const sichtbar = (text) => [...detail.querySelectorAll(".llm-lab-inhalt")].some((e) => e.textContent === text && e.getClientRects().length > 0);
      const marken = [...document.querySelectorAll(".llm-lab-spruenge button")];
      const antwort = sichtbar("SMOKE-ANSWER");
      const denkenZu = !sichtbar("SMOKE-THINKING");
      marken.find((b) => /Thinking|Denken/.test(b.textContent || ""))?.click();
      await new Promise(r => setTimeout(r, 400));
      return { marken: marken.length, denkenZu, denkenNachSprung: sichtbar("SMOKE-THINKING"), antwort };
    `);
    k.record(PUNKTE_W50[7], lage.marken >= 4 && lage.antwort && lage.denkenZu && lage.denkenNachSprung,
      `${lage.marken} Sprungmarken · Antwort offen ${String(lage.antwort)} · Denken erst zu ${String(lage.denkenZu)}, nach Sprung sichtbar ${String(lage.denkenNachSprung)}`);
  });

  // --- W50-9: Ablageort ---------------------------------------------------------
  await punkt(PUNKTE_W50[8], async () => {
    try {
      // Nur ansehen, nicht klicken: der Knopf oeffnet den Dateimanager der Maschine.
      const lage = await cdp.evaluate<{ zeile: boolean; knopf: string }>(`
        app.setting.open(); app.setting.openTabById(${id});
        await new Promise(r => setTimeout(r, 900));
        const tab = app.setting.activeTab;
        const z = [...tab.containerEl.querySelectorAll(".setting-item")]
          .find((e) => (e.querySelector(".setting-item-description")?.textContent || "").includes(${JSON.stringify(k.tracesDir)}));
        return { zeile: Boolean(z), knopf: (z?.querySelector("button")?.textContent || "").trim() };
      `);
      k.record(PUNKTE_W50[8], lage.zeile && /Open folder|Ordner öffnen/.test(lage.knopf),
        `Zeile mit ${k.tracesDir} ${lage.zeile ? "da" : "fehlt"} · Knopf „${lage.knopf}"`);
    } finally {
      await schliesseEinstellungen(cdp);
    }
  });
}
