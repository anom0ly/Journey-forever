// The leaderboards' catalogue: what each board ranks and how it's shown.
// Only plain lists imported, so the Worker can use it to check and sort entries.

import { FACTIONS, RAID_BOSSES } from "./sixtyLists";

// Bumped when the numbers are worked out differently, so stored characters
// are worked out again by their owner's browser.
export const BOARDS_VERSION = 7;

// New times that would be in the top HELD_TOP on these boards wait for the
// reviewer's approval before they're listed (worker/boards.ts).
export const HELD_BOARDS = new Set(["to60", "tolevel", "levelfast"]);
export const HELD_TOP = 3;

export type GroupId = "leveling" | "survival" | "kills" | "gold" | "professions" | "world" | "dungeons" | "pvp" | "sixty";
export const GROUPS: { id: GroupId; label: string }[] = [
  { id: "leveling", label: "Leveling" },
  { id: "survival", label: "Survival" },
  { id: "kills", label: "Kills" },
  { id: "gold", label: "Gold" },
  { id: "professions", label: "Professions" },
  { id: "world", label: "World" },
  { id: "dungeons", label: "Dungeons" },
  { id: "pvp", label: "PvP" },
  { id: "sixty", label: "Level 60" },
];

// duration: played seconds. date: unix seconds. gold: copper. distance: yards.
// percent: 0-100. level: a character level. gap: levels above the player.
export type Fmt = "duration" | "date" | "gold" | "goldHour" | "count" | "xp" | "distance" | "percent" | "level" | "deaths" | "gap";
export type ParamKind = "milestone" | "goldLevel" | "level" | "profession" | "zone" | "dungeon" | "creature" | "ctype" | "raidboss" | "faction";

export interface BoardDef {
  id: string;
  group: GroupId;
  title: string; // the full board's heading; {p} is the param
  sub: string; // what it ranks
  fmt: Fmt;
  dir: "asc" | "desc"; // asc: lowest first
  param?: ParamKind;
  defaultParam?: string;
  jt?: boolean; // needs Journey Tracker
  fromOne?: boolean; // needs Road to Sixty from level 1
}

