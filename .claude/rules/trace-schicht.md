---
paths:
  - "src/vendor/kit-app/llm-lab/core/trace-store.ts"
  - "src/vendor/kit-app/llm-lab/core/trace-reader.ts"
  - "src/vendor/kit-app/llm-lab/core/rotation.ts"
  - "src/vendor/kit-app/llm-lab/core/dataset.ts"
  - "src/vendor/kit-app/llm-lab/core/dataset-store.ts"
  - "src/vendor/kit-obsidian/vault-file-sink.ts"
---

# Trace-Schicht — Schreiben, Rotieren, Entfernen

> Der Code liegt in `obsidian-kit` (`src/apps/llm-lab/`, Tests `tests/apps/llm-lab/`) und ist hier nur vendort (`src/vendor/`): nie hier ändern, sondern im Kit, dann Tag, Pin und `sh tools/sync-kit.sh`. Pfade unten, die `src/core/…` oder `src/obsidian/…` nennen, meinen die Datei gleichen Namens im Kit (kebab-case).

Gotchas zum Ablegen der Records: Sink, Promise-Kette, Rotation.

- **`vaultSink.list` liefert eine leere Liste, wenn der Ordner noch nicht existiert** (statt zu werfen) — `planRotation` bekommt dann `[]` und tut nichts, was für den allerersten Schreibvorgang korrekt ist (kein Ordner, keine Dateien zum Rotieren).

- **Alle verändernden Zugriffe auf die Trace-Schicht laufen über EINE Promise-Kette** (`TraceStore.serialize`). Bis 2026-09-03 gab es keine: `write()` rief `void this.writeNow(...)` direkt, zwei gleichzeitige Aufrufe überlappten einander samt der `rotate()` dahinter. Mit dem zeilenweisen Entfernen (`removeRecord`) wäre daraus stiller Datenverlust geworden — ein `append` zwischen `read` und `write` wird überschrieben. **`write()` bleibt fire-and-forget:** die Kette ändert nichts an der Zusage, dass Telemetrie den Aufrufer nie bremst. Wer eine neue verändernde Operation ergänzt, hängt sie in die Kette — und ruft **nie** `rotate()` aus einem Job heraus auf (Selbst-Deadlock), sondern `rotateNow()`.
