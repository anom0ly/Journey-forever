import { describe, expect, it } from "vitest";
import { keptRealm, mergeJourneys } from "../src/lib/merge";
import { readUpload, type InputFile } from "../src/lib/parse/upload";
import { boardEntries } from "../src/lib/boards";
import { deathStats, pvpStats } from "../src/lib/stats";
import { describe as describeEvent, killerText } from "../src/lib/insights";
import { battlesOf, fightsOf, worldPvpStats } from "../src/lib/worldPvp";
import { sampleFiles } from "./samples";

// Road to Sixty 1.21 events, as the game writes them.
const T = 1793920000;
function ev(i: number, t: number, kind: string, x: number, y: number, fields: string[]): string {
  return `\t\t{\n\t\t\t${t}, -- [1]\n\t\t\t"${kind}", -- [2]\n\t\t\t0, -- [3]\n\t\t\t${x}, -- [4]\n\t\t\t${y}, -- [5]\n${fields.map((f, n) => `\t\t\t${f}, -- [${n + 6}]`).join("\n")}\n\t\t}, -- [${i}]\n`;
}
const hk = (i: number, t: number, x: number, y: number, cls: string, level: number, race: string, honor = 20, rank = "nil") =>
  ev(i, t, "hk", x, y, [`"Enemyname Surname"`, rank, String(honor), `"${cls}"`, String(level), `"${race}"`, `"Enemy Guild"`]);
const pvpDeath = (i: number, t: number, x: number, y: number, cls: string, level: number, race: string) =>
  ev(i, t, "die", x, y, [`"Killername"`, `"p"`, `"Sinister Strike"`, `"${cls}"`, String(level), `"${race}"`, `"Killer Guild"`]);

const EXTRA = [
  // A battle: 4 kills and 2 deaths around one spot, within minutes.
  hk(901, T, -4000, -2000, "WARRIOR", 9, "Orc", 24, '"Scout"'),
  hk(902, T + 60, -4010, -2020, "MAGE", 10, "Scourge", 20),
  pvpDeath(903, T + 90, -4005, -2010, "ROGUE", 14, "Orc"),
  hk(904, T + 200, -3990, -1990, "WARRIOR", 9, "Troll", 18, '"Stone Guard"'),
  hk(905, T + 200, -3995, -1995, "HUNTER", 8, "Orc", 18),
  pvpDeath(906, T + 400, -4000, -2000, "ROGUE", 15, "Orc"),
  // A lone kill far away, later.
  hk(907, T + 9000, -2000, 500, "PRIEST", 9, "Troll", 15),
  // Dying to your own explosive: 1.21's "self", and before 1.21 a player's kill under your own name.
  ev(908, T + 9100, "die", -2000, 500, ["nil", '"self"', '"Ez-Thro Dynamite"']),
  ev(909, T + 9200, "die", -2000, 500, ['"Brannoc"', '"p"', '"Ez-Thro Dynamite"']),
].join("");

function withPvp(files: InputFile[], edit?: (f: InputFile) => InputFile): InputFile[] {
  return files.map((f) => {
    let out = f.path.endsWith("Brannoc/SavedVariables/RoadToSixty.lua") ? { ...f, text: f.text.replace(/(\t\t\}, -- \[71\]\n)/, `$1${EXTRA}`) } : f;
    if (edit) out = edit(out);
    return out;
  });
}

const brannoc = readUpload(withPvp(sampleFiles()), 1800000000).journeys.find((j) => j.character.name === "Brannoc")!;

