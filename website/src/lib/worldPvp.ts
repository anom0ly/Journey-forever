// Open-world PvP, from Road to Sixty 1.21 on: each enemy player killed outside
// battlegrounds is an "hk" event (from the honorable kill message, so a kill
// that gave no honor is missed), and a death to a player keeps the killer's
// class, level and race when they were seen. Kills and deaths close together
// in place and time make a battle, as Road to Sixty's map shows them.
//
// Other players are never named: only their class, race, level and rank.

import type { JEvent, Journey } from "./journey";
import { levelAt, zoneAt } from "./insights";
import { zonesOn } from "./maps";
import { visits } from "./stats";
import { isPvpDeath } from "./deathKind";

export { isOwnName, isPvpDeath, isSelfDeath } from "./deathKind";
import { className, raceName } from "./pvpLabels";
export { className, playerLabel, raceName } from "./pvpLabels";

// A battle: at least BATTLE_MIN kills and deaths, each within BATTLE_YARDS of
// the battle's middle so far and BATTLE_GAP seconds of the one before.
export const BATTLE_MIN = 4;
const BATTLE_YARDS = 300;
const BATTLE_GAP = 15 * 60;

const ALLIANCE_RACES = new Set(["Human", "Dwarf", "NightElf", "Gnome"]);
const HORDE_RACES = new Set(["Orc", "Scourge", "Undead", "Tauren", "Troll"]);

export type Faction = "Alliance" | "Horde";

export function factionOf(race: string | undefined): Faction | undefined {
  if (!race) return undefined;
  const r = race.replace(/\s/g, "");
  return ALLIANCE_RACES.has(r) ? "Alliance" : HORDE_RACES.has(r) ? "Horde" : undefined;
}

// PvP ranks 1 to 14 by name, both sides.
const RANKS: Record<string, number> = {};
[
  ["Private", "Corporal", "Sergeant", "Master Sergeant", "Sergeant Major", "Knight", "Knight-Lieutenant", "Knight-Captain", "Knight-Champion", "Lieutenant Commander", "Commander", "Marshal", "Field Marshal", "Grand Marshal"],
  ["Scout", "Grunt", "Sergeant", "Senior Sergeant", "First Sergeant", "Stone Guard", "Blood Guard", "Legionnaire", "Centurion", "Champion", "Lieutenant General", "General", "Warlord", "High Warlord"],
].forEach((list) => list.forEach((name, i) => (RANKS[name] = i + 1)));

export function rankNumber(rank: unknown): number | undefined {
  return typeof rank === "string" ? RANKS[rank] : undefined;
}

export interface Fight {
  t: number;
  kill: boolean; // true: a player killed; false: killed by a player
  c?: number;
  x?: number;
  y?: number;
  zone?: string;
  level: number; // the character's
  class?: string; // the other player's
  race?: string;
  otherLevel?: number;
  rank?: string;
  honor?: number;
  e: JEvent;
}

export interface Battle {
  fights: Fight[]; // oldest first
  first: number;
  last: number;
  kills: number;
  deaths: number;
  honor: number;
  result: "won" | "lost" | "even";
  zone?: string;
  level: number; // the character's at the start
  c?: number;
  x?: number; // the middle, world yards
  y?: number;
  victim?: { label: string; count: number }; // the kind of player killed most
  killer?: { label: string; count: number }; // the kind of player that killed the character most
}

export interface WorldPvpStats {
  fights: Fight[]; // oldest first
  kills: number;
  deaths: number;
  honor: number;
  battles: Battle[]; // newest first
  battlesWon: number;
  battlesLost: number;
  mostFought?: { zone: string; battles: number; kills: number; deaths: number };
  victimsByClass: { cls?: string; count: number }[]; // cls undefined: not seen
  victimsByRace: { race: string; count: number }[];
  killersByClass: { cls?: string; count: number }[];
  killerGap?: { average: number; seen: number; higher5: number }; // killer level minus the character's
  byZone: { zone: string; kills: number; deaths: number }[];
  topRank?: { name: string; rank: number };
  since?: { t: number; level: number };
}

function within(vs: { from: number; to: number }[], t: number): boolean {
  return vs.some((v) => t >= v.from && t <= v.to);
}

// Kills and deaths by players outside battlegrounds, raids and dungeons.
export function fightsOf(j: Journey): Fight[] {
  const inside = visits(j);
  const pvpInside = inside.filter((v) => v.pvp);
  const out: Fight[] = [];
  for (const e of j.events) {
    const kill = e.k === "hk";
    if (!kill && !isPvpDeath(e)) continue;
    // Road to Sixty logs no kill inside a battleground (its match counts
    // them); deaths inside any instance aren't the open world's either.
    if (kill ? within(pvpInside, e.t) : within(inside, e.t) || e.dungeon) continue;
    out.push({
      t: e.t,
      kill,
      c: e.c,
      x: e.x,
      y: e.y,
      zone: (e.zone as string | undefined) ?? zoneAt(j, e.t) ?? zoneHere(e.c, e.x, e.y),
      level: levelAt(j, e.t),
      class: (kill ? e.class : e.killerClass) as string | undefined,
      race: (kill ? e.race : e.killerRace) as string | undefined,
      otherLevel: (kill ? e.level : e.killerLevel) as number | undefined,
      rank: kill ? (e.rank as string | undefined) : undefined,
      honor: kill && typeof e.honor === "number" ? e.honor : undefined,
      e,
    });
  }
  return out;
}

// The zone a world position lies in, the smallest whose rectangle holds it.
function zoneHere(c: number | undefined, x: number | undefined, y: number | undefined): string | undefined {
  if (c === undefined || x === undefined || y === undefined) return undefined;
  const zones = zonesOn(c);
  for (let i = zones.length - 1; i >= 0; i--) {
    const m = zones[i];
    if (x >= m.minX && x <= m.maxX && y >= m.minY && y <= m.maxY) return m.name;
  }
  return undefined;
}

