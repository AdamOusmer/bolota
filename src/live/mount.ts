// Copyright (c) 2026 Adam Ousmer. MIT licensed. See LICENSE.
// Derived from bloub (c) 2026 Jeremy Perret, MIT. See LICENSE.

import type { EngineHandle } from "../engine";
import { motionSeeds, motionVars, rootClass } from "../animate";
import { _layout, parts, type BolotaOptions } from "../bolota";
import { EASE_OUT, MORPH_IN, MORPH_OUT } from "../ease";
import type { Expression } from "../expression";
import { IDENT, r3, type Pose } from "../morph";
import { resolve } from "../render";
import { IDLE_ACT, actTransform, type Act } from "./act";
import { CHOREO, EXPRESSION_MORPH, RETIRED, expressed, newEyes, type Eyes, type Head, type StateId } from "./choreo";
import type { Decor, DecorFrame, DecorHost, DecorPalette } from "./decor.js";
import { eyeBox, settleEyes, type Correction, type Eye, type EyeBox } from "./fit";
import { Glide, NO_LOOK, followLook, pointerAim, type Look, type Origin, type Point } from "./follow";
import { JITTER_MS, blinkSlot, cancelRead, readNextFrame, startFrames, stopFrames, watchPointer, watchSight } from "./frames";
import { BLINK_CYCLE, BREATH_MS, FIXATION, SACCADE, lid, nextBlink, type Gaze } from "./head";
import { ALIASES, resolveExpression } from "./names";
import { idleDrift, idleFrame, idleLoops, idleShake } from "./idle";
import { prepared } from "./outline";
import { faceEyes } from "./rig";
import { Timeline, frameDt, type PlayOptions } from "./timeline";
import { putter, type Slot } from "./put";
import { uprightTransform } from "./upright";
import { warm } from "./warm";

export type LiveOptions = Omit<BolotaOptions, "expression"> & { expression?: string };

const SVG_NS = "http://www.w3.org/2000/svg";

/**
 * Seconds a woken engine stays registered after the last thing that moved,
 * as wall time from the frame timestamps: the clock clamps slow frames
 * (`MAX_FRAME` in `timeline.ts`), and the quiet period stretched to 2s and
 * more on throttled phones. At a quarter second the window after a 300ms morph
 * is about 0.55s there, not 2.5s.
 */
const QUIET = 0.25;

/** The `--mo-track-travel` a follow's reach is measured against: set larger to look further, smaller to look less. */
const TRAVEL = 3;

/** The entrance blink: one linear close to 6% and open, in seconds. */
const ENTRANCE = 0.2;

/** `.mo-root`'s `--mo-amp` transition on hover, in seconds. */
const AMP_RAMP = 0.4;

/** A frame that only drifts (a held wander, the float) is drawn on every this-many refreshes; the rest are skipped whole. */
const DRIFT_EVERY = 3;

const q = (v: number, k: number) => Math.round(v * k);

const POSE_VARS = [
  "esx", "esy", "tilt", "edy", "edx", "esx2", "esy2", "tilt2", "edy2", "epx", "lock", "shake", "bdy",
].map((k) => `--mo-${k}`);

const RECT_ATTRS = ["x", "y", "width", "height", "rx", "ry", "transform", "style"];

const stamp = (sig: Float64Array, i: number, v: number): number => {
  if (sig[i] === v) return 0;
  sig[i] = v;
  return 1;
};

const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

const current = (id: string): string => (has(RETIRED, id) ? RETIRED[id]! : id);

const POSE_KEYS = Object.keys(IDENT) as (keyof Pose)[];

const sized = (vb: number[]) => vb.length === 4 && vb[2]! > 0 && vb[3]! > 0;

/** The face of a seeded bolota at rest: the pose and every turn at identity, so the eyes sit where the static render drew them. */
function atRest(e: Eyes, g: Gaze, turn: number): boolean {
  if (e.alpha < 1 || e.own !== 0 || e.head.spread !== 0 || turn !== 0) return false;
  if (g.yaw !== 0 || g.pitch !== 0 || g.roll !== 0) return false;
  const p = e.pose;
  if (p === IDENT) return true;
  for (const k of POSE_KEYS) if (p[k] !== IDENT[k]) return false;
  return true;
}

type DecorModule = typeof import("./decor.js");

let decorModule: DecorModule | null = null;
let decorLoad: Promise<unknown> | null = null;

/** One import shared by every instance; a failed load clears itself so the next ask retries. */
function loadDecor(): Promise<unknown> {
  return (decorLoad ??= import("./decor.js").then(
    (m) => (decorModule = m),
    () => {
      decorLoad = null;
    },
  ));
}

const statics: Partial<Record<StateId, boolean>> = {};

/** Whether a state's act and eyes are the same at every instant of its span. */
function isStatic(id: StateId): boolean {
  let known = statics[id];
  if (known === undefined) {
    const c = CHOREO[id];
    const span = c.period ?? c.duration + c.morph;
    const at = (i: number) => JSON.stringify([c.act((i / 8) * span), c.eyes((i / 8) * span)]);
    const first = at(0);
    known = true;
    for (let i = 1; i <= 8 && known; i++) known = at(i) === first;
    statics[id] = known;
  }
  return known;
}

type Rect = SVGRectElement;

