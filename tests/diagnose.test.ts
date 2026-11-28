// Suite-Diagnose v1 (Suite-Launcher design/diagnose/SPEC.md): Datei entsteht beim Start, running=false nach dem Beenden,
// höchstens 16 KB, nichts aus der Liste „nie hinein“, Schreibfehler stören nicht.
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { diagnoseState, type DiagInput } from "../src/core/diagnose";
import { makeDemo } from "../src/core/demo";
import { startDiagnose } from "../src/main/suite/diagnose-writer";

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const dirs: string[] = [];
const tmp = () => { const d = mkdtempSync(path.join(os.tmpdir(), "crew-diag-")); dirs.push(d); return d; };
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

function input(o: Partial<DiagInput> = {}): DiagInput {
  return {
    event: null, saved: false, saveError: null,
    web: { on: false, port: 8070, clients: 0 }, suite: { on: true, listening: true, port: 47676 },
    chatPeers: 0, otherLeads: 0, clockJump: null, askWeb: false, crashed: false, launcher: null, lang: "de", ...o,
  };
}

describe("Diagnose: Inhalt", () => {
  it("nennt Zustand und Zahlen, aber keine Namen, Notizen, PINs, Pfade oder Adressen", () => {
    const ev = makeDemo(Date.UTC(2026, 10, 15, 0, 17), "de");
    ev.name = "Geheimer Club Müller"; ev.place = "Hinterhof 7, Leipzig";
    ev.roles.pins = { lead: "482915", booth: "730264", security: "915037" }; ev.roles.chatPin = "662184";
    ev.slots[0]!.note = "Telefon 0176 1234567";
    const st = diagnoseState(input({
      event: ev, saved: true, saveError: "ENOSPC: /Users/kira/Library/Application Support/Crew Link/last.crewlink",
      web: { on: true, port: 8070, clients: 3, error: "EADDRINUSE", holder: "/Applications/VJ-Link.app/Contents/MacOS/VJ-Link" },
      chatPeers: 2, otherLeads: 1, clockJump: 125_000, crashed: true, launcher: { installed: true, version: "1.0.7" },
    }));
    const text = JSON.stringify(st);
    expect(st.summary["Umfang"]).toMatch(/2 Tage, 3 Floors, \d+ Slots/);
    expect(st.summary["Weboberfläche"]).toBe("an, Port 8070, 3 Geräte verbunden");
    expect(st.checks.find(c => c.name === "Weboberfläche")?.ok).toBe(false);
    expect(st.checks.find(c => c.name === "Hausuhr")?.detail).toContain("125 s");
    expect(st.checks.find(c => c.name === "Letzter Lauf")?.ok).toBe(false);
    for (const bad of [ev.name, ev.place, "Müller", "Leipzig", "482915", "730264", "915037", "662184", "0176", "kira", "/Users", "/Applications", "192.168."])
      expect(text, bad).not.toContain(bad);
    for (const s of ev.slots) if (s.name) expect(text, s.name).not.toContain(s.name);
    for (const f of ev.floors) expect(text, f.name).not.toContain(f.name);
    expect(Object.keys(st.summary).length).toBeLessThanOrEqual(20);
    expect(st.checks.length).toBeLessThanOrEqual(20);
  });

  it("ohne Veranstaltung und mit Weboberfläche aus: keine Prüfung als Fehler", () => {
    const st = diagnoseState(input());
    expect(st.summary["Veranstaltung"]).toBe("keine geladen");
    expect(st.summary["Weboberfläche"]).toBe("aus");
    expect(st.checks.every(c => c.ok)).toBe(true);
  });
});