export const BOARDS: BoardDef[] = [
  { id: "to60", group: "leveling", title: "Fastest to 60", sub: "Played time from level 1 to 60", fmt: "duration", dir: "asc", fromOne: true },
  { id: "tolevel", group: "leveling", title: "Fastest to level {p}", sub: "Played time from level 1", fmt: "duration", dir: "asc", param: "milestone", defaultParam: "30", fromOne: true },
  { id: "levelfast", group: "leveling", title: "Fastest level {p}", sub: "Played time on that one level", fmt: "duration", dir: "asc", param: "level", defaultParam: "20" },
  { id: "levelslow", group: "leveling", title: "Longest level {p}", sub: "Played time on that one level", fmt: "duration", dir: "desc", param: "level", defaultParam: "20" },
  { id: "first60", group: "leveling", title: "First to 60", sub: "Date the character reached 60", fmt: "date", dir: "asc" },
  { id: "xph", group: "leveling", title: "Best XP per hour", sub: "Best session of an hour or more", fmt: "xp", dir: "desc" },
  { id: "quests", group: "leveling", title: "Most quests", sub: "Quests turned in", fmt: "count", dir: "desc" },

  { id: "fewdeaths60", group: "survival", title: "Fewest deaths to 60", sub: "Deaths from level 1 to 60; ties go to the faster", fmt: "deaths", dir: "asc", fromOne: true },
  { id: "alive", group: "survival", title: "Longest alive", sub: "Most played time between two deaths", fmt: "duration", dir: "desc" },
  { id: "deathless", group: "survival", title: "Deathless", sub: "Highest level reached before the first death", fmt: "level", dir: "desc", fromOne: true },
  { id: "deaths", group: "survival", title: "Most deaths", sub: "Deaths, all time", fmt: "count", dir: "desc" },

  { id: "kills", group: "kills", title: "Most kills", sub: "Creatures killed", fmt: "count", dir: "desc" },
  { id: "creature", group: "kills", title: "Most killed: {p}", sub: "Kills of one creature", fmt: "count", dir: "desc", param: "creature" },
  { id: "creatures", group: "kills", title: "Most different creatures", sub: "Creatures killed at least once", fmt: "count", dir: "desc" },
  { id: "killhour", group: "kills", title: "Busiest hour", sub: "Most kills in one hour", fmt: "count", dir: "desc" },
  { id: "elites", group: "kills", title: "Most elites killed", sub: "Elite and rare elite kills", fmt: "count", dir: "desc" },
  { id: "rares", group: "kills", title: "Most rares killed", sub: "Rare and rare elite kills", fmt: "count", dir: "desc" },
  { id: "ctype", group: "kills", title: "Most {p} killed", sub: "Kills of one creature type", fmt: "count", dir: "desc", param: "ctype", defaultParam: "Beast" },
  { id: "toughest", group: "kills", title: "Toughest kill", sub: "Most levels above you on a single kill", fmt: "gap", dir: "desc" },

  { id: "goldat", group: "gold", title: "Richest at level {p}", sub: "Gold held on reaching the level", fmt: "gold", dir: "desc", param: "goldLevel", defaultParam: "40" },
  { id: "goldpeak", group: "gold", title: "Most gold held", sub: "Most gold held at any login, logout or level-up", fmt: "gold", dir: "desc" },
  { id: "goldsession", group: "gold", title: "Best gold session", sub: "Gold gained per played hour, sessions of an hour or more", fmt: "goldHour", dir: "desc" },
  { id: "questgold", group: "gold", title: "Most quest gold", sub: "Gold from quest rewards", fmt: "gold", dir: "desc" },
  { id: "goldearned", group: "gold", title: "Most gold earned", sub: "Every copper that came in", fmt: "gold", dir: "desc", jt: true },
  { id: "goldah", group: "gold", title: "Most auction house gold", sub: "Gold from auction sales", fmt: "gold", dir: "desc", jt: true },
  { id: "repairs", group: "gold", title: "Most spent on repairs", sub: "Gold paid to repair gear", fmt: "gold", dir: "desc", jt: true },

  { id: "prof300", group: "professions", title: "Fastest to 300 in {p}", sub: "Played time from learning it to 300", fmt: "duration", dir: "asc", param: "profession" },
  { id: "prof225", group: "professions", title: "Fastest to 225 in {p}", sub: "Played time from learning it to 225", fmt: "duration", dir: "asc", param: "profession" },
  { id: "prof150", group: "professions", title: "Fastest to 150 in {p}", sub: "Played time from learning it to 150", fmt: "duration", dir: "asc", param: "profession" },
  { id: "youngartisan", group: "professions", title: "Youngest 300 in {p}", sub: "Lowest character level on reaching 300", fmt: "level", dir: "asc", param: "profession" },
  { id: "gathered", group: "professions", title: "Most gathered", sub: "Nodes and fishing catches", fmt: "count", dir: "desc" },
  { id: "crafted", group: "professions", title: "Most crafted", sub: "Items made, counting stacks", fmt: "count", dir: "desc" },

  { id: "zonetime", group: "world", title: "Most time in {p}", sub: "Played time spent there", fmt: "duration", dir: "desc", param: "zone" },
  { id: "distance", group: "world", title: "Farthest travelled", sub: "On foot or mounted", fmt: "distance", dir: "desc" },
  { id: "flown", group: "world", title: "Farthest flown", sub: "By flight path", fmt: "distance", dir: "desc" },
  { id: "zones", group: "world", title: "Most zones visited", sub: "Zones entered", fmt: "count", dir: "desc" },

  { id: "dungeonrun", group: "dungeons", title: "Fastest run: {p}", sub: "Time inside, full clears (end boss killed)", fmt: "duration", dir: "asc", param: "dungeon" },
  { id: "youngclear", group: "dungeons", title: "Lowest level run: {p}", sub: "Character level, full clears (end boss killed)", fmt: "level", dir: "asc", param: "dungeon" },
  { id: "runs", group: "dungeons", title: "Most dungeon clears", sub: "Full clears (end boss killed)", fmt: "count", dir: "desc" },
  { id: "epics", group: "dungeons", title: "Most epics looted", sub: "Epic items looted", fmt: "count", dir: "desc" },

  { id: "hk", group: "pvp", title: "Most honorable kills", sub: "In battlegrounds", fmt: "count", dir: "desc" },
  { id: "bgwins", group: "pvp", title: "Most battleground wins", sub: "Battlegrounds won", fmt: "count", dir: "desc" },
  { id: "winrate", group: "pvp", title: "Best win rate", sub: "Battlegrounds, at least 20 finished", fmt: "percent", dir: "desc" },
  { id: "duels", group: "pvp", title: "Most duels won", sub: "Duels won", fmt: "count", dir: "desc" },
  { id: "wpkills", group: "pvp", title: "Most players killed in the world", sub: "Honorable kills outside battlegrounds, from Road to Sixty 1.21 on", fmt: "count", dir: "desc" },
  { id: "wphonor", group: "pvp", title: "Most honor from the world", sub: "Honor from kills outside battlegrounds, from Road to Sixty 1.21 on", fmt: "count", dir: "desc" },

  { id: "firstboss", group: "sixty", title: "First to kill {p}", sub: "Date of the first kill", fmt: "date", dir: "asc", param: "raidboss", defaultParam: "Ragnaros" },
  { id: "bosskills", group: "sixty", title: "Most raid boss kills", sub: "Raid bosses killed, counting repeats", fmt: "count", dir: "desc" },
  { id: "killrate", group: "sixty", title: "Best boss kill rate", sub: "Boss kills out of attempts, at least 5 kills", fmt: "percent", dir: "desc", jt: true },
  { id: "raidvisits", group: "sixty", title: "Most raid visits", sub: "Raids entered since 60", fmt: "count", dir: "desc" },
  { id: "epicmount", group: "sixty", title: "Fastest to epic mount", sub: "Played time from 60 to an epic mount", fmt: "duration", dir: "asc" },
  { id: "epics60", group: "sixty", title: "Most epics at 60", sub: "Epic items looted since 60", fmt: "count", dir: "desc" },
  { id: "exalted", group: "sixty", title: "First to Exalted with {p}", sub: "Date Exalted was reached", fmt: "date", dir: "asc", param: "faction", defaultParam: "Argent Dawn" },
];

