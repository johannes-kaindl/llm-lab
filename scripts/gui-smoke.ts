/**
 * GUI-Smoke-Treiber — faehrt die Abnahme-Pruefpunkte gegen ein **laufendes** Obsidian
 * statt von Hand (CORE-TEST-02 b).
 *
 * Warum dieses Repo ihn besonders braucht: Slice 1 hat 56 gruene Unit-Tests, aber der
 * **Datei-Weg** (`src/vendor/kit-obsidian/vault-file-sink.ts`) ist gegen einen Mock gar nicht pruefbar —
 * er ist die duenne Naht zu Obsidians `DataAdapter`, und genau dieser Adapter hat sich im
 * Workspace zweimal anders verhalten als seine Typdefinition versprach (`rmdir(path,false)`
 * loeschte nichts, `writeBinary` kuerzte die Zieldatei). Die groessenbasierte Rotation haengt
 * daran, dass `adapter.stat()` fuer eine Datei unter `.obsidian/` ein `size` liefert; tut sie
 * das nicht, faellt der Code auf `0` zurueck, die Summe ist immer 0, die Grenze greift nie —
 * und **nichts geht dabei kaputt, es waechst nur still**. Das ist mit Unit-Tests strukturell
 * nicht zu finden.
 *
 * Der Treiber spielt dabei den **Konsumenten selbst** (`api.log(...)` aus dem Renderer),
 * statt ein Nachbarplugin und einen LLM-Endpunkt vorauszusetzen. Das ist kein Ersatz fuer die
 * Abnahme der vault-rag-Verdrahtung, sondern deren Voraussetzung: was hier rot ist, ist im
 * Lab kaputt und nicht in der Verdrahtung.
 *
 * ## Lauf (Zweitinstanz, eigenes Profil, eigener Port — die regulaere Instanz wird nie angefasst)
 *
 * `--port` ist Pflicht (kein Standardport; 9222 gehoert der regulaeren Instanz). Gemessen wird in einer
 * Zweitinstanz mit eigenem Profil: Vertrauensdialog und Restricted Mode eines frischen Profils erledigt
 * `bereiteInstanzVor` (Bruecke) vor dem ersten Punkt.
 *
 * Lauf: `tools/obsidian-cdp/messlauf.sh` (Dach, README § Messlauf in einem Aufruf) startet die Zweitinstanz, hält den Lock (`--exclusive focus`, davor, mit `export`)
 * und räumt auf; das Rezept steht nur dort. Für diesen Treiber: `REPO=llm-lab PORT=9397 SMOKE_ARGS="--vault llm-lab"` (Port als Vorschlag, jeder freie geht).
 *
 * Besonderheiten dieses Treibers (aus dem früheren Rezept übernommen):
 *   Setup (`--setup`): Vault aus dem Fixture bauen
 *
 * Der erste Lauf nach der Profilanlage ist ein Aufwaermlauf und zaehlt nicht.
 *
 * Bilanz in vier Zustaenden (CORE-TEST-19, `createBilanz`): gruen · rot · uebersprungen · nichts gemessen.
 * Nenner ist `PUNKTE`; ein nie aufgezeichneter Punkt zaehlt als „nichts gemessen“ (Exit 1), ein Abbruch ist Exit 2.
 *
 * Der Aufnahme-Vault wird aus dem getrackten Fixture gebaut (`docs/images/fixture/`):
 *
 * ```bash
 * export STAGING_VAULTS_DIR=<verzeichnis ausserhalb der Repos>   # Ort: ../AGENTS.md
 * ```
 *
 * `--vault` matcht exakt gegen `app.vault.getName()` (den Vault-**Ordnernamen**), nicht als
 * Teilstring des Fenstertitels.
 *
 * ## Was der Lauf veraendert — und zurueckgibt
 *
 * Er schreibt Trace-Zeilen (das ist der Gegenstand), legt zwei **erfundene alte**
 * Trace-Dateien an, um die Rotation ueberhaupt ausloesen zu koennen, und dreht waehrend der
 * Pruefpunkte an `enabled`, `maxBytes` und `redactPiiInTrace`. Der Vorwert der Einstellungen
 * wird VOR dem ersten Eingriff gelesen, im Klartext protokolliert (damit ein Ctrl-C
 * rekonstruierbar bleibt — das `finally` laeuft dann naemlich nicht mehr) und am Ende
 * zurueckgeschrieben. Das Zurueckschreiben wird **gegen die Datei** verifiziert, nicht gegen
 * das Objekt im Speicher: ein Aufraeumer, der sichtbar aufraeumt und die `data.json` nicht
 * anfasst, ist der teuerste Fehlerfall (Lesson json_viewer 2026-08-22).
 *
 * Die vom Lauf erzeugten Trace-Dateien werden am Ende entfernt — sie sind Testfixtur, keine
 * Aufzeichnung. `--keep` laesst beides stehen.
 *
 * Die CDP-Bruecke liegt zentral im Dach (`tools/obsidian-cdp/`) und wird importiert, nicht
 * vendored. Fehlt das Dach (fremder Checkout), bricht esbuild beim Aufloesen ab — das ist die
 * gewollte Meldung. Was ihr fehlt, wird DORT ergaenzt, nicht hier nachgebaut.
 */

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { Cdp, attachTo, beimAbbruch, bereiteInstanzVor, istAbgebrochen, ladePluginNeu, pollUntil, releaseAlwaysOnTop, requireVisible, schliesseEinstellungen } from "../../../tools/obsidian-cdp/cdp.js";
import { createBilanz, parseArgs, runDriver } from "../../../tools/obsidian-cdp/bilanz.js";
import { ZERSTOEREND_SELEKTOR } from "../../../tools/obsidian-cdp/knoepfe.js";
import { startLlmStub } from "../../../tools/obsidian-cdp/llm-stub.js";
import { gegenprobeEinstellungenUeberlauf, messeEinstellungenUeberlauf, zeichnePflicht } from "../../../tools/obsidian-cdp/pflichtpunkte.js";
import { buildVault, requireEigenerBuild, stagingVaultDir } from "../../../tools/obsidian-cdp/vault.js";
// Befund I5: die apiVersion war dreimal veraltet, weil der Treiber sie als eigene Zahl
// mitfuehrte. Ein Lesezugriff auf die Quelle statt einer Kopie schliesst die Luecke
// strukturell — es gibt nichts mehr, das beim naechsten Bump vergessen werden kann.
import { LLM_LAB_API_VERSION } from "../src/vendor/kit-app/llm-lab/core/api.js";
import { PUNKTE_W50, pruefeW50 } from "./gui-smoke-w50.js";

const PLUGIN_ID = "llm-lab";
const REPO_NAME = "llm-lab";
/** Muessen zu `setIcon(...)` in `main.ts::renderStatus` passen. */
const ICON_RECORDING = "circle-dot";
const ICON_PAUSED = "pause-circle";
/** Muss zu `excludedFeatures` in `DEFAULT_SETTINGS` passen. */
const EXCLUDED_FEATURE = "settings-probe";

// --- Pruefpunkte ------------------------------------------------------------

/** Soll-Liste aller Pruefpunkte (der Nenner der Bilanz), in Reihenfolge des Laufs. */
const PUNKTE = [
  "Anbieter-Vertrag haengt am Plugin-Objekt (apiVersion, status, log)",
  "log() gibt die id SYNCHRON zurueck (kein Promise)",
  "Statusleiste zeigt Zustand als Icon UND Text",
  "Pause-Command schaltet Icon, Text und status().recording um",
  "Pausiert schreibt log() nichts",
  "Pause laesst sich zurueckschalten",
  "Pause ueberlebt einen Neustart NICHT (Sitzungszustand, nicht persistiert)",
  "log() landet als JSONL-Zeile im Vault (der ungetestete Datei-Weg)",
  "Der Endpunkt landet als Host+Port, ohne Pfad und Query",
  "adapter.stat() liefert fuer eine Datei unter .obsidian/ eine echte Groesse",
  "Groessenbasierte Rotation raeumt wirklich weg (haengt an stat().size)",
  "Altersbasierte Rotation raeumt wirklich weg",
  "Die heutige Datei ueberlebt jede Rotation",
  `Ausgeschlossenes Feature ("${EXCLUDED_FEATURE}") wird nicht mitgeschrieben`,
  "Ausgeschaltet wird gar nichts geschrieben, und status() sagt das auch",
  "Ein Bearer-Token im aufgezeichneten Text wird maskiert",
  "Ein per log() mitgelieferter Endpunkt-Schluessel wird exakt maskiert",
  "Der mitgelieferte Schluessel steht selbst nicht im Record",
  "Ein Pfad ausserhalb der ausgeschlossenen Ordner wird mitgeschrieben",
  "Ein Pfad aus einem ausgeschlossenen Ordner erzeugt keinen Record",
  "PII steht per Default im rohen Trace (dokumentierte Asymmetrie, keine Luecke)",
  "PII-Maskierung wirkt und vergibt record-weit denselben Platzhalter",
  "Der PII-Schalter steht UEBER dem Feld, das nur mit ihm wirkt",
  "Eine eigene Zeile nennt den Ablageort im Klartext",
  "Die Grenzen der Maskierung stehen sichtbar im Tab",
  "excludedFolders-Zeile steht am nativen Pfad",
  "strictFolderExclusion-Zeile steht am nativen Pfad",
  "Die render-Hatch der Ordner-Filter-Grenzen steht sichtbar im nativen Pfad",
  "getSettingDefinitions() liefert Zeilen und der Host hat sie uebernommen",
  "Jede Definition hat eine sichtbare Zeile (keine wird still uebersprungen)",
  "Die MB-Anzeige uebersetzt in beide Richtungen (angezeigt MB, gespeichert Bytes)",
  "Eine ungueltige Zahl wird in setControlValue verworfen",
  "Einstellungen sind ueber die Einstellungs-Suche auffindbar",
  "log() wirft auch bei fehlerhaftem Input nicht",
  "Ohne aktives Lab findet ein Konsument nichts und bricht nicht",
  "View oeffnet ueber den Befehl llm-lab:open-view und dedupliziert",
  "Zwei Leaves derselben View teilen keine RatePanel-Instanz (Split + Schliessen)",
  "View liegt im Hauptbereich (nicht unter .mod-left-split/.mod-right-split)",
  "Hub-Tab-Leiste (.okit-hub-tabs) ist vorhanden",
  "Bewerten-Aktionen sind sichtbar (nicht nur im DOM)",
  "Empty-State erscheint bei leerem Datensatz und traegt Text",
  "Eine Bewertung landet in dataset.jsonl mit der Trace-id und verdict \"up\"",
  "Loeschen entfernt die Zeile aus der Trace-Datei, uebrige Zeilen bleiben",
  "Der Reiter Vergleichen ist ab Werk aus",
  "Eingeschaltet baut die offene Ansicht um (Reiter Vergleichen kommt)",
  "Eigene Frage ohne Aufzeichnungen: beide Fassungen gehen raus, bis zur Aufloesung blind",
  "Die Aufloesung ordnet die Antworten richtig zu und nennt ein Ergebnis",
  "Stopp bricht den laufenden Vergleich ab",
  "Anderer Host: zweite Nachfrage, Abbrechen sendet nichts",
  "localhost mit fremder Geraete-ID: zweite Nachfrage, Abbrechen sendet nichts",
  "localhost vom eigenen Geraet: keine zweite Nachfrage (Gegenprobe)",
  "Einstellungen mit Reiter an: kein waagrechter Ueberlauf",
  "Gegenprobe: die Ueberlauf-Messung sieht ein zu breites Element",
  "Ausgeschaltet baut die offene Ansicht um (Reiter Vergleichen geht)",
  "Testsatz loeschen steht bei ausgeschaltetem Reiter da, Abbrechen behaelt den Testsatz",
  "Testsatz loeschen entfernt nach der Rueckfrage testset.jsonl",
  ...PUNKTE_W50,
] as const;
/** `--nur w50`: nur die Punkte aus `gui-smoke-w50.ts`, der Nenner der Bilanz ist dann deren Liste. */
const NUR_W50 = parseArgs(process.argv.slice(2)).value("nur") === "w50";
const { record, unmeasured, abschluss } = createBilanz<readonly (typeof PUNKTE)[number][]>({ punkte: NUR_W50 ? PUNKTE_W50 : PUNKTE });

