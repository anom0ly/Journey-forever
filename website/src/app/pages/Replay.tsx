import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { describe, duration, levelAt, zoneAt } from "../../lib/insights";
import type { JEvent, Journey } from "../../lib/journey";
import { buildClock, continentsOf, replayAtOrAfter, toReal, toReplay, tracksOf, whereAt, zoneMapAt, type Track } from "../../lib/replay";
import { citiesOn, continentMap, homeZone, isCity, mapInfo, zonesOn, type MapInfo } from "../../lib/maps";
import { continentName } from "../../lib/wow";
import { day, time } from "../format";
import { mapArt } from "../mapArt";
import { useJourney, type JourneySource } from "../source";
import type { Screenshot } from "../api";
import { pinsAt, pinsOf, type Pin } from "../../lib/pins";
import { CLICK_SLOP, drawPin, drawPinMark, PinCard } from "../PinCard";
import { battlesOf, factionOf, fightsOf, type Battle, type Faction } from "../../lib/worldPvp";

const SPEEDS = [1, 8, 32, 128, 512, 2048];

const LAYERS = [
  { id: "w", label: "On foot or mounted", color: "#1D6F6B", style: "solid" },
  { id: "t", label: "Flight path", color: "#6B4FA0", style: "dashed" },
  { id: "g", label: "Ghost (corpse run)", color: "#FFFFFF", style: "dotted" },
  { id: "die", label: "Deaths", color: "#F29C93", style: "solid" },
  { id: "pvp", label: "World PvP", color: "#E0B252", style: "solid" },
  { id: "lvl", label: "Level ups and quests", color: "#A8761C", style: "dotted" },
  { id: "in", label: "Dungeon entrances", color: "#6B4FA0", style: "solid" },
  { id: "shot", label: "Screenshots and notes", color: "#7A3FB0", style: "solid" },
] as const;
export type LayerId = (typeof LAYERS)[number]["id"];

// Which zone's map is showing, and the one fading out since `at`.
export interface Fade {
  cur?: number;
  prev?: number;
  at: number;
  busy: boolean;
}
const CROSSFADE_MS = 300;
const CITY_FROM = 0.08;
const CITY_FULL = 0.16;
const CITY_ZOOM_MS = 700;

export interface View {
  cx: number; // world y at the canvas centre (screen x)
  cy: number; // world x at the canvas centre (screen y)
  scale: number; // pixels per yard
}

export function fitView(tracks: Track[], c: number, w: number, h: number): View {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const tr of tracks) {
    if (tr.c !== c) continue;
    for (let i = 0; i < tr.x.length; i++) {
      if (tr.x[i] < minX) minX = tr.x[i];
      if (tr.x[i] > maxX) maxX = tr.x[i];
      if (tr.y[i] < minY) minY = tr.y[i];
      if (tr.y[i] > maxY) maxY = tr.y[i];
    }
  }
  if (!Number.isFinite(minX)) return { cx: 0, cy: 0, scale: 0.05 };
  const spanX = Math.max(maxX - minX, 400), spanY = Math.max(maxY - minY, 400);
  return { cx: (minY + maxY) / 2, cy: (minX + maxX) / 2, scale: Math.min((w * 0.88) / spanY, (h * 0.88) / spanX) };
}

// North up: screen x runs east (world y falls), screen y runs south (world x falls).
export function screen(view: View, w: number, h: number) {
  return {
    sx: (y: number) => w / 2 - (y - view.cx) * view.scale,
    sy: (x: number) => h / 2 - (x - view.cy) * view.scale,
  };
}

export function draw(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  view: View,
  j: Journey,
  tracks: Track[],
  c: number,
  now: number,
  layers: Set<LayerId>,
  visited: Set<number>,
  art: (mapID: number, feathered?: boolean) => HTMLCanvasElement | undefined,
  fade: Fade,
  pinned?: number,
  battles?: Battle[],
) {
  drawMap(ctx, w, h, view, c, visited, art, fade, pinned);
  const { sx, sy } = screen(view, w, h);
  // A battle shows as one marker until fully zoomed in, where its kills and
  // deaths show one by one.
  const shownBattles = battles && layers.has("pvp") && view.scale < BATTLE_ZOOM ? battles.filter((b) => b.c === c && b.first <= now) : [];
  const covered = new Set<JEvent>(shownBattles.flatMap((b) => b.fights.map((f) => f.e)));
  drawPaths(ctx, w, h, j, tracks, c, now, layers, sx, sy, covered);
  const mine = factionOf(j.character.race);
  for (const b of shownBattles) drawBattle(ctx, sx(b.y!), sy(b.x!), b, now, mine);
}

// From this zoom (pixels per yard) a battle's kills and deaths show one by one.
export const BATTLE_ZOOM = 0.9;