export const BOARD_BY_ID = new Map(BOARDS.map((b) => [b.id, b]));

// The cards on the leaderboards page: one card per entry, with a switch
// between its boards when there's more than one.
export interface CardDef {
  title: string;
  boards: { id: string; label: string }[];
}

export const CARDS: Record<GroupId, CardDef[]> = {
  leveling: [
    { title: "Fastest to 60", boards: [{ id: "to60", label: "" }] },
    { title: "Fastest to level", boards: [{ id: "tolevel", label: "" }] },
    { title: "One level", boards: [{ id: "levelfast", label: "Fastest" }, { id: "levelslow", label: "Longest" }] },
    { title: "First to 60", boards: [{ id: "first60", label: "" }] },
    { title: "Best XP per hour", boards: [{ id: "xph", label: "" }] },
    { title: "Most quests", boards: [{ id: "quests", label: "" }] },
  ],
  survival: [
    { title: "Fewest deaths to 60", boards: [{ id: "fewdeaths60", label: "" }] },
    { title: "Longest alive", boards: [{ id: "alive", label: "" }] },
    { title: "Deathless", boards: [{ id: "deathless", label: "" }] },
    { title: "Most deaths", boards: [{ id: "deaths", label: "" }] },
  ],
  kills: [
    { title: "Most kills", boards: [{ id: "kills", label: "" }] },
    { title: "Most killed creature", boards: [{ id: "creature", label: "" }] },
    { title: "Most different creatures", boards: [{ id: "creatures", label: "" }] },
    { title: "Busiest hour", boards: [{ id: "killhour", label: "" }] },
    { title: "Elites and rares", boards: [{ id: "elites", label: "Elites" }, { id: "rares", label: "Rares" }] },
    { title: "Most of a creature type", boards: [{ id: "ctype", label: "" }] },
    { title: "Toughest kill", boards: [{ id: "toughest", label: "" }] },
  ],
  gold: [
    { title: "Richest at level", boards: [{ id: "goldat", label: "" }] },
    { title: "Most gold held", boards: [{ id: "goldpeak", label: "" }] },
    { title: "Best gold session", boards: [{ id: "goldsession", label: "" }] },
    { title: "Most quest gold", boards: [{ id: "questgold", label: "" }] },
    { title: "Lifetime gold", boards: [{ id: "goldearned", label: "Earned" }, { id: "goldah", label: "Auction house" }, { id: "repairs", label: "Repairs" }] },
  ],
  professions: [
    { title: "Fastest skill-up", boards: [{ id: "prof300", label: "To 300" }, { id: "prof225", label: "To 225" }, { id: "prof150", label: "To 150" }] },
    { title: "Youngest Artisan", boards: [{ id: "youngartisan", label: "" }] },
    { title: "Gathering and crafting", boards: [{ id: "gathered", label: "Gathered" }, { id: "crafted", label: "Crafted" }] },
  ],
  world: [
    { title: "Most time in a zone", boards: [{ id: "zonetime", label: "" }] },
    { title: "Farthest travelled", boards: [{ id: "distance", label: "On foot" }, { id: "flown", label: "Flown" }] },
    { title: "Most zones visited", boards: [{ id: "zones", label: "" }] },
  ],
  dungeons: [
    { title: "Fastest run", boards: [{ id: "dungeonrun", label: "" }] },
    { title: "Lowest level run", boards: [{ id: "youngclear", label: "" }] },
    { title: "Most runs and epics", boards: [{ id: "runs", label: "Runs" }, { id: "epics", label: "Epics" }] },
  ],
  pvp: [
    { title: "Battlegrounds", boards: [{ id: "hk", label: "Honorable kills" }, { id: "bgwins", label: "Wins" }] },
    { title: "Best win rate", boards: [{ id: "winrate", label: "" }] },
    { title: "Most duels won", boards: [{ id: "duels", label: "" }] },
    { title: "Open world", boards: [{ id: "wpkills", label: "Players killed" }, { id: "wphonor", label: "Honor" }] },
  ],
  sixty: [
    { title: "First raid boss kill", boards: [{ id: "firstboss", label: "" }] },
    { title: "Raid bosses", boards: [{ id: "bosskills", label: "Kills" }, { id: "killrate", label: "Kill rate" }, { id: "raidvisits", label: "Raid visits" }] },
    { title: "Fastest to epic mount", boards: [{ id: "epicmount", label: "" }] },
    { title: "Most epics at 60", boards: [{ id: "epics60", label: "" }] },
    { title: "First to Exalted", boards: [{ id: "exalted", label: "" }] },
  ],
};