/**
 * Die `ungeklaert`-Warnung des Herkunfts-Guards. Sie gehoert in die ABSCHLUSSZEILE, nicht nur
 * nach oben ins Protokoll: wer eine Runde faehrt, liest die letzte Zeile — und ein Lauf, dessen
 * Herkunft ungeprueft blieb, darf nicht aussehen wie einer, der belegt ist.
 */
let herkunftsWarnung: string | null = null;

/** UTC-Tag, genau wie `main.ts` ihn bildet (`new Date().toISOString().slice(0,10)`).
 *  Lokale Zeit waere hier falsch: der Store schreibt nach UTC-Datum, und um 01:30 CEST
 *  wuerde ein lokal gerechneter Treiber die Datei von morgen suchen. */
function utcDay(offsetDays = 0): string {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  return d.toISOString().slice(0, 10);
}

interface Settings {
  enabled: boolean;
  keepDays: number;
  maxBytes: number;
  excludedFeatures: string[];
  customPiiTerms: string[];
  redactPiiInTrace: boolean;
  excludedFolders: string[];
  strictFolderExclusion: boolean;
  compareEnabled?: boolean;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const vaultName = args.value("vault") ?? REPO_NAME;
  const keep = args.has("keep");
  const repoRoot = process.cwd();
  const vaultDir = process.env.SMOKE_VAULT_DIR ?? stagingVaultDir(REPO_NAME);

  if (args.has("setup")) {
    for (const zeile of buildVault({
      repoRoot,
      vaultDir,
      fixtureDir: join(repoRoot, "docs/images/fixture"),
      pluginId: PLUGIN_ID,
    })) console.log(`  ${zeile}`);
    console.log(`\nVault gebaut: ${vaultDir}\nJetzt Obsidian mit diesem Vault oeffnen, dann ohne --setup erneut starten.`);
    return;
  }