function label(f: Fight): string {
  return [raceName(f.race), className(f.class)].filter(Boolean).join(" ") || "Unseen player";
}

function most(list: Fight[]): { label: string; count: number } | undefined {
  const n = new Map<string, number>();
  for (const f of list) if (f.class || f.race) n.set(label(f), (n.get(label(f)) ?? 0) + 1);
  const best = [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  return best && { label: best[0], count: best[1] };
}

// Fights with a place, grouped into battles by place and time.
export function battlesOf(fights: Fight[]): Battle[] {
  const groups: { fights: Fight[]; sx: number; sy: number; c: number }[] = [];
  let open: (typeof groups)[number] | undefined;
  for (const f of fights) {
    if (f.c === undefined || f.x === undefined || f.y === undefined) continue;
    if (open) {
      const n = open.fights.length;
      const last = open.fights[n - 1];
      const near = open.c === f.c && Math.hypot(open.sx / n - f.x, open.sy / n - f.y) <= BATTLE_YARDS;
      if (near && f.t - last.t <= BATTLE_GAP) {
        open.fights.push(f);
        open.sx += f.x;
        open.sy += f.y;
        continue;
      }
    }
    open = { fights: [f], sx: f.x, sy: f.y, c: f.c };
    groups.push(open);
  }
  return groups
    .filter((g) => g.fights.length >= BATTLE_MIN)
    .map((g) => {
      const kills = g.fights.filter((f) => f.kill).length;
      const deaths = g.fights.length - kills;
      const n = g.fights.length;
      return {
        fights: g.fights,
        first: g.fights[0].t,
        last: g.fights[n - 1].t,
        kills,
        deaths,
        honor: g.fights.reduce((s, f) => s + (f.honor ?? 0), 0),
        result: kills > deaths ? "won" : deaths > kills ? "lost" : "even",
        zone: mode(g.fights.map((f) => f.zone)),
        level: g.fights[0].level,
        c: g.c,
        x: g.sx / n,
        y: g.sy / n,
        victim: most(g.fights.filter((f) => f.kill)),
        killer: most(g.fights.filter((f) => !f.kill)),
      } satisfies Battle;
    });
}

function mode(values: (string | undefined)[]): string | undefined {
  const n = new Map<string, number>();
  for (const v of values) if (v) n.set(v, (n.get(v) ?? 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
}

function countBy<T>(list: Fight[], key: (f: Fight) => T): Map<T, number> {
  const n = new Map<T, number>();
  for (const f of list) n.set(key(f), (n.get(key(f)) ?? 0) + 1);
  return n;
}

export function worldPvpStats(j: Journey): WorldPvpStats {
  const fights = fightsOf(j);
  const kills = fights.filter((f) => f.kill);
  const deaths = fights.filter((f) => !f.kill);
  const battles = battlesOf(fights);

  const fought = new Map<string, { battles: number; kills: number; deaths: number }>();
  for (const b of battles) {
    if (!b.zone) continue;
    const z = fought.get(b.zone) ?? { battles: 0, kills: 0, deaths: 0 };
    z.battles++;
    z.kills += b.kills;
    z.deaths += b.deaths;
    fought.set(b.zone, z);
  }
  const mostFought = [...fought.entries()].sort((a, b) => b[1].battles - a[1].battles || b[1].kills - a[1].kills)[0];

  const byClass = (list: Fight[]) =>
    [...countBy(list, (f) => f.class).entries()]
      .map(([cls, count]) => ({ cls, count }))
      .sort((a, b) => (a.cls === undefined ? 1 : 0) - (b.cls === undefined ? 1 : 0) || b.count - a.count);

  const zones = new Map<string, { kills: number; deaths: number }>();
  for (const f of fights) {
    if (!f.zone) continue;
    const z = zones.get(f.zone) ?? { kills: 0, deaths: 0 };
    if (f.kill) z.kills++;
    else z.deaths++;
    zones.set(f.zone, z);
  }

  const gaps = deaths.filter((f) => typeof f.otherLevel === "number").map((f) => (f.otherLevel as number) - f.level);
  let topRank: WorldPvpStats["topRank"];
  for (const f of kills) {
    const r = rankNumber(f.rank);
    if (r && (!topRank || r > topRank.rank)) topRank = { name: f.rank!, rank: r };
  }

  return {
    fights,
    kills: kills.length,
    deaths: deaths.length,
    honor: kills.reduce((s, f) => s + (f.honor ?? 0), 0),
    battles: [...battles].reverse(),
    battlesWon: battles.filter((b) => b.result === "won").length,
    battlesLost: battles.filter((b) => b.result === "lost").length,
    mostFought: mostFought && { zone: mostFought[0], ...mostFought[1] },
    victimsByClass: byClass(kills),
    victimsByRace: [...countBy(kills.filter((f) => f.race), (f) => raceName(f.race)!).entries()]
      .map(([race, count]) => ({ race, count }))
      .sort((a, b) => b.count - a.count),
    killersByClass: byClass(deaths),
    killerGap: gaps.length
      ? { average: gaps.reduce((a, b) => a + b, 0) / gaps.length, seen: gaps.length, higher5: gaps.filter((g) => g >= 5).length }
      : undefined,
    byZone: [...zones.entries()].map(([zone, z]) => ({ zone, ...z })).sort((a, b) => b.kills + b.deaths - (a.kills + a.deaths) || a.zone.localeCompare(b.zone)),
    topRank,
    since: kills[0] ? { t: kills[0].t, level: kills[0].level } : undefined,
  };
}
