import { describe, it, expect } from "vitest";
import { TraceStore, type TraceSink } from "../../src/core/trace_store";
import type { TraceRecord } from "../../src/core/types";

function fakeSink(initial: Record<string, string> = {}) {
  const files = new Map<string, string>(Object.entries(initial));
  const written: Array<{ path: string; data: string }> = [];
  const removed: string[] = [];
  const sink: TraceSink = {
    append: async (path, data) => {
      files.set(path, (files.get(path) ?? "") + data);
      written.push({ path, data });
    },
    list: async () => [],
    remove: async (path) => {
      files.delete(path);
      removed.push(path);
    },
    read: async (path) => files.get(path) ?? "",
    write: async (path, data) => {
      files.set(path, data);
    },
  };
  return { sink, written, removed, files };
}

const rec: TraceRecord = {
  id: "t1",
  ts: "2026-08-22T10:00:00.000Z",
  plugin: "p",
  feature: "chat",
  model: "m",
  endpointHost: "localhost:1234",
  messages: [{ role: "user", content: "hallo Bearer abcdefgh1234" }],
  response: { content: "hi" },
  latencyMs: 10,
};

const limits = () => ({ keepDays: 7, maxBytes: 1000 });

describe("TraceStore", () => {
  it("schreibt eine JSON-Zeile in die Datei des Tages", async () => {
    const { sink, written } = fakeSink();
    await new TraceStore(sink, "lab", limits, () => "2026-08-22").writeNow(rec);
    expect(written[0].path).toBe("lab/traces/2026-08-22.jsonl");
    expect(written[0].data.endsWith("\n")).toBe(true);
    expect(JSON.parse(written[0].data).id).toBe("t1");
  });

  it("redigiert Schluessel VOR dem Schreiben — auch im rohen Trace", async () => {
    const { sink, written } = fakeSink();
    await new TraceStore(sink, "lab", limits, () => "2026-08-22").writeNow(rec, {
      secrets: ["abcdefgh1234"],
    });
    expect(written[0].data).not.toContain("abcdefgh1234");
  });

  it("reisst einen Aufruf nie mit, wenn das Schreiben scheitert", async () => {
    const sink: TraceSink = {
      append: async () => {
        throw new Error("Platte voll");
      },
      list: async () => [],
      remove: async () => {},
      read: async () => "",
      write: async () => {},
    };
    const store = new TraceStore(sink, "lab", limits, () => "2026-08-22");
    await expect(store.writeNow(rec)).resolves.toBeUndefined();
  });

  it("raeumt beim Schreiben ueberfaellige Dateien weg", async () => {
    const removed: string[] = [];
    const sink: TraceSink = {
      append: async () => {},
      list: async () => [{ name: "2026-08-01.jsonl", bytes: 10 }],
      remove: async (p) => {
        removed.push(p);
      },
      read: async () => "",
      write: async () => {},
    };
    await new TraceStore(sink, "lab", limits, () => "2026-08-22").writeNow(rec);
    expect(removed).toEqual(["lab/traces/2026-08-01.jsonl"]);
  });

  it("write() gibt sofort zurueck und wartet nie auf die Platte", () => {
    const { sink } = fakeSink();
    const store = new TraceStore(sink, "lab", limits, () => "2026-08-22");
    expect(store.write(rec)).toBeUndefined();
  });

  it("redactPii:true redigiert eine E-Mail in messages[0].content", async () => {
    const { sink, written } = fakeSink();
    const withEmail: TraceRecord = {
      ...rec,
      messages: [{ role: "user", content: "Kontakt: jane.doe@example.com bitte antworten" }],
    };
    await new TraceStore(sink, "lab", limits, () => "2026-08-22").writeNow(withEmail, {
      redactPii: true,
    });
    const written0 = JSON.parse(written[0].data) as TraceRecord;
    expect(written0.messages[0].content).toContain("[EMAIL_1]");
    expect(written0.messages[0].content).not.toContain("jane.doe@example.com");
  });

  it("ohne redactPii bleibt dieselbe E-Mail unveraendert — Rohtrace bleibt roh per Default", async () => {
    const { sink, written } = fakeSink();
    const withEmail: TraceRecord = {
      ...rec,
      messages: [{ role: "user", content: "Kontakt: jane.doe@example.com bitte antworten" }],
    };
    await new TraceStore(sink, "lab", limits, () => "2026-08-22").writeNow(withEmail);
    const written0 = JSON.parse(written[0].data) as TraceRecord;
    expect(written0.messages[0].content).toContain("jane.doe@example.com");
  });

  it("Schluessel-Maskierung laeuft vor PII — ein Schluessel darf die PII-Musterphase ueberleben", async () => {
    const { sink, written } = fakeSink();
    const key = "abcd1234567890efgh";
    const withKey: TraceRecord = {
      ...rec,
      messages: [{ role: "user", content: `my api key is ${key} please use it` }],
    };
    await new TraceStore(sink, "lab", limits, () => "2026-08-22").writeNow(withKey, {
      secrets: [key],
      redactPii: true,
    });
    const content = (JSON.parse(written[0].data) as TraceRecord).messages[0].content;
    expect(content).not.toContain("abcd");
    expect(content).not.toContain("efgh");
    expect(content).toContain("••••");
  });

  it("eine Limits-Aenderung zwischen zwei Schreibvorgaengen greift beim zweiten", async () => {
    const removed: string[] = [];
    const sink: TraceSink = {
      append: async () => {},
      list: async () => [{ name: "2026-08-01.jsonl", bytes: 10 }],
      remove: async (p) => {
        removed.push(p);
      },
      read: async () => "",
      write: async () => {},
    };
    let current = { keepDays: 30, maxBytes: 1000 };
    const store = new TraceStore(sink, "lab", () => current, () => "2026-08-22");

    await store.writeNow(rec);
    expect(removed).toEqual([]); // 21 Tage alt, keepDays=30 -> nicht faellig

    current = { keepDays: 7, maxBytes: 1000 };
    await store.writeNow(rec);
    expect(removed).toEqual(["lab/traces/2026-08-01.jsonl"]); // jetzt faellig
  });

  it("rotate() raeumt ueberfaellige Dateien weg, auch ohne einen Schreibvorgang", async () => {
    const removed: string[] = [];
    const sink: TraceSink = {
      append: async () => {
        throw new Error("write() darf hier nie aufgerufen werden");
      },
      list: async () => [{ name: "2026-08-01.jsonl", bytes: 10 }],
      remove: async (p) => {
        removed.push(p);
      },
      read: async () => "",
      write: async () => {},
    };
    const store = new TraceStore(sink, "lab", limits, () => "2026-08-22");
    await store.rotate();
    expect(removed).toEqual(["lab/traces/2026-08-01.jsonl"]);
  });

  it("rotate() reisst nichts mit, wenn die Rotation selbst scheitert", async () => {
    const sink: TraceSink = {
      append: async () => {},
      list: async () => {
        throw new Error("Verzeichnis nicht lesbar");
      },
      remove: async () => {},
      read: async () => "",
      write: async () => {},
    };
    const store = new TraceStore(sink, "lab", limits, () => "2026-08-22");
    await expect(store.rotate()).resolves.toBeUndefined();
  });
});