  const port = Number(args.value("port"));
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error("--port <1024-65535> ist Pflicht (kein Standardport: 9222 gehoert der regulaeren Instanz). Beispiel: npm run smoke:gui -- --port 9397 --vault llm-lab");
  }
  const cdp = await attachTo("workspace", port, vaultName);
  if (!cdp) {
    throw new Error(
      `Kein Obsidian-Fenster fuer Vault "${vaultName}" auf Port ${port}.\n`
      + "  Die Zweitinstanz laeuft nicht (eigenes Profil, --remote-debugging-port, Rezept im Dateikopf).\n"
      + "  Eine fremde Instanz wird NIE beendet: ein Quit zerstoert den Zustand einer fremden Session.",
    );
  }
  // Ein Fenster im Hintergrund liefert einen leeren DOM, waehrend die App-API korrekt
  // antwortet — man debuggt dann ein Phantom.
  await requireVisible(cdp);
  // Vertrauensdialog, Restricted Mode, Plugin laden (frisches Profil): zentrale Bruecke.
  const instanz = await bereiteInstanzVor(cdp, { pluginIds: [PLUGIN_ID], nurVault: REPO_NAME, sprache: "en" });

  // Der Pfad kommt aus der LAUFENDEN Instanz, nicht aus `stagingVaultDir(REPO_NAME)`.
  // Das ist der ganze Punkt und es ist load-bearing: `--vault` dockt an ein BELIEBIGES
  // Fenster an, `vaultDir` ist dagegen aus der Konvention abgeleitet. Bis zum 2026-09-02
  // mass der Abgleich hier deshalb im Zweifel eine Datei, die mit dem Lauf nichts zu tun
  // hatte — ein Lauf gegen den Arbeits-Vault (Store-Build) waere gruen durchgelaufen, waehrend
  // der Staging-Vault brav den Repo-Stand trug. Geprueft wird, was gemessen wird
  // (Lesson 2026-09-02, kuro-gamification).
  const vaultInfo = await cdp.evaluate<{ name: string; basePath: string; configDir: string }>(`
    return {
      name: app.vault.getName(),
      basePath: app.vault.adapter.basePath,
      configDir: app.vault.configDir,
    };
  `);
  const deployDir = join(vaultInfo.basePath, vaultInfo.configDir, "plugins", PLUGIN_ID);
  console.log(`Vault: ${vaultInfo.name} (${deployDir})\n`);

  // Deploy-Abgleich: ein Lauf gegen den vorigen Stand meldet Erfolg und misst die falsche
  // Fassung — der teuerste stille Fehlschlag dieses Werkzeugs (Lesson vault-rag 2026-08-21,
  // fing beim ersten Einsatz sofort den realen Fall). Er ersetzt `npm run build` nicht, nur
  // das Vergessen des Kopierens (Lesson json_viewer). Er deckt drei Dateien statt einer und
  // steht deshalb NEBEN `requireEigenerBuild`, nicht statt seiner: `manifest.json` und
  // `styles.css` sieht der Herkunfts-Guard nicht.
  const hash = (p: string): string | null => {
    try { return createHash("sha256").update(readFileSync(p)).digest("hex"); } catch { return null; }
  };
  const abweichend = ["main.js", "manifest.json", "styles.css"].filter(
    (f) => hash(join(repoRoot, f)) !== hash(join(deployDir, f)),
  );
  if (abweichend.length && !args.has("ignore-deploy")) {
    throw new Error(
      `Der Vault traegt einen anderen Stand als der Arbeitsbaum (${abweichend.join(", ")}).\n`
      + `  npm run build && OBSIDIAN_PLUGIN_DIR="${deployDir}" npm run deploy\n`
      + "Danach das Plugin im laufenden Obsidian aus- und wieder einschalten. (--ignore-deploy uebergeht das.)",
    );
  }

  // Zweite Frage, die der Abgleich darueber NICHT beantwortet, wenn `--ignore-deploy`
  // gesetzt ist: ist der Build im Vault ueberhaupt EIN EIGENER? Store-Build und Repo-Build
  // tragen dieselbe `manifest.version`, daran ist sie strukturell blind. Am 2026-08-30
  // standen dachweit 69 von 150 gruenen Pruefpunkten auf einem Build, der nicht belegt der
  // Repo-Stand war. `ungeklaert` bricht nicht ab, sondern warnt — die Meldung landet in der
  // Abschlusszeile, weil ein Lauf ohne belegte Herkunft nicht aussehen darf wie einer mit.
  requireEigenerBuild(
    join(deployDir, "main.js"),
    join(repoRoot, "main.js"),
    (meldung) => { herkunftsWarnung = meldung; console.warn(meldung); },
  );

  const heute = utcDay();
  const gestern = utcDay(-1);
  const uralt = utcDay(-30);

  let savedSettings: Settings | null = null;
  let angelegteDateien: string[] = [];

  // Alles, was dieser Lauf am Wirt aendert (Einstellungen, erfundene Trace-Dateien), gibt EIN Schritt zurueck:
  // der Normalweg im `finally` (`zustand.schliesse()`) und Ctrl-C ueber das Abbruch-Modul der Bruecke (Hauptzweig
  // gesperrt, dieser Schritt darf noch senden, danach Bilanz, Exit 130). Idempotent, wartet nicht. Angemeldet VOR
  // der ersten Mutation; `savedSettings` ist bis zur Sicherung `null`, dann gibt es nichts zurueckzuschreiben.
  const zustandZurueck = async (): Promise<void> => {
    if (savedSettings && !keep) {
      const zurueck = await cdp.evaluate<{ datei: string }>(`
        const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
        if (p) { p.lab.settings = ${JSON.stringify(savedSettings)}; await p.lab.saveSettings(); }
        // Am ERGEBNIS messen, nicht am Objekt im Speicher: ein Aufraeumer, der sichtbar
        // aufraeumt und die Datei nicht anfasst, ist der teuerste Fehlerfall.
        return { datei: await app.vault.adapter.read(${JSON.stringify(".obsidian/plugins/" + PLUGIN_ID + "/data.json")}).catch(() => "") };
      `).catch(() => ({ datei: "" }));
      let gleich = false;
      try { gleich = JSON.stringify(JSON.parse(zurueck.datei) as unknown) === JSON.stringify(savedSettings); } catch { gleich = false; }
      console.log(`\n  Einstellungen zurueckgeschrieben — data.json ${gleich ? "stimmt mit dem Vorwert ueberein" : "ABWEICHUNG, Vorwert steht oben im Protokoll"}`);
    }
    if (!keep && angelegteDateien.length > 0) {
      const weg = await cdp.evaluate<number>(`
        let n = 0;
        for (const pfad of ${JSON.stringify(angelegteDateien)}) {
          if (await app.vault.adapter.exists(pfad)) { await app.vault.adapter.remove(pfad); n++; }
        }
        return n;
      `).catch(() => 0);
      if (weg) console.log(`  ${weg} erfundene Trace-Datei(en) entfernt.`);
    }
  };
  const zustand = beimAbbruch(zustandZurueck, "Einstellungen zurueckschreiben, erfundene Trace-Dateien entfernen");

  try {
    // Plugin neu laden: das Objekt im Fenster stammt vom letzten enablePlugin, nicht vom letzten Deploy (gemessen 2026-08-23:
    // apiVersion 1 im geladenen Objekt, obwohl main.js bereits apiVersion 2 baute). `ladePluginNeu` zieht den Manifest-Cache
    // nach, lädt neu und stellt die Version von der PLATTE neben die im Speicher; die Kopfzeile nennt beide.
    const neu = await ladePluginNeu(cdp, PLUGIN_ID);
    if (!neu.geladen) {
      throw new Error(`Plugin "${PLUGIN_ID}" ist im Vault "${vaultName}" nicht aktiv — ${instanz.hinweis}. ${neu.hinweis}`);
    }
    if (!neu.aktuell) throw new Error(neu.hinweis);
    const vorhanden = {
      version: neu.nachher.plugin,
      dir: neu.dir,
      lang: await cdp.evaluate<string>(`return document.documentElement.lang || "en";`),
    };
    await pollUntil<{ recording: boolean } | null>(cdp, `
      const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
      return p && p.api ? p.api.status() : null;
    `, 15_000, 500);

    const base = vorhanden.dir;
    const tracesDir = `${base}/traces`;
    const heuteDatei = `${tracesDir}/${heute}.jsonl`;
    // Die Sprache ist app-weit und gehoert dem Nutzer, nicht dem Lauf: statt sie zu stellen,
    // haelt der Treiber BEIDE zulaessigen Ergebnisse offen (Falle "ein Pruefpunkt kennt nur
    // einen richtigen Ausgang"). Gelesen wird die GELADENE Sprache (documentElement.lang),
    // nicht localStorage — das ist die Einstellung fuer den naechsten Start.
    const de = (vorhanden.lang ?? "en").startsWith("de");
    const TEXT_RECORDING = de ? "Lab: schreibt mit" : "Lab: recording";
    const TEXT_PAUSED = de ? "Lab: pausiert" : "Lab: paused";
    console.log(`\n${neu.hinweis}\nLLM Lab ${vorhanden.version} · Vault ${vaultName} · Oberflaeche ${de ? "de" : "en"} · Tag ${heute}\n`);

    const w50 = { cdp, pluginId: PLUGIN_ID, base, tracesDir, heuteDatei, record, unmeasured };
    if (NUR_W50) {
      savedSettings = await cdp.evaluate<Settings>(`
        return JSON.parse(JSON.stringify(app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}].lab.settings));
      `);
      console.log(`  (Einstellungen gesichert: ${JSON.stringify(savedSettings)})`);
      await pruefeW50(w50);
      return;
    }

    // --- 1. Der oeffentliche Vertrag ----------------------------------------
    // Die Zusage, die kein Unit-Test des Repos pruefen kann: dass sie am LEBENDEN
    // Plugin-Objekt haengt, das ein Nachbarplugin per Objekt-Lookup findet.
    const vertrag = await cdp.evaluate<{ apiVersion: unknown; recording: unknown; logTyp: string; ergebnisTyp: string }>(`
      const api = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}].api;
      const st = api.status();
      // log() muss SYNCHRON eine id liefern. Ein Promise waere hier genauso "wahr" und
      // wuerde jeden Konsumenten zu einem await im Antwortpfad zwingen — deshalb wird der
      // TYP gemessen, nicht die Wahrheit des Rueckgabewerts.
      const r = api.log({ plugin: "smoke", feature: "contract-probe", model: "m",
        endpointUrl: "http://127.0.0.1:1234/v1/chat/completions",
        messages: [{ role: "user", content: "ping" }], content: "pong", latencyMs: 1 });
      return { apiVersion: api.apiVersion, recording: st.recording, logTyp: typeof api.log, ergebnisTyp: typeof r };
    `);
    // Der Treiber ist selbst ein Konsument dieses Vertrags — anders als vault-rags
    // `lab_client.ts` (fremdes Repo, kann nur eine Kopie fuehren) liest er die apiVersion
    // hier direkt aus `src/vendor/kit-app/llm-lab/core/api.ts` (Befund I5: war dreimal veraltet, s. Import oben).
    record("Anbieter-Vertrag haengt am Plugin-Objekt (apiVersion, status, log)",
      vertrag.apiVersion === LLM_LAB_API_VERSION && vertrag.recording === true && vertrag.logTyp === "function",
      `apiVersion ${String(vertrag.apiVersion)} · recording ${String(vertrag.recording)}`);
    record("log() gibt die id SYNCHRON zurueck (kein Promise)",
      vertrag.ergebnisTyp === "string",
      `typeof log(...) = ${vertrag.ergebnisTyp}`);

    // --- 2. Statusleiste: Icon UND Text -------------------------------------
    // Der Icon-Name ist der Punkt: ein in Obsidians gebuendeltem Lucide unbekannter Name
    // rendert **still nichts**, und der Zustand haengt dann nur noch an der Farbe (WCAG 1.4.1).
    const leseStatus = `
      const el = [...document.querySelectorAll(".status-bar-item")]
        .find(e => /Lab:/.test(e.textContent || ""));
      if (!el) return { da: false };
      const svg = el.querySelector("svg");
      return {
        da: true,
        text: (el.textContent || "").trim(),
        iconKlasse: svg ? (svg.getAttribute("class") || "") : null,
        iconSichtbar: svg ? svg.getClientRects().length > 0 : false,
      };
    `;
    interface StatusEl { da: boolean; text?: string; iconKlasse?: string | null; iconSichtbar?: boolean }
    const st1 = await cdp.evaluate<StatusEl>(leseStatus);
    record("Statusleiste zeigt Zustand als Icon UND Text",
      st1.da === true && st1.text === TEXT_RECORDING
        && Boolean(st1.iconKlasse?.includes(ICON_RECORDING)) && st1.iconSichtbar === true,
      st1.da ? `„${st1.text}" · ${st1.iconKlasse || "kein svg"}` : "kein Statusleisten-Eintrag gefunden");

    // --- 3. Pause-Command ----------------------------------------------------
    const toggle = async (): Promise<StatusEl> => {
      await cdp.evaluate(`app.commands.executeCommandById(${JSON.stringify(PLUGIN_ID + ":toggle-pause")}); await new Promise(r => setTimeout(r, 200)); return true;`);
      return cdp.evaluate<StatusEl>(leseStatus);
    };
    const stPause = await toggle();
    const recPause = await cdp.evaluate<boolean>(`return app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}].api.status().recording;`);
    record("Pause-Command schaltet Icon, Text und status().recording um",
      stPause.text === TEXT_PAUSED && Boolean(stPause.iconKlasse?.includes(ICON_PAUSED)) && recPause === false,
      `„${stPause.text}" · ${stPause.iconKlasse || "kein svg"} · recording ${String(recPause)}`);

    // Waehrend der Pause darf nichts geschrieben werden — der Weg dorthin ist derselbe
    // Aufruf, den ein Konsument macht, nicht ein Blick auf `shouldLog`.
    const zeilenBei = async (): Promise<number> => Number(await cdp.evaluate<number>(`
      if (!(await app.vault.adapter.exists(${JSON.stringify(heuteDatei)}))) return 0;
      const t = await app.vault.adapter.read(${JSON.stringify(heuteDatei)});
      return t.split("\\n").filter(Boolean).length;
    `));
    const logRuf = (feature: string, extra = "{}"): string => `
      return app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}].api.log(Object.assign({
        plugin: "smoke", feature: ${JSON.stringify(feature)}, model: "test-model",
        endpointUrl: "http://127.0.0.1:1234/v1/chat/completions",
        messages: [{ role: "system", content: "You are a test." }, { role: "user", content: "hello" }],
        content: "hi", latencyMs: 42
      }, ${extra}));
    `;
    const vorPause = await zeilenBei();
    await cdp.evaluate(logRuf("paused-probe"));
    await new Promise((r) => setTimeout(r, 600));
    const nachPause = await zeilenBei();
    record("Pausiert schreibt log() nichts",
      nachPause === vorPause, `${vorPause} → ${nachPause} Zeilen`);

    const stZurueck = await toggle();
    record("Pause laesst sich zurueckschalten",
      stZurueck.text === TEXT_RECORDING, `„${stZurueck.text}"`);

    // --- 4. Pause ist Sitzungszustand, keine Einstellung ---------------------
    // Zwei Haelften, weil eine allein nichts beweist: die Pause darf NICHT in data.json
    // landen (sonst laeuft jemand wochenlang stumm mit), und nach einem Neuladen muss der
    // Zustand wieder "schreibt mit" sein.
    await toggle(); // erneut pausieren, dann neu laden
    const persistiert = await cdp.evaluate<boolean>(`
      const roh = await app.vault.adapter.read(${JSON.stringify(base + "/data.json")}).catch(() => "{}");
      return Object.prototype.hasOwnProperty.call(JSON.parse(roh || "{}"), "paused");
    `);
    await cdp.evaluate(`
      await app.plugins.disablePlugin(${JSON.stringify(PLUGIN_ID)});
      await app.plugins.enablePlugin(${JSON.stringify(PLUGIN_ID)});
      return true;
    `);
    const nachReload = await pollUntil<{ recording: boolean }>(cdp, `
      const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
      return p && p.api ? p.api.status() : null;
    `, 15_000, 500);
    record("Pause ueberlebt einen Neustart NICHT (Sitzungszustand, nicht persistiert)",
      persistiert === false && nachReload?.recording === true,
      `data.json traegt "paused": ${String(persistiert)} · nach Reload recording ${String(nachReload?.recording)}`);

    // --- 5. Der Datei-Weg: schreibt log() wirklich auf die Platte? ----------
    // Die einzige Stelle, die gegen einen Mock nicht pruefbar ist. Gewartet wird auf das
    // ERSCHEINEN der id, nicht auf eine Sekundenzahl: `write()` ist fire-and-forget.
    savedSettings = await cdp.evaluate<Settings>(`
      return JSON.parse(JSON.stringify(app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}].lab.settings));
    `);
    console.log(`  (Einstellungen gesichert: ${JSON.stringify(savedSettings)})`);

    const id = await cdp.evaluate<string>(logRuf("chat"));
    const zeile = await pollUntil<string>(cdp, `
      if (!(await app.vault.adapter.exists(${JSON.stringify(heuteDatei)}))) return null;
      const t = await app.vault.adapter.read(${JSON.stringify(heuteDatei)});
      const treffer = t.split("\\n").filter(Boolean).find(l => l.includes(${JSON.stringify(id)}));
      return treffer || null;
    `, 15_000, 500);
    let satz: Record<string, unknown> | null = null;
    try { satz = zeile ? (JSON.parse(zeile) as Record<string, unknown>) : null; } catch { satz = null; }
    record("log() landet als JSONL-Zeile im Vault (der ungetestete Datei-Weg)",
      satz !== null && satz.id === id && satz.feature === "chat" && satz.plugin === "smoke",
      satz ? `${heuteDatei} · feature ${String(satz.feature)} · host ${String(satz.endpointHost)}` : "keine Zeile mit der zurueckgegebenen id");
    record("Der Endpunkt landet als Host+Port, ohne Pfad und Query",
      satz?.endpointHost === "127.0.0.1:1234",
      `endpointHost ${JSON.stringify(satz?.endpointHost ?? null)}`);

    // --- 6. stat().size — der Punkt, an dem die Rotation haengt --------------
    const groesse = await cdp.evaluate<{ typ: string; size: unknown }>(`
      const s = await app.vault.adapter.stat(${JSON.stringify(heuteDatei)});
      return { typ: s === null ? "null" : typeof s.size, size: s ? s.size : null };
    `);
    record("adapter.stat() liefert fuer eine Datei unter .obsidian/ eine echte Groesse",
      groesse.typ === "number" && Number(groesse.size) > 0,
      `size = ${JSON.stringify(groesse.size)} (${groesse.typ})`);

    // --- 7./8. Rotation, gemessen als Wirkung ------------------------------
    // Nicht `planRotation` (die ist unit-getestet), sondern die Kette adapter.list →
    // adapter.stat → planRotation → adapter.remove. Ausgeloest wird sie ueber den echten
    // Weg (ein log()), nicht ueber einen direkten Aufruf des Store.
    const altDatei = `${tracesDir}/${gestern}.jsonl`;
    const uraltDatei = `${tracesDir}/${uralt}.jsonl`;
    angelegteDateien = [altDatei, uraltDatei];
    await cdp.evaluate(`
      const fuellung = "x".repeat(5000) + "\\n";
      await app.vault.adapter.write(${JSON.stringify(altDatei)}, fuellung);
      await app.vault.adapter.write(${JSON.stringify(uraltDatei)}, "alt\\n");
      const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
      // keepDays bleibt auf dem Vorwert (7) — die uralte Datei faellt darueber. maxBytes
      // wird unter die Fuellung gedrueckt, damit die GESTRIGE Datei nur ueber die Groesse
      // fallen kann: sie liegt innerhalb von keepDays, die Altersregel fasst sie nicht an.
      p.lab.settings.maxBytes = 2000;
      await p.lab.saveSettings();
      return true;
    `);
    await cdp.evaluate(logRuf("rotation-trigger"));
    const rotiert = await pollUntil<{ alt: boolean; uralt: boolean; heute: boolean }>(cdp, `
      const a = await app.vault.adapter.exists(${JSON.stringify(altDatei)});
      const u = await app.vault.adapter.exists(${JSON.stringify(uraltDatei)});
      const h = await app.vault.adapter.exists(${JSON.stringify(heuteDatei)});
      return (!a && !u) ? { alt: a, uralt: u, heute: h } : null;
    `, 20_000, 700);
    const standRotation = rotiert ?? await cdp.evaluate<{ alt: boolean; uralt: boolean; heute: boolean }>(`
      return {
        alt: await app.vault.adapter.exists(${JSON.stringify(altDatei)}),
        uralt: await app.vault.adapter.exists(${JSON.stringify(uraltDatei)}),
        heute: await app.vault.adapter.exists(${JSON.stringify(heuteDatei)}),
      };
    `);
    record("Groessenbasierte Rotation raeumt wirklich weg (haengt an stat().size)",
      standRotation.alt === false,
      standRotation.alt ? `${gestern}.jsonl steht noch — genau der stille Fehlerfall` : `${gestern}.jsonl entfernt`);
    record("Altersbasierte Rotation raeumt wirklich weg",
      standRotation.uralt === false,
      standRotation.uralt ? `${uralt}.jsonl steht noch` : `${uralt}.jsonl entfernt`);
    record("Die heutige Datei ueberlebt jede Rotation",
      standRotation.heute === true,
      standRotation.heute ? "vorhanden" : "geloescht — die Datei, in die gerade geschrieben wird");

    await cdp.evaluate(`
      const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
      p.lab.settings.maxBytes = ${savedSettings.maxBytes};
      await p.lab.saveSettings();
      return true;
    `);

    // --- 9. Ausschlussliste --------------------------------------------------
    const vorAusschluss = await zeilenBei();
    await cdp.evaluate(logRuf(EXCLUDED_FEATURE));
    await new Promise((r) => setTimeout(r, 600));
    const nachAusschluss = await zeilenBei();
    record(`Ausgeschlossenes Feature ("${EXCLUDED_FEATURE}") wird nicht mitgeschrieben`,
      nachAusschluss === vorAusschluss, `${vorAusschluss} → ${nachAusschluss} Zeilen`);

    // --- 10. Der Hauptschalter ----------------------------------------------
    await cdp.evaluate(`
      const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
      p.lab.settings.enabled = false; await p.lab.saveSettings(); return true;
    `);
    const vorAus = await zeilenBei();
    await cdp.evaluate(logRuf("disabled-probe"));
    await new Promise((r) => setTimeout(r, 600));
    const nachAus = await zeilenBei();
    const statusAus = await cdp.evaluate<boolean>(`return app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}].api.status().recording;`);
    record("Ausgeschaltet wird gar nichts geschrieben, und status() sagt das auch",
      nachAus === vorAus && statusAus === false, `${vorAus} → ${nachAus} Zeilen · recording ${String(statusAus)}`);
    await cdp.evaluate(`
      const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
      p.lab.settings.enabled = true; await p.lab.saveSettings(); return true;
    `);

    // --- 11. Bearer-Maskierung, die einzige real wirksame Schluessel-Regel ---
    // Slice 1 verdrahtet `secrets: () => []` — was hier greift, ist das fest
    // einprogrammierte BEARER-Muster. Der Pruefpunkt belegt genau diese Reichweite,
    // statt eine Zusage zu behaupten, die das Repo selbst als Luecke fuehrt.
    const token = "sk-smoke-0123456789abcdef";
    const bearerId = await cdp.evaluate<string>(logRuf("bearer-probe",
      `{ content: "upstream said: Authorization: Bearer ${token} (401)" }`));
    const bearerZeile = await pollUntil<string>(cdp, `
      const t = await app.vault.adapter.read(${JSON.stringify(heuteDatei)});
      return t.split("\\n").filter(Boolean).find(l => l.includes(${JSON.stringify(bearerId)})) || null;
    `, 15_000, 500);
    record("Ein Bearer-Token im aufgezeichneten Text wird maskiert",
      Boolean(bearerZeile) && !bearerZeile?.includes(token) && Boolean(bearerZeile?.includes("Bearer ••••")),
      bearerZeile ? (bearerZeile.includes(token) ? "Token steht im Klartext auf der Platte" : "Bearer •••• geschrieben") : "keine Zeile gefunden");

    // --- 11b. Aufruf-Schluessel: exakte Maskierung (die Slice-1-Luecke) -----
    const apiKey = "sk-smoke-endpunkt-9876543210";
    const keyId = await cdp.evaluate<string>(logRuf("secret-probe",
      `{ secrets: ["${apiKey}"], content: "der Server antwortete mit ${apiKey}" }`));
    const keyZeile = await pollUntil<string>(cdp, `
      const t = await app.vault.adapter.read(${JSON.stringify(heuteDatei)});
      return t.split("\\n").filter(Boolean).find(l => l.includes(${JSON.stringify(keyId)})) || null;
    `, 15_000, 500);
    record("Ein per log() mitgelieferter Endpunkt-Schluessel wird exakt maskiert",
      Boolean(keyZeile) && !keyZeile?.includes(apiKey) && Boolean(keyZeile?.includes("••••")),
      keyZeile ? (keyZeile.includes(apiKey) ? "Schluessel steht im Klartext auf der Platte" : "maskiert") : "keine Zeile gefunden");

    record("Der mitgelieferte Schluessel steht selbst nicht im Record",
      Boolean(keyZeile) && !keyZeile?.includes("secrets"),
      keyZeile?.includes("secrets") ? "Feld `secrets` auf der Platte" : "kein secrets-Feld");

    // --- 11c. Ordner-Filter: erst die Gegenprobe, dann die Abwesenheit ------
    await cdp.evaluate(`
      const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
      p.lab.settings.excludedFolders = ["Privat"];
      p.lab.settings.strictFolderExclusion = true;
      await p.lab.saveSettings(); return true;
    `);

    // Gegenprobe zuerst: ein NICHT ausgeschlossener Pfad muss ankommen — sonst
    // beweist die Abwesenheit darunter nur, dass gerade gar nichts geschrieben wird.
    const offenId = await cdp.evaluate<string>(logRuf("folder-open",
      `{ contextPaths: ["Notizen/oeffentlich.md"] }`));
    const offenZeile = await pollUntil<string>(cdp, `
      const t = await app.vault.adapter.read(${JSON.stringify(heuteDatei)});
      return t.split("\\n").filter(Boolean).find(l => l.includes(${JSON.stringify(offenId)})) || null;
    `, 15_000, 500);
    record("Ein Pfad ausserhalb der ausgeschlossenen Ordner wird mitgeschrieben",
      Boolean(offenZeile), offenZeile ? "Zeile geschrieben" : "keine Zeile — der Filter greift zu breit");

    const vorFilter = await zeilenBei();
    await cdp.evaluate(logRuf("folder-blocked", `{ contextPaths: ["Privat/Tagebuch.md"] }`));
    await new Promise((r) => setTimeout(r, 600));
    const nachFilter = await zeilenBei();
    record("Ein Pfad aus einem ausgeschlossenen Ordner erzeugt keinen Record",
      nachFilter === vorFilter, `${vorFilter} → ${nachFilter} Zeilen`);

    await cdp.evaluate(`
      const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
      p.lab.settings.excludedFolders = []; await p.lab.saveSettings(); return true;
    `);

    // --- 12. PII: aus per Default, record-weit konsistent wenn an -----------
    const mail = "smoke.person@example.org";
    const klartextId = await cdp.evaluate<string>(logRuf("pii-default",
      `{ messages: [{ role: "user", content: "write to ${mail}" }], content: "sent to ${mail}" }`));
    const klartextZeile = await pollUntil<string>(cdp, `
      const t = await app.vault.adapter.read(${JSON.stringify(heuteDatei)});
      return t.split("\\n").filter(Boolean).find(l => l.includes(${JSON.stringify(klartextId)})) || null;
    `, 15_000, 500);
    record("PII steht per Default im rohen Trace (dokumentierte Asymmetrie, keine Luecke)",
      Boolean(klartextZeile?.includes(mail)),
      klartextZeile?.includes(mail) ? "E-Mail im Klartext, wie dokumentiert" : "maskiert — Default oder Doku stimmt nicht");

    await cdp.evaluate(`
      const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
      p.lab.settings.redactPiiInTrace = true; await p.lab.saveSettings(); return true;
    `);
    const piiId = await cdp.evaluate<string>(logRuf("pii-probe",
      `{ messages: [{ role: "user", content: "write to ${mail}" }], content: "sent to ${mail}" }`));
    const piiZeile = await pollUntil<string>(cdp, `
      const t = await app.vault.adapter.read(${JSON.stringify(heuteDatei)});
      return t.split("\\n").filter(Boolean).find(l => l.includes(${JSON.stringify(piiId)})) || null;
    `, 15_000, 500);
    // Der eigentliche Punkt ist nicht "maskiert", sondern "ueberall DERSELBE Platzhalter":
    // eine feldweise Zaehlung faenge in jedem Feld neu bei _1 an, und ein daraus
    // trainiertes Modell lernte, aus einem Platzhalter beliebige neue Daten zu erfinden.
    const platzhalter = piiZeile ? [...piiZeile.matchAll(/\[EMAIL_\d+\]/g)].map((m) => m[0]) : [];
    record("PII-Maskierung wirkt und vergibt record-weit denselben Platzhalter",
      Boolean(piiZeile) && !piiZeile?.includes(mail) && platzhalter.length >= 2 && new Set(platzhalter).size === 1,
      piiZeile ? `${platzhalter.length}× ${[...new Set(platzhalter)].join(", ") || "kein Platzhalter"}` : "keine Zeile gefunden");

    // --- 13. Einstellungs-Tab: die inhaltlich verbindlichen Zeilen -----------
    // Reihenfolge ist hier Inhalt, nicht Kosmetik: der Schalter ist der einzige Aktivator
    // des Felds darunter und per Default aus. Steht er darunter, tippt jemand einen Namen
    // in ein Feld, das nichts tut, und haelt sich fuer geschuetzt.
    await cdp.evaluate(`app.setting.open(); app.setting.openTabById(${JSON.stringify(PLUGIN_ID)}); await new Promise(r => setTimeout(r, 700)); return true;`);
    let tabCdp: Cdp | null = cdp;
    let tab = await cdp.evaluate<{ da: boolean; namen?: string[]; ortText?: string; grenzenSichtbar?: boolean; filterGrenzenSichtbar?: boolean }>(TAB_LESEN(base));
    if (!tab.da) {
      // Ab Obsidian 1.13 sind die Einstellungen ein eigenes FENSTER — dann ist das Modal im
      // Workspace-Dokument nicht zu finden, und das sieht wie ein Plugin-Defekt aus.
      const settingsCdp = await attachTo("settings", port, REPO_NAME);
      if (settingsCdp) { tabCdp = settingsCdp; tab = await settingsCdp.evaluate(TAB_LESEN(base)); }
    }
    if (!tab.da) {
      // Gegenstand nicht erreicht: die sechs Punkte dieses Blocks sind NICHT gemessen (nicht „uebersprungen“).
      for (const n of [
        "Der PII-Schalter steht UEBER dem Feld, das nur mit ihm wirkt",
        "Eine eigene Zeile nennt den Ablageort im Klartext",
        "Die Grenzen der Maskierung stehen sichtbar im Tab",
        "excludedFolders-Zeile steht am nativen Pfad",
        "strictFolderExclusion-Zeile steht am nativen Pfad",
        "Die render-Hatch der Ordner-Filter-Grenzen steht sichtbar im nativen Pfad",
      ] as const) unmeasured(n, "Einstellungs-Tab: weder Modal noch Einstellungs-Fenster gefunden");
    } else {
      const namen = tab.namen ?? [];
      const iSchalter = namen.findIndex((n) => /raw trace|rohen Trace/i.test(n));
      const iBegriffe = namen.findIndex((n) => /terms to mask|Begriffe maskieren/i.test(n));
      record("Der PII-Schalter steht UEBER dem Feld, das nur mit ihm wirkt",
        iSchalter >= 0 && iBegriffe >= 0 && iSchalter < iBegriffe,
        `Reihenfolge: ${namen.join(" | ")}`);
      record("Eine eigene Zeile nennt den Ablageort im Klartext",
        Boolean(tab.ortText?.includes(base)),
        tab.ortText ? `„${tab.ortText.slice(0, 90)}"` : "keine Ablageort-Zeile");
      record("Die Grenzen der Maskierung stehen sichtbar im Tab",
        tab.grenzenSichtbar === true,
        tab.grenzenSichtbar ? "Absatz sichtbar" : "Absatz fehlt oder ist unsichtbar");
      // Die drei Zeilen des Ordner-Filters (Slice 2), namentlich nachgewiesen — nicht nur
      // ueber defs.length > 0, das gruen bliebe, wuerden sie aus getSettingDefinitions()
      // verschwinden.
      record("excludedFolders-Zeile steht am nativen Pfad",
        namen.some((n) => /Never record notes from these folders|Notizen aus diesen Ordnern nie mitschreiben/.test(n)),
        `Zeilen: ${namen.join(" | ")}`);
      record("strictFolderExclusion-Zeile steht am nativen Pfad",
        namen.some((n) => /Strict folder exclusion|Strenger Ordner-Ausschluss/.test(n)),
        `Zeilen: ${namen.join(" | ")}`);
      record("Die render-Hatch der Ordner-Filter-Grenzen steht sichtbar im nativen Pfad",
        tab.filterGrenzenSichtbar === true,
        tab.filterGrenzenSichtbar ? "Absatz sichtbar" : "Absatz fehlt oder ist unsichtbar");
    }
    // --- 13b. Deklarative Settings-API: der Store-Posten und was er dem Nutzer bringt ---
    // Gemessen wird im HAUPTfenster, auch wenn die Einstellungen ab 1.13 in einem eigenen
    // Fenster stehen: dort kennt der JS-Kontext kein `app` (yijing-oracle 2026-08-16). Die
    // Element-Objekte sind vom Hauptfenster aus trotzdem erreichbar — `tab.containerEl`
    // zeigt auf das andere Dokument, `app.setting.containerEl` bliebe leer.
    const deklarativ = await cdp.evaluate<{
      da: boolean; defs?: number; zeilen?: number; uebernommen?: number; nativeZeilen?: number;
      suchbegriff?: string | null;
      mbGelesen?: number; mbGespeichert?: number; ungueltigVerworfen?: boolean;
    }>(`
      const tab = app.setting.activeTab
        ?? (app.setting.pluginTabs || []).find(t => t.id === ${JSON.stringify(PLUGIN_ID)});
      if (!tab || typeof tab.getSettingDefinitions !== "function") return { da: false };

      const defs = tab.getSettingDefinitions();
      // Was der HOST uebernommen hat, nicht was das Plugin anbietet — genau darauf sieht
      // die Einstellungs-Suche. settingItems ist der Cache, den der Host beim Registrieren
      // aus getSettingDefinitions() zieht.
      const uebernommen = Array.isArray(tab.settingItems) ? tab.settingItems.length : 0;
      // Die Kit-Uebersicht buendelt die Zeilen in Gruppen: gezaehlt werden die Zeilen darin, ohne die Ueberschriften.
      const flach = (liste) => liste.flatMap(d => d.type === "group" || d.type === "list" ? flach(d.items || []) : [d]);
      const zeilen = flach(defs);
      const nativeZeilen = tab.containerEl.querySelectorAll(".setting-item:not(.setting-item-heading)").length;

      // Suchbegriff aus der EIGENEN Definition ableiten, nie als feste Zeichenkette:
      // sonst misst der Punkt die UI-Sprache statt die Auffindbarkeit. Fehlt der Begriff,
      // ist das ein Defekt und kein Grund zum Ueberspringen (vault-crews 2026-08-17).
      // Nur Definitionen MIT Regler: die Hilfe-Zeile (erstes Element, render-Hatch) belegte sonst sich
      // selbst statt einer Einstellung (CORE-TEST-03).
      const ersterName = (zeilen.find(d => d.control && typeof d.name === "string" && d.name.length > 3) || {}).name || null;

      // Die MB↔Byte-Uebersetzung existiert nur im Host (getControlValue/setControlValue)
      // und in keinem vitest — die Zeile heisst "(MB)", gespeichert werden Bytes.
      const mbGelesen = tab.getControlValue("maxBytes");
      await tab.setControlValue("maxBytes", 3);
      const mbGespeichert = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}].lab.settings.maxBytes;

      // Ungueltige Zahl: validate() ist nur die Anzeige im Feld — die Wache am Schreibweg
      // sitzt in setControlValue und gilt fuer jeden Aufrufer.
      await tab.setControlValue("keepDays", "keine Zahl");
      const ungueltigVerworfen =
        app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}].lab.settings.keepDays > 0;

      return { da: true, defs: defs.length, zeilen: zeilen.length, uebernommen, nativeZeilen,
               suchbegriff: ersterName, mbGelesen, mbGespeichert, ungueltigVerworfen };
    `);

    if (!deklarativ.da) {
      record("getSettingDefinitions() liefert Zeilen und der Host hat sie uebernommen", false,
        "Methode getSettingDefinitions() fehlt — genau der Store-Befund prefer-setting-definitions");
    } else {
      record("getSettingDefinitions() liefert Zeilen und der Host hat sie uebernommen",
        (deklarativ.defs ?? 0) > 0 && deklarativ.uebernommen === deklarativ.defs,
        `${deklarativ.defs} Definitionen, ${deklarativ.uebernommen} vom Host uebernommen`);

      // DER Regress-Faenger: eine Zeile ohne Control ueberspringt der native Renderer
      // stillschweigend — dann stehen weniger Zeilen im Tab, als die Definitionsliste hat.
      record("Jede Definition hat eine sichtbare Zeile (keine wird still uebersprungen)",
        deklarativ.nativeZeilen === deklarativ.zeilen && (deklarativ.nativeZeilen ?? 0) > 0,
        `${deklarativ.zeilen} Zeilen-Definitionen · ${deklarativ.nativeZeilen} Zeilen`);

      record("Die MB-Anzeige uebersetzt in beide Richtungen (angezeigt MB, gespeichert Bytes)",
        deklarativ.mbGespeichert === 3 * 1000 * 1000 && typeof deklarativ.mbGelesen === "number",
        `gelesen ${deklarativ.mbGelesen} MB · nach setControlValue(3): ${deklarativ.mbGespeichert} Bytes`);

      record("Eine ungueltige Zahl wird in setControlValue verworfen",
        deklarativ.ungueltigVerworfen === true,
        deklarativ.ungueltigVerworfen ? "keepDays bleibt positiv" : "keepDays wurde zu NaN/0 ueberschrieben");
    }

    // Auffindbarkeit in der Einstellungs-Suche — der eigentliche Nutzen der Migration,
    // gemessen im Dokument, in dem die Suche steht.
    if (deklarativ.da && deklarativ.suchbegriff) {
      const begriff = deklarativ.suchbegriff;
      // Zwei Fallen, beide am 2026-08-23 gegen 1.13.7 gemessen, beide sahen wie ein
      // Plugin-Defekt aus: (1) `feld.value = x` feuert NICHT — das Feld haengt an einem
      // eigenen Setter, man braucht den nativen Prototyp-Setter, sonst bleibt die Suche
      // leer und der Punkt meldet „nicht auffindbar". (2) Die Treffer stehen in
      // `.setting-search-result-group`/`.setting-search-result-tab`, nicht in einem
      // `.setting-item`-Container — ein geratener Selektor zaehlt hier immer 0.
      const suchen = (wert: string): string => `
        const feld = document.querySelector("input[type=search]");
        if (!feld) return -1;
        const setzen = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(feld), "value").set;
        setzen.call(feld, ${JSON.stringify(wert)});
        feld.dispatchEvent(new Event("input", { bubbles: true }));
        return 0;
      `;
      const zaehlen = `
        return [...document.querySelectorAll(".setting-search-result-tab")]
          .filter(e => /LLM Lab/i.test(e.textContent || "")).length;
      `;
      const feldDa = await (tabCdp ?? cdp).evaluate<number>(suchen(begriff)).catch(() => -1);
      if (feldDa === -1) {
        record("Einstellungen sind ueber die Einstellungs-Suche auffindbar", false,
          "kein Suchfeld gefunden — Auffindbarkeit nicht belegt");
      } else {
        // Warten auf der Node-Seite, nicht im Renderer: `pollUntil` liefert erst, wenn der
        // Ausdruck etwas Wahrheitswertiges ergibt (0 Treffer = weiter warten).
        const gefunden = await pollUntil<number>(tabCdp ?? cdp, zaehlen, 5000, 250).catch(() => null);
        // Gegenprobe im selben Lauf: ein Begriff, den keine Definition traegt, MUSS 0
        // ergeben. Ohne sie belegt ein Treffer nur, dass irgendetwas gezaehlt wurde
        // (CORE-TEST-13) — die Suche zeigt bei leerer Eingabe alle Tabs an.
        await (tabCdp ?? cdp).evaluate(suchen("zzz-kein-treffer-erwartet")).catch(() => undefined);
        await new Promise((r) => setTimeout(r, 900));
        const unsinn = await (tabCdp ?? cdp).evaluate<number>(zaehlen).catch(() => -1);
        record("Einstellungen sind ueber die Einstellungs-Suche auffindbar",
          (gefunden ?? 0) > 0 && unsinn === 0,
          `„${begriff}" → ${gefunden ?? 0} Treffer · Gegenprobe „zzz-…" → ${unsinn}`);
      }
    } else if (deklarativ.da) {
      // Kein ableitbarer Begriff heisst: keine benannte Definition. Das ist der Defekt,
      // den dieser Punkt fangen soll — als rot verbuchen, nicht ueberspringen.
      record("Einstellungen sind ueber die Einstellungs-Suche auffindbar", false,
        "kein Suchbegriff aus den Definitionen ableitbar (keine benannte Zeile)");
    }

    if (tabCdp !== cdp) tabCdp?.close();
    await schliesseEinstellungen(cdp);

    // --- 14. log() wirft nie ------------------------------------------------
    // Die Zusage gehoert der Seite, die sie gibt: ein Konsument ruft mitten in seinem
    // Streaming-Pfad auf und darf dort nie reissen — auch nicht bei kaputtem Input.
    const robust = await cdp.evaluate<{ warf: boolean; typ: string }>(`
      const api = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}].api;
      try { const r = api.log({ feature: "broken-input" }); return { warf: false, typ: typeof r }; }
      catch (e) { return { warf: true, typ: String(e && e.message) }; }
    `);
    record("log() wirft auch bei fehlerhaftem Input nicht",
      robust.warf === false && robust.typ === "string", robust.warf ? `warf: ${robust.typ}` : "id zurueckgegeben, nichts geschrieben");

    // --- 15. Kein Lab installiert -> passiert nichts -------------------------
    // Die Opt-in-Zusage ist technisch durchgesetzt, nicht versprochen: nach dem
    // Deaktivieren ist der Lookup weg, und der defensive Ausdruck eines Konsumenten
    // laeuft durch, statt zu werfen.
    const ohne = await cdp.evaluate<{ lookup: string; konsument: string }>(`
      await app.plugins.disablePlugin(${JSON.stringify(PLUGIN_ID)});
      await new Promise(r => setTimeout(r, 400));
      const lookup = typeof (app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}] || {}).api;
      let konsument = "ok";
      try { app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}]?.api?.log({ feature: "x" }); }
      catch (e) { konsument = "warf: " + String(e && e.message); }
      await app.plugins.enablePlugin(${JSON.stringify(PLUGIN_ID)});
      await new Promise(r => setTimeout(r, 600));
      return { lookup, konsument };
    `);
    record("Ohne aktives Lab findet ein Konsument nichts und bricht nicht",
      ohne.lookup === "undefined" && ohne.konsument === "ok",
      `Lookup ${ohne.lookup} · defensiver Aufruf ${ohne.konsument}`);

    // --- 16. View oeffnet ueber den Befehl -----------------------------------
    // Der Vertrag ist nicht "es gibt eine View-Klasse", sondern "der Befehl macht
    // genau EINE Leaf auf" — kein Duplikat bei mehrfachem Aufruf.
    await cdp.evaluate(`app.commands.executeCommandById(${JSON.stringify(PLUGIN_ID + ":open-view")}); return true;`);
    const leafAnzahl = await pollUntil<number>(cdp, `
      return app.workspace.getLeavesOfType("llm-lab-view").length;
    `, 10_000, 300);
    record("View oeffnet ueber den Befehl llm-lab:open-view und dedupliziert",
      leafAnzahl === 1,
      `getLeavesOfType("llm-lab-view").length = ${String(leafAnzahl)}`);

    // --- 16b. Zwei Leaves derselben View teilen KEINE RatePanel-Instanz (Befund I2) ---
    // Layout-Wiederherstellung, Split und "in neues Fenster verschieben" erzeugen mehrere
    // Leaves des Typs. Eine geteilte Panel-Instanz haette ihren Container beim zweiten
    // mount() ueberschrieben (totes DOM im ersten Fenster), und ein onClose() der zweiten
    // Leaf haette ueber die geteilte Instanz auch die erste geleert (root.empty()).
    const zweiLeaves = await cdp.evaluate<{ beideGefuellt: boolean; ersteNachSchliessenNochDa: boolean }>(`
      const erste = app.workspace.getLeavesOfType("llm-lab-view")[0];
      const zweite = app.workspace.createLeafBySplit(erste, "vertical");
      await zweite.setViewState({ type: "llm-lab-view", active: true });
      await new Promise(r => setTimeout(r, 300));
      const gefuellt = (l) => {
        const rate = l.view.containerEl.querySelector(".llm-lab-rate");
        return Boolean(rate) && rate.children.length > 0;
      };
      const beideGefuellt = gefuellt(erste) && gefuellt(zweite);
      await zweite.detach();
      await new Promise(r => setTimeout(r, 200));
      const ersteNachSchliessenNochDa = gefuellt(erste);
      return { beideGefuellt, ersteNachSchliessenNochDa };
    `);
    record("Zwei Leaves derselben View teilen keine RatePanel-Instanz (Split + Schliessen)",
      zweiLeaves.beideGefuellt && zweiLeaves.ersteNachSchliessenNochDa,
      `beide gefuellt: ${String(zweiLeaves.beideGefuellt)} · erste nach Schliessen der zweiten noch da: ${String(zweiLeaves.ersteNachSchliessenNochDa)}`);

    // --- 17. View liegt im Hauptbereich, nicht in der Seitenleiste -----------
    // Design-Entscheidung 2026-09-02 §2: eine 300px-Sidebar macht aus dem Vergleich
    // System-Prompt/Antwort eine Lese-Roehre. Gemessen am Wurzelcontainer der Leaf,
    // nicht an einer Annahme ueber getLeaf(true).
    const bereich = await cdp.evaluate<{ vorhanden: boolean; inSidebar?: boolean }>(`
      const leaves = app.workspace.getLeavesOfType("llm-lab-view");
      if (leaves.length === 0) return { vorhanden: false };
      const el = leaves[0].view.containerEl;
      const inSidebar = Boolean(el.closest(".mod-left-split") || el.closest(".mod-right-split"));
      return { vorhanden: true, inSidebar };
    `);
    record("View liegt im Hauptbereich (nicht unter .mod-left-split/.mod-right-split)",
      bereich.vorhanden === true && bereich.inSidebar === false,
      bereich.vorhanden ? `inSidebar = ${String(bereich.inSidebar)}` : "keine Leaf gefunden");

    // --- 18. Tab-Leiste existiert ---------------------------------------------
    const tabsDa = await cdp.evaluate<boolean>(`return Boolean(document.querySelector(".okit-hub-tabs"));`);
    record("Hub-Tab-Leiste (.okit-hub-tabs) ist vorhanden", tabsDa === true, `vorhanden: ${String(tabsDa)}`);

    // Hilfsausdruck fuer die folgenden Punkte: der aktive Tab neu laden, ohne die Leaf zu
    // schliessen und neu zu oeffnen — `ctrl` ist zur Laufzeit ein normales Feld (TS-`private`
    // ist Compile-Zeit), und `refreshActive()` ist genau der Weg, den auch ein echter Import
    // oder Deep-Link nimmt (hub.ts).
    const refreshAktivenTab = `
      const leaves = app.workspace.getLeavesOfType("llm-lab-view");
      if (leaves.length) leaves[0].view.ctrl.refreshActive();
      return true;
    `;

    // --- 19. Jede Bewerten-Aktion ist SICHTBAR, nicht nur im DOM -------------
    // Die §4-Falle: in einer Seitenleiste ist eine Kopf-Aktion im DOM und null Pixel hoch.
    // Aus den vorangegangenen Pruefpunkten stehen bereits mehrere unbewertete Records im
    // heutigen Trace, die Aktionsleiste ist also gerendert.
    const hoehen = await cdp.evaluate<number[]>(`
      return Array.from(document.querySelectorAll(".llm-lab-aktionen button"))
        .map((b) => b.getBoundingClientRect().height);
    `);
    const unsichtbar = hoehen.filter((h) => h <= 0).length;
    record("Bewerten-Aktionen sind sichtbar (nicht nur im DOM)",
      hoehen.length >= 3 && unsichtbar === 0,
      `${hoehen.length} Aktion(en) gefunden (mindestens 3), davon ${unsichtbar} ohne Hoehe`);

    // --- 20. Empty-State bei leerem Datensatz ---------------------------------
    // Trace-Ordner komplett leeren (inkl. der erfundenen alt/uralt-Dateien aus 7./8. — die
    // finally-Aufraeumung prueft `exists()` vorher und stoert sich nicht an ihrem Fehlen),
    // dann den aktiven Tab neu laden statt die View zu schliessen/oeffnen: `open-view` mit
    // bereits offener Leaf ruft nur `revealLeaf` auf, keinen `reload()`.
    const geleert = await cdp.evaluate<number>(`
      const listung = await app.vault.adapter.list(${JSON.stringify(tracesDir)});
      let n = 0;
      for (const pfad of (listung.files || [])) { await app.vault.adapter.remove(pfad); n++; }
      return n;
    `);
    await cdp.evaluate(refreshAktivenTab);
    const leer = await pollUntil<{ da: boolean; text: string }>(cdp, `
      const el = document.querySelector(".llm-lab-empty");
      return el ? { da: true, text: (el.textContent || "").trim() } : null;
    `, 10_000, 300);
    record("Empty-State erscheint bei leerem Datensatz und traegt Text",
      leer?.da === true && Boolean(leer.text),
      leer ? `„${leer.text}" (${geleert} Datei(en) geleert)` : "kein .llm-lab-empty gefunden");

    // --- 21. Ein Urteil landet in dataset.jsonl -------------------------------
    // Ueber den Befehl bewerten, nicht ueber die Taste: ein Tastendruck haengt am Fokus
    // und macht den Pruefpunkt flaky. Die Zeile wird ueber die Auswahl (Klick) angesteuert,
    // die Bewertung selbst ueber den Command — genau die Trennung, die main.ts anbietet.
    const bewertId = await cdp.evaluate<string>(logRuf("smoke-rate"));
    await cdp.evaluate(refreshAktivenTab);
    await pollUntil<boolean>(cdp, `return document.querySelector(".llm-lab-zeile") ? true : null;`, 10_000, 300);
    await cdp.evaluate(`document.querySelector(".llm-lab-zeile").click(); return true;`);
    await cdp.evaluate(`app.commands.executeCommandById(${JSON.stringify(PLUGIN_ID + ":rate-up")}); return true;`);
    const datasetPfad = `${base}/dataset.jsonl`;
    const datasetZeile = await pollUntil<string>(cdp, `
      if (!(await app.vault.adapter.exists(${JSON.stringify(datasetPfad)}))) return null;
      const t = await app.vault.adapter.read(${JSON.stringify(datasetPfad)});
      const treffer = t.split("\\n").filter(Boolean).find(l => l.includes(${JSON.stringify(bewertId)}));
      return treffer || null;
    `, 10_000, 500);
    let eintrag: { trace?: { id?: string }; verdict?: string } | null = null;
    try { eintrag = datasetZeile ? (JSON.parse(datasetZeile) as { trace?: { id?: string }; verdict?: string }) : null; } catch { eintrag = null; }
    record("Eine Bewertung landet in dataset.jsonl mit der Trace-id und verdict \"up\"",
      eintrag?.trace?.id === bewertId && eintrag?.verdict === "up",
      eintrag ? `trace.id ${String(eintrag.trace?.id)} · verdict ${String(eintrag.verdict)}` : "dataset.jsonl enthaelt den Record nicht");

    // --- 22. Loeschen entfernt die Zeile aus der Trace-Datei, der Rest bleibt --
    // Zwei frische Records: einer wird geloescht, einer bleibt — sonst belegt ein leerer
    // Rest nichts (er koennte auch durch einen Bug entstehen, der ALLES leert).
    const behaltenId = await cdp.evaluate<string>(logRuf("smoke-keep"));
    const loeschId = await cdp.evaluate<string>(logRuf("smoke-delete"));
    await cdp.evaluate(refreshAktivenTab);
    await pollUntil<boolean>(cdp, `return document.querySelector(".llm-lab-zeile") ? true : null;`, 10_000, 300);
    // Befund M5: NICHT per Position (erste Zeile) ansteuern — landen smoke-keep und
    // smoke-delete in derselben Millisekunde, ist die Sortierreihenfolge (ts absteigend)
    // kein verlaesslicher Tiebreaker mehr, und der Punkt waere bei intaktem Code zufaellig
    // rot. `data-id` (rate_panel.ts) macht die Auswahl von der Zeitaufloesung unabhaengig.
    await cdp.evaluate(`
      const z = document.querySelector(${JSON.stringify(`.llm-lab-zeile[data-id="${loeschId}"]`)});
      if (!z) throw new Error("Zeile fuer loeschId nicht gefunden");
      z.click();
      return true;
    `);
    await cdp.evaluate(`app.commands.executeCommandById(${JSON.stringify(PLUGIN_ID + ":delete-record")}); return true;`);
    // Loeschen laeuft ueber confirmAction() (Bestaetigungs-Modal, UI-STANDARD verbindlich) —
    // der destruktive Knopf im modal-button-container wird angeklickt, nicht die Taste.
    // Zwei Klassen, nicht eine (UI-STANDARD §7): die Menge steht zentral in tools/obsidian-cdp/knoepfe.ts.
    const DESTRUCTIVE_SEL = `.modal-button-container :is(${ZERSTOEREND_SELEKTOR})`;
    await pollUntil<boolean>(cdp, `
      return document.querySelector(${JSON.stringify(DESTRUCTIVE_SEL)}) ? true : null;
    `, 5000, 200);
    await cdp.evaluate(`
      const btn = document.querySelector(${JSON.stringify(DESTRUCTIVE_SEL)});
      if (btn) btn.click();
      return true;
    `);
    const nachLoeschen = await pollUntil<string>(cdp, `
      if (!(await app.vault.adapter.exists(${JSON.stringify(heuteDatei)}))) return null;
      const t = await app.vault.adapter.read(${JSON.stringify(heuteDatei)});
      return t.includes(${JSON.stringify(loeschId)}) ? null : (t || "(leer)");
    `, 10_000, 500);
    const geloeschtWeg = nachLoeschen !== null;
    const behalteneNochDa = geloeschtWeg && nachLoeschen.includes(behaltenId);
    record("Loeschen entfernt die Zeile aus der Trace-Datei, uebrige Zeilen bleiben",
      geloeschtWeg && behalteneNochDa,
      geloeschtWeg
        ? `geloeschte id (${loeschId}) weg · behaltene id (${behaltenId}) noch da: ${behalteneNochDa}`
        : "geloeschte id steht weiterhin in der Trace-Datei (Timeout)");

    // --- 23. Reiter „Vergleichen“ -------------------------------------------
    angelegteDateien.push(`${base}/testset.jsonl`);
    await pruefeVergleichen({ cdp, port, base, tracesDir, heuteDatei, de, abWerkAus: savedSettings.compareEnabled !== true });

    // --- 24. Punkte W50 -----------------------------------------------------
    await pruefeW50(w50);

  } finally {
    await zustand.schliesse();
    if (istAbgebrochen()) return;
    if (!keep) {
      console.log("  Die vom Lauf geschriebenen Zeilen der heutigen Trace-Datei bleiben stehen (Beleg des Laufs; --setup baut den Vault neu).");
    }
    await releaseAlwaysOnTop(cdp).catch(() => undefined);
    cdp.close();
    // Auch nach einem Abbruch: nie aufgezeichnete Punkte zaehlen als „nichts gemessen“.
    abschluss();
    if (herkunftsWarnung !== null) {
      console.log("⚠️  Herkunft des gemessenen Builds ungeprueft — s. Warnung oben.");
    }
  }
}

