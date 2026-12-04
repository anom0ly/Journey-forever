import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import {
  deathRows,
  duration,
  gold,
  goldFlows,
  levelBars,
  moments,
  played,
  tiles,
  zoneAt,
} from "../../lib/insights";
import type { Journey, JEvent } from "../../lib/journey";
import { firstSeen, pcCount } from "../../lib/merge";
import { distanceByMode, km } from "../../lib/path";
import { tracksOf } from "../../lib/replay";
import { QUALITY_COLORS } from "../../lib/wow";
import { BOARD_BY_ID, boardTitle } from "../../lib/boardDefs";
import { api, type Rank, type Screenshot, type StoredCharacter } from "../api";
import { friendSlugs, useFriends } from "../friends";
import { useMe } from "../me";
import { boardHref } from "./Leaderboards";
import { ReportDialog } from "./Report";
import { classColor, date, dateTime, day, describeCharacter, plural } from "../format";
import { useJourney, type JourneySource } from "../source";
import { mapArt } from "../mapArt";
import { PublicToggle, shareUrl } from "./Characters";
import { draw, fitView, type Fade, type LayerId } from "./Replay";
import { DeathsTab, GoldTab, KillsTab, LevelsTab, ProfessionsTab, PvpTab, TabNav, type TabId } from "./JourneyTabs";
import { SixtyTab } from "./SixtyTab";
import { reachedCap } from "../../lib/sixty";

const THUMB_LAYERS = new Set<LayerId>(["w", "t", "g"]);
const DEATH_LAYERS = new Set<LayerId>(["w", "t", "g", "die"]);

// A small, still version of the replay map: the game's map art with the
// whole path on the continent walked most, framed to fit.
function RouteThumb({ j, layers = THUMB_LAYERS, caption = true }: { j: Journey; layers?: Set<LayerId>; caption?: boolean }) {
  const tracks = useMemo(() => tracksOf(j.segments), [j]);
  const c = useMemo(() => {
    const byC = new Map<number, number>();
    for (const s of j.segments) byC.set(s.c, (byC.get(s.c) ?? 0) + s.d.length + 1);
    // The death map shows the continent with the most deaths.
    if (layers.has("die")) {
      const deaths = new Map<number, number>();
      for (const e of j.events) if (e.k === "die" && typeof e.c === "number") deaths.set(e.c, (deaths.get(e.c) ?? 0) + 1);
      const top = [...deaths.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
      if (top !== undefined && byC.has(top)) return top;
    }
    return [...byC.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  }, [j, layers]);
  const visited = useMemo(() => new Set(j.events.filter((e) => e.k === "zone" && typeof e.mapID === "number").map((e) => e.mapID as number)), [j]);
  const zones = visited.size;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 320, h: 220 });
  const [, setFrame] = useState(0);
  const fade = useRef<Fade>({ at: 0, busy: false });

  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || c === undefined || !size.w) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(size.w * dpr);
    canvas.height = Math.round(size.h * dpr);
    const ctx = canvas.getContext("2d")!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const redraw = () => setFrame((n) => n + 1);
    const view = fitView(tracks, c, size.w, size.h);
    draw(ctx, size.w, size.h, view, j, tracks, c, Infinity, layers, visited, (id, soft) => mapArt(id, redraw, soft), fade.current);
    if (fade.current.busy) {
      const id = requestAnimationFrame(redraw);
      return () => cancelAnimationFrame(id);
    }
  });

  const dist = distanceByMode(j.segments);
  return (
    <>
      <div class="thumb">
        {tracks.length ? (
          <>
            <canvas ref={canvasRef} role="img" aria-label={layers.has("die") ? "Map of where you died, on the route walked" : "Map of the route walked so far"} />
            <span class="open">Open replay →</span>
          </>
        ) : (
          <span class="empty">No path yet (needs Road to Sixty)</span>
        )}
      </div>
      {caption && <span class="small muted">
        {plural(zones, "zone")} · {km(dist.w)} km on foot or mounted{dist.t ? `, ${km(dist.t)} km by flight path` : ""}
        {dist.g ? `, ${km(dist.g)} km as a ghost` : ""}
      </span>}
    </>
  );
}