export const MILESTONES = ["10", "20", "30", "40", "50"];
export const GOLD_LEVELS = ["20", "30", "40", "50", "60"];
export const ONE_LEVELS = Array.from({ length: 59 }, (_, i) => String(i + 1));

// The params a board can take, when they're a fixed list.
export function fixedParams(kind: ParamKind | undefined): string[] | undefined {
  if (kind === "milestone") return MILESTONES;
  if (kind === "goldLevel") return GOLD_LEVELS;
  if (kind === "level") return ONE_LEVELS;
  if (kind === "raidboss") return RAID_BOSSES;
  if (kind === "faction") return FACTIONS;
  return undefined;
}

export function boardTitle(b: BoardDef, param: string): string {
  return b.title.replace("{p}", param);
}

// One number for one board. t (0 to 1) breaks ties, lower first.
export interface BoardEntry {
  b: string;
  p: string;
  v: number;
  t?: number;
}

// ---------------------------------------------------------------- display

/** Splits a copper amount into gold, silver and copper, as the game shows it. */
export function coins(copper: number): { g: number; s: number; c: number } {
  const v = Math.max(0, Math.floor(copper));
  return { g: Math.floor(v / 10000), s: Math.floor((v % 10000) / 100), c: v % 100 };
}

export function formatValue(fmt: Fmt, v: number): string {
  switch (fmt) {
    case "duration": {
      const d = Math.floor(v / 86400), h = Math.floor((v % 86400) / 3600), m = Math.floor((v % 3600) / 60), s = Math.floor(v % 60);
      if (d) return `${d}d ${h}h ${String(m).padStart(2, "0")}m`;
      if (h) return `${h}h ${String(m).padStart(2, "0")}m`;
      return `${m}m ${String(s).padStart(2, "0")}s`;
    }
    case "date":
      return new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short" }).format(new Date(v * 1000));
    case "gold": {
      const m = coins(v);
      return `${m.g.toLocaleString("en-US")}g ${m.s}s ${m.c}c`;
    }
    case "goldHour": {
      const m = coins(v);
      return `${m.g.toLocaleString("en-US")}g ${m.s}s ${m.c}c/h`;
    }
    case "xp":
      return v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(Math.round(v));
    case "distance":
      return `${(v / 1093.6133).toLocaleString("en-US", { maximumFractionDigits: 1 })} km`;
    case "percent":
      return `${v.toFixed(1)}%`;
    case "level":
      return `Level ${v}`;
    case "deaths":
      return v === 1 ? "1 death" : `${v} deaths`;
    case "gap":
      return v === 1 ? "+1 level" : `+${Math.round(v)} levels`;
    default:
      return Math.round(v).toLocaleString("en-US");
  }
}