export function mountLive(svg: SVGSVGElement, name: string, opts: LiveOptions = {}): EngineHandle {
  const doc = svg.ownerDocument;
  const view = doc.defaultView as Window & typeof globalThis;
  const { expression: initial, ...base } = opts;
  const L = _layout(name, base);
  const palette = L.palette;
  const { cx: bx, cy: by, rx: R } = L.body;
  const reduced = !!view.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  const tl = new Timeline();
  const corr: Correction = { gaze: 1, shrink: 1 };

  const undo: (() => void)[] = [];
  const added: Element[] = [];
  const put = putter();
  let swaps: [Element, Element, Element][] = [];
  let built = false;
  let dead = false;
  let paused = false;
  let sight = true;
  let unwatch: (() => void) | null = null;
  let host!: SVGElement;
  let breathe!: Element;
  let bob!: Element;
  let figure!: SVGGElement;
  let bodyG!: Element;
  let restingFill: string;
  let kids: Element[] = [];
  let actG!: SVGGElement;
  let eyesG!: Element;
  let upG!: SVGGElement;
  let eyeEls: Element[] = [];
  let rects: Rect[] = [];
  let decor: Decor | null = null;
  let decorHost!: DecorHost;

  /*
   * Each instance starts its idle life at its own seeded place in the breath,
   * the blink cycle and the wander, so a grid mounted at once does not breathe,
   * blink and glance in unison.
   */
  const seeds = motionSeeds(resolve(name, base).t);
  const breathAt = (seeds.phase / 2800) * BREATH_MS;
  const blinkAt = (seeds.blinkPhase / seeds.blink) * BLINK_CYCLE * 1000;
  const wanderAt = (seeds.saccadePhase / seeds.saccade) * 60000;
  const hoverMode = base.animate === "hover";
  const idle = idleFrame();
  const actNow: Act = { ...IDLE_ACT };
  const eyesNow = newEyes();
  const decorNow: DecorFrame[] = [];
  const rest: Eye[] = [
    { cx: 0, cy: 0, rx: 0, ry: 0, rot: 0 },
    { cx: 0, cy: 0, rx: 0, ry: 0, rot: 0 },
  ];
  const boxes: EyeBox[] = [eyeBox(), eyeBox()];
  const headNow: Head = { roll: 0, yaw: 0, pitch: 0, spread: 0 };
  const faceNow = { pose: IDENT, own: 0, head: headNow };
  const gazeNow: Gaze = { yaw: 0, pitch: 0, roll: 0 };
  const lookNow: Look = { ...NO_LOOK };
  const lookTo: Look = { ...NO_LOOK };
  const glide = new Glide();
  const actSig = new Float64Array(7).fill(NaN);
  const faceSig = new Float64Array(20).fill(NaN);
  const rigSig = new Float64Array(22).fill(NaN);
  let sAct!: Slot;
  let sUp!: Slot;
  let sAlpha!: Slot;
  let sHost!: Slot;
  let sBreathe!: Slot;
  let sRects: Slot[] = [];
  let wraps: Element[] = [];
  let hybrid = false;
  let jsPhase = true;
  let seated = false;
  let unwarm: (() => void) | null = null;
  let pendingWake = false;
  let bodyMs = breathAt;
  let eyeMs = blinkAt;
  let amp = hoverMode ? 0 : 1;
  let ampFrom = 0;
  let ampTo = hoverMode ? 0 : 1;
  let ampAt = 0;
  let shakeFrom = 0;
  let shakeTo = 0;
  let shakeAt = 0;
  let shakeCurve = MORPH_OUT;
  let shakeHeld = 0;
  let entranceAt = -1;
  let sigBreathe = NaN;
  let sigShakeX = NaN;
  let sigShakeY = NaN;
  let eyeBlink = 1000;
  let ticking = false;
  let awake = false;
  let blinkTimer: ReturnType<typeof setTimeout> | undefined;
  let blinkUntil = 0;
  let blinkDue = 0;

  let clock = 0;
  let last = 0;
  let cuedTo = -1e-6;
  let quietAt = 0;
  let restId: StateId = "idle";
  let restLoop = false;
  let driftOnly = false;
  let skipped = 0;
  let exprUntil = 0;
  let exprPose: Pose | null = null;
  let stillId: StateId = "idle";

  let following = false;
  let pointer: { x: number; y: number } | null = null;
  let aiming = false;
  let aimX = NaN;
  let aimY = NaN;
  const origin: Origin = { x: 0, y: 0, size: 1, view: 0 };
  const aimAt: Point = { x: 0, y: 0 };
  let gain = 1;
  let measured = false;
  let stale = true;
  let gainStale = true;
  let detach: (() => void) | null = null;

  const mk = <K extends keyof SVGElementTagNameMap>(tag: K) => doc.createElementNS(SVG_NS, tag);

  /** The seeded eyes as rig boxes, the rest frame the static render already shows. */
  function seat(): void {
    for (let i = 0; i < 2; i++) {
      const b = boxes[i]!;
      const s = L.eyes[i]!;
      b.cx = s.cx;
      b.cy = s.cy;
      b.rx = s.rx;
      b.ry = s.ry;
      b.rot = s.rot;
      b.a = 1;
      b.b = 0;
      b.c = 0;
      b.d = 1;
    }
    corr.gaze = 1;
    corr.shrink = 1;
  }

  function snapshot(el: Element, attrs: string[]): void {
    const was = attrs.map((a) => el.getAttribute(a));
    undo.push(() => attrs.forEach((a, i) => (was[i] === null ? el.removeAttribute(a) : el.setAttribute(a, was[i]!))));
  }

  /**
   * One eye's rect: its shape centred on the origin, and one `matrix()` that
   * turns it by the head's frame and its own lean and puts it in place, as
   * bloub drew a capsule under its tangent frame. Each value is rounded and
   * compared as a number first, so a rect that has not moved costs no strings
   * and no attribute write; a turn that keeps the shape writes the transform
   * alone.
   */
  function writeRig(rect: Element, i: number, b: EyeBox): boolean {
    const o = i * 11;
    const vw = q(2 * b.rx, 1000);
    const vh = q(2 * b.ry, 1000);
    const vr = q(Math.min(b.rx, b.ry), 1000);
    let changed = false;
    if (rigSig[o] !== vw || rigSig[o + 1] !== vh) {
      rigSig[o] = vw;
      rigSig[o + 1] = vh;
      rect.setAttribute("x", String(-vw / 2000));
      rect.setAttribute("y", String(-vh / 2000));
      rect.setAttribute("width", String(vw / 1000));
      rect.setAttribute("height", String(vh / 1000));
      changed = true;
    }
    if (rigSig[o + 2] !== vr) {
      rigSig[o + 2] = vr;
      const r = String(vr / 1000);
      rect.setAttribute("rx", r);
      rect.setAttribute("ry", r);
      changed = true;
    }
    const t = (b.rot * Math.PI) / 180;
    const ct = Math.cos(t);
    const st = Math.sin(t);
    const m0 = q(b.a * ct + b.c * st, 10000);
    const blink = eyeBlink / 1000;
    const m1 = q((b.b * ct + b.d * st) * blink, 10000);
    const m2 = q(-b.a * st + b.c * ct, 10000);
    const m3 = q((-b.b * st + b.d * ct) * blink, 10000);
    const e = q(b.cx, 1000);
    const f = q(b.cy, 1000);
    if (
      stamp(rigSig, o + 3, m0) |
      stamp(rigSig, o + 4, m1) |
      stamp(rigSig, o + 5, m2) |
      stamp(rigSig, o + 6, m3) |
      stamp(rigSig, o + 7, e) |
      stamp(rigSig, o + 8, f)
    ) {
      sRects[i]!.set(`matrix(${m0 / 10000} ${m1 / 10000} ${m2 / 10000} ${m3 / 10000} ${e / 1000} ${f / 1000})`);
      changed = true;
    }
    return changed;
  }

  function entrance(): number {
    const p = (clock - entranceAt) / ENTRANCE;
    return entranceAt < 0 || p >= 1 ? 1 : 1 - 0.94 * (1 - Math.abs(2 * p - 1));
  }

  function ampNow(): number {
    const p = (clock - ampAt) / AMP_RAMP;
    return p >= 1 ? ampTo : ampFrom + (ampTo - ampFrom) * EASE_OUT(p < 0 ? 0 : p);
  }

  function shakeNow(): number {
    const p = (clock - shakeAt) / (shakeCurve.ms / 1000);
    return p >= 1 ? shakeTo : shakeFrom + (shakeTo - shakeFrom) * shakeCurve.ease(p < 0 ? 0 : p);
  }

  const blinking = () => eyeMs < blinkUntil;

  const shakeSettled = () => shakeHeld > 0 || (shakeTo === 0 && clock >= shakeAt + shakeCurve.ms / 1000);

  /** A settled tremor is the stylesheet's (`@keyframes mo-shake`, same stops), so the loop can park. */
  function holdShake(): void {
    if (shakeHeld || shakeTo === 0 || shakeNow() !== shakeTo) return;
    shakeHeld = shakeTo;
    sHost.set(null);
    sigShakeX = sigShakeY = 0;
    put(svg, "--mo-shake", String(shakeHeld));
    svg.setAttribute("data-mo-shake", "");
  }

  /**
   * In hybrid mode the lid is computed only while a blink lasts: the one a
   * timer woke the engine for, or one that comes up while it is awake anyway.
   */
  function idleEval(): void {
    if (hoverMode) amp = ampNow();
    if (!hybrid) return idleLoops(bodyMs, eyeMs, amp, idle);
    if (ticking && !blinking() && lid(eyeMs) < 1) blinkUntil = nextBlink(eyeMs).end;
    if (blinking()) idleLoops(bodyMs, eyeMs, amp, idle);
    else idle.blink = 1;
  }

  /**
   * Writes what the tremor moved, and in the modes without a compositor
   * stylesheet, the breath too. The blink squashes the group under `.mo-eye`,
   * about its box's centre, so it closes the drawn eye on screen's vertical, as
   * bloub's did, whatever the head did to it. Hybrid mode keeps the breath on
   * the stylesheet and folds the blink and the entrance cue into the rects.
   */
  function idleWrite(): void {
    if (!jsPhase && !blinking()) return;
    if (!hybrid) {
      const b = q(idle.breathe, 10000);
      if (b !== sigBreathe) {
        sigBreathe = b;
        sBreathe.set(b === 10000 ? null : `scale(1 ${b / 10000})`);
      }
    }
    const sh = shakeNow();
    if (!shakeHeld && (sh !== 0 || sigShakeX !== 0 || sigShakeY !== 0)) {
      idleShake(bodyMs, sh, idle);
      const hx = q(idle.shakeX, 1000);
      const hy = q(idle.shakeY, 1000);
      if (hx !== sigShakeX || hy !== sigShakeY) {
        sigShakeX = hx;
        sigShakeY = hy;
        sHost.set(hx || hy ? `translate(${hx / 1000} ${hy / 1000})` : null);
      }
    }
    const k = q(Math.min(idle.blink, entrance()), 1000);
    if (k !== eyeBlink) {
      eyeBlink = k;
      rects.forEach((rect, i) => writeRig(rect, i, boxes[i]!));
    }
  }

  /**
   * Upgrades a plain `parts()` render in place: the server's body and eyes
   * groups move under the wrappers `animate: "always"` would have emitted, so
   * the page ships the small markup once and nothing is drawn twice. Returns
   * null for any other shape.
   */
  function wrapStatic(): Element | null {
    const all = Array.from(svg.children);
    const [body, eyes, ...rest] = all.slice(all[0]?.tagName === "path" ? 1 : 0);
    if (!eyes || rest.length || body!.tagName !== "g" || eyes.tagName !== "g" || eyes.children.length !== 2) return null;
    const g = (cls: string) => {
      const el = mk("g");
      el.setAttribute("class", cls);
      return el;
    };
    const r2 = (v: number) => Math.round(v * 100) / 100;
    const root = g(rootClass("always"));
    const breathe = g("mo-breathe");
    const bob = g("mo-bob");
    const anchor = all[all.indexOf(eyes) + 1] ?? null;
    const paths = Array.from(eyes.children);
    const wrappers = paths.map((path, i) => {
      const e = L.eyes[i]!;
      const eye = g("mo-eye");
      eye.setAttribute("style", `--mo-wrap:${i ? 1 : -1};--mo-lean:${r2(e.rot)};transform-origin:${r2(e.cx)}px ${r2(e.cy)}px`);
      eye.appendChild(mk("g")).appendChild(path);
      return eye;
    });
    snapshot(eyes, ["class"]);
    eyes.setAttribute("class", "mo-eyes");
    wrappers.forEach((eye) => eyes.appendChild(eye));
    bob.append(body!, eyes);
    breathe.appendChild(bob);
    root.appendChild(breathe);
    svg.insertBefore(root, anchor);
    undo.push(() => {
      paths.forEach((path, i) => {
        eyes.appendChild(path);
        wrappers[i]!.remove();
      });
      root.remove();
      svg.insertBefore(body!, anchor);
      svg.insertBefore(eyes, anchor);
    });
    const vars = motionVars(resolve(name, base).t);
    for (const k in vars) svg.style.setProperty(k, vars[k]!);
    return breathe;
  }

  function adoptBody(): void {
    bob = breathe.firstElementChild!;
    kids = Array.from(bob.children);
    bodyG = kids[0]!;
    snapshot(bodyG, ["fill"]);
    restingFill = bodyG.getAttribute("fill") ?? palette.head!;
    svg.style.setProperty("--mo-head", restingFill);
    svg.style.setProperty("--mo-eye", palette.eye!);
  }

  function build(): void {
    if (built) return;
    built = true;
    snapshot(svg, ["style", "class", "viewBox", "overflow", "data-mo-js", "data-mo-live", "data-mo-shake", "data-mo-asleep", "data-mo-breath"]);
    let found = svg.querySelector(".mo-breathe") ?? wrapStatic();
    if (!found) {
      const statics = Array.from(svg.children);
      for (const el of statics) {
        snapshot(el, ["display"]);
        el.setAttribute("display", "none");
      }
      const p = parts(name, { ...base, animate: base.animate ?? "always" });
      if (p.bg) {
        const plate = mk("path");
        plate.setAttribute("d", p.bg.d);
        plate.setAttribute("fill", p.bg.fill);
        svg.insertBefore(plate, svg.firstChild);
        added.push(plate);
      }
      const root = mk("g");
      root.setAttribute("class", p.cls ?? "");
      root.innerHTML = p.inner;
      svg.appendChild(root);
      added.push(root);
      for (const k in p.vars) svg.style.setProperty(k, p.vars[k]!);
      found = root.querySelector(".mo-breathe")!;
    }
    breathe = found;
    host = breathe.parentNode as SVGElement;
    snapshot(host, ["style", "class"]);

    for (const el of [svg, host]) {
      for (const k of POSE_VARS) el.style.removeProperty(k);
      const cls = el.getAttribute("class");
      if (cls && /\bmo-expr\b/.test(cls)) el.setAttribute("class", cls.replace(/\s*\bmo-expr\b/, ""));
    }
    adoptBody();
    if (!svg.hasAttribute("viewBox")) svg.setAttribute("viewBox", "0 0 100 100");
    svg.setAttribute("overflow", "visible");
    // The stylesheet's own idle (saccade, bob, its blink) stands down for good
    // under the engine: what it runs at rest is the engine's breath.
    if (!reduced) svg.setAttribute("data-mo-live", "");
    hybrid = !hoverMode && !reduced && typeof breathe.getAnimations === "function";
    jsPhase = !hybrid;
    if (!reduced && jsPhase) svg.setAttribute("data-mo-js", "");
    if (hybrid && svg.getAttribute("data-mo-breath") !== "host") svg.setAttribute("data-mo-breath", "root");
    svg.style.setProperty("--mo-lag", `${-Math.round(breathAt)}ms`);
    for (const el of [host, breathe]) snapshot(el, ["transform"]);

    eyesG = breathe.querySelector(".mo-eyes")!;
    snapshot(eyesG, ["style", "opacity", "transform"]);
    upG = mk("g");
    while (eyesG.firstChild) upG.appendChild(eyesG.firstChild);
    eyesG.appendChild(upG);
    eyeEls = Array.from(breathe.querySelectorAll(".mo-eye"));
    wraps = eyeEls.map((eye) => eye.firstElementChild!);
    sRects = [];
    rects = eyeEls.map((eye) => {
      snapshot(eye, ["style"]);
      const wrap = eye.firstElementChild!;
      snapshot(wrap, ["transform"]);
      const first = wrap.firstElementChild!;
      const mine = first.tagName === "rect";
      const rect = mine ? (first as Rect) : mk("rect");
      if (mine) snapshot(rect, RECT_ATTRS);
      else {
        wrap.replaceChild(rect, first);
        swaps.push([wrap, rect, first]);
      }
      rect.removeAttribute("transform");
      sRects.push(put.slot(rect, "transform"));
      return rect;
    });
    rects.forEach((rect, i) => writeRig(rect, i, { ...L.eyes[i]!, a: 1, b: 0, c: 0, d: 1 }));

    snapshot(bob, ["transform"]);
    if (hoverMode && !reduced) {
      const aim = (to: number) => (ev: Event) => {
        if ((ev as PointerEvent).pointerType === "touch") return;
        ampFrom = ampNow();
        ampTo = to;
        ampAt = clock;
        wake();
      };
      const enter = aim(1);
      const leave = aim(0);
      host.addEventListener("pointerenter", enter, { passive: true });
      host.addEventListener("pointerleave", leave, { passive: true });
      undo.push(() => {
        host.removeEventListener("pointerenter", enter);
        host.removeEventListener("pointerleave", leave);
      });
    }
    snapshot(eyesG, ["fill"]);
    figure = mk("g");
    figure.setAttribute("data-mo-figure", "");
    actG = mk("g");
    actG.setAttribute("class", "mo-act");
    const back = mk("g");
    const front = mk("g");
    const defs = mk("defs");
    const headG = mk("g");
    headG.setAttribute("data-mo-head", "");
    headG.appendChild(actG);
    figure.append(defs, back, headG, front);
    kids.forEach((k) => actG.appendChild(k));
    bob.appendChild(figure);
    decorHost = { back, front, defs, head: headG };
    sAct = put.slot(actG, "transform");
    sUp = put.slot(upG, "transform");
    sAlpha = put.slot(eyesG, "opacity");
    sHost = put.slot(host, "transform");
    sBreathe = put.slot(breathe, "transform");
  }

  function drawDecor(frames: DecorFrame[]): boolean {
    if (!decor) {
      if (!decorModule) return false;
      decor = decorModule.createDecor(decorHost, L, palette as DecorPalette, Math.random().toString(36).slice(2), name);
    }
    return decor.update(frames);
  }

  function fetchDecor(): void {
    void loadDecor().then(() => {
      if (dead || !decorModule) return;
      if (reduced) still();
      else if (drawDecor(tl.decorFrames(clock, decorNow)) || awake || ticking) wake();
    });
  }

  /**
   * Draws the act and the eyes. Each half is skipped, number for number, when
   * what it is a function of is what it was drawn from last time.
   */
  function paint(act: Act, e: Eyes, g: Gaze): boolean {
    let changed = false;
    if (
      stamp(actSig, 0, act.x) |
      stamp(actSig, 1, act.y) |
      stamp(actSig, 2, act.rot) |
      stamp(actSig, 3, act.s) |
      stamp(actSig, 4, act.sx) |
      stamp(actSig, 5, act.sy) |
      stamp(actSig, 6, act.upright)
    ) {
      changed = sAct.set(actTransform(act, R, bx, by));
      changed = sUp.set(uprightTransform(act, bx, by) || null) || changed;
    }
    const turn = act.rot * act.upright;
    const p = e.pose;
    const f = faceSig;
    if (
      stamp(f, 0, e.alpha) |
      stamp(f, 1, p.esx) |
      stamp(f, 2, p.esy) |
      stamp(f, 3, p.tilt) |
      stamp(f, 4, p.edy) |
      stamp(f, 5, p.edx) |
      stamp(f, 6, p.esx2) |
      stamp(f, 7, p.esy2) |
      stamp(f, 8, p.tilt2) |
      stamp(f, 9, p.edy2) |
      stamp(f, 10, p.epx) |
      stamp(f, 11, p.lock) |
      stamp(f, 12, e.own) |
      stamp(f, 13, e.head.spread) |
      stamp(f, 14, g.yaw) |
      stamp(f, 15, g.pitch) |
      stamp(f, 16, g.roll) |
      stamp(f, 17, turn)
    ) {
      changed = sAlpha.set(e.alpha >= 1 ? null : r3(e.alpha)) || changed;
      if (e.alpha <= 0) return changed;
      headNow.spread = e.head.spread;
      faceNow.pose = p;
      faceNow.own = e.own;
      // Until the outline tables exist, a rest frame keeps the static render's
      // own eyes; the fit that may trim them runs once the tables are warm.
      seated = !prepared(L) && atRest(e, g, turn);
      if (seated) seat();
      else {
        faceEyes(L, faceNow, turn, rest);
        settleEyes(L, rest, g, turn, boxes, corr);
      }
      changed = writeRig(rects[0]!, 0, boxes[0]!) || changed;
      changed = writeRig(rects[1]!, 1, boxes[1]!) || changed;
    }
    return changed;
  }

  function warmed(): void {
    unwarm = null;
    if (dead || !seated) return;
    faceSig.fill(NaN);
    if (!ticking) paint(actNow, eyesNow, gazeNow);
  }

  function still(): void {
    build();
    const c = CHOREO[stillId];
    const e = expressed(c, c.eyes(c.still), exprPose);
    gazeNow.yaw = e.head.yaw;
    gazeNow.pitch = e.head.pitch;
    gazeNow.roll = e.head.roll;
    paint(c.act(c.still), e, gazeNow);
    drawDecor([{ state: stillId, local: c.still, weight: 1 }]);
  }

  /**
   * Points the gaze glide where the pointer asks, or hands it back to the
   * state's own when there is no pointer to look at. Retargets only when the
   * ask moved; whether the glide is still going.
   */
  function aim(now: number): boolean {
    const on = following && !!pointer && measured;
    if (!on) {
      if (aiming) {
        aiming = false;
        glide.retarget(NO_LOOK, now, true);
      }
    } else {
      const { x: nx, y: ny } = pointerAim(pointer!, origin, aimAt);
      if (!aiming || nx !== aimX || ny !== aimY) {
        aiming = true;
        aimX = nx;
        aimY = ny;
        glide.retarget(followLook(nx, ny, gain, lookTo), now, false);
      }
    }
    return !glide.settled(now);
  }

  function frame(now: number): boolean {
    const id = tl.state(now);
    const c = CHOREO[id];
    const busy = aim(now);
    const look = glide.sample(now, lookNow);
    const act = tl.sample(now, actNow);
    const e = tl.eyes(now, eyesNow);
    const frames = tl.decorFrames(now, decorNow);

    // bloub's idle life: the head wanders and the body floats, unless the
    // state owns its liveliness, and a pointer holding the gaze stills the
    // wander. How much a state lives is weighed across a state change on the
    // curve the change itself takes, so handing over never cuts the drift.
    let lively = 0;
    for (const f of frames) if (!CHOREO[f.state].ownsLiveliness) lively += f.weight;
    const alive = e.alpha > 0.01;
    const glance = lively * lively * (3 - 2 * lively);
    idleDrift(eyeMs + wanderAt, alive ? glance * look.wander * amp : 0, lively * amp, idle);
    act.x += idle.x;
    act.y += idle.y;
    const h = e.head;
    const kept = c.ownsGaze ? 0 : 1;
    gazeNow.yaw = h.yaw + (look.yaw - h.yaw * kept) * look.mix + idle.gaze.yaw;
    gazeNow.pitch = h.pitch + (look.pitch - h.pitch * kept) * look.mix + idle.gaze.pitch;
    gazeNow.roll = h.roll + idle.gaze.roll;

    const changed = paint(act, e, gazeNow);

    const cue = tl.blinkCue(cuedTo, now);
    cuedTo = now;
    if (cue !== null) entranceAt = now;

    const drawn = drawDecor(frames);
    driftOnly = !busy && !drawn && frames.length === 1 && isStatic(id) && settledOn(id, now);

    const moving = !isStatic(id) || (lively > 0 && amp > 0);
    const animating = tl.next(now) < Infinity ? moving || id !== restId : moving && restLoop;
    return changed || busy || drawn || animating;
  }

  /** No hand-off is coming, or the next is a looped static state restarting on its own pose. */
  const settledOn = (id: StateId, now: number): boolean => tl.next(now) === Infinity || (restLoop && id === restId);

  const holding = (): boolean => (((eyeMs + wanderAt) / 1000) % FIXATION) >= SACCADE;

  /** Nothing but the idle drift would change on this refresh, so it can be left undrawn: the motion is a function of the clock alone. */
  function drifting(): boolean {
    return (
      driftOnly &&
      idle.blink === 1 &&
      !blinking() &&
      shakeSettled() &&
      entrance() === 1 &&
      clock >= exprUntil &&
      clock >= ampAt + AMP_RAMP &&
      holding()
    );
  }

  function tick(ms: number): void {
    const dt = frameDt(last, ms);
    last = ms;
    clock += dt;
    eyeMs += dt * 1000;
    bodyMs += dt * 1000;
    idleEval();
    if (awake && drifting() && ++skipped < DRIFT_EVERY) return;
    skipped = 0;
    if (awake) {
      if (frame(clock)) quietAt = 0;
      else if (!quietAt) quietAt = ms;
      else if (ms - quietAt > QUIET * 1000) awake = false;
    }
    holdShake();
    if (!awake && hybrid && shakeSettled() && entrance() === 1 && !blinking() && nextBlink(eyeMs).start - eyeMs > 400) {
      giveBack();
      halt();
      return;
    }
    idleWrite();
    if (!awake && hoverMode && ampTo === 0 && clock >= ampAt + AMP_RAMP && shakeSettled() && entrance() === 1) halt();
  }

  const wallNow = (): number => view.performance?.now?.() ?? Date.now();

  function clearBlink(): void {
    if (view.clearTimeout) view.clearTimeout(blinkTimer);
    else clearTimeout(blinkTimer);
  }

  /** A parked hybrid engine sleeps to the next blink's shared window, which delays the blink and never advances it. */
  function armBlink(): void {
    clearBlink();
    if (!hybrid || dead || paused || reduced || !sight || ticking) return;
    const now = wallNow();
    blinkDue = nextBlink(eyeMs).start;
    const fire = blinkSlot(view, now + (blinkDue - eyeMs), (seeds.blinkPhase / seeds.blink) * JITTER_MS);
    const delay = fire - now;
    blinkTimer = (view.setTimeout ? view.setTimeout(blinkWake, delay) : setTimeout(blinkWake, delay)) as ReturnType<typeof setTimeout>;
  }

  /** Every way out of the parked state clears the timer; the eye clock lands on the due blink, whatever the window delayed it by. */
  function blinkWake(): void {
    eyeMs = blinkDue;
    blinkUntil = nextBlink(eyeMs).end;
    start();
  }

  function halt(): void {
    awake = false;
    if (ticking) {
      ticking = false;
      last = 0;
      stopFrames(view, tick);
    }
    armBlink();
  }

  function start(): void {
    if (dead || paused || reduced || !sight || ticking) return;
    clearBlink();
    ticking = true;
    last = 0;
    startFrames(view, tick);
  }

  /** The frame loop starts writing the morphs; the stylesheet keeps the breath. */
  function takeOver(): void {
    if (jsPhase) return;
    jsPhase = true;
    svg.setAttribute("data-mo-js", "");
  }

  /** And back: the loop's tremor and entrance fold are cleared, the stylesheet never stopped. */
  function giveBack(): void {
    if (eyeBlink !== 1000) {
      eyeBlink = 1000;
      rects.forEach((rect, i) => writeRig(rect, i, boxes[i]!));
    }
    if (!jsPhase) return;
    sHost.set(null);
    sigShakeX = sigShakeY = NaN;
    svg.removeAttribute("data-mo-js");
    jsPhase = false;
  }

  function wake(): void {
    driftOnly = false;
    if (dead || paused || reduced) return;
    if (!sight) {
      pendingWake = true;
      return;
    }
    if (hybrid) takeOver();
    quietAt = 0;
    awake = true;
    start();
  }

  /** The eyes' midpoint as a fraction of the svg's box, where a look starts. */
  function eyesAt(): [number, number] {
    const vb = (svg.getAttribute("viewBox") ?? "").split(/[\s,]+/).map(Number);
    if (!sized(vb) || !L.eyes.length) return [0.5, 0.5];
    let ex = 0;
    let ey = 0;
    for (const e of L.eyes) {
      ex += e.cx / L.eyes.length;
      ey += e.cy / L.eyes.length;
    }
    return [(ex - vb[0]!) / vb[2]!, (ey - vb[1]!) / vb[3]!];
  }

  function measure(): void {
    const r = svg.getBoundingClientRect();
    const [fx, fy] = eyesAt();
    origin.x = r.left + r.width * fx;
    origin.y = r.top + r.height * fy;
    origin.size = Math.max(r.width, r.height);
    origin.view = Math.hypot(view.innerWidth || 0, view.innerHeight || 0);
    measured = r.width > 0 && r.height > 0;
    if (gainStale) gain = (parseFloat(view.getComputedStyle(eyesG).getPropertyValue("--mo-track-travel")) || TRAVEL) / TRAVEL;
    stale = gainStale = false;
  }

  /**
   * Geometry only matters while a pointer is there to aim at. A scroll with no
   * pointer (every touch screen, which never reports one) marks it stale and
   * nothing else: no layout read, no wake. The next pointer move measures.
   */
  const remeasure = () => {
    if (!sight || !pointer) return;
    readNextFrame(view, measure);
    wake();
  };
  const onScroll = () => {
    stale = true;
    remeasure();
  };
  const onGeom = () => {
    stale = gainStale = true;
    remeasure();
  };

  /** The stylesheet's breath stops with the loop: stopped, or out of sight. */
  function sleepSync(): void {
    if (built) put(svg, "data-mo-asleep", paused || !sight ? "" : null);
  }

  function resume(): void {
    paused = false;
    sleepSync();
  }

  /**
   * Off screen, or in a hidden tab, the instance leaves the frame loop and its
   * clock stops with it: the timeline resumes from the frame it froze on, with
   * a first tick of zero seconds, so nothing restarts and nothing jumps. The
   * DOM keeps that last frame. Commands issued meanwhile are stamped with the
   * frozen time and play out on return with their normal morphs.
   */
  function sightChange(visible: boolean): void {
    sight = visible;
    sleepSync();
    if (!visible) return halt();
    if (following) stale = true;
    if (following && pointer) readNextFrame(view, measure);
    if (!hybrid || jsPhase || (following && pointer) || pendingWake) {
      pendingWake = false;
      wake();
    }
    armBlink();
  }

  function release(): void {
    detach?.();
    detach = null;
    cancelRead(view, measure);
    following = false;
    pointer = null;
    measured = false;
    stale = gainStale = true;
  }

  const at = { x: 0, y: 0 };

  function moveTo(x: number, y: number): void {
    at.x = x;
    at.y = y;
    pointer = at;
    if (stale) readNextFrame(view, measure);
    wake();
  }

  function leave(): void {
    pointer = null;
    wake();
  }

  /** A follower of one element: its own pointer listeners, the window's shared geometry. */
  function attachTo(target: Element): () => void {
    const onMove = (ev: Event) => moveTo((ev as PointerEvent).clientX, (ev as PointerEvent).clientY);
    const onLift = (ev: Event) => {
      if ((ev as PointerEvent).pointerType !== "mouse") leave();
    };
    const quiet = { passive: true } as const;
    target.addEventListener("pointermove", onMove, quiet);
    target.addEventListener("pointerdown", onMove, quiet);
    target.addEventListener("pointerup", onLift, quiet);
    target.addEventListener("pointercancel", onLift, quiet);
    target.addEventListener("pointerleave", leave, quiet);
    const geometry = watchPointer(view, { el: svg, move() {}, leave() {}, scroll: onScroll, resize: onGeom });
    return () => {
      target.removeEventListener("pointermove", onMove);
      target.removeEventListener("pointerdown", onMove);
      target.removeEventListener("pointerup", onLift);
      target.removeEventListener("pointercancel", onLift);
      target.removeEventListener("pointerleave", leave);
      geometry();
    };
  }

  function attach(target: Element | "window"): void {
    release();
    detach =
      target === "window"
        ? watchPointer(view, { el: svg, move: moveTo, leave, scroll: onScroll, resize: onGeom })
        : attachTo(target);
    following = true;
    onGeom();
  }

  function paintExpression(e: Expression | null): void {
    const tint = e?.tint?.(palette, e.p);
    const fill = tint?.head ?? restingFill;
    const eye = tint?.eye ?? palette.eye!;
    put(svg, "--mo-head", fill);
    put(svg, "--mo-eye", eye);
    put(bodyG, "fill", fill);
    put(eyesG, "fill", eye);
  }

  function express(next: string | null, instant = false): void {
    if (next !== null && !has(ALIASES, next) && !resolveExpression(next)) return;
    const e: Expression | null = next === null ? null : resolveExpression(next);
    exprPose = e?.p ?? null;
    build();
    put(svg, "--mo-bdy", e && e.p.bdy ? String(e.p.bdy) : null);
    shakeFrom = instant ? (e?.p.shake ?? 0) : shakeNow();
    if (shakeHeld) {
      shakeHeld = 0;
      svg.removeAttribute("data-mo-shake");
      put(svg, "--mo-shake", null);
    }
    shakeTo = e?.p.shake ?? 0;
    shakeAt = clock;
    exprUntil = instant ? 0 : clock + EXPRESSION_MORPH;
    shakeCurve = e ? MORPH_IN : MORPH_OUT;
    paintExpression(e);
    if (reduced) still();
    else if (instant) {
      tl.express(exprPose, -1);
      frame(0);
      holdShake();
    } else {
      tl.release(clock);
      tl.express(exprPose, clock);
      wake();
    }
  }

  if (!reduced) {
    build();
    idleEval();
    frame(0);
    idleWrite();
    if (!prepared(L)) unwarm = warm(view, L, warmed);
  }
  if (initial) express(initial, true);
  if (!decorModule) {
    if (view.requestIdleCallback) view.requestIdleCallback(fetchDecor, { timeout: 2000 });
    else setTimeout(fetchDecor, 200);
  }
  if (!reduced) {
    unwatch = watchSight(view, svg, sightChange);
    if (!hoverMode && !hybrid) start();
    else armBlink();
  }

  const handle: EngineHandle = {
    states: Object.keys(CHOREO),
    expressions: Object.keys(ALIASES),
    play(asked, given) {
      const state = current(asked);
      const o = given?.rest ? { ...given, rest: current(given.rest) } : given;
      for (const id of [state, o?.rest ?? state]) if (!has(CHOREO, id)) throw new Error(`mountLive: unknown state "${id}"`);
      if (dead) return;
      const id = state as StateId;
      if (!decorModule) fetchDecor();
      if (reduced) {
        stillId = id;
        still();
        return;
      }
      resume();
      const looped = !!o?.loop;
      const next = (o?.rest as StateId | undefined) ?? (looped ? id : restId);
      restLoop = looped ? true : next === restId && restLoop;
      restId = next;
      cuedTo = clock - 1e-6;
      tl.release(clock);
      tl.play(id, clock, o as PlayOptions);
      wake();
    },
    loop(state) {
      handle.play(state, { loop: true });
    },
    setExpression(next) {
      if (dead) return;
      resume();
      express(next);
    },
    stop() {
      paused = true;
      sleepSync();
      halt();
    },
    follow(target = "window") {
      if (dead) return;
      if (target === false) {
        release();
        wake();
      } else if (!reduced) {
        resume();
        attach(target);
      }
    },
    destroy() {
      if (dead) return;
      dead = true;
      unwatch?.();
      unwarm?.();
      unwarm = null;
      halt();
      release();
      if (!built) return;
      decor?.destroy();
      for (const [eye, g, path] of swaps) eye.replaceChild(path, g);
      swaps = [];
      while (upG.firstChild) eyesG.appendChild(upG.firstChild);
      upG.remove();
      kids.forEach((k) => bob.appendChild(k));
      figure.remove();
      for (const el of added) el.remove();
      for (const fn of undo.reverse()) fn();
    },
  };
  return handle;
}