interface VergleichenKontext {
  cdp: Cdp;
  port: number;
  /** Plugin-Ordner relativ zum Vault. */
  base: string;
  tracesDir: string;
  heuteDatei: string;
  de: boolean;
  abWerkAus: boolean;
}

/** Offene Dialoge; `activeDocument` zuerst, weil ein Dialog aus den Einstellungen in deren Fenster liegt. */
const DIALOG_JS = `
  const docs = [...new Set([typeof activeDocument !== "undefined" ? activeDocument : null, document].filter(Boolean))];
  const dialoge = docs.flatMap((d) => [...d.querySelectorAll(".modal-container .modal")])
    .filter((m) => m.querySelector(".modal-button-container"));
`;

interface Dialog { titel: string; text: string }

/**
 * Reiter „Vergleichen“ (Stufe 1). Der Endpunkt ist der zentrale LLM-Stub im Treiber-Prozess (nie ein echtes Modell);
 * seine Antwort nennt die System-Nachricht der Anfrage, damit die Aufloesung an der Antwort nachpruefbar ist.
 * Am Ende ist der Reiter aus und der Stub gestoppt, auch nach einem Fehler; die Einstellungen schreibt `main` zurueck.
 */
async function pruefeVergleichen(k: VergleichenKontext): Promise<void> {
  const { cdp, de } = k;
  const plugin = `app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}]`;
  const warte = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
  const TXT = de
    ? { senden: "Senden", trotzdem: "Trotzdem senden", abbrechen: "Abbrechen", loeschen: "Löschen", frage: "In den Testsatz", stopp: "Stoppen", gestoppt: "Gestoppt", zeile: "Testsatz löschen", endpunkt: "Endpunkt für Vergleiche", neu: "geänderter Prompt", alt: "bisheriger Prompt", seiten: ["Links", "Rechts"], linksBesser: "Links ist besser" }
    : { senden: "Send", trotzdem: "Send anyway", abbrechen: "Cancel", loeschen: "Delete", frage: "Add to test set", stopp: "Stop", gestoppt: "Stopped", zeile: "Delete test set", endpunkt: "Endpoint for comparisons", neu: "changed prompt", alt: "current prompt", seiten: ["Left", "Right"], linksBesser: "Left is better" };

  let langsam = false;
  const stub = await startLlmStub({
    models: ["stub-modell"],
    antwort: (anfrage) => {
      const messages = (anfrage.json as { messages?: { role: string; content: string }[] } | null)?.messages ?? [];
      const text = `Antwort mit ${messages.find((m) => m.role === "system")?.content ?? "ohne System"}`;
      return langsam ? { text, verzoegerungMs: 20_000 } : { text };
    },
  });

  const view = `const view = app.workspace.getLeavesOfType("llm-lab-view")[0].view; const root = view.containerEl;`;
  const hatReiter = (): Promise<boolean> => cdp.evaluate<boolean>(`${view} return Boolean(root.querySelector('.okit-hub-tab[data-tab="compare"]'));`);
  const schalte = async (on: boolean): Promise<void> => {
    await cdp.evaluate(`
      const tab = (app.setting.pluginTabs || []).find((t) => t.id === ${JSON.stringify(PLUGIN_ID)});
      await tab.setControlValue("compareEnabled", ${String(on)});
      return true;
    `);
    await warte(400);
  };
  /** Erst „Bewerten“, dann „Vergleichen“: nur ein Reiterwechsel laedt Aufzeichnungen und Testsatz neu. */
  const zeigeVergleichen = async (): Promise<void> => {
    await cdp.evaluate(`${view} root.querySelector('.okit-hub-tab[data-tab="rate"]').click(); root.querySelector('.okit-hub-tab[data-tab="compare"]').click(); return true;`);
    await warte(700);
    await pollUntil<boolean>(cdp, `${view} return root.querySelector(".llm-lab-compare-faelle") ? true : null;`, 10_000, 300);
  };
  const schreibe = (selektor: string, index: number, wert: string): Promise<boolean> => cdp.evaluate<boolean>(`
    ${view}
    const el = root.querySelectorAll(${JSON.stringify(selektor)})[${index}];
    el.value = ${JSON.stringify(wert)};
    el.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  `);
  const prompts = async (alt: string, neu: string): Promise<void> => {
    await schreibe(".llm-lab-compare-feld textarea", 0, alt);
    await schreibe(".llm-lab-compare-feld textarea", 1, neu);
  };
  const vergleiche = (): Promise<boolean> => cdp.evaluate<boolean>(`
    ${view}
    const b = root.querySelector(".llm-lab-compare-aktion button.mod-cta");
    if (!b || b.disabled) return false;
    b.click(); return true;
  `);
  const dialog = (ziel: Cdp): Promise<Dialog | null> => pollUntil<Dialog>(ziel, `
    ${DIALOG_JS}
    const m = dialoge.at(-1);
    return m ? { titel: (m.querySelector(".modal-title")?.textContent || "").trim(), text: m.textContent || "" } : null;
  `, 8000, 200).catch(() => null);
  const antworte = async (ziel: Cdp, knopf: string): Promise<boolean> => {
    const ok = await ziel.evaluate<boolean>(`
      ${DIALOG_JS}
      const b = [...(dialoge.at(-1)?.querySelectorAll(".modal-button-container button") ?? [])].find((e) => e.textContent.trim() === ${JSON.stringify(knopf)});
      if (!b) return false;
      b.click(); return true;
    `);
    await warte(500);
    return ok;
  };
  const testsatz = (): Promise<string> => cdp.evaluate<string>(`
    const p = ${JSON.stringify(`${k.base}/testset.jsonl`)};
    return (await app.vault.adapter.exists(p)) ? await app.vault.adapter.read(p) : "";
  `);

  try {
    // Leerer Stand: keine Aufzeichnungen, kein Testsatz; Endpunkt = der Stub.
    await cdp.evaluate(`
      for (const pfad of ((await app.vault.adapter.list(${JSON.stringify(k.tracesDir)})).files || [])) await app.vault.adapter.remove(pfad);
      const p = ${JSON.stringify(`${k.base}/testset.jsonl`)};
      if (await app.vault.adapter.exists(p)) await app.vault.adapter.remove(p);
      const lab = ${plugin}.lab;
      lab.settings.compareEndpoints = [{ id: "smoke-stub", url: ${JSON.stringify(stub.urlV1)}, model: "stub-modell" }];
      lab.settings.compareChoice = {};
      await lab.saveSettings();
      return true;
    `);

    const vorher = await hatReiter();
    record("Der Reiter Vergleichen ist ab Werk aus", k.abWerkAus && !vorher,
      `Einstellung vor dem Lauf ${k.abWerkAus ? "aus" : "AN"} · Reiter in der offenen Ansicht: ${String(vorher)}`);

    await schalte(true);
    const nachher = await hatReiter();
    record("Eingeschaltet baut die offene Ansicht um (Reiter Vergleichen kommt)", nachher, `Reiter vorhanden: ${String(nachher)}`);
    if (!nachher) return;

    // --- Eigene Frage, ohne Aufzeichnungen, bis zur Aufloesung -----------------
    await zeigeVergleichen();
    const FRAGE = "Smoke: Wie heisst die Hauptstadt?";
    await prompts("SMOKE-ALT", "SMOKE-NEU");
    await schreibe(".llm-lab-compare-frage textarea", 0, FRAGE);
    await cdp.evaluate(`${view} [...root.querySelectorAll(".llm-lab-compare-frage button")].find((b) => b.textContent.trim() === ${JSON.stringify(TXT.frage)}).click(); return true;`);
    await pollUntil<boolean>(cdp, `${view} const b = root.querySelector(".llm-lab-compare-fall input"); return b && b.checked ? true : null;`, 8000, 200);
    const vorLauf = stub.zaehler().chat;
    const gestartet = await vergleiche();
    const erste = await dialog(cdp);
    await antworte(cdp, TXT.senden);
    const paar = await pollUntil<boolean>(cdp, `${view} return root.querySelector(".llm-lab-compare-paar") ? true : null;`, 15_000, 300).catch(() => null);
    interface Blind { koepfe: string[]; urteil: boolean; aufloesenAus: boolean }
    const blind = await cdp.evaluate<Blind>(`
      ${view}
      return {
        koepfe: [...root.querySelectorAll(".llm-lab-compare-antwort .llm-lab-rolle")].map((e) => e.textContent.trim()),
        urteil: Boolean(root.querySelector(".llm-lab-compare-urteil")),
        aufloesenAus: root.querySelector(".llm-lab-compare-ergebnis > button.mod-cta")?.disabled === true,
      };
    `);
    const gesendet = stub.anfragen().filter((a) => a.route === "chat").slice(vorLauf).map((a) => a.body);
    record("Eigene Frage ohne Aufzeichnungen: beide Fassungen gehen raus, bis zur Aufloesung blind",
      gestartet && paar === true && gesendet.length === 2
        && gesendet.filter((b) => b.includes("SMOKE-ALT")).length === 1 && gesendet.filter((b) => b.includes("SMOKE-NEU")).length === 1
        && JSON.stringify(blind.koepfe) === JSON.stringify(TXT.seiten) && !blind.urteil && blind.aufloesenAus,
      `Nachfrage „${erste?.titel ?? "keine"}" · ${gesendet.length} Anfrage(n) · Koepfe ${blind.koepfe.join(" | ")} · Aufloesen gesperrt ${String(blind.aufloesenAus)}`);

    await cdp.evaluate(`${view} [...root.querySelectorAll(".llm-lab-compare-paar button")].find((b) => b.textContent.trim() === ${JSON.stringify(TXT.linksBesser)}).click(); return true;`);
    await cdp.evaluate(`${view} root.querySelector(".llm-lab-compare-ergebnis > button.mod-cta").click(); return true;`);
    await warte(400);
    const offen = await cdp.evaluate<{ spalten: { kopf: string; inhalt: string }[]; urteil: string }>(`
      ${view}
      return {
        spalten: [...root.querySelectorAll(".llm-lab-compare-antwort")].map((c) => ({
          kopf: c.querySelector(".llm-lab-rolle").textContent.trim(), inhalt: c.querySelector(".llm-lab-inhalt").textContent || "" })),
        urteil: (root.querySelector(".llm-lab-compare-urteil")?.textContent || "").trim(),
      };
    `);
    record("Die Aufloesung ordnet die Antworten richtig zu und nennt ein Ergebnis",
      offen.spalten.length === 2 && offen.urteil.length > 0
        && offen.spalten.some((s) => s.kopf.endsWith(TXT.neu)) && offen.spalten.some((s) => s.kopf.endsWith(TXT.alt))
        && offen.spalten.every((s) => s.inhalt.includes(s.kopf.endsWith(TXT.neu) ? "SMOKE-NEU" : "SMOKE-ALT")),
      `${offen.spalten.map((s) => `${s.kopf} → ${s.inhalt}`).join(" | ")} · „${offen.urteil.slice(0, 80)}"`);

    // --- Stopp waehrend des Laufs ---------------------------------------------
    langsam = true;
    const vorStopp = stub.zaehler();
    await vergleiche();
    await dialog(cdp);
    await antworte(cdp, TXT.senden);
    const unterwegs = await pollUntil<boolean>(cdp, `${view} return [...root.querySelectorAll(".llm-lab-compare-aktion button")].some((b) => b.textContent.trim() === ${JSON.stringify(TXT.stopp)}) ? true : null;`, 8000, 200).catch(() => null);
    for (let i = 0; i < 40 && stub.zaehler().chat === vorStopp.chat; i++) await warte(200);
    const angefragt = stub.zaehler().chat - vorStopp.chat;
    await cdp.evaluate(`${view} [...root.querySelectorAll(".llm-lab-compare-aktion button")].find((b) => b.textContent.trim() === ${JSON.stringify(TXT.stopp)})?.click(); return true;`);
    await warte(1500);
    const gestoppt = await cdp.evaluate<{ status: string; stoppWeg: boolean; paare: number }>(`
      ${view}
      return {
        status: (root.querySelector(".llm-lab-compare-aktion [role=status]")?.textContent || "").trim(),
        stoppWeg: ![...root.querySelectorAll(".llm-lab-compare-aktion button")].some((b) => b.textContent.trim() === ${JSON.stringify(TXT.stopp)}),
        paare: root.querySelectorAll(".llm-lab-compare-paar").length,
      };
    `);
    const nachStopp = stub.zaehler();
    record("Stopp bricht den laufenden Vergleich ab",
      unterwegs === true && angefragt === 1 && nachStopp.chat - vorStopp.chat === 1 && nachStopp.clientGeschlossen > vorStopp.clientGeschlossen
        && gestoppt.stoppWeg && gestoppt.paare === 0 && gestoppt.status.startsWith(TXT.gestoppt),
      `„${gestoppt.status}" · Anfragen ${nachStopp.chat - vorStopp.chat} · vom Client getrennt ${nachStopp.clientGeschlossen - vorStopp.clientGeschlossen} · Paare ${gestoppt.paare}`);
    langsam = false;

    // --- Nachfragen: anderer Rechner -------------------------------------------
    const zeichneAuf = async (feature: string, url: string, frage: string, fremdesGeraet: boolean): Promise<void> => {
      const id = await cdp.evaluate<string>(`
        return ${plugin}.api.log({ plugin: "smoke", feature: ${JSON.stringify(feature)}, model: "m", endpointUrl: ${JSON.stringify(url)},
          messages: [{ role: "system", content: "SMOKE-ALT" }, { role: "user", content: ${JSON.stringify(frage)} }], content: "pong", latencyMs: 1 });
      `);
      await pollUntil<boolean>(cdp, `
        const p = ${JSON.stringify(k.heuteDatei)};
        return (await app.vault.adapter.exists(p)) && (await app.vault.adapter.read(p)).includes(${JSON.stringify(id)}) ? true : null;
      `, 10_000, 300);
      if (!fremdesGeraet) return;
      await cdp.evaluate(`
        const p = ${JSON.stringify(k.heuteDatei)};
        const zeilen = (await app.vault.adapter.read(p)).split("\\n").map((l) =>
          l.includes(${JSON.stringify(id)}) ? JSON.stringify({ ...JSON.parse(l), originDevice: "smoke-anderes-geraet" }) : l);
        await app.vault.adapter.write(p, zeilen.join("\\n"));
        return true;
      `);
    };
    const bisZurNachfrage = async (feature: string, frage: string): Promise<Dialog | null> => {
      await zeigeVergleichen();
      await cdp.evaluate(`
        ${view}
        const s = root.querySelector(".llm-lab-compare-feld select");
        s.value = ${JSON.stringify(`smoke: ${feature}`)};
        s.dispatchEvent(new Event("change", { bubbles: true }));
        return true;
      `);
      await prompts("SMOKE-ALT", "SMOKE-NEU");
      await cdp.evaluate(`${view} [...root.querySelectorAll(".llm-lab-compare-fall label")].find((l) => l.textContent.includes(${JSON.stringify(frage)})).querySelector("input").click(); return true;`);
      await vergleiche();
      await dialog(cdp);
      await antworte(cdp, TXT.senden);
      return dialog(cdp);
    };
    for (const fall of [
      { punkt: "Anderer Host: zweite Nachfrage, Abbrechen sendet nichts", feature: "cmp-host", url: "http://10.99.0.1:1234/v1/chat/completions", herkunft: "10.99.0.1:1234", fremd: false },
      { punkt: "localhost mit fremder Geraete-ID: zweite Nachfrage, Abbrechen sendet nichts", feature: "cmp-geraet", url: "http://127.0.0.1:1234/v1/chat/completions", herkunft: "127.0.0.1:1234", fremd: true },
    ] as const) {
      const frage = `Frage ${fall.feature}`;
      await zeichneAuf(fall.feature, fall.url, frage, fall.fremd);
      const vor = stub.zaehler().chat;
      const zweite = await bisZurNachfrage(fall.feature, frage);
      const abgebrochen = zweite ? await antworte(cdp, TXT.abbrechen) : false;
      await warte(800);
      const kopie = (await testsatz()).includes(frage);
      record(fall.punkt,
        Boolean(zweite?.text.includes(fall.herkunft) && zweite.text.includes(TXT.trotzdem)) && abgebrochen && stub.zaehler().chat === vor && !kopie,
        `${zweite ? `„${zweite.titel}"` : "keine zweite Nachfrage"} · Anfragen +${stub.zaehler().chat - vor} · Kopie im Testsatz ${String(kopie)}`);
    }
    await zeichneAuf("cmp-eigen", "http://127.0.0.1:1234/v1/chat/completions", "Frage cmp-eigen", false);
    const vorEigen = stub.zaehler().chat;
    await zeigeVergleichen();
    await cdp.evaluate(`
      ${view}
      const s = root.querySelector(".llm-lab-compare-feld select");
      s.value = "smoke: cmp-eigen";
      s.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    `);
    await prompts("SMOKE-ALT", "SMOKE-NEU");
    await cdp.evaluate(`${view} [...root.querySelectorAll(".llm-lab-compare-fall label")].find((l) => l.textContent.includes("Frage cmp-eigen")).querySelector("input").click(); return true;`);
    await vergleiche();
    await dialog(cdp);
    await antworte(cdp, TXT.senden);
    for (let i = 0; i < 40 && stub.zaehler().chat - vorEigen < 2; i++) await warte(250);
    await warte(500);
    const rest = await cdp.evaluate<number>(`${DIALOG_JS} return dialoge.length;`);
    record("localhost vom eigenen Geraet: keine zweite Nachfrage (Gegenprobe)",
      rest === 0 && stub.zaehler().chat - vorEigen === 2,
      `offene Dialoge ${rest} · Anfragen +${stub.zaehler().chat - vorEigen}`);
    if (rest > 0) await antworte(cdp, TXT.abbrechen);

    // --- Einstellungen: Ueberlauf (Reiter an, also mit der Endpunkt-Zeile) -----
    const oeffneTab = async (): Promise<Cdp> => {
      await cdp.evaluate(`app.setting.open(); app.setting.openTabById(${JSON.stringify(PLUGIN_ID)}); await new Promise(r => setTimeout(r, 900)); return true;`);
      const imModal = await cdp.evaluate<boolean>(`return (document.querySelector(".vertical-tab-content")?.getClientRects().length ?? 0) > 0;`);
      return imModal ? cdp : (await attachTo("settings", k.port, REPO_NAME)) ?? cdp;
    };
    const schliesseTab = async (ziel: Cdp): Promise<void> => {
      if (ziel !== cdp) ziel.close();
      await schliesseEinstellungen(cdp);
    };
    let tab = await oeffneTab();
    zeichnePflicht({ record, unmeasured }, "Einstellungen mit Reiter an: kein waagrechter Ueberlauf", await messeEinstellungenUeberlauf(tab, { lage: "Desktop" }));
    zeichnePflicht({ record, unmeasured }, "Gegenprobe: die Ueberlauf-Messung sieht ein zu breites Element", await gegenprobeEinstellungenUeberlauf(tab, { lage: "Desktop" }));
    await schliesseTab(tab);

    // --- Ausschalten und Testsatz loeschen -------------------------------------
    await schalte(false);
    const weg = !(await hatReiter());
    record("Ausgeschaltet baut die offene Ansicht um (Reiter Vergleichen geht)", weg, `Reiter weg: ${String(weg)}`);

    tab = await oeffneTab();
    const zeileJs = `
      const zeilen = [...document.querySelectorAll(".vertical-tab-content .setting-item")];
      const name = (z) => (z.querySelector(".setting-item-name")?.textContent || "").trim();
      const zeile = zeilen.find((z) => name(z) === ${JSON.stringify(TXT.zeile)});
    `;
    const lage = await tab.evaluate<{ da: boolean; endpunkt: boolean }>(`
      ${zeileJs}
      return { da: Boolean(zeile?.querySelector("button")?.getClientRects().length), endpunkt: zeilen.some((z) => name(z) === ${JSON.stringify(TXT.endpunkt)}) };
    `);
    const vorLoeschen = await testsatz();
    const klick = (): Promise<boolean> => tab.evaluate<boolean>(`${zeileJs} const b = zeile?.querySelector("button"); if (!b) return false; b.click(); return true;`);
    await klick();
    const frageDialog = await dialog(tab);
    if (frageDialog) await antworte(tab, TXT.abbrechen);
    const behalten = await testsatz();
    record("Testsatz loeschen steht bei ausgeschaltetem Reiter da, Abbrechen behaelt den Testsatz",
      lage.da && !lage.endpunkt && vorLoeschen !== "" && frageDialog !== null && behalten === vorLoeschen,
      `Zeile ${lage.da ? "sichtbar" : "fehlt"} · Endpunkt-Zeile ${lage.endpunkt ? "DA" : "weg"} · Rueckfrage ${frageDialog ? `„${frageDialog.titel}"` : "keine"} · Testsatz ${vorLoeschen.length} → ${behalten.length} Zeichen`);

    await klick();
    const zweiteFrage = await dialog(tab);
    if (zweiteFrage) await antworte(tab, TXT.loeschen);
    await warte(500);
    const leer = await testsatz();
    record("Testsatz loeschen entfernt nach der Rueckfrage testset.jsonl",
      vorLoeschen !== "" && zweiteFrage !== null && leer === "",
      `Testsatz ${vorLoeschen.length} → ${leer.length} Zeichen`);
    await schliesseTab(tab);
  } finally {
    // Offene Rueckfragen und laufende Anfragen enden mit dem Ausschalten des Reiters.
    await cdp.evaluate(`const lab = ${plugin}?.lab; if (lab && lab.settings.compareEnabled) await lab.setCompareEnabled(false); return true;`).catch(() => undefined);
    await stub.stop();
  }
}

/** Liest die Setting-Zeilen des geoeffneten Tabs. Als Funktion, weil derselbe Ausdruck
 *  gegen zwei Dokumente laufen muss (Modal im Workspace-Fenster ODER eigenes
 *  Einstellungs-Fenster ab Obsidian 1.13). */
function TAB_LESEN(base: string): string {
  return `
    const wurzel = document.querySelector(".vertical-tab-content.is-active") || document.querySelector(".vertical-tab-content");
    if (!wurzel || wurzel.getClientRects().length === 0) return { da: false };
    const zeilen = [...wurzel.querySelectorAll(".setting-item")];
    const namen = zeilen.map(z => (z.querySelector(".setting-item-name")?.textContent || "").trim()).filter(Boolean);
    const ort = zeilen.map(z => ({
      name: (z.querySelector(".setting-item-name")?.textContent || "").trim(),
      desc: (z.querySelector(".setting-item-description")?.textContent || "").trim(),
    })).find(z => z.desc.includes(${JSON.stringify(base)}));
    // Der Grenzen-Hinweis war bis 2026-08-23 ein blosses <p> am Ende; seit der Migration
    // auf getSettingDefinitions() ist er eine regulaere Setting-Zeile mit Beschreibung
    // (eine Zeile ohne Regler braucht im deklarativen Modell trotzdem einen Renderer).
    // Sichtbarkeit ueber getClientRects messen, nicht ueber Anwesenheit: ein Element kann
    // im DOM haengen und trotzdem nichts anzeigen.
    const grenzen = [...wurzel.querySelectorAll(".setting-item-description")]
      .find(p => /Masking finds patterns|Die Maskierung findet Muster/.test(p.textContent || ""));
    // Dritte inhaltlich verbindliche Zeile (Ordner-Filter-Grenzen), gleiche Bauart wie
    // 'grenzen' oben: eine render-Hatch ohne eigenen Regler, die der native Renderer
    // stillschweigend uebersaehe, waere sie keine eigene Definition mit Ueberschrift.
    const filterGrenzen = [...wurzel.querySelectorAll(".setting-item-description")]
      .find(p => /folder filter can and cannot see|Ordner-Filter sieht und was nicht|filter only applies to calls|Filter greift nur bei Aufrufen/i.test(p.textContent || ""));
    return {
      da: true,
      namen,
      ortText: ort ? (ort.name + " — " + ort.desc) : null,
      grenzenSichtbar: grenzen ? grenzen.getClientRects().length > 0 : false,
      filterGrenzenSichtbar: filterGrenzen ? filterGrenzen.getClientRects().length > 0 : false,
    };
  `;
}

runDriver(main);
