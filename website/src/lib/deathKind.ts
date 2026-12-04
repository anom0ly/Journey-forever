import type { JEvent, Journey } from "./journey";

// A death by the character's own blow (an explosive backfiring): Road to
// Sixty 1.21 on saves it as "self"; before, as a player's kill with the
// character's own name, which the parser turns into "self" too. A stored
// creature killer with the character's own name is one as well.
export function isSelfDeath(j: Journey, e: JEvent): boolean {
  if (e.k !== "die") return false;
  if (e.killerKind === "self") return true;
  return typeof e.killer === "string" && isOwnName(j.character.name, e.killer);
}

export function isOwnName(own: string | undefined, name: string | undefined): boolean {
  if (!own || !name) return false;
  const a = own.trim().toLowerCase(), b = name.trim().toLowerCase();
  if (a === b) return true;
  // One side may have the first name only ("First" against "First Last").
  return a.split(" ")[0] === b.split(" ")[0] && (!a.includes(" ") || !b.includes(" "));
}

export function isPvpDeath(e: JEvent): boolean {
  return e.k === "die" && (e.killerKind === "player" || e.killerKind === "pet");
}
