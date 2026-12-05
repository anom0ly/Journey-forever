// How another player is described: never by name.

import { className as wowClass, raceName as wowRace } from "./wow";

export function raceName(race: unknown): string | undefined {
  return typeof race === "string" && race ? wowRace(race) : undefined;
}
export function className(cls: unknown): string | undefined {
  return typeof cls === "string" && cls ? wowClass(cls) : undefined;
}

// "level 44 Orc Rogue", or undefined when nothing was seen.
export function playerLabel(cls: unknown, race: unknown, level: unknown): string | undefined {
  const who = [raceName(race), className(cls)].filter(Boolean).join(" ");
  if (!who && typeof level !== "number") return undefined;
  return [typeof level === "number" ? `level ${level}` : undefined, who || "player"].filter(Boolean).join(" ");
}
