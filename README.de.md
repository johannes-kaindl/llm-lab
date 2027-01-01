# LLM Lab

**Zeichnet jeden lokalen LLM-Aufruf deiner Obsidian-Plugins auf, damit die guten Antworten bewertet und zu Auswertungs- oder Fine-Tuning-Material werden können.**

[![Lizenz: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue.svg)](https://github.com/johannes-kaindl/llm-lab/blob/main/LICENSE) [![Doku: CC BY-SA 4.0](https://img.shields.io/badge/docs-CC%20BY--SA%204.0-lightgrey.svg)](https://github.com/johannes-kaindl/llm-lab/blob/main/LICENSE-DOCS) [![Release](https://img.shields.io/github/v/release/johannes-kaindl/llm-lab?label=release)](https://github.com/johannes-kaindl/llm-lab/releases) ![Plattform](https://img.shields.io/badge/platform-Obsidian%201.16.2%2B%20·%20desktop%20%26%20mobile-7c3aed)

> Englisch ist die kanonische Fassung: [README.md](https://github.com/johannes-kaindl/llm-lab/blob/main/README.md).

<p align="center"><img src="https://raw.githubusercontent.com/johannes-kaindl/llm-lab/main/docs/images/hero.png" width="820" alt="Der Bewerten-Tab gefüllt mit vier Aufzeichnungen, gefiltert auf Nur unbewertete, eine Zeile ausgewählt mit ihren Abschnitten darunter (Eingabe zu, Antwort offen) und Sprungknöpfen, und der Aktionsleiste Gut/Schlecht/Tags, Notiz, Korrektur hinzufügen/Aufzeichnung löschen"></p>

## Was es tut

Mehrere Obsidian-Plugins in diesem Workspace sprechen mit lokalen LLMs (ein RAG-Assistent, ein Chat-Plugin, ein Crew-Orchestrator, ein Suchen-und-Ersetzen-Plugin) — und keines von ihnen hält fest, wie gut diese Aufrufe eigentlich laufen. LLM Lab ist ein kleiner, stiller Rekorder, den ein Nachbarplugin einmal je LLM-Interaktion aufruft:

```ts
const lab = app.plugins.plugins["llm-lab"]?.api;
lab?.log({ plugin: "vault-retrieval", feature: "chat", model, endpointUrl, messages, content, latencyMs, /* … */ });
```

Dieser eine Aufruf schreibt eine Zeile in ein rotierendes, nur anhängendes Protokoll — das verwendete Modell, die vollständige Nachrichtenliste, die Antwort, die Zeiten und ob der Aufruf fehlschlug oder an einer Token-Grenze abgeschnitten wurde. Mehr passiert von selbst nicht: LLM Lab sendet von sich aus nichts und liest oder schreibt nichts in deinen Notizen. Die eine Ausnahme von „es wird nichts gesendet“ ist der Reiter **Vergleichen**: Er ist ab Werk aus und sendet nur, wenn du seinen Knopf drückst (siehe [Zwei Prompts vergleichen](#zwei-prompts-vergleichen)).

## Was es **nicht** tut

- **Es sendet von sich aus nichts.** Es zeichnet auf, was ein *anderes* Plugin bereits gesendet und empfangen hat. Nur der Reiter „Vergleichen“ (ab Werk aus) sendet Anfragen, und nur auf Knopfdruck.
- **Es zeichnet nicht von selbst auf.** LLM Lab zu installieren, ohne dass ein anderes Plugin seine API aufruft, zeichnet überhaupt nichts auf. Der Reiter „Vergleichen“ geht auch mit Testfragen, die du selbst schreibst.
- **Es ist kein Datensatz-Browser.** Aufzeichnungen bewertest du in der Ansicht **LLM Lab**; die Bewertungen sammelt `dataset.jsonl`, und **Als Notiz exportieren** speichert eine einzelne Aufzeichnung als Notiz. Statistik und ein Dialog zum Export des Datensatzes sind noch nicht gebaut — was kommt, steht im Changelog.
- **Es findet nicht alles Sensible.** Siehe den Abschnitt unten — das ist die eine Stelle in dieser README, die nicht weich sein darf.

## Zwei Prompts vergleichen

Schalte in den Einstellungen **Reiter „Vergleichen“** ein und wähle dort Endpunkt und Modell. Im Reiter nimmst du einen System-Prompt, änderst ihn und siehst, ob die Änderung hilft:

1. Wähle eine Funktion (aus deinen Aufzeichnungen) oder einen eigenen Prompt und bearbeite die geänderte Fassung; die Unterschiede sind markiert.
2. Hake bis zu zehn Testfälle an: Aufzeichnungen oder selbst geschriebene Fragen. Sie bleiben im Testsatz, auch wenn die Aufzeichnung abgelaufen ist, bis du sie entfernst.
3. Drücke **Vergleichen**. Ein Dialog nennt, wie viele Anfragen wohin gehen (jeder Testfall wird zweimal gesendet). Wurde eine Aufzeichnung gegen einen anderen Rechner gemacht, nennt ein zweiter Dialog beide Adressen. Die Dialoge nennen die Adresse, an die gesendet wird: Eine Weiterleitung auf einen anderen Server beendet die Anfrage mit einem Fehler; die eine Ausnahme auf Mobilgeräten steht in [SECURITY.md](SECURITY.md). Ein API-Schlüssel eines Endpunkts aus der Liste in den Einstellungen gehört zu dem Server, für den er eingegeben wurde: Zeigt die Adresse auf einen anderen Server, fragt die Zeile nach, bevor der Schlüssel dorthin geht.
4. Beurteile jedes Antwortpaar blind (links, gleich, rechts) und drücke **Auflösen**. Klar besser heißt ein Prompt erst ab p < 0,05 im zweiseitigen Vorzeichentest (bei zehn Vergleichen neun zu eins), sonst steht „unentschieden“ da.
5. **Kopieren** legt einen Prompt in die Zwischenablage. LLM Lab ändert nie die Einstellungen eines anderen Plugins.

Anfragen mit Werkzeug-Aufrufen werden nicht angeboten. Stoppen, Schließen der Ansicht oder Entladen bricht den Lauf ab (bei der Ersatzverbindung, die manche Server brauchen, kann eine bereits abgeschickte Anfrage auf dem Server zu Ende laufen).

## Funktionsweise

**Was aufgezeichnet wird, und wo.** Jeder Trace landet als eine JSON-Zeile in `.obsidian/plugins/llm-lab/traces/YYYY-MM-DD.jsonl` — im Klartext, innerhalb des Vaults, in dem das aufzeichnende Plugin installiert ist. Es gibt keine separate Datenbank, kein Cache-Verzeichnis außerhalb des Vaults und keinen Netz-Endpunkt, an den etwas gemeldet wird. Mit eingeschaltetem „Vergleichen“ liegen im selben Ordner auch `prompts.jsonl` (jede Prompt-Fassung einmal, maskiert wie die Traces, entfernt mit ihrer letzten Aufzeichnung und vollständig, wenn du den Reiter ausschaltest) und `testset.jsonl` (deine Testfälle, bis du sie oder ihre Aufzeichnung löschst oder in den Einstellungen **Testsatz löschen** wählst, auch bei ausgeschaltetem Reiter).

Daraus folgt unmittelbar: **ob dieser Ordner gesynct oder gesichert wird, entscheidet allein die Konfiguration deines Vaults, nicht LLM Lab.** Spiegelt dein Sync-Setup `.obsidian/plugins/` (oder sicherst du den ganzen Vault), wandern die Trace-Dateien dorthin, wohin dieses Setup ohnehin alles schickt. LLM Lab fügt keinen Sync-Mechanismus hinzu — und nimmt sich von deinem bestehenden auch nicht aus.

Bevor etwas geschrieben wird, sucht ein Maskierungslauf nach **Bearer-Token, die wörtlich im aufgezeichneten Text auftauchen** (`Bearer <token>`), und ersetzt sie — dieses Muster ist real und läuft immer. **Auch Endpunkt-API-Schlüssel werden bei jedem Schreibvorgang durch exakte Übereinstimmung maskiert:** ein aufrufendes Plugin gibt seine Schlüssel beim Aufruf mit (`secrets` in der Aufzeichnungs-API); sie dienen ausschließlich als Maskierungsliste und werden nie Teil des Records. **Die Bedingung, die man kennen sollte:** LLM Lab hat keine eigene Schlüsselliste — abgedeckt sind nur die Schlüssel, die ein aufrufendes Plugin tatsächlich übergibt. Ein Plugin, das keine übergibt, ist wieder allein auf das `Bearer`-Muster angewiesen. Getrennt davon — und nur wenn die strengere Einstellung „Personenbezogenes auch im rohen Trace maskieren" eingeschaltet ist (Standard: aus) — läuft ein zweiter Durchgang über die Nachrichten- und Antworttexte:

**Die Maskierung findet Muster. Sie ist bewusst nicht darauf angesetzt, Bedeutung zu finden.** Konkret erkennt sie:

- E-Mail-Adressen
- IBANs
- Telefonnummern
- Zugangsdaten in einer URL (`user:pass@host`)
- Schlüssel und Tokens (`sk-…`, `AKIA…`, `Bearer …`, Blöcke privater Schlüssel), auch direkt hinter einem Wort oder Unterstrich (`key_sk-…`), als `[redacted-token]`
- der Wert eines Feldes in JSON oder YAML, dessen Name ihn als Geheimnis ausweist (`"token": "…"`, `clientSecret`, `API_KEY`), gleich wie er aussieht

und ersetzt jedes durch einen nummerierten Platzhalter (`[EMAIL_1]`, `[IBAN_1]`, …), der über alle Textfelder **eines** Records hinweg gleich bleibt — dieselbe Adresse bekommt im Prompt und in der Antwort dieselbe Nummer.

**Sie findet *nicht*, und wird per Mustererkennung nie finden:**

- Namen
- Anschriften
- medizinische oder andere Diagnosen
- Beziehungen zwischen Personen („meine Tochter", „unser Steuerberater")

Enthält ein Gespräch so etwas — und ein System-Prompt oder ein aus deinen eigenen Notizen zusammengestellter RAG-Kontext kann das durchaus —, wird es standardmäßig exakt so aufgezeichnet, wie es dasteht, in der rohen Trace-Datei. Der Schalter in den Einstellungen dehnt dieselbe, rein musterbasierte Maskierung auch auf den rohen Trace aus, aber die Grenze oben bleibt: Es ist kein allgemeiner Anonymisierer und nach keinem Compliance-Standard geprüft. Behandle jeden aufgezeichneten Trace als genauso vertraulich wie die Notizen und Prompts, aus denen er entstanden ist — dieser Abschnitt existiert, um ein falsches Sicherheitsgefühl zu verhindern, nicht um eines zu erzeugen.

**Ganze Ordner lassen sich auch komplett aus dem Protokoll heraushalten.** Trag sie unter „Notizen aus diesen Ordnern nie mitschreiben" ein — ein Aufruf, in den eine Notiz daraus eingeflossen ist, wird gar nicht erst geschrieben; es entsteht kein Record, an dem später noch etwas zu redigieren wäre. Unterordner zählen mit. „Strenger Ordner-Ausschluss" (Standard: an) heißt: eine *einzige* ausgeschlossene Notiz genügt, um den Aufruf zu überspringen; aus geschaltet entfällt der Aufruf nur, wenn *alle* beteiligten Notizen ausgeschlossen sind. Notizen, die nur den Systemprompt speisen (Skills, eine Rolle, eine Memory-Notiz), zählen dann nur, wenn sonst keine Notiz beteiligt war. **Die Bedingung, klar benannt, weil es eine Zusage mit Grenze ist:** Der Filter greift nur bei Aufrufen, die dem LLM Lab mitteilen, welche Notizen eingeflossen sind — und **die Grenze läuft je Aufruf, nicht je Plugin.** Ein Aufruf ohne Pfade wird wie bisher mitgeschrieben, auch von einem Plugin, das sonst meldet: In vault-rags Chat meldet eine Frage ohne angehängte Kontextnotizen nichts, weil keine Notiz beteiligt war. LLM Lab bringt Aufrufer, die keine Pfade melden können, bewusst nicht zum Schweigen.

**Es wird nichts aufgezeichnet, solange kein Nachbarplugin die API aufruft, und das Deinstallieren von LLM Lab ist der Ausschalter.** Es gibt kein Konto, keine Lizenzprüfung und keinen Hintergrunddienst, den man abschalten müsste — das Plugin aus einem Vault zu entfernen beendet dort sofort jede Aufzeichnung.

## Voraussetzungen

- **Obsidian 1.16.2 oder neuer.** Desktop und mobil — LLM Lab fasst keine Node-API an und ist nicht als desktop-only markiert.
- **Mindestens ein anderes Plugin, das die API aufruft.** Für sich allein zeichnet LLM Lab nichts auf; es ist Infrastruktur für Plugin-Autoren. Erster Konsument ist [vault-rag](https://github.com/johannes-kaindl/vault-rag).
- **Zum Aufzeichnen: kein Netzzugang, kein Konto, kein Modell.** Nur der optionale Reiter „Vergleichen“ braucht einen erreichbaren Chat-Endpunkt (vom LLM Endpoint Manager oder aus einer Liste in den Einstellungen).

## Installation

### Aus dem Community-Plugin-Browser (empfohlen)

**Einstellungen → Community-Plugins → Durchsuchen**, nach **„LLM Lab"** suchen, **Installieren**, dann **Aktivieren**. Aktualisierungen kommen wie bei jedem Community-Plugin.

### Aus einem Release

`main.js`, `manifest.json` und `styles.css` vom [neuesten Release](https://github.com/johannes-kaindl/llm-lab/releases/latest) herunterladen, nach `<vault>/.obsidian/plugins/llm-lab/` legen und das Plugin unter **Einstellungen → Community-Plugins** aktivieren.

### Aus dem Quelltext

```bash
git clone https://git.jkaindl.de/jkaindl/llm-lab
cd llm-lab
npm install
npm run build   # erzeugt main.js
```

`main.js`, `manifest.json` und `styles.css` nach `<vault>/.obsidian/plugins/llm-lab/` kopieren und das Plugin unter **Einstellungen → Community-Plugins** aktivieren.

## Verwendung

Die Aufzeichnung selbst braucht nichts zu starten und nichts zu klicken. Sobald ein Nachbarplugin die API aufruft, läuft sie von selbst. Zum Sichten und Bewerten öffnest du den Tab **LLM Lab** (Ribbon-Icon oder der Befehl „Aufzeichnungen öffnen") — er listet die Aufrufe neueste zuerst, zeigt den ausgewählten in Abschnitten (Systemprompt, Eingabe, Denken, Werkzeug-Aufrufe, Antwort, Anfrage-Parameter) mit ihrer Länge und Sprungmarken, offen ist nur die Antwort oder der Fehler, und ist tastaturbedienbar: `j`/`k` bewegen die Auswahl, `g`/`b` bewerten den aktuellen Aufruf gut/schlecht, `Enter` öffnet Tags/Notiz/Korrektur, `Entf` löscht die Aufzeichnung. Darüber hinaus sind die einzigen drei Dinge, die du je mit LLM Lab tust, diese:

- **Auf die Statusleiste sehen.** Sie zeigt ein Punkt-Symbol und *„Lab: schreibt mit"* oder ein Pause-Symbol und *„Lab: pausiert"*. Symbol **und** Text, nie Farbe allein.
- **Für diese Sitzung pausieren.** Befehlspalette → **„LLM Lab: Mitschreiben pausieren oder fortsetzen"**. Die Pause wird bewusst nicht gespeichert: Sie endet beim nächsten Start, damit niemand nach einem *„gerade nicht"* wochenlang stumm pausiert bleibt.
- **Die Traces lesen.** Sie sind schlichtes JSONL in `<vault>/.obsidian/plugins/llm-lab/traces/YYYY-MM-DD.jsonl` — ein Aufruf je Zeile, lesbar mit jedem Editor, mit `jq` oder per Skript:

  ```bash
  jq -r 'select(.feature == "chat") | [.model, .latencyMs, .ttftMs] | @tsv' \
    "<vault>/.obsidian/plugins/llm-lab/traces/2026-08-23.jsonl"
  ```

Das Plugin auszuschalten — oder zu entfernen — beendet die Aufzeichnung in diesem Vault sofort.

<p align="center">
<a href="https://raw.githubusercontent.com/johannes-kaindl/llm-lab/main/docs/images/rate-empty.png"><img src="https://raw.githubusercontent.com/johannes-kaindl/llm-lab/main/docs/images/thumbs/rate-empty.png" width="380" alt="Der Bewerten-Tab, bevor irgendeine Aufzeichnung angekommen ist: die Filterleiste über einer Leerzustands-Meldung, No recordings yet — LLM Lab only records what another plugin sends it, nothing has arrived so far"></a>
<a href="https://raw.githubusercontent.com/johannes-kaindl/llm-lab/main/docs/images/rate-details.png"><img src="https://raw.githubusercontent.com/johannes-kaindl/llm-lab/main/docs/images/thumbs/rate-details.png" width="380" alt="Das Vertiefungs-Modal Add detail to this rating offen über einer Aufzeichnung: Tags, Note und die volle-Modalbreite-Textarea Better answer"></a>
</p>
<p align="center"><sub>Für die volle Größe auf eine Vorschau klicken — links: bevor irgendetwas aufgezeichnet wurde; rechts: Tags, eine Notiz oder eine Korrektur zu einer Bewertung hinzufügen</sub></p>

## Kommandozeile

Das Plugin ergänzt die Kommandozeile von Obsidian um Befehle (sie muss in den allgemeinen Einstellungen von Obsidian eingeschaltet sein; die Schnittstelle gibt es seit Obsidian 1.12.2, dieses Plugin braucht ohnehin 1.16.2). Aufruf als `obsidian <befehl>`; die Befehle arbeiten gegen die laufende Desktop-App und antworten auf Englisch. Für einen Vault, der nicht der Standard-Vault ist, steht `vault=<Name>` **vor** dem Befehl (sonst lautet die Antwort `Error: Command … not found`). Für Skripte gibt es `format=json`. Der Exit-Code von `obsidian` ist auch bei Fehlern 0: Ein Fehler ist eine Zeile `Error: …` auf der Standardausgabe bzw. `"ok": false` in der JSON-Antwort.

| Befehl | Parameter | Was er tut |
|---|---|---|
| `llm-lab:status` | | Nennt die Befehle und zeigt den Zustand: ob mitgeschrieben wird, Pause, den Schalter **LLM-Aufrufe mitschreiben**, Grenzen und die Zahl ausgeschlossener Plugins, Features und Ordner (nicht ihre Namen) |
| `llm-lab:list` | `plugin=`, `model=`, `unrated`, `errors-only` (geht zusammen mit `plugin=` und `model=`, nicht mit `unrated`), `limit=` (Standard 20, höchstens 200) | Liest: Aufzeichnungen, neueste zuerst |
| `llm-lab:pause` | `state=on` oder `state=off` (Pflicht); `dry-run` | Pausiert das Mitschreiben dieser Sitzung oder setzt es fort |
| `llm-lab:rotate` | `dry-run` | Löscht die Trace-Dateien über der Alters- oder Größengrenze der Einstellungen |
| `llm-lab:delete-record` | `id=<id>` (Pflicht, wie `list` sie zeigt), `delete` (Pflicht-Schalter zur Bestätigung); `dry-run` | Löscht eine einzelne Aufzeichnung aus ihrer Trace-Datei, wie der Befehl **Aktuelle Aufzeichnung löschen**. Eine Bewertung dazu bleibt im Datensatz. Ein offener Tab **LLM Lab** nimmt die Zeile sofort heraus |

`llm-lab:list` liefert nur Kopfdaten: id, Zeit, aufrufendes Plugin, Feature, Modell, Latenz, fehlgeschlagen, bewertet. Nachrichten, Antworten und Fehlertexte gibt der Befehl nie aus. Fehlgeschlagene Aufrufe erscheinen nur mit `errors-only`.

```text
$ obsidian llm-lab:list
Showing 2 of 2 recorded answered calls, newest first. Failed calls are not listed here (1 recorded); errors-only lists them.
2026-12-04T01:00:00.000Z probe-beta/chat model-b 12 ms, unrated (id seed-b)
2026-12-04T00:00:00.000Z probe-alpha/chat model-a 12 ms, rated (id seed-a)
1 line in the trace files cannot be read
```

```text
$ obsidian llm-lab:pause state=on dry-run format=json
{"contract":1,"ok":true,"command":"llm-lab:pause","effect":"none","paths":[],"dry_run":true,"planned":{"effect":"changed","paths":[]},"state_only":true,"data":{"was_paused":false,"paused":true,"enabled":true,"recording":false}}

$ obsidian llm-lab:pause state=off
Recording is resumed for this session.
```

```text
$ obsidian llm-lab:rotate dry-run format=json
{"contract":1,"ok":true,"command":"llm-lab:rotate","effect":"none","paths":[],"dry_run":true,"planned":{"effect":"deleted","paths":[]},"state_only":true,"data":{"keep_days":7,"max_trace_mb":20,"trace_files":3,"would_delete":["2026-10-24.jsonl","2026-10-25.jsonl"],"would_delete_bytes":590}}

$ obsidian llm-lab:rotate format=json
{"contract":1,"ok":true,"command":"llm-lab:rotate","effect":"deleted","paths":[],"state_only":true,"data":{"keep_days":7,"max_trace_mb":20,"deleted":["2026-10-24.jsonl","2026-10-25.jsonl"]}}
```

Ein Parameter, der übergangen würde, ist ein Fehler:

```text
$ obsidian llm-lab:list errors-only unrated format=json
{"contract":1,"ok":false,"command":"llm-lab:list","error":{"code":"usage","message":"errors-only cannot be combined with unrated","hint":"A failed call is never rated; drop one of the two."}}
```

- **Notizen bleiben unberührt.** Kein Befehl legt eine Notiz an, ändert oder löscht eine; `paths` ist immer leer. `pause` ändert nur die laufende Sitzung (nicht gespeichert, endet beim nächsten Start). `rotate` löscht Dateien in `.obsidian/plugins/llm-lab/traces/` endgültig, dieselben, die das Plugin beim Start und nach jedem Eintrag ohne Rückfrage löscht. Die Datei von heute und der bewertete Datensatz bleiben. `delete-record` entfernt eine einzelne Aufzeichnung endgültig und nur mit dem Schalter `delete`.
- **Nicht über die Kommandozeile:** eine Aufzeichnung bewerten (das Urteil eines Menschen, bleibt in der Ansicht), den Schalter **LLM-Aufrufe mitschreiben** umlegen und einen Aufruf protokollieren (dafür ist die Plugin-API da).

## Konfiguration

<p align="center">
<a href="https://raw.githubusercontent.com/johannes-kaindl/llm-lab/main/docs/images/settings.png"><img src="https://raw.githubusercontent.com/johannes-kaindl/llm-lab/main/docs/images/thumbs/settings.png" width="380" alt="Der vollständige Einstellungen-Tab von LLM Lab mit den Bereichen Mitschreiben (samt „Verbindungstests mitschreiben“ und Ordner-Ausschluss), Plugins (ein Schalter je Plugin), Datenschutz, Vergleichen, Ablage und Darstellung"></a>
</p>
<p align="center"><sub>Ein Klick auf die Vorschau zeigt den ganzen Einstellungen-Tab in voller Größe</sub></p>

| Einstellung | Standard | Wirkung |
|---|---|---|
| **LLM-Aufrufe mitschreiben** | an | Hauptschalter. Aus wird kein Trace geschrieben, egal wer die API aufruft. |
| **Statusleiste** | an | Zeigt „schreibt mit“ oder „pausiert“ in der Statusleiste. Ausschalten, wenn die Leiste zu breit wird; das Mitschreiben bleibt davon unberührt. |
| **Traces aufbewahren (Tage)** | 7 | Ältere Trace-Dateien werden bei der Rotation gelöscht. Die heutige Datei nie. |
| **Maximale Trace-Größe (MB)** | 20 | Überschreiten die aufbewahrten Dateien diese Grenze, werden die ältesten zuerst gelöscht — die heutige ist ausgenommen. 1 MB sind 1 000 000 Bytes. |
| **Verbindungstests mitschreiben** | aus | Ein aufrufendes Plugin kann den kurzen Probe-Aufruf hinter seinem Verbindungstest als `settings-probe` kennzeichnen. Aus: diese Aufrufe bleiben draußen. |
| **Plugins** | alle an | Ein Schalter je Plugin, das einen Aufruf gemeldet hat. Aus: von diesem Plugin wird nichts Neues mitgeschrieben; vorhandene Aufzeichnungen bleiben. |
| **Außerdem diese Funktionen nie mitschreiben** | *(nur mit Einträgen sichtbar)* | Früher eingetragene Funktionsnamen, einer je Zeile. Zeile löschen, um sie wieder mitzuschreiben. |
| **Notizen aus diesen Ordnern nie mitschreiben** | *(leer)* | Ein Ordnerpfad je Zeile, Unterordner zählen mit. Ein Aufruf, in den eine Notiz daraus eingeflossen ist, wird nicht geschrieben. Greift nur bei Aufrufen, deren Plugin die beteiligten Notizen meldet. |
| **Strenger Ordner-Ausschluss** | an | An: eine einzige ausgeschlossene Notiz verhindert den ganzen Aufruf. Aus: der Aufruf entfällt nur, wenn ALLE beteiligten Notizen ausgeschlossen sind. Notizen, die nur den Systemprompt speisen (Skills, eine Rolle, eine Memory-Notiz), zählen dann nur, wenn sonst keine Notiz beteiligt war. |
| **Zusätzliche Begriffe maskieren** | *(leer)* | Ein Begriff je Zeile, zusätzlich zu den eingebauten Mustern für E-Mail/IBAN/Telefon/URL-Zugangsdaten — gleich maskiert, mit derselben Platzhalter-Konsistenz. Wirkt nur, solange der Schalter darüber an ist. |
| **Reiter „Vergleichen“** | aus | Fügt den Reiter und seine Endpunkt-Einstellungen hinzu. Aus: kein Reiter, kein Netzzugriff, keine gespeicherten Prompt-Texte. |
| **Personenbezogenes auch im rohen Trace maskieren** | aus | Wendet die PII-Maskierung auch auf den rohen Trace an, nicht nur auf den bewerteten Datensatz. Standardmäßig aus, weil das Debuggen einer schlechten Antwort sehen muss, was wirklich gesendet wurde. |
Nur lesbare Zeilen in den Einstellungen sagen, wo die Daten liegen und was Maskierung und Ordner-Filter sehen und was nicht. Am Rechner öffnet **Ordner öffnen** neben dem Ablageort den Ordner der Aufzeichnungen.

Lässt sich die Einstellungsdatei (`data.json`) nicht lesen, startet das Plugin nicht und lässt die Datei, wie sie ist; siehe [Fehlersuche](https://github.com/johannes-kaindl/llm-lab/blob/main/docs/troubleshooting.md#llm-lab-does-not-start) (englisch).

## Für Plugin-Autoren

LLM Labs einzige öffentliche Fläche für andere Plugins ist `app.plugins.plugins["llm-lab"]?.api`:

```ts
interface LlmLabApi {
  readonly apiVersion: number;
  status(): { apiVersion: number; recording: boolean };
  log(input: LabLogInput): string; // gibt die Trace-id synchron zurück
}
```

`log()` ist bewusst fire-and-forget: Es gibt die vergebene id sofort zurück und schreibt asynchron auf die Platte, damit ein Aufrufer mitten im Stream nie ausgebremst oder blockiert wird. Die API defensiv lesen (LLM Lab ist womöglich nicht installiert) und `log()` **nie** `await`en — es gibt nichts zu erwarten.

**`apiVersion` steht auf `4`.** Sie gegen die eigene Konstante prüfen, bevor man sich auf die Form verlässt — diese Versionsnummer ist der Vertrag, bewusst anstelle einer Build-Kopplung zwischen zwei eigenständigen Repositories. Version 3 ergänzte `promptTemplate`, Version 4 `turnId`, zusätzlich zu den beiden Feldern aus Version 2 — ein Konsument sollte alle füllen, die er kann:

- **`secrets?: string[]`** — die für diesen Aufruf verwendeten Endpunkt-Schlüssel. Sie dienen ausschließlich als Maskierungsliste und werden nie Teil des Records. Ohne sie werden nur wörtliche `Bearer`-Token erfasst.
- **`contextPaths?: string[]`** — die Vault-Pfade der Notizen, deren Inhalt in diesen Aufruf eingeflossen ist. Daran wird der Ordner-Ausschluss des Nutzers gemessen; ein Aufruf ohne Pfade wird immer mitgeschrieben.
- **`promptPaths?: string[]`** — die Vault-Pfade der Notizen, deren Text in deinem Systemprompt steht (Skills, eine Rolle, eine Memory-Notiz). Sie können eine Aufzeichnung nur verhindern, nie erlauben. Ein älteres LLM Lab übergeht das Feld.
- **`promptTemplate?: string`** — der stabile Anteil des System-Prompts: der Wortlaut, der eine Prompt-*Fassung* ausmacht, ohne Retrieval-Kontext und ohne Nutzereingabe. LLM Lab bildet daraus `promptTemplateHash`. Wer nichts meldet, bekommt keinen Hash — bewusst, denn ein Hash über einen System-Prompt mit Aufruf-Inhalt gruppiert nichts. Besteht der gemeldete Wortlaut aus übersetzten (i18n-)Bausteinen, ändert ein Wechsel der Obsidian-Oberflächensprache den Wortlaut mit — und damit auch den Hash, zu Recht als neue Fassung gezählt, denn der Wortlaut hat sich ja tatsächlich geändert.

- **`turnId?: string`** — eine Kennung, die alle Aufrufe einer einzelnen Nutzerhandlung teilen (etwa die mehreren Modellaufrufe eines Agent-Zugs). LLM Lab reicht sie unverändert durch, damit sich Aufzeichnungen später gruppieren lassen.

Zwei weitere, optionale Felder zeichnen die Anfrage vollständig auf. Sie kommen zu Version 4 hinzu: ein älteres LLM Lab übergeht sie, und ein Aufrufer ohne sie bleibt gültig.

- **`params?: Record<string, unknown>`** — die Parameter der Anfrage unter ihren Namen in der Anfrage (`temperature`, `top_p`, `max_tokens`, `chat_template_kwargs`, …). Gemeint sind Sampling-Werte, keine Kopfzeilen; zur Sicherheit wird jeder Wert unter einem geheim klingenden Namen (`api_key`, `Authorization`, `…token…`) geschwärzt, Zahlen wie `max_tokens` bleiben.
- **`toolCalls?: { name: string; arguments?: string; result?: string; failed?: boolean }[]`** — die Werkzeug-Aufrufe dieser Antwort samt dem, was jedes Werkzeug zurückgab.

Beide liegen im Trace wie die Nachrichten, und Schlüssel- und PII-Maskierung greifen auf sie genauso.

Der vollständige Vertrag und seine Begründung stehen in [`AGENTS.md`](https://github.com/johannes-kaindl/llm-lab/blob/main/AGENTS.md).

## Dokumentation

Die Anleitungen sind auf Englisch.

- [Dokumentations-Index](https://github.com/johannes-kaindl/llm-lab/blob/main/docs/README.md) — die Anleitungen, nach Diátaxis gegliedert.
- [Getting started](https://github.com/johannes-kaindl/llm-lab/blob/main/docs/getting-started.md) — von der Installation bis zur ersten bewerteten Aufzeichnung.
- [Troubleshooting](https://github.com/johannes-kaindl/llm-lab/blob/main/docs/troubleshooting.md) — was du siehst, was es bedeutet, was zu tun ist.
- [`CHANGELOG.md`](https://github.com/johannes-kaindl/llm-lab/blob/main/CHANGELOG.md) — Release-Notizen.
- [`SECURITY.md`](https://github.com/johannes-kaindl/llm-lab/blob/main/SECURITY.md) — wie man ein Sicherheitsproblem meldet.

## Mitwirken

Beiträge sind willkommen. Der Arbeitsablauf steht in [CONTRIBUTING.md](https://github.com/johannes-kaindl/llm-lab/blob/main/CONTRIBUTING.md) (test-getrieben, `main` immer grün, Feature-Arbeit in `feat/<name>`, Conventional Commits), Architektur und Modul-Konventionen in [AGENTS.md](https://github.com/johannes-kaindl/llm-lab/blob/main/AGENTS.md). Das kanonische Repository liegt auf Forgejo (`git.jkaindl.de/jkaindl/llm-lab`); GitHub (`johannes-kaindl/llm-lab`) trägt die Releases und Issues.

## Lizenz

- **Code:** [AGPL-3.0-or-later](https://github.com/johannes-kaindl/llm-lab/blob/main/LICENSE). Eine kommerzielle Zweitlizenz ist auf Anfrage verfügbar, falls das AGPL-Copyleft nicht zu deinem Anwendungsfall passt — siehe [`LICENSING.md`](https://github.com/johannes-kaindl/llm-lab/blob/main/LICENSING.md). Beiträge werden unter dem [Contributor License Agreement](https://github.com/johannes-kaindl/llm-lab/blob/main/CLA.md) angenommen.
- **Dokumentation und Texte:** [CC BY-SA 4.0](https://github.com/johannes-kaindl/llm-lab/blob/main/LICENSE-DOCS).

Copyright © 2026 Johannes Kaindl.