describe("Road to Sixty 1.21 world PvP", () => {
  it("reads players killed by class, race, level, rank and honor, never by name or guild", () => {
    const kills = brannoc.events.filter((e) => e.k === "hk");
    expect(kills).toHaveLength(5);
    expect(kills[0]).toMatchObject({ rank: "Scout", honor: 24, class: "WARRIOR", level: 9, race: "Orc", c: 0, x: -4000, y: -2000 });
    // Two kills in the same second are both kept.
    expect(kills.filter((e) => e.t === T + 200)).toHaveLength(2);
    const text = JSON.stringify(brannoc);
    for (const name of ["Enemyname", "Enemy Guild", "Killername", "Killer Guild"]) expect(text).not.toContain(name);
  });

  it("keeps a player killer's class, level and race", () => {
    const d = brannoc.events.find((e) => e.k === "die" && e.t === T + 90)!;
    expect(d).toMatchObject({ killerKind: "player", killerClass: "ROGUE", killerLevel: 14, killerRace: "Orc" });
    expect(d.killer).toBeUndefined();
    expect(killerText(brannoc, d, false)).toBe("a level 14 Orc Rogue");
    expect(describeEvent(brannoc, d)?.text).toBe("Killed by a level 14 Orc Rogue");
  });

  it("groups kills and deaths close in place and time into a battle", () => {
    const fights = fightsOf(brannoc);
    expect(fights).toHaveLength(7);
    const battles = battlesOf(fights);
    expect(battles).toHaveLength(1);
    expect(battles[0]).toMatchObject({ kills: 4, deaths: 2, honor: 80, result: "won", first: T, last: T + 400 });
    expect(battles[0].victim).toEqual({ label: "Orc Hunter", count: 1 }); // a tie: first by name
    expect(battles[0].killer).toEqual({ label: "Orc Rogue", count: 2 });
  });

  it("sums up the open world", () => {
    const w = worldPvpStats(brannoc);
    expect(w).toMatchObject({ kills: 5, deaths: 2, honor: 95, battlesWon: 1, battlesLost: 0 });
    expect(w.victimsByClass[0]).toEqual({ cls: "WARRIOR", count: 2 });
    expect(w.killersByClass).toEqual([{ cls: "ROGUE", count: 2 }]);
    expect(w.topRank).toEqual({ name: "Stone Guard", rank: 6 });
    expect(w.victimsByRace[0]).toEqual({ race: "Orc", count: 2 });
    expect(pvpStats(brannoc).weeks.reduce((n, wk) => n + wk.world, 0)).toBe(5);
  });

  it("adds the two world boards", () => {
    const e = boardEntries(brannoc);
    expect(e.find((x) => x.b === "wpkills")?.v).toBe(5);
    expect(e.find((x) => x.b === "wphonor")?.v).toBe(95);
  });

  it("reads a death to your own explosive as yours, old and new saves alike", () => {
    const own = brannoc.events.filter((e) => e.k === "die" && e.t >= T + 9100);
    expect(own.map((e) => e.killerKind)).toEqual(["self", "self"]);
    const rows = deathStats(brannoc).rows.filter((r) => r.t >= T + 9100);
    expect(rows.map((r) => r.kind)).toEqual(["self", "self"]);
    expect(deathStats(brannoc).causes.find((c) => c.label === "Your own explosives")?.count).toBe(2);
    expect(describeEvent(brannoc, own[0])?.text).toBe("Killed by your own explosive");
    expect(fightsOf(brannoc).some((f) => f.t >= T + 9100)).toBe(false);
  });

  it("reads an old own-explosive death from picked files too, once the name is known", () => {
    const picked = withPvp(sampleFiles())
      .filter((f) => f.path.endsWith("Brannoc/SavedVariables/RoadToSixty.lua") || f.path === "SAMPLEACCOUNT/SavedVariables/RoadToSixty.lua")
      .map((f) => ({ ...f, path: "RoadToSixty.lua", group: "pick" }));
    const j = readUpload(picked).journeys.find((x) => x.character.name === "Brannoc")!;
    const old = j.events.find((e) => e.k === "die" && e.t === T + 9200)!;
    expect(old.killerKind).toBe("self");
    expect(old.killerName).toBeUndefined();
    expect(JSON.stringify(j)).not.toContain("Killername");
  });
});

describe("realms hidden by the Forever client", () => {
  it("takes the folder's realm when the roster names only a ruleset", () => {
    const files = withPvp(sampleFiles(), (f) =>
      f.path === "SAMPLEACCOUNT/SavedVariables/RoadToSixty.lua" ? { ...f, text: f.text.replaceAll('["realm"] = "Sample Realm"', '["realm"] = "PvP"') } : f,
    );
    const j = readUpload(files).journeys.find((x) => x.character.name === "Brannoc")!;
    expect(j.character.realm).toBe("SampleRealm");
  });

  it("keeps a stored realm over a ruleset's name or the folder's spelling", () => {
    expect(keptRealm("Sample Realm", "PvP")).toBe("Sample Realm");
    expect(keptRealm("Sample Realm", "SampleRealm")).toBe("Sample Realm");
    expect(keptRealm("PvP", "SampleRealm")).toBe("SampleRealm");
    expect(keptRealm("Sample Realm", "Other Realm")).toBe("Other Realm");
    expect(keptRealm(undefined, "PvP")).toBe("PvP");
    const old = { ...brannoc, character: { ...brannoc.character, realm: "Sample Realm" } };
    const next = { ...brannoc, character: { ...brannoc.character, realm: "PvP" } };
    expect(mergeJourneys(old, next).character.realm).toBe("Sample Realm");
  });
});