describe("TraceStore — Schluessel aus dem Aufruf", () => {
  it("maskiert einen mitgelieferten Schluessel im TATSAECHLICH geschriebenen Text", async () => {
    const { sink, written } = fakeSink();
    const store = new TraceStore(sink, "base", limits, () => "2026-08-23");

    const schluessel = "sk-lokal-0123456789abcdef";
    const record: TraceRecord = {
      ...rec,
      messages: [{ role: "user", content: `token ist ${schluessel}` }],
      response: { content: `echo ${schluessel}` },
    };
    await store.writeNow(record, { secrets: [schluessel] });

    const text = written.map((w) => w.data).join("");
    expect(text).not.toContain(schluessel);
    expect(text).toContain("••••");
  });
});

it("liefert beim Lesen einer unbekannten Datei einen leeren String", async () => {
  const { sink } = fakeSink();
  expect(await sink.read("lab/traces/gibtsnicht.jsonl")).toBe("");
});

describe("TraceStore — Serialisierung", () => {
  /** Der BESTEHENDE Fehler: zwei parallele write() ueberlappen einander. */
  it("fuehrt zwei gleichzeitige Schreibvorgaenge nacheinander aus", async () => {
    const reihenfolge: string[] = [];
    const sink: TraceSink = {
      append: async (_p, data) => {
        const id = JSON.parse(data).id as string;
        reihenfolge.push(`start:${id}`);
        await new Promise((r) => setTimeout(r, 5));
        reihenfolge.push(`ende:${id}`);
      },
      list: async () => [],
      remove: async () => {},
      read: async () => "",
      write: async () => {},
    };
    const store = new TraceStore(sink, "lab", limits, () => "2026-09-03");
    await Promise.all([
      store.writeNow({ ...rec, id: "a" }),
      store.writeNow({ ...rec, id: "b" }),
    ]);
    // Ohne Kette waere die Reihenfolge start:a, start:b, ende:a, ende:b.
    expect(reihenfolge).toEqual(["start:a", "ende:a", "start:b", "ende:b"]);
  });

  /** Der NEUE Fehler: ein append waehrend des Loeschens darf nicht verloren gehen. */
  it("verliert keinen append, der waehrend eines Loeschvorgangs kommt", async () => {
    const pfad = "lab/traces/2026-09-03.jsonl";
    const { sink, files } = fakeSink({
      [pfad]: JSON.stringify({ id: "alt" }) + "\n",
    });
    const store = new TraceStore(sink, "lab", limits, () => "2026-09-03");
    // Beide gleichzeitig anstossen, ohne dazwischen zu awaiten.
    const loeschen = store.removeRecord("2026-09-03", "alt");
    const schreiben = store.writeNow({ ...rec, id: "neu" });
    await Promise.all([loeschen, schreiben]);

    const zeilen = files.get(pfad)!.trim().split("\n").map((l) => JSON.parse(l).id);
    expect(zeilen).toContain("neu");
    expect(zeilen).not.toContain("alt");
  });

  // Befund I4: removeRecord() muss seinen Erfolg ueber den Rueckgabewert melden, nicht
  // nur ueber ein console.warn — sonst kann ein Aufrufer (RatePanelHost.remove) ein
  // gescheitertes Loeschen nicht von einem erfolgreichen unterscheiden.
  it("meldet Erfolg mit true", async () => {
    const { sink } = fakeSink({ "lab/traces/2026-09-03.jsonl": JSON.stringify({ id: "alt" }) + "\n" });
    const store = new TraceStore(sink, "lab", limits, () => "2026-09-03");
    await expect(store.removeRecord("2026-09-03", "alt")).resolves.toBe(true);
  });

  it("meldet einen Fehler mit false, bleibt aber fail-safe (wirft nicht)", async () => {
    const { sink } = fakeSink({ "lab/traces/2026-09-03.jsonl": JSON.stringify({ id: "alt" }) + "\n" });
    sink.write = async () => { throw new Error("Platte voll"); };
    const store = new TraceStore(sink, "lab", limits, () => "2026-09-03");
    await expect(store.removeRecord("2026-09-03", "alt")).resolves.toBe(false);
  });

  // Befund M7: ein Record, dessen `ts` noch den Vortag traegt, aber wegen fire-and-forget
  // erst NACH Mitternacht angehaengt wurde, steht in der Datei des FOLGETAGS — `day` kommt
  // aus `ts` (TraceReader.dayOf), nicht aus dem tatsaechlichen Schreibzeitpunkt.
  it("findet einen Record auch in der Folgetagsdatei (Mitternachts-Kante)", async () => {
    const { sink, files } = fakeSink({
      "lab/traces/2026-09-03.jsonl": "",
      "lab/traces/2026-09-04.jsonl": JSON.stringify({ id: "spaet" }) + "\n" + JSON.stringify({ id: "andere" }) + "\n",
    });
    const store = new TraceStore(sink, "lab", limits, () => "2026-09-04");
    await expect(store.removeRecord("2026-09-03", "spaet")).resolves.toBe(true);
    expect(files.get("lab/traces/2026-09-04.jsonl")!.trim().split("\n").map((l) => JSON.parse(l).id))
      .toEqual(["andere"]);
  });

  it("meldet false, wenn die id weder im genannten Tag noch im Folgetag steht (statt still true)", async () => {
    const { sink } = fakeSink({
      "lab/traces/2026-09-03.jsonl": JSON.stringify({ id: "andere" }) + "\n",
    });
    const store = new TraceStore(sink, "lab", limits, () => "2026-09-03");
    await expect(store.removeRecord("2026-09-03", "gibtsnicht")).resolves.toBe(false);
  });
});