function LevelChart({ j }: { j: Journey }) {
  const bars = levelBars(j);
  const known = bars.filter((b) => b.seconds !== undefined);
  const max = Math.max(60, ...known.map((b) => b.seconds!));
  const slowest = known.reduce<(typeof bars)[number] | undefined>((a, b) => (!a || b.seconds! > a.seconds! ? b : a), undefined);
  return (
    <div class="card wide">
      <div class="row between" style={{ alignItems: "baseline" }}>
        <h2>Time at each level</h2>
        <span class="tiny muted">Played time per level · hover a bar for details</span>
      </div>
      {bars.length > 1 || known.length ? (
        <>
          <div class="bars" role="img" aria-label={`Played time on levels 1 to ${bars.length}`}>
            {bars.map((b) => (
              <div
                key={b.level}
                class={b.seconds === undefined ? "unknown" : b.died ? "died" : ""}
                style={{ height: `${b.seconds === undefined ? 4 : Math.max(2, Math.round((b.seconds / max) * 100))}%` }}
                title={`Level ${b.level}: ${b.seconds === undefined ? "time not recorded" : duration(b.seconds)}${b.died ? " · included a death" : ""}${b.zone ? ` · ${b.zone}` : ""}`}
              />
            ))}
          </div>
          <div class="row between tiny muted">
            <span>Level 1</span>
            <span>Level {bars.length}</span>
          </div>
          <p class="small muted">
            {slowest ? `Slowest level so far: ${slowest.level} (${duration(slowest.seconds)})${slowest.zone ? `, mostly in ${slowest.zone}` : ""}. ` : ""}
            Red bars mark levels that included a death.
          </p>
        </>
      ) : (
        <p class="muted small">Level times show up once the character has gained a level with Road to Sixty or Journey Tracker running.</p>
      )}
    </div>
  );
}