// A battle's marker: both sides' crests with crossed swords between, the
// side ahead so far a little larger, and the score (kills – deaths) so far.
export function drawBattle(ctx: CanvasRenderingContext2D, px: number, py: number, b: Battle, now: number, mine: Faction | undefined) {
  const sofar = b.fights.filter((f) => f.t <= now);
  const kills = sofar.filter((f) => f.kill).length, deaths = sofar.length - kills;
  const enemy: Faction | undefined = mine === "Alliance" ? "Horde" : mine === "Horde" ? "Alliance" : undefined;
  const crest = (cx: number, size: number, side: Faction | undefined, own: boolean) => {
    const wd = size, ht = size * 1.15;
    const x0 = cx - wd / 2, y0 = py - 14 - ht / 2;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x0 + wd, y0);
    ctx.lineTo(x0 + wd, y0 + ht * 0.62);
    ctx.lineTo(cx, y0 + ht);
    ctx.lineTo(x0, y0 + ht * 0.62);
    ctx.closePath();
    ctx.fillStyle = side === "Alliance" ? "#4A7FD0" : side === "Horde" ? "#C8463B" : own ? "#E0B252" : "#8C949F";
    ctx.strokeStyle = "rgba(18, 13, 13, 0.9)";
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#FFFFFF";
    ctx.font = `700 ${Math.round(size * 0.45)}px Cinzel, Georgia, serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(side ? side[0] : own ? "•" : "?", cx, y0 + ht * 0.42);
  };
  const ahead = kills > deaths ? 1 : deaths > kills ? -1 : 0;
  crest(px - 17, ahead > 0 ? 24 : 19, mine, true);
  crest(px + 17, ahead < 0 ? 24 : 19, enemy, false);
  ctx.fillStyle = "#F3E6C8";
  ctx.font = "600 14px Inter, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("⚔", px, py - 14);
  // The score under the crests.
  const k = String(kills), d = String(deaths);
  ctx.font = "600 12px Inter, sans-serif";
  const tw = ctx.measureText(`${k} – ${d}`).width + 12;
  ctx.fillStyle = "rgba(12, 8, 8, 0.88)";
  ctx.beginPath();
  ctx.roundRect(px - tw / 2, py + 4, tw, 17, 5);
  ctx.fill();
  ctx.textAlign = "left";
  let x = px - tw / 2 + 6;
  for (const [text, color] of [[k, "#8FB7FF"], [" – ", "#F0E6E2"], [d, "#FF8A7E"]] as const) {
    ctx.fillStyle = color;
    ctx.fillText(text, x, py + 13);
    x += ctx.measureText(text).width;
  }
  ctx.textAlign = "start";
  ctx.textBaseline = "alphabetic";
}

// The map under the paths: the continent's art, a zone's art fading in over
// it, or zone outlines while the art loads. The zone is `pinned` when given
// (the one the character is in), else the one under the centre. Cities
// never take a zone's place: their maps sit on top over their own spot.
export function drawMap(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  view: View,
  c: number,
  visited: Set<number>,
  art: (mapID: number, feathered?: boolean) => HTMLCanvasElement | undefined,
  fade: Fade,
  pinned?: number,
) {
  const { sx, sy } = screen(view, w, h);
  const zones = zonesOn(c);
  const cont = continentMap(c);
  const contArt = cont && art(cont.id);
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = contArt ? "#120D0D" : "#1A1414";
  ctx.fillRect(0, 0, w, h);

  // Where a map's art goes: its world rectangle on screen.
  const rect = (m: MapInfo) => ({ left: sx(m.maxY), top: sy(m.maxX), width: sx(m.minY) - sx(m.maxY), height: sy(m.minX) - sy(m.maxX) });
  ctx.imageSmoothingQuality = "high";

  // The continent's own map art, and once a zone fills most of the view,
  // that zone's art fading in over it for the sharper detail.
  if (cont && contArt) {
    const r = rect(cont);
    ctx.drawImage(contArt, r.left, r.top, r.width, r.height);
  }
  // Zoomed in, the zone shows its own map, its edges
  // fading into the continent's, which dims behind it. Moving into another
  // zone cross-fades between the two maps.
  const cy = view.cy, cx = view.cx;
  const area = (z: MapInfo) => (z.maxX - z.minX) * (z.maxY - z.minY);
  const shownAt = (z: MapInfo | undefined) => (z ? Math.min(1, Math.max(0, (rect(z).width / w - 0.3) / 0.2)) : 0);
  const under = zones.find((z) => z.id === pinned) ?? zones
    .filter((z) => !isCity(z.id) && cy >= z.minX && cy <= z.maxX && cx >= z.minY && cx <= z.maxY)
    .sort((a, b) => area(a) - area(b))[0];
  const target = shownAt(under) > 0 ? under : undefined;
  const clock = performance.now();
  if (target?.id !== fade.cur) {
    fade.prev = fade.cur;
    fade.cur = target?.id;
    fade.at = clock;
  }
  // Until its map has loaded, the new zone's fade waits.
  const curArt = fade.cur !== undefined ? art(fade.cur, true) : undefined;
  if (fade.cur !== undefined && !curArt) fade.at = clock;
  const t = Math.min(1, (clock - fade.at) / CROSSFADE_MS);
  const prevZone = fade.prev !== undefined ? zones.find((z) => z.id === fade.prev) : undefined;
  const prevArt = prevZone && t < 1 ? art(prevZone.id, true) : undefined;
  const dim = Math.max(curArt ? shownAt(target) * t : 0, prevArt ? shownAt(prevZone) * (1 - t) : 0);
  if (contArt && dim > 0) {
    ctx.fillStyle = `rgba(18, 13, 13, ${0.35 * dim})`;
    ctx.fillRect(0, 0, w, h);
  }
  for (const [z, img, alpha] of [
    [prevZone, prevArt, shownAt(prevZone) * (1 - t)],
    [target, curArt, shownAt(target) * t],
  ] as const) {
    if (!z || !img || alpha <= 0) continue;
    const r = rect(z);
    ctx.globalAlpha = alpha;
    ctx.drawImage(img, r.left, r.top, r.width, r.height);
  }
  // Each city's map over its spot once it's big enough on screen to read,
  // fading in between CITY_FROM and CITY_FULL of the view's width.
  for (const city of citiesOn(c)) {
    const r = rect(city);
    if (r.left + r.width < 0 || r.left > w || r.top + r.height < 0 || r.top > h) continue;
    const alpha = Math.min(1, Math.max(0, (r.width / w - CITY_FROM) / (CITY_FULL - CITY_FROM)));
    const img = alpha > 0 ? art(city.id, true) : undefined;
    if (!img) continue;
    ctx.globalAlpha = alpha;
    ctx.drawImage(img, r.left, r.top, r.width, r.height);
  }
  ctx.globalAlpha = 1;
  fade.busy = t < 1;

  // Without art (still loading, or none for this continent): the zones as
  // their world rectangles, brighter where the character has been.
  if (!contArt) {
    for (const z of zones) {
      const r = rect(z);
      if (r.left + r.width < 0 || r.left > w || r.top + r.height < 0 || r.top > h) continue;
      const been = visited.has(z.id);
      ctx.fillStyle = been ? "rgba(58, 43, 43, 0.75)" : "rgba(37, 27, 27, 0.45)";
      ctx.strokeStyle = been ? "rgba(122, 98, 94, 0.9)" : "rgba(78, 60, 58, 0.6)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(r.left, r.top, r.width, r.height, 6);
      ctx.fill();
      ctx.stroke();
    }
    ctx.font = "13px Inter, sans-serif";
    ctx.textAlign = "center";
    for (const z of zones) {
      const r = rect(z);
      if (r.width < 70) continue;
      ctx.fillStyle = visited.has(z.id) ? "#B39F9B" : "#6E5E5B";
      ctx.fillText(z.name, r.left + r.width / 2, r.top + r.height / 2);
    }
  }
  if (!zones.length) {
    // No zone data for this continent: a faint yard grid for scale.
    const step = view.scale > 0.25 ? 500 : view.scale > 0.05 ? 1000 : 5000;
    ctx.strokeStyle = "rgba(78, 60, 58, 0.35)";
    ctx.beginPath();
    const y0 = view.cx + (w / 2) / view.scale, y1 = view.cx - (w / 2) / view.scale;
    for (let y = Math.floor(y1 / step) * step; y <= y0; y += step) {
      ctx.moveTo(sx(y), 0);
      ctx.lineTo(sx(y), h);
    }
    const x0 = view.cy + (h / 2) / view.scale, x1 = view.cy - (h / 2) / view.scale;
    for (let x = Math.floor(x1 / step) * step; x <= x0; x += step) {
      ctx.moveTo(0, sy(x));
      ctx.lineTo(w, sy(x));
    }
    ctx.stroke();
  }
}

function drawPaths(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  j: Journey,
  tracks: Track[],
  c: number,
  now: number,
  layers: Set<LayerId>,
  sx: (y: number) => number,
  sy: (x: number) => number,
  covered: Set<JEvent> = new Set(),
) {
  // Dark lines with a pale edge read on light parchment and dark
  // mountains alike; the ghost run is white, so its edge is dark.
  const styles: Record<string, { color: string; halo: string; dash: number[]; width: number }> = {
    w: { color: "#1D6F6B", halo: "rgba(255, 248, 230, 0.85)", dash: [], width: 3.5 },
    t: { color: "#6B4FA0", halo: "rgba(255, 248, 230, 0.85)", dash: [7, 6], width: 3 },
    g: { color: "#FFFFFF", halo: "rgba(29, 42, 42, 0.7)", dash: [1.5, 5.5], width: 2.5 },
  };
  const trace = (tr: Track, upTo: number) => {
    const n = tr.t.length;
    ctx.beginPath();
    let lx = sx(tr.y[0]), ly = sy(tr.x[0]);
    ctx.moveTo(lx, ly);
    for (let i = 1; i < n; i++) {
      if (tr.t[i] > upTo) {
        const here = whereAt([tr], upTo);
        if (here) ctx.lineTo(sx(here.y), sy(here.x));
        break;
      }
      const px = sx(tr.y[i]), py = sy(tr.x[i]);
      // Points closer than a pixel add nothing at this zoom.
      if (i < n - 1 && Math.abs(px - lx) < 1.2 && Math.abs(py - ly) < 1.2) continue;
      ctx.lineTo(px, py);
      lx = px;
      ly = py;
    }
  };
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const shownTracks = tracks.filter((tr) => tr.c === c && layers.has(tr.m as LayerId));
  // What's still to come, faintly.
  ctx.globalAlpha = 0.3;
  for (const tr of shownTracks) {
    const st = styles[tr.m] ?? styles.w;
    ctx.strokeStyle = st.color;
    ctx.lineWidth = st.width * 0.8;
    ctx.setLineDash(st.dash);
    trace(tr, Infinity);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  // The path so far: the edge first, then the line.
  for (const part of ["halo", "line"] as const) {
    for (const tr of shownTracks) {
      if (tr.t[0] > now) continue;
      const st = styles[tr.m] ?? styles.w;
      ctx.strokeStyle = part === "halo" ? st.halo : st.color;
      ctx.lineWidth = part === "halo" ? st.width + 4 : st.width;
      ctx.setLineDash(st.dash);
      trace(tr, now);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
  ctx.setLineDash([]);

  for (const e of j.events) {
    if (e.t > now) break;
    if (e.c !== c || e.x === undefined || e.y === undefined) continue;
    const px = sx(e.y as number), py = sy(e.x as number);
    if (px < -20 || py < -20 || px > w + 20 || py > h + 20) continue;
    if (covered.has(e)) continue;
    if (e.k === "hk" && layers.has("pvp")) {
      ctx.fillStyle = "#E0B252";
      ctx.strokeStyle = "rgba(18, 13, 13, 0.9)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px, py, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (e.k === "die" && layers.has("die")) {
      ctx.lineCap = "round";
      for (const [color, width] of [["rgba(18, 13, 13, 0.85)", 6.5], ["#F29C93", 3.5]] as const) {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.moveTo(px - 6, py - 6);
        ctx.lineTo(px + 6, py + 6);
        ctx.moveTo(px + 6, py - 6);
        ctx.lineTo(px - 6, py + 6);
        ctx.stroke();
      }
    } else if ((e.k === "lvl" || e.k === "qd") && layers.has("lvl")) {
      ctx.fillStyle = "#E0B252";
      ctx.strokeStyle = "#3B2A0A";
      ctx.lineWidth = 1.5;
      ctx.globalAlpha = e.k === "lvl" ? 1 : 0.7;
      ctx.beginPath();
      ctx.arc(px, py, e.k === "lvl" ? 5 : 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.globalAlpha = 1;
    } else if (e.k === "in" && layers.has("in")) {
      ctx.strokeStyle = "rgba(255, 248, 230, 0.9)";
      ctx.lineWidth = 4.5;
      ctx.strokeRect(px - 8, py - 8, 16, 16);
      ctx.strokeStyle = "#6B4FA0";
      ctx.lineWidth = 2.5;
      ctx.strokeRect(px - 8, py - 8, 16, 16);
    } else if ((e.k === "shot" || e.k === "note") && layers.has("shot")) {
      drawPin(ctx, px, py);
    }
  }

  const here = whereAt(tracks, now);
  if (here && here.c === c) {
    const px = sx(here.y), py = sy(here.x);
    ctx.fillStyle = "rgba(229, 103, 92, 0.35)";
    ctx.beginPath();
    ctx.arc(px, py, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#E5675C";
    ctx.strokeStyle = "#120D0D";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(px, py, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
}

// A battle's report, shown while its marker is hovered. Never names anyone.
function BattleCard({ b, x, y, w, here }: { b: Battle; x: number; y: number; w: number; here: Battle[] }) {
  const left = Math.min(Math.max(8, x + 24), w - 316);
  return (
    <div class="battle-card" style={{ left: `${left}px`, top: `${Math.max(8, y - 150)}px` }} role="tooltip">
      <strong class="serif">Battle{b.zone ? ` in ${b.zone}` : ""}</strong>
      <span class="tiny muted">
        {day(b.first)}, {time(b.first)} to {time(b.last)} · level {b.level}
      </span>
      <div class="kv small">
        <span class="muted">Result</span>
        <span class={b.result === "won" ? "tone-good" : b.result === "lost" ? "tone-red" : undefined}>
          {b.result === "won" ? "Won" : b.result === "lost" ? "Lost" : "Even"}, {b.kills} kill{b.kills === 1 ? "" : "s"} to {b.deaths} death{b.deaths === 1 ? "" : "s"}
        </span>
        {b.honor > 0 && [<span key="ha" class="muted">Honor</span>, <span key="hb">{b.honor}</span>]}
        {b.victim && [<span key="va" class="muted">Killed most</span>, <span key="vb">{`${b.victim.label} (${b.victim.count})`}</span>]}
        {b.killer && [<span key="ka" class="muted">Killed you most</span>, <span key="kb">{`${b.killer.label} (${b.killer.count})`}</span>]}
        {here.length > 1 && [
          <span key="pa" class="muted">Battles here</span>,
          <span key="pb">{`${here.length} · ${here.reduce((n, x) => n + x.kills, 0)} kills, ${here.reduce((n, x) => n + x.deaths, 0)} deaths`}</span>,
        ]}
      </div>
      <div class="battle-line" aria-label="How the fight went, kill by kill">
        {b.fights.map((f, i) => (
          <i key={i} class={f.kill ? "k" : "d"} />
        ))}
      </div>
      <span class="tiny muted">How the fight went: blue a kill, red a death. Click to zoom in.</span>
    </div>
  );
}

function Player({ j, base, shots }: { j: Journey; base: string; shots: Screenshot[] }) {
  const tracks = useMemo(() => tracksOf(j.segments), [j]);
  const pins = useMemo(() => pinsOf(j, shots), [j, shots]);
  const clock = useMemo(() => buildClock(tracks), [tracks]);
  const continents = useMemo(() => continentsOf(j), [j]);
  const visited = useMemo(() => new Set(j.events.filter((e) => e.k === "zone" && typeof e.mapID === "number").map((e) => e.mapID as number)), [j]);
  const ticks = useMemo(
    () =>
      j.events
        .filter((e) => e.k === "lvl" || e.k === "die")
        .map((e) => ({ at: clock.total ? toReplay(clock, e.t) / clock.total : 0, color: e.k === "die" ? "#F29C93" : "#F0E6E2", key: `${e.t}${e.k}` })),
    [j, clock],
  );
  const sessionStarts = useMemo(() => j.sessions.map((s) => s.start), [j]);
  const battles = useMemo(() => battlesOf(fightsOf(j)), [j]);
  const battleTicks = useMemo(
    () => battles.map((b) => ({ at: clock.total ? toReplay(clock, b.first) / clock.total : 0, key: `b${b.first}` })),
    [battles, clock],
  );
  // ?t=<unix seconds> opens the replay at that moment (a battle's link).
  const startAt = useMemo(() => {
    const t = Number(new URLSearchParams(location.search).get("t"));
    return Number.isFinite(t) && t > 0 ? t : undefined;
  }, []);

  const [r, setR] = useState(startAt !== undefined ? replayAtOrAfter(clock, startAt - 60) : clock.total);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(128);
  const [continent, setContinent] = useState<number>(() => {
    const b = startAt !== undefined ? battles.find((x) => x.first === startAt) : undefined;
    return b?.c ?? (startAt !== undefined ? whereAt(tracks, startAt)?.c : undefined) ?? continents[0] ?? 0;
  });
  const [follow, setFollow] = useState(false);
  const [layers, setLayers] = useState<Set<LayerId>>(new Set(["w", "t", "g", "die", "pvp", "lvl", "shot"]));
  const [slowBattles, setSlowBattles] = useState(true);
  const [hoverBattle, setHoverBattle] = useState<Battle>();
  const [view, setView] = useState<View>();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 860, h: 620 });
  const drag = useRef<{ x: number; y: number; view: View; moved: boolean } | null>(null);
  // The diamonds under the pointer, and the ones open in a card.
  const [hover, setHover] = useState<Pin[]>();
  const [open, setOpen] = useState<Pin[]>();
  // Bumped as each map's art arrives, and each frame of a cross-fade, to redraw.
  const [, setFrame] = useState(0);
  const fade = useRef<Fade>({ at: 0, busy: false });

  const now = toReal(clock, r);
  const here = whereAt(tracks, now);

  // Size the canvas to its box, at the screen's pixel density.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const focused = useRef(false);
  useEffect(() => {
    // Opened on a battle: centred on it until the map is moved.
    const b = !focused.current && startAt !== undefined ? battles.find((x) => x.first === startAt && x.c === continent) : undefined;
    if (b) {
      setView({ cx: b.y!, cy: b.x!, scale: 0.35 });
    } else setView(fitView(tracks, continent, size.w, size.h));
  }, [continent, size.w, size.h, tracks]);

  // Play: replay seconds advance at speed x real seconds.
  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    let id = 0;
    const tick = (t: number) => {
      const dt = (t - last) / 1000;
      last = t;
      setR((v) => {
        // Through a battle the replay slows to 16x, so its kills and deaths
        // come one by one.
        const t = toReal(clock, v);
        const inBattle = slowBattles && layers.has("pvp") && battles.some((b) => t >= b.first - 30 && t <= b.last + 30);
        const next = Math.min(clock.total, v + dt * (inBattle ? Math.min(speed, 16) : speed));
        if (next >= clock.total) setPlaying(false);
        return next;
      });
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [playing, speed, clock.total, slowBattles, layers, battles]);

  // While playing, the map moves to whichever continent the character is on.
  useEffect(() => {
    if (playing && here && here.c !== continent) setContinent(here.c);
  }, [playing, here?.c]);

  const shown: View | undefined = view && follow && here && here.c === continent ? { ...view, cx: here.y, cy: here.x } : view;

  // Following into a city, the camera glides in until the city's map fills
  // the view, and back out to the zoom from before once the character leaves.
  const recorded = zoneMapAt(j, now);
  const inCity = follow && here?.c === continent && isCity(recorded) ? recorded : undefined;
  const cityZoom = useRef<{ city: number; before: number }>();
  const glide = useRef(0);
  const zoomTo = (scale: number) => {
    cancelAnimationFrame(glide.current);
    const from = view?.scale;
    if (!from) return;
    const start = performance.now();
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / CITY_ZOOM_MS);
      const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      setView((v) => v && { ...v, scale: from * Math.pow(scale / from, e) });
      if (k < 1) glide.current = requestAnimationFrame(step);
    };
    glide.current = requestAnimationFrame(step);
  };
  useEffect(() => () => cancelAnimationFrame(glide.current), []);
  useEffect(() => {
    if (!view) return;
    const z = cityZoom.current;
    if (inCity !== undefined) {
      if (z?.city === inCity) return;
      const m = mapInfo(inCity)!;
      const fit = Math.min(1.2, (size.w * 0.85) / (m.maxY - m.minY), (size.h * 0.85) / (m.maxX - m.minX));
      cityZoom.current = { city: inCity, before: z?.before ?? view.scale };
      if (fit > view.scale) zoomTo(fit);
    } else if (z) {
      cityZoom.current = undefined;
      if (follow) zoomTo(z.before);
    }
  }, [inCity]);

  // A card shows while its diamond does.
  const pinShown = (p: Pin) => layers.has("shot") && p.c === continent && p.t <= now;
  const openShown = open?.[0] && pinShown(open[0]) ? open : undefined;
  const pinsUnder = (e: PointerEvent) => {
    if (!shown || !layers.has("shot")) return [];
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const { sx, sy } = screen(shown, size.w, size.h);
    return pinsAt(pins, continent, now, e.clientX - box.left, e.clientY - box.top, sx, sy);
  };
  const closeCard = () => setOpen(undefined);
  const battleUnder = (e: PointerEvent): Battle | undefined => {
    if (!shown || !layers.has("pvp") || shown.scale >= BATTLE_ZOOM) return undefined;
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const { sx, sy } = screen(shown, size.w, size.h);
    const mx = e.clientX - box.left, my = e.clientY - box.top;
    let best: Battle | undefined, gap = 30;
    for (const b of battles) {
      if (b.c !== continent || b.first > now) continue;
      const d = Math.hypot(sx(b.y!) - mx, sy(b.x!) - 8 - my);
      if (d < gap) [best, gap] = [b, d];
    }
    return best;
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !shown) return;
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(size.w * dpr)) canvas.width = Math.round(size.w * dpr);
    if (canvas.height !== Math.round(size.h * dpr)) canvas.height = Math.round(size.h * dpr);
    const ctx = canvas.getContext("2d")!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const redraw = () => setFrame((n) => n + 1);
    // While the character is in view, their recorded zone's map stays up
    // until they enter another zone (in a city, the zone it sits in);
    // looking elsewhere shows the zone there.
    const { sx, sy } = screen(shown, size.w, size.h);
    const onScreen = here && here.c === continent && sx(here.y) >= 0 && sx(here.y) <= size.w && sy(here.x) >= 0 && sy(here.x) <= size.h;
    const pinned = onScreen && recorded !== undefined ? homeZone(recorded) : undefined;
    draw(ctx, size.w, size.h, shown, j, tracks, continent, now, layers, visited, (id, soft) => mapArt(id, redraw, soft), fade.current, pinned, battles);
    for (const [set, isOpen] of [[hover, false], [openShown, true]] as const) {
      const p = set?.[0];
      if (p) drawPinMark(ctx, sx(p.y), sy(p.x), isOpen);
    }
    if (fade.current.busy) {
      const id = requestAnimationFrame(redraw);
      return () => cancelAnimationFrame(id);
    }
  });

  const onWheel = (e: WheelEvent) => {
    if (!view) return;
    e.preventDefault();
    focused.current = true;
    cancelAnimationFrame(glide.current);
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const mx = e.clientX - rect.left - size.w / 2, my = e.clientY - rect.top - size.h / 2;
    const k = Math.exp(-e.deltaY * 0.0015);
    const scale = Math.min(1.2, Math.max(0.002, view.scale * k));
    const f = 1 / view.scale - 1 / scale;
    // Keep the point under the cursor in place.
    setView({ scale, cx: view.cx - mx * f, cy: view.cy - my * f });
  };
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  });

  const session = sessionStarts.filter((s) => s <= now).length;
  const zone = zoneAt(j, now);
  const feed = useMemo(() => {
    const out: { e: JEvent; text: string; tone: string }[] = [];
    for (let i = j.events.length - 1; i >= 0 && out.length < 7; i--) {
      const e = j.events[i];
      if (e.t > now) continue;
      const d = describe(j, e);
      if (d && e.k !== "on" && e.k !== "off" && e.k !== "qa") out.push({ e, ...d });
    }
    return out;
  }, [j, Math.floor(now / 5)]);
  const playedSoFar = j.sessions.reduce((n, s) => n + Math.max(0, Math.min(s.end, now) - s.start), 0);

  if (!tracks.length) {
    return (
      <div class="card flat">
        <h2>No path to replay yet</h2>
        <p class="muted">The map replay draws the path Road to Sixty records. Upload a session played with it installed, then come back.</p>
        <a href={base}>Back to the journey</a>
      </div>
    );
  }

  return (
    <div class="replay">
      <section>
        <div class="row between">
          <div class="row" style={{ gap: "8px" }}>
            {continents.map((c) => (
              <button type="button" class="btn chip" aria-pressed={continent === c} onClick={() => setContinent(c)} key={c}>
                {continentName(c)}
              </button>
            ))}
            <button type="button" class="btn chip" aria-pressed={follow} onClick={() => setFollow(!follow)}>
              Follow character
            </button>
            <button type="button" class="btn chip" onClick={() => setView(fitView(tracks, continent, size.w, size.h))}>
              Fit to path
            </button>
          </div>
          <span class="small muted">Scroll to zoom, drag to move</span>
        </div>

        <div
          class="map"
          ref={wrapRef}
          style={hover?.length || hoverBattle ? { cursor: "pointer" } : undefined}
          onPointerDown={(e) => {
            if (!shown) return;
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
            drag.current = { x: e.clientX, y: e.clientY, view: shown, moved: false };
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d) {
              const under = pinsUnder(e);
              if ((under[0]?.t ?? -1) !== (hover?.[0]?.t ?? -1)) setHover(under.length ? under : undefined);
              const b = under.length ? undefined : battleUnder(e);
              if (b !== hoverBattle) setHoverBattle(b);
              return;
            }
            if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < CLICK_SLOP) return;
            if (!d.moved) {
              d.moved = true;
              focused.current = true;
              setFollow(false);
              setHover(undefined);
              setHoverBattle(undefined);
            }
            setView({ ...d.view, cx: d.view.cx + (e.clientX - d.x) / d.view.scale, cy: d.view.cy + (e.clientY - d.y) / d.view.scale });
          }}
          onPointerUp={(e) => {
            const d = drag.current;
            drag.current = null;
            if (!d || d.moved) return;
            // A click: open the diamonds under it, or close the card.
            const under = pinsUnder(e);
            if (under.length) {
              setOpen(under);
              setPlaying(false);
              return;
            }
            setOpen(undefined);
            // A click on a battle zooms in until its kills and deaths show.
            const b = battleUnder(e);
            if (b) {
              focused.current = true;
              setFollow(false);
              setHoverBattle(undefined);
              setView({ cx: b.y!, cy: b.x!, scale: BATTLE_ZOOM * 1.1 });
            }
          }}
          onPointerLeave={() => {
            setHover(undefined);
            setHoverBattle(undefined);
          }}
        >
          <canvas ref={canvasRef} role="img" aria-label={`Map of ${j.character.name}'s path on ${continentName(continent)}`} />
          <div class="hud">
            <span class="tiny muted">
              {session ? `Session ${session} of ${j.sessions.length} · ${day(now)}` : day(now)}
            </span>
            <span style={{ fontWeight: 600 }}>
              Level {levelAt(j, now)}
              {zone ? ` · ${zone}` : ""}
            </span>
            <span class="tiny muted">
              {time(now)} · {duration(playedSoFar)} played
              {here && here.c !== continent ? ` · now in ${continentName(here.c)}` : ""}
            </span>
          </div>
          <span class="credit">Map art © Blizzard Entertainment</span>
          {hover?.[0] && !openShown && shown && (
            <span class="pin-tip" style={{ left: `${screen(shown, size.w, size.h).sx(hover[0].y)}px`, top: `${screen(shown, size.w, size.h).sy(hover[0].x)}px` }}>
              {hover[0].k === "note" ? "Note" : hover[0].title}
              {hover.length > 1 ? ` +${hover.length - 1}` : ""}
            </span>
          )}
          {hoverBattle && shown && !openShown && (
            <BattleCard
              b={hoverBattle}
              x={screen(shown, size.w, size.h).sx(hoverBattle.y!)}
              y={screen(shown, size.w, size.h).sy(hoverBattle.x!)}
              w={size.w}
              here={battles.filter((x) => x.zone && x.zone === hoverBattle.zone && x.first <= now)}
            />
          )}
          {openShown && shown && (
            <PinCard
              pins={openShown}
              x={screen(shown, size.w, size.h).sx(openShown[0].y)}
              y={screen(shown, size.w, size.h).sy(openShown[0].x)}
              w={size.w}
              onClose={closeCard}
              onJump={(t) => setR(replayAtOrAfter(clock, t))}
            />
          )}
        </div>

        <div class="card" style={{ padding: "16px 20px", gap: "12px" }}>
          <div class="controls">
            <button
              type="button"
              class="play"
              aria-label={playing ? "Pause" : "Play"}
              onClick={() => {
                if (!playing && r >= clock.total) setR(0);
                setPlaying(!playing);
              }}
            >
              {playing ? (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <rect x="6" y="5" width="4" height="14" />
                  <rect x="14" y="5" width="4" height="14" />
                </svg>
              ) : (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M7 4l13 8-13 8z" />
                </svg>
              )}
            </button>
            <div class="stack" style={{ flex: "1 1 360px", minWidth: 0, gap: "6px" }}>
              <div class="scrub">
                <div class="rail" />
                <div class="fill" style={{ width: `${clock.total ? (r / clock.total) * 100 : 0}%` }} />
                {ticks.map((t) => (
                  <div class="tick" key={t.key} style={{ left: `${t.at * 100}%`, background: t.color }} />
                ))}
                {layers.has("pvp") &&
                  battleTicks.map((t) => <div class="tick" key={t.key} style={{ left: `${t.at * 100}%`, background: "#E0B252", height: "14px", top: "-3px" }} />)}
                <div class="knob" style={{ left: `${clock.total ? (r / clock.total) * 100 : 0}%` }} />
                <input
                  type="range"
                  min={0}
                  max={Math.max(1, clock.total)}
                  step={1}
                  value={r}
                  aria-label="Journey timeline"
                  aria-valuetext={`${day(now)} ${time(now)}`}
                  onInput={(e) => setR(Number((e.target as HTMLInputElement).value))}
                />
              </div>
              <div class="row between tiny muted">
                <span>Level 1 · {day(toReal(clock, 0))}</span>
                <span>Now · Level {j.character.level}</span>
              </div>
            </div>
            <div class="speeds" role="group" aria-label="Playback speed">
              {SPEEDS.map((s) => (
                <button type="button" aria-pressed={speed === s} onClick={() => setSpeed(s)} key={s}>
                  {s}x
                </button>
              ))}
            </div>
          </div>
          <span class="tiny muted">
            Ticks on the timeline: white = level up, red = death{battles.length ? ", gold = battle" : ""}. The replay skips time spent offline and inside dungeons, where the game gives
            no position.
          </span>
        </div>
      </section>

      <aside>
        <div class="card" style={{ padding: "20px", gap: "12px" }}>
          <h2 style={{ fontSize: "20px" }}>Show on map</h2>
          {LAYERS.map((l) => (
            <label class="layer" key={l.id}>
              <input
                type="checkbox"
                checked={layers.has(l.id)}
                onChange={() => {
                  const next = new Set(layers);
                  if (next.has(l.id)) next.delete(l.id);
                  else next.add(l.id);
                  setLayers(next);
                }}
              />
              <span class="swatch">
                <span style={{ borderTopStyle: l.style, borderTopColor: l.color }} />
              </span>
              <span>{l.label}</span>
            </label>
          ))}
          {battles.length > 0 && layers.has("pvp") && (
            <label class="layer">
              <input type="checkbox" checked={slowBattles} onChange={() => setSlowBattles(!slowBattles)} />
              <span class="swatch" style={{ visibility: "hidden" }} />
              <span>Slow the replay through battles</span>
            </label>
          )}
        </div>
        <div class="card" style={{ padding: "20px", gap: "12px" }}>
          <h2 style={{ fontSize: "20px" }}>Happening now</h2>
          <div class="feed stack-lg">
            {feed.length ? (
              feed.map((f) => (
                <div key={`${f.e.t}${f.e.k}${f.text}`}>
                  <span class="muted num">{time(f.e.t)}</span>
                  <span class={`tone-${f.tone}`}>{f.text}</span>
                </div>
              ))
            ) : (
              <span class="small muted">Press play to start the journey.</span>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}

export function ReplayPage({ source }: { source: JourneySource }) {
  const { data, error } = useJourney(source);
  return (
    <main class="page wide">
      <div class="row between">
        {data ? (
          <a href={data.base} class="small" style={{ textDecoration: "none", color: "var(--muted)" }}>
            ← {data.journey.character.name}'s journey
          </a>
        ) : (
          <span />
        )}
        {source.kind === "demo" && <span class="tiny muted">Sample data</span>}
      </div>
      {error ? (
        <div class="notice err">{error}</div>
      ) : data ? (
        <Player j={data.journey} base={data.base} shots={data.screenshots} />
      ) : (
        <p class="muted" role="status">
          Loading the journey…
        </p>
      )}
    </main>
  );
}