describe("TraceStore.removeRecord — unlesbare Zeilen und BOM", () => {
  it("entfernt auch die erste Zeile hinter einer BOM und laesst unlesbare Zeilen stehen", async () => {
    const pfad = "lab/traces/2026-08-22.jsonl";
    const { sink, files } = fakeSink({
      [pfad]: "\ufeff" + [JSON.stringify(rec), "kaputt{", "null", JSON.stringify({ ...rec, id: "t2" }), ""].join("\n"),
    });
    await expect(new TraceStore(sink, "lab", limits, () => "2026-08-22").removeRecord("2026-08-22", "t1")).resolves.toBe(true);
    expect(files.get(pfad)).toBe(["kaputt{", "null", JSON.stringify({ ...rec, id: "t2" }), ""].join("\n"));
  });
});

describe("TraceStore.onWritten — Ansichten erfahren von neuen Eintraegen", () => {
  it("meldet nach dem Anhaengen, nicht davor, und der Abbau beendet die Meldungen", async () => {
    const { sink, written } = fakeSink();
    const store = new TraceStore(sink, ".obsidian/plugins/llm-lab", limits, () => "2026-08-22");
    const gesehen: number[] = [];
    const ab = store.onWritten(() => gesehen.push(written.length));
    await store.writeNow(rec);
    expect(gesehen).toEqual([1]); // beim Melden steht die Zeile schon auf der Platte
    ab();
    await store.writeNow({ ...rec, id: "t2" });
    expect(gesehen).toEqual([1]);
  });
  it("ein werfender Lauscher bricht weder den Schreibvorgang noch die anderen Lauscher ab", async () => {
    const { sink, written } = fakeSink();
    const store = new TraceStore(sink, ".obsidian/plugins/llm-lab", limits, () => "2026-08-22");
    let zweiter = 0;
    store.onWritten(() => { throw new Error("kaputter Lauscher"); });
    store.onWritten(() => { zweiter++; });
    await store.writeNow(rec);
    expect(written.length).toBe(1);
    expect(zweiter).toBe(1);
  });
  it("ein gescheiterter Schreibvorgang meldet nichts", async () => {
    const { sink } = fakeSink();
    sink.append = async () => { throw new Error("Platte voll"); };
    const store = new TraceStore(sink, ".obsidian/plugins/llm-lab", limits, () => "2026-08-22");
    let n = 0;
    store.onWritten(() => { n++; });
    await store.writeNow(rec);
    expect(n).toBe(0);
  });
});