function GoldCard({ j }: { j: Journey }) {
  const g = goldFlows(j);
  if (g.earned === undefined && !g.incoming.length) {
    return (
      <div class="card">
        <h2>Gold in and out</h2>
        <p class="muted small">Where your gold came from and went comes from Journey Tracker, which is optional. Install it if you want this breakdown.</p>
      </div>
    );
  }
  const maxIn = Math.max(1, ...g.incoming.map((r) => r.amount));
  const maxOut = Math.max(1, ...g.outgoing.map((r) => r.amount));
  return (
    <div class="card">
      <h2>Gold in and out</h2>
      <div class="row" style={{ gap: "32px" }}>
        {[["Earned", g.earned, "var(--gold)"], ["Spent", g.spent, "var(--text)"], ["On hand", g.onHand, "var(--text)"]].map(([label, v, color]) =>
          v === undefined ? null : (
            <div class="stack" style={{ gap: "2px" }} key={label as string}>
              <span class="tiny muted">{label}</span>
              <span style={{ fontSize: "24px", fontWeight: 600, color: color as string }} class="num">
                {gold(v as number)}
              </span>
            </div>
          ),
        )}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "24px" }}>
        {[["Where it came from", g.incoming, maxIn, ""], ["Where it went", g.outgoing, maxOut, "grey"]].map(([title, rows, max, cls]) => (
          <div class="stack" style={{ gap: "10px" }} key={title as string}>
            <span class="tiny muted" style={{ fontWeight: 600 }}>
              {title as string}
            </span>
            {(rows as { label: string; amount: number }[]).map((r) => (
              <div class="stack small" style={{ gap: "4px" }} key={r.label}>
                <div class="row between">
                  <span>{r.label}</span>
                  <span class="num">{gold(r.amount)}</span>
                </div>
                <div class={`meter ${cls}`}>
                  <div style={{ width: `${Math.round((r.amount / (max as number)) * 100)}%` }} />
                </div>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

function Deaths({ j }: { j: Journey }) {
  const rows = deathRows(j);
  return (
    <div class="card">
      <h2>Deaths</h2>
      {rows.length ? (
        <div class="rows stack-lg">
          {rows.slice(0, 8).map((d) => (
            <div key={d.t}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#F29C93" stroke-width="2" stroke-linecap="round" aria-hidden="true" style={{ flex: "none", marginTop: "2px" }}>
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
              <div class="stack" style={{ gap: "2px" }}>
                <span style={{ fontWeight: 600 }}>
                  {d.level ? `Level ${d.level}` : "Death"}
                  {d.killer ? ` · ${d.killer}` : ""}
                </span>
                <span class="small muted">{[d.where, dateTime(d.t)].filter(Boolean).join(" · ")}</span>
              </div>
            </div>
          ))}
          {rows.length > 8 && <span class="tiny muted">And {plural(rows.length - 8, "more death")}.</span>}
        </div>
      ) : (
        <p class="muted small">No deaths yet. Keep it that way.</p>
      )}
    </div>
  );
}

function Moments({ j }: { j: Journey }) {
  const list = moments(j);
  return (
    <div class="card">
      <h2>Milestones and notable loot</h2>
      {list.slice(0, 14).map((m) => (
        <div class="moment" key={`${m.t}${m.title}`}>
          <span class="muted">{m.level ? `Level ${m.level}` : ""}</span>
          <div class="stack" style={{ gap: "2px" }}>
            <span style={{ fontWeight: 600, color: m.quality !== undefined ? QUALITY_COLORS[m.quality] : "var(--text)" }}>
              {m.title}
              {m.tag && <span class={`pill moment-tag ${m.tag.tone}`}>{m.tag.text}</span>}
            </span>
            <span class="muted">{[m.where, day(m.t)].filter(Boolean).join(" · ")}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

function Sessions({ j }: { j: Journey }) {
  const list = [...j.sessions].reverse().slice(0, 8);
  return (
    <div class="card">
      <h2>Sessions</h2>
      {list.length ? (
        list.map((s) => {
          const zone = zoneAt(j, s.end);
          const lv = s.startLevel !== undefined && s.endLevel !== undefined && s.endLevel !== s.startLevel ? `Level ${s.startLevel} → ${s.endLevel}` : s.endLevel ? `Level ${s.endLevel}` : "";
          return (
            <div class="row between small" key={s.start} style={{ paddingBottom: "12px", borderBottom: "1px solid var(--line)", flexWrap: "nowrap" }}>
              <div class="stack" style={{ gap: "2px" }}>
                <span style={{ fontWeight: 600 }}>{day(s.start)}</span>
                <span class="muted">{[lv, zone].filter(Boolean).join(" · ")}</span>
              </div>
              <span class="muted" style={{ whiteSpace: "nowrap" }}>
                {duration(s.end - s.start)}
              </span>
            </div>
          );
        })
      ) : (
        <p class="muted small">No sessions recorded yet.</p>
      )}
    </div>
  );
}

function PlayIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M7 4l13 8-13 8z" />
    </svg>
  );
}

function SlidesIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <rect x="6" y="3" width="15" height="12" rx="1.5" transform="rotate(6 13 9)" />
      <rect x="3" y="8" width="15" height="12" rx="1.5" />
    </svg>
  );
}

interface GalleryItem {
  t: number;
  label: string;
  shot?: Screenshot;
  note?: JEvent;
}

function Gallery({ j, shots, show, title = "Screenshots and notes", notes = true }: { j: Journey; shots: Screenshot[]; show: string; title?: string; notes?: boolean }) {
  const [open, setOpen] = useState<Screenshot>();
  const items: GalleryItem[] = [
    ...shots.map((s) => ({ t: s.t, label: s.label ?? "Screenshot", shot: s })),
    ...(notes ? j.events.filter((e) => e.k === "note").map((e) => ({ t: e.t, label: String(e.text), note: e })) : []),
  ].sort((a, b) => b.t - a.t);
  if (!notes && !shots.length) return null;
  const logged = j.events.filter((e) => e.k === "shot").length;
  return (
    <div class="card">
      <div class="row between" style={{ alignItems: "baseline" }}>
        <h2>{title}</h2>
        <div class="row" style={{ gap: "12px" }}>
          <span class="tiny muted">
            {plural(shots.length, "screenshot")}
            {notes && ` · ${plural(items.length - shots.length, "note")}`}
          </span>
          {shots.length > 0 && (
            <a class="btn primary small-btn" href={show}>
              <PlayIcon /> Play slideshow
            </a>
          )}
        </div>
      </div>
      {items.length ? (
        <div class="shots">
          {items.slice(0, 48).map((it) =>
            it.shot ? (
              <button type="button" class="shot" key={it.shot.id} onClick={() => setOpen(it.shot)} style={{ background: "none", border: "none", padding: 0, textAlign: "left", cursor: "zoom-in" }}>
                <div class="img">
                  <img src={it.shot.thumb} alt={it.label} loading="lazy" />
                </div>
                <span class="what">{it.label}</span>
                <span class="tiny muted">{dateTime(it.t)}</span>
              </button>
            ) : (
              <div class="shot" key={`n${it.t}`}>
                <div class="img" style={{ display: "flex", alignItems: "center", padding: "12px", background: "var(--surface-2)", borderColor: "var(--line)" }}>
                  <span class="small" style={{ fontStyle: "italic" }}>“{it.label}”</span>
                </div>
                <span class="what">Note{it.note?.zone ? ` · ${it.note.zone}` : ""}</span>
                <span class="tiny muted">{dateTime(it.t)}</span>
              </div>
            ),
          )}
        </div>
      ) : (
        <p class="muted small">
          {logged
            ? `Our addon logged ${plural(logged, "screenshot")}; upload the image files with your next session to see them here.`
            : "Screenshots from Journey Forever (dungeon clears, epic loot, level ups) and your /jf notes show up here."}
        </p>
      )}
      {open && (
        <div class="lightbox" role="dialog" aria-label={open.label ?? "Screenshot"} onClick={() => setOpen(undefined)}>
          <img src={open.url} alt={open.label ?? "Screenshot"} />
          <span>{open.label}</span>
          <span class="small muted">{[dateTime(open.t), zoneAt(j, open.t)].filter(Boolean).join(" · ")}</span>
          <div class="row" style={{ justifyContent: "center" }}>
            <a class="btn" href={`${show}${show.includes("?") ? "&" : "?"}from=${encodeURIComponent(open.id)}`} onClick={(e) => e.stopPropagation()}>
              <PlayIcon /> Play from here
            </a>
            <button type="button" class="btn" onClick={() => setOpen(undefined)}>
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function Sources({ j }: { j: Journey }) {
  // Journey Tracker is optional, so a missing one isn't worth a warning.
  const notes = j.sources.filter((s) => s.status !== "ok" && !(s.addon === "jt" && s.status === "missing"));
  if (!notes.length) return null;
  const names: Record<string, string> = { rts: "Road to Sixty", jt: "Journey Tracker", jf: "Journey Forever" };
  return (
    <div class="notice warn small">
      {notes.map((s) => (
        <div key={s.addon}>
          {names[s.addon]}: {s.message ?? (s.status === "missing" ? "not uploaded, so some sections are empty." : "couldn't be read.")}
        </div>
      ))}
      <a href="/data">What each addon adds</a>
    </div>
  );
}

// The character's best places on the leaderboards (top 10 on any board).
function Ranks({ stored, owner }: { stored: StoredCharacter; owner: boolean }) {
  const [ranks, setRanks] = useState<Rank[]>([]);
  const [all, setAll] = useState(false);
  useEffect(() => {
    if (!stored.isPublic || !stored.slug) return setRanks([]);
    (owner ? api.ownRanks(stored.key) : api.publicRanks(stored.slug))
      .then((r) => setRanks(r.ranks.filter((x) => BOARD_BY_ID.has(x.board))))
      .catch(() => setRanks([]));
  }, [stored.key, stored.slug, stored.isPublic, owner]);
  if (!ranks.length) return null;
  const shown = all ? ranks : ranks.slice(0, 5);
  return (
    <div class="lb-ranks" aria-label="Leaderboard places">
      {shown.map((r) => (
        <a
          key={`${r.board}-${r.param}${r.waiting ? "-wait" : ""}`}
          class={`lb-rchip${r.waiting ? " wait" : ""}`}
          href={boardHref(r.board, r.param || undefined)}
          title={r.waiting ? "Waiting for review: only you can see this" : undefined}
        >
          <b>
            #{r.rank}
            {r.waiting && "?"}
          </b>{" "}
          {boardTitle(BOARD_BY_ID.get(r.board)!, r.param)}
          {r.waiting && " · awaiting review"}
        </a>
      ))}
      {ranks.length > 5 && (
        <button type="button" class="lb-rchip more" onClick={() => setAll(!all)}>
          {all ? "Fewer" : `+${ranks.length - 5} more`}
        </button>
      )}
    </div>
  );
}

export function JourneyView({ j, stored, shots, base, onStored, tab = "" }: { j: Journey; stored?: StoredCharacter; shots: Screenshot[]; base: string; onStored?: (c: StoredCharacter) => void; tab?: TabId }) {
  const c = j.character;
  const start = firstSeen(j);
  const p = played(j);
  const me = useMe();
  const [reporting, setReporting] = useState(false);
  const owner = !!onStored;
  const canReport = !!me?.user && !owner && base.startsWith("/j/") && !!stored?.slug;
  const friend = !owner && !!stored?.slug && friendSlugs(useFriends()).has(stored.slug);
  return (
    <main class="page">
      <section class="row between" style={{ gap: "24px" }}>
        <div class="row" style={{ gap: "20px", flexWrap: "nowrap" }}>
          <div class="avatar lg" style={{ background: classColor(c.className) }} aria-hidden="true">
            {c.name.charAt(0)}
          </div>
          <div class="stack" style={{ gap: "4px", minWidth: 0 }}>
            <h1>{c.name}</h1>
            {friend && (
              <span class="small" style={{ color: "var(--teal-hi)" }}>
                Your Battle.net friend
              </span>
            )}
            <span class="muted">
              {[`Level ${c.level} ${describeCharacter(c)}`, c.realm, start && `Started ${date(start)}`, p && `${duration(p)} played`].filter(Boolean).join(" · ")}
            </span>
          </div>
        </div>
        <div class="row">
          {stored && onStored ? <PublicToggle c={stored} onChange={onStored} /> : stored?.isPublic ? <span class="pill teal">Public</span> : null}
          {(base === "/demo" || (stored?.isPublic && stored.slug)) && (
            <a class="btn" href={base === "/demo" ? "/demo/compare" : `/compare/${encodeURIComponent(stored!.slug!)}`}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M7 4L3 8l4 4M3 8h14M17 12l4 4-4 4M21 16H7" />
              </svg>
              Compare
            </a>
          )}
          {canReport && (
            <button type="button" class="btn" onClick={() => setReporting(true)} title="Report this character">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M5 21V4M5 4h11l-2 4 2 4H5" />
              </svg>
              Report
            </button>
          )}
          {shots.length > 0 && (
            <a class="btn" href={`${base}/slideshow`}>
              <SlidesIcon />
              Slideshow
            </a>
          )}
          <a class="btn primary" href={`${base}/replay`}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M7 4l13 8-13 8z" />
            </svg>
            Replay journey
          </a>
        </div>
      </section>
      {stored && onStored && stored.isPublic && stored.slug && (
        <p class="small muted" style={{ marginTop: "-16px", overflowWrap: "anywhere" }}>
          Share link: <a href={`/j/${stored.slug}`}>{shareUrl(stored.slug)}</a>
        </p>
      )}
      {stored && <Ranks stored={stored} owner={owner} />}
      {owner && stored?.isPublic && !!stored.boardState && (
        <div class="notice small">
          {stored.boardState === 2 ? "Hidden from leaderboards after review." : "Hidden from leaderboards while it's reviewed."} The journey is still public. If you think
          this is a mistake, upload your saved files again and it will be looked at once more.
        </div>
      )}
      {reporting && stored?.slug && <ReportDialog slug={stored.slug} name={c.name} onClose={() => setReporting(false)} />}
      {base === "/demo" && <div class="notice small">This is a made-up sample journey, built from the sample saved files that ship with the site. Nothing here is saved.</div>}
      <Sources j={j} />
      {pcCount(j) > 1 && (
        <p class="small muted" style={{ marginTop: "-16px" }}>
          Uploaded from {pcCount(j)} PCs. Gold, kills and loot add up {pcCount(j) === 2 ? "both" : "all of them"}.
        </p>
      )}
      <TabNav base={base} tab={tab} at60={c.level >= 60} />

      {tab === "at60" ? (
        <SixtyTab j={j} gallery={<Gallery j={j} shots={shots.filter((x) => x.t >= (reachedCap(j) ?? Infinity))} show={`${base}/slideshow?at60=1`} title="Screenshots at 60" notes={false} />} />
      ) : tab === "deaths" ? (
        <DeathsTab j={j} map={<a href={`${base}/replay`} style={{ textDecoration: "none", color: "var(--text)" }}><RouteThumb j={j} layers={DEATH_LAYERS} caption={false} /></a>} />
      ) : tab === "kills" ? (
        <KillsTab j={j} />
      ) : tab === "gold" ? (
        <GoldTab j={j} />
      ) : tab === "professions" ? (
        <ProfessionsTab j={j} />
      ) : tab === "pvp" ? (
        <PvpTab j={j} base={base} />
      ) : tab === "levels" ? (
        <LevelsTab j={j} base={base} />
      ) : (
        <Overview j={j} shots={shots} base={base} />
      )}
    </main>
  );
}

function Overview({ j, shots, base }: { j: Journey; shots: Screenshot[]; base: string }) {
  return (
    <>
      <section class="tiles">
        {tiles(j).map((t) => (
          <div class="tile" key={t.label}>
            <span class="label">{t.label}</span>
            <span class={`value${t.value === undefined ? " none" : ""}`}>{t.value ?? "—"}</span>
            <span class="sub">{t.value === undefined && t.needs ? `needs ${t.needs}` : t.sub}</span>
          </div>
        ))}
      </section>

      <section class="split">
        <LevelChart j={j} />
        <a href={`${base}/replay`} class="card" style={{ textDecoration: "none", color: "var(--text)" }}>
          <h2>Route so far</h2>
          <RouteThumb j={j} />
        </a>
      </section>

      <section class="split">
        <div class="wide" style={{ display: "flex" }}>
          <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
            <GoldCard j={j} />
          </div>
        </div>
        <Deaths j={j} />
      </section>

      <Gallery j={j} shots={shots} show={`${base}/slideshow`} />

      <section class="split">
        <div class="wide" style={{ display: "flex", flexDirection: "column" }}>
          <Moments j={j} />
        </div>
        <Sessions j={j} />
      </section>
    </>
  );
}

export function JourneyPage({ source, tab = "" }: { source: JourneySource; tab?: TabId }) {
  const { data, error } = useJourney(source);
  const [stored, setStored] = useState<StoredCharacter>();
  if (error) {
    return (
      <main class="page narrow">
        <h1>Couldn't open this journey</h1>
        <p class="muted">{error}</p>
      </main>
    );
  }
  if (!data) {
    return (
      <main class="page narrow">
        <p class="muted" role="status">
          Loading the journey…
        </p>
      </main>
    );
  }
  return (
    <JourneyView
      j={data.journey}
      stored={stored ?? data.stored}
      shots={data.screenshots}
      base={data.base}
      onStored={source.kind === "owner" ? setStored : undefined}
      tab={tab}
    />
  );
}