describe("Diagnose: Datei (gemeinsamer Schreiber)", () => {
  it("entsteht beim Start, running=false nach dem Beenden, höchstens 16 KB", async () => {
    const dir = tmp();
    const d = startDiagnose({ id: "crew", app: "Crew Link", version: "0.1.1", dir });
    d.report(diagnoseState(input()));
    for (let i = 0; i < 40; i++) d.error("x".repeat(400));
    await sleep(1200);
    const file = path.join(dir, "diagnose", "crew.json");
    const a = JSON.parse(readFileSync(file, "utf8"));
    expect(a).toMatchObject({ suite: "diagnose", v: 1, id: "crew", app: "Crew Link", version: "0.1.1", running: true });
    expect(a.errors.length).toBeLessThanOrEqual(20);
    d.stop();
    expect(JSON.parse(readFileSync(file, "utf8")).running).toBe(false);
    expect(statSync(file).size).toBeLessThanOrEqual(16 * 1024);
    expect(existsSync(file + ".tmp")).toBe(false);
  });

  it("Schreibfehler stören nicht (Ordner nicht anlegbar)", async () => {
    const dir = tmp();
    writeFileSync(path.join(dir, "diagnose"), "keine Mappe"); // Datei statt Ordner
    const d = startDiagnose({ id: "crew", app: "Crew Link", version: "0.1.1", dir });
    expect(() => { d.report(diagnoseState(input())); d.error("Test"); }).not.toThrow();
    await sleep(50);
    expect(() => d.stop()).not.toThrow();
  });
});

describe("Vorlage v1.1: clean() beim Schreiben", () => {
  it("entfernt, was nie hinein darf; lässt Show-Netz und Timecodes stehen", async () => {
    const { clean } = await import("../src/main/suite/diagnose-writer");
    const env = { home: "/Users/philipp", tmp: "/var/folders/x7/abc/T", host: "Philipps-MBP" };
    const t = (s: string) => clean(s, 300, env);
    expect(t("Fehler in /USERS/PHILIPP/Shows/a.mp4\n at f (x.js:1)")).toBe("Fehler in ~/Shows/a.mp4");
    expect(t("C:\\Users\\PHILIP~1\\AppData\\x")).toBe("~\\AppData\\x");
    expect(t("/private/var/folders/x7/abc/T/y.log")).toBe("[tmp]/y.log");
    expect(t("NDI-Quelle PHILIPPS-MBP (VJ)")).toBe("NDI-Quelle [Rechner] (VJ)");
    expect(t("fe80::1 und 93.184.216.34, Art-Net 2.0.0.1, TC 01:00:00:00")).toBe("[IPv6] und [IP], Art-Net 2.0.0.1, TC 01:00:00:00");
    expect(t("max@example.com aa:bb:cc:dd:ee:ff \\\\nas\\shows file:///x")).toBe("[E-Mail] [MAC] [Freigabe] [Datei]");
  });

  it("Fehler mit Pfad und Stack landen gefiltert in der Datei", async () => {
    const dir = tmp();
    const d = startDiagnose({ id: "crew", app: "Crew Link", version: "0.1.2", dir });
    d.error(`EACCES: open '${os.homedir()}/Library/Application Support/Crew Link/x.crewlink'\n    at open (node:fs:1)`);
    d.stop();
    const text = readFileSync(path.join(dir, "diagnose", "crew.json"), "utf8");
    expect(text).not.toContain(os.homedir());
    expect(text).not.toContain("node:fs");
    expect(text).toContain("EACCES");
  });
});

describe("Vorlage v1.2", () => {
  it("legt den Ordner Link-Suite nie an (Launcher nicht installiert → keine Datei)", async () => {
    const base = path.join(tmp(), "Link-Suite");
    const d = startDiagnose({ id: "crew", app: "Crew Link", version: "0.1.2", dir: base });
    d.report(diagnoseState(input())); d.error("Test");
    await sleep(1200);
    d.stop();
    expect(existsSync(base)).toBe(false);
  });

  it("IPv4-Filter lässt längere Versionsnummern stehen", async () => {
    const { clean } = await import("../src/main/suite/diagnose-writer");
    const env = { home: "/Users/philipp", tmp: "/var/folders/x7/abc/T", host: "Philipps-MBP" };
    expect(clean("Java 21.0.13.0.3, Server 93.184.216.34", 300, env)).toBe("Java 21.0.13.0.3, Server [IP]");
  });
});
