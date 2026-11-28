// Suite-Diagnose v1 (Suite-Launcher design/diagnose/SPEC.md): was Crew Link dem Hilfe-Assistenten über sich sagt.
// Nur Zustand und Zahlen – nie Namen aus dem Timetable (Acts, Veranstaltung, Ort, Notizen), keine PINs, keine
// Chat-Namen oder Chat-Texte, keine Pfade, keine Adressen. Geschrieben wird die Datei von src/main/suite/diagnose-writer.ts.
import { checkDay, checkDays } from "./check";
import type { CrewEvent } from "./model";

export interface DiagInput {
  event: CrewEvent | null;
  /** Veranstaltung liegt als Datei auf der Platte (nur ja/nein, nie der Pfad) */
  saved: boolean;
  /** Fehlercode beim Sichern (z. B. ENOSPC) */
  saveError: string | null;
  web: { on: boolean; port: number; clients: number; error?: string; holder?: string };
  suite: { on: boolean; listening: boolean; port: number; error?: string };
  /** andere Programme im Suite-Chat (nur die Zahl) */
  chatPeers: number;
  otherLeads: number;
  /** Sprung der Systemuhr in ms, solange die Frage offen ist */
  clockJump: number | null;
  askWeb: boolean;
  /** letzter Lauf ist abgestürzt (running.lock lag noch da) */
  crashed: boolean;
  launcher: { installed: boolean; version?: string } | null;
  lang: "de" | "en";
}

export interface DiagCheck { name: string; ok: boolean; detail?: string }

/** Fehlercodes und Programmnamen kurz und ohne Pfade (zweite Schranke: der Schreiber kürzt und ersetzt den Benutzerordner). */
function code(s: string | undefined | null): string {
  return String(s ?? "").replace(/[\\/][^\s]*/g, "…").replace(/\s+/g, " ").trim().slice(0, 60);
}

/** Zustand für die Datei diagnose/crew.json: höchstens 20 Paare und 20 Prüfungen, alles Text. */
export function diagnoseState(i: DiagInput): { summary: Record<string, string>; checks: DiagCheck[] } {
  const ev = i.event;
  const summary: Record<string, string> = {};
  summary["Veranstaltung"] = !ev ? "keine geladen" : ev.demo ? "Demo (speichert nichts)" : i.saved ? "eigene, gesichert" : "eigene, nicht gesichert";
  if (ev) {
    summary["Umfang"] = `${ev.days.length} Tage, ${ev.floors.length} Floors, ${ev.slots.length} Slots`;
    summary["Zeitzone"] = ev.tz;
    summary["Zustimmung Sichern"] = ev.consent.save ? "ja" : "nein";
  }
  summary["Weboberfläche"] = i.web.on ? `an, Port ${i.web.port}, ${i.web.clients} Geräte verbunden` : i.askWeb ? "aus (Datei hatte sie an, Frage offen)" : "aus";
  summary["Suite-Netz"] = !i.suite.on ? "aus" : i.suite.listening ? `an, Port ${i.suite.port}, ${i.chatPeers} andere Programme` : `an, hört nicht (Port ${i.suite.port})`;
  if (i.otherLeads) summary["Andere Leitstände"] = String(i.otherLeads);
  summary["Launcher Link-Suite"] = !i.launcher ? "unbekannt" : i.launcher.installed ? `installiert${i.launcher.version ? ` (${code(i.launcher.version)})` : ""}` : "nicht gefunden";
  summary["Sprache"] = i.lang;

  const checks: DiagCheck[] = [];
  if (i.web.on || i.web.error) {
    checks.push(i.web.error
      ? { name: "Weboberfläche", ok: false, detail: `Port ${i.web.port}: ${code(i.web.error)}${i.web.holder ? ` (belegt von ${code(i.web.holder)})` : ""}` }
      : { name: "Weboberfläche", ok: true, detail: `läuft auf Port ${i.web.port}` });
  }
  if (i.suite.on) {
    checks.push(i.suite.listening
      ? { name: "Suite-Netz", ok: true, detail: `hört auf Port ${i.suite.port}` }
      : { name: "Suite-Netz", ok: false, detail: i.suite.error ? code(i.suite.error) : "hört nicht" });
  }
  if (i.saveError) checks.push({ name: "Sichern", ok: false, detail: code(i.saveError) });
  if (ev) {
    let err = 0, warn = 0;
    const findings = [...checkDays(ev), ...ev.days.flatMap(d => checkDay(ev, d))];
    for (const f of findings) { if (f.severity === "err") err++; else if (f.severity === "warn") warn++; }
    checks.push({ name: "Timetable-Prüfung", ok: err === 0, detail: `${err} Fehler, ${warn} Warnungen` });
  }
  if (i.otherLeads) checks.push({ name: "Ein Leitstand", ok: false, detail: `${i.otherLeads} weitere Leitstände im Netz` });
  if (i.clockJump !== null) checks.push({ name: "Hausuhr", ok: false, detail: `Systemuhr ist um ${Math.round(i.clockJump / 1000)} s gesprungen, Frage offen` });
  if (i.crashed) checks.push({ name: "Letzter Lauf", ok: false, detail: "wurde nicht sauber beendet" });
  return { summary, checks: checks.slice(0, 20) };
}
