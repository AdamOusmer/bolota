# Changelog

What changed, and (where it matters) what it costs to upgrade.

The thing this file exists to state clearly is churn. A face is derived from a
name, so anything that moves the seed to look mapping changes faces that are
already in production, and no other release note in a package like this one is
as important. Releases that move it say so first.

The mapping is frozen per **generation**. bolota renders gen2, and a
generation change ships as a major, never as a patch.

## 0.4.0

Body colors now use a gradient by default. Seeds keep their original shape,
eyes and base palette. Pass `{ plain: true }` to keep the previous solid SVG
output for icons and drawings. Use the same option for the static render and
the live engine. Non-hex paint values pass through unchanged.

## 0.3.0

No face changes. The live engine takes open-bot-avatar's motion (MIT, see
LICENSE): its ribbon animation, its idle look, its gaze pursuit and three
agent states. `orbit` and `working` are retired.

### Changed

- **Ribbons replace the stroked rings and trails** of `play`, `swirl` and
  `comet`: filled pieces that taper from tail to head on tilted hoops round the
  body, split where they pass behind it, in bolota's seeded ring colours.
  Ribbons are seeded by the name, so one name always draws the same ones.
- **The idle look holds, then glances.** The head's slow sine drift is
  replaced by fixations every 1.9 s reached in a 0.16 s eased saccade, centred
  40% of the time.
- **The gaze eases toward the pointer every frame** instead of restarting an
  80 ms curve on each move, and its hold fades in and out over 0.3 s. The look
  starts at the eyes, not the box centre, and saturates softly about one
  avatar away. A pointer now holds the gaze on every state, not only the
  resting ones; `done` adds it to its own turn.
- **Followers share one set of window listeners.** Every `follow()` on a
  window used to add its own pointer, scroll and resize listeners and its own
  ResizeObserver; now one set and one observer serve them all, attached with
  the first follower and released with the last, on the same shared registry
  as the frame loop.
- **Pen and finger are followed while down** and released on lift, cancel,
  window blur or leaving the window. A touch scroll cancels the pointer, so
  0.2.8's scroll saving holds.
- **`orbit` and `working` are retired.** `play("orbit")` plays `done`,
  `play("working")` plays `swirl`, and the `orbit` sequence runs `done`.
  Neither is listed in `engineStates()` any more.

### Added

- **States `waiting`, `blocked` and `done`.** `waiting` leans aside with slit
  eyes and sighs; `blocked` turns the body into an exclamation mark that jumps
  and shakes; `done` celebrates in a cage of ribbons while the head turns all
  the way round three times, the face fading as it turns away, then rests.

## 0.2.8

No face changes. A live bolota does nothing on scroll unless a pointer is
present.

`follow()` re-measured the bolota (`getBoundingClientRect` plus the
`--mo-track-travel` style read) and woke its frame loop on every scroll event,
pointer or not. Touch screens never report a pointer, so a phone scrolling
past followers paid a layout read and a frame per bolota for nothing. 24
followers during a 2 s scroll with no pointer: 351 rect reads before, 0 after
(rAF callbacks 19 to 6).

### Changed

- **A scroll only marks geometry stale.** The follower measures and wakes its
  frame loop on scroll only when a pointer is present; otherwise it waits for
  the next pointer move.
- **The first measure happens on the first pointer move,** not at `follow()`.
  `--mo-track-travel` is read on resize and attach only.

## 0.2.7

No face changes. Live bolotas stop repainting on WebKit's main thread at rest.

WebKit composites a transform animation on the outer `<svg>` but not on an
element inside it, where it repaints the whole image on the main thread every
frame. 24 live bolotas in the iOS 27.2 simulator: 15% of the page process's
CPU at rest before, 4% after (static svgs: 2%); on a landing page with a
crowd, scroll hitches per flick went from 15 to 2.

### Changed

- **The live breath runs on the `<svg>` itself.** The engine marks the root
  `data-mo-breath="root"` and the stylesheet animates it there instead of on
  `.mo-breathe`; same 0.5% height, same pivot, same phase. The rule is
  `:where()`-scoped, so a page that animates the svg element itself keeps its
  own animation (and loses the breath). Hover mode is unchanged: its frame
  loop writes the breath, scaled by the hover amplitude. A host that already
  takes the breath (`data-mo-breath="host"`) is left alone.
- **The expression's body offset eases on `.mo-bob`.** `--mo-bdy` is no longer
  a transitioned channel on `.mo-root`; `.mo-bob` transitions the `translate`
  it computes. The inherited channel restyled every node of the bolota on
  every frame of every expression: two thirds of a live crowd's expression
  style time in Chrome.

## 0.2.6

No face changes. Mounting does the work of a mount, not of the first turn.

A crowd of 23 engines mounted together cost one 545 ms task on a phone-class
budget (Chromium, CPU throttled 6x): the body outline tables (1440 rays over
the traced path, per instance) were built inside the first frame, and the
hand-over from the stylesheet's breath and blink asked `getAnimations()`,
which flushes style, once per bolota.

### Changed

- **A held tremor runs on the stylesheet.** An engine wearing `excited` parks
  like any other; the frame loop runs the tremor only while its amplitude
  changes.
- **Blinks on one page gather into shared windows.** They fire on 1.6 s
  boundaries with a per-seed spread of up to 0.32 s, so between windows no
  engine runs and the frame loop sleeps; a blink is delayed by under a window
  and never advanced.
- **The eye fit starts from last frame's answer.** Under a head turn
  (`wander`, `follow`, the gestures) the search for how much turn and size the
  eyes keep no longer restarts from the whole range: it brackets around the
  previous frame's result. 6.9 to 4.2 fits per settle and 56 to 30 µs per
  engine per frame over 9,560 recorded `wander` frames; an eye lands at most
  0.024 viewbox units from the cold result, and always inside the body.
- **The stylesheet keeps the breath and blink while the engine animates.** The
  frame loop writes only what moves (eyes, act, shake, decor), so an awake
  engine no longer restyles the svg every frame or at each hand-over. Hosts
  may take the breath with `data-mo-breath="host"` on the svg.
- **The engine blinks on a timer.** At rest it is parked with no frame
  registered and runs no stylesheet animation inside the svg: a timer wakes it
  for each blink's 180 ms and it parks again. The breath is the one loop left
  on the stylesheet, and a host can take it.
- **Outline tables are built in idle time.** A mount queues its layout on one
  queue per window, drained in `requestIdleCallback` slices (one table per
  timeout on the window's own timer where it has none, as on iOS). A frame at rest meanwhile
  writes the seeded eyes the static render already shows, which is what the
  exact fit returns at rest on every seed measured (6000 of 6000). The first
  real turn before the tables exist builds them then, as before.
- **The hand-over reads the document timeline**, not the animations: the
  phase is the time since the stylesheet took the breath and blink, on the
  clock they run on. No style flush per wake.
- The same 23 mounts, same budget: 545 ms → 45 ms, in two tasks of 50 ms
  instead of one of 560. The 0.1.7 engine took 270 ms. On the page, the
  task after first paint went from 440 ms to 110 ms. Nothing moves
  differently once the tables exist; `motion.css` and the frame loop are
  untouched.
- **The rest-phase tremor loop stands down under the engine.** `mo-shake`,
  a 112 ms infinite transform loop on `.mo-root`, kept running at rest on
  every live bolota although the engine runs the tremor itself while it
  animates. At rest with 17 engines on a phone-class budget it alone was
  about a fifth of the main-thread time. `svg[data-mo-live] .mo-root` now
  has no animation.
- **The engine upgrades a plain static render in place.** A mount over
  `parts()` output without `animate` wraps the server's body and eyes groups
  into the motion structure (root, breath, bob, eye wrappers) instead of
  drawing a second figure, so a page sends the small markup once and nothing
  is drawn twice. `destroy()` puts the groups back where they were. Animated
  markup is still adopted as it is, and markup the engine does not recognise
  still gets its own figure beside it, the static copy hidden.
- **The quiet period is wall time.** The seconds before an engine hands back
  to the stylesheet were counted on the frame clock, which clamps each slow
  frame to `MAX_FRAME`, so at 6x throttle the quiet second measured 2 s and
  more. It now counts the frame timestamps, and the quiet period is a
  quarter second (was one). After a 300 ms morph an engine stays awake
  about 0.55 s instead of 2.5 s at 6x throttle, which keeps a crowd silent
  between morphs. On a fast display the engine hands back 0.75 s sooner.

## 0.2.3

No face changes. The live engine moves the way the 0.1 engine did again.
The 0.2 engine kept bloub's states but not its motion: the stylesheet's
saccades jumped the eyes several units in one frame, pointer-follow barely
moved them, large eyes froze, and the eyes could flick up and down when a
state or an expression changed. The motion model of 0.1.7 is now part of the
native engine, on 0.2's markup, timeline and frame loop.

### Changed

- **The eyes turn on a sphere again.** A head turn (a state's own, the idle
  wander and the pointer, as one yaw, pitch and roll) carries the seeded or
  posed eyes round a sphere the size of the head, foreshortens them at the
  side, and draws them back onto the real outline. This is bloub's
  `eyePoses`, applied to the seeded face.
- **Idle life is bloub's.** `wander` and the gestures get a slow head drift
  that never repeats, and the body floats a hair. Every state breathes and
  blinks on bloub's schedule, double blinks included. `idle` and `orbit` own
  their liveliness and hold still between blinks, as in 0.1.7. The
  stylesheet's saccade and bob no longer run under the engine. A resting
  engine still leaves the frame loop: `motion.css` carries its breath and
  blink (`mo-live-breathe`, `mo-live-blink`) until it next moves.
- **Pointer-follow is the 0.1.7 follow.** 35° sideways, 26° up and 45° down
  across the viewport. Each new pointer position is reached in 80 ms on CSS
  `ease`, and the gaze glides back over 240 ms when the pointer leaves or
  the state takes the face. `--mo-track-travel` now scales that reach, and 3
  (the default) is the full reach.
- **The eyes keep moving when they are large.** Containment no longer pulls
  the eyes back to their seeded rest places. When a turn asks for more room
  than the body has, the turn eases off, then a large eye shrinks a little so
  it keeps some of its movement. The correction moves smoothly with what was
  asked, so it never jumps between frames.
- **A state change never cuts the drift.** How much the face wanders is
  weighed across a state change on the curve the change itself takes.
- **Eyes stay on the head, not its ornaments.** The constraint uses the core
  outline and petals; a droplet's taper and a nub's bumps no longer count as
  room for an eye.
- The eye `rect` is drawn centred on the origin with one `matrix()`
  transform (head frame, lean and position). The blink is on the group above
  it, so it closes the eye along the screen's vertical, as bloub did.
- `@luzir/bolota/gaze.css` is no longer needed by the engine. It still
  ships, so existing imports keep resolving.
- `motion.css` grows by about 100 B gzip; the engine shrinks slightly.

## 0.2.2

No face changes. Less main-thread work per animated frame.

- Decor arcs come from a rotation recurrence and a coordinate text table, so
  a frame does no trig and no number formatting. Unchanged gradient and
  hidden-node writes are skipped.
- `motion.css` stands the CSS idle loops down only on the animated elements
  while the engine owns them, instead of on every descendant of the root.
- With the CPU throttled 6x, animated bolotas use 20 to 35% less main-thread
  time than 0.2.1. Ten orbiting bolotas hold 60 fps where 0.2.1 dropped
  frames.
- The lazy decor chunk grows to about 6.8 KB gzip.

## 0.2.1

First published release of the 0.2 engine. The repository inherited a
`v0.2.0` tag from upstream blobatar's history, so the notes below ship
under this version; 0.2.0 was never published to npm.

## 0.2.0

Static faces are unchanged: the seed-to-look mapping did not move and the
static render path was not touched. What changed is the live engine behind
`@luzir/bolota/engine`, which was rewritten.

### Changed

- **`mountEngine` runs on a new native engine.** The API is the same:
  `mountEngine(svg, name, opts)` returns a handle with `play`, `loop`, `stop`,
  `follow`, `setExpression`, `destroy`, `states` and `expressions`, with the
  same 14 states and the same `play` options (`loop`, `hold`, `rest`, `for`).
  `runSequence` from `@luzir/bolota/sequences` is untouched. The ported bloub
  renderer, which drew a separate body path and its own eyes, is gone.
- **The live face is the static face.** The engine upgrades the markup that
  `parts()` already rendered, in place, instead of drawing a second figure. A
  server-rendered bolota keeps its nodes when the engine mounts; an empty
  `<svg>` is filled with the same markup. The eyes, their seeded shape and the
  idle life (blink, breath, gaze drift) are the static bolota's own.
- **The body outline is exact.** Eye containment and gaze limits are solved
  against the real silhouette of the seed's style, not a sampled radial
  approximation.
- **The viewBox is `0 0 100 100` with `overflow: visible`.** The old engine
  widened the viewBox to make room for rings and trails. The new one keeps the
  static box and lets decor draw past it.
- **Eyes are rectangles with rounded corners (`rect` rigs)**, which is what lets
  a frame update them with attribute writes only.
- **Decor takes its colours from the seed's palette** rather than a fixed
  rainbow gradient.
- **The face stays level in orbit.** The body spins; the eyes counter-rotate so
  they do not.
- **Pointer-follow reads no layout per move.** Geometry is measured on mount,
  scroll and resize only.

### Added

- **Five expressions on the engine: `attentive`, `excited`, `laughing`,
  `curious`, `proud`.** All thirteen static expressions are also accepted by
  `setExpression`, and the old bloub names (`angry`, `suspicious`, `confused`,
  `unimpressed`, `wander`, ...) still work and map onto the unified roster.
  Unknown names are ignored.
- **`@luzir/bolota/gaze.css`**, the stylesheet that fades the ambient gaze drift
  while the eyes follow the pointer.
- **`engineStates()` and `engineExpressions()`** list the state ids and the
  accepted bloub expression ids without mounting.

### Upgrading

- **Size containers around the `0 0 100 100` box.** If you sized a wrapper,
  clip or mask around the old widened viewBox, the bolota now fills the
  box like a static one does; decor overflows it. Do not set `overflow: hidden`
  on the wrapper unless you want rings and trails cut off.
- **Load `@luzir/bolota/motion.css`, and `@luzir/bolota/gaze.css` if you use
  `follow()`.** The engine animates the static markup, so the classes it
  relies on must be styled.
- **Pointer-follow travel is a CSS knob**: set `--mo-track-travel` (viewBox
  units, about 1.5 to 4) on the bolota or an ancestor. Unset, it is 3.
- **Anything reading the old engine's nodes breaks.** The separate body
  `<path>` and eye paths are replaced by the static markup and `rect` eyes.
- **The bundled engine is about 1.9 KB gzipped larger** (20.2 KB, up from
  18.2 KB).

## 0.1.7

### Changed

- **`mountEngine` shares one animation frame per window and reuses its SVG
  nodes.** Every bolota on a page now ticks from a single
  `requestAnimationFrame`, and a frame rewrites only the attributes that
  changed instead of rebuilding the eyes, rings, gradients and particles. With
  23 bolotas idling, DOM child-list mutations drop from about 4,100 a second to
  none and main-thread task time from 130ms to 101ms a second; with all of them
  orbiting, task time drops from 455ms to 334ms. Faces and motion are
  unchanged.

## 0.1.6

### Changed

- **A change of expression is quicker: `EXPRESSION_MORPH` 0.8s to 0.55s.** 0.8
  was the first value that read as easing rather than arriving, which made it
  the right place to stop while chasing the snap; with the blend and both axes
  now on one clock, it reads as sluggish. The curve still does the work: the
  worst single frame carries 9% of the travel, against 6% at 0.8s and the whole
  distance before any of this.

## 0.1.5

Skips 0.1.4: that number was published by mistake and unpublished, and npm
never allows an unpublished version to be reused.

### Fixed

- **The eye correction moves on the same clock as the pose it belongs to.** An
  expression change moves two things: the pose (gaze, split, eye shape) and
  eyefit's per-shape offset correction. The offset axis was interpolating over
  `SHAPE_MORPH` on an ease-out quintic while the pose used `EXPRESSION_MORPH`
  on a symmetric ease, so it front-loaded, finished in 0.45s, and left the pose
  still easing for another 0.35s. Both halves interpolated and the movement
  still read as a jump, because it arrived in two stages. Measured on a capsule
  seed across four expressions, the worst single frame is now a consistent 6%
  of the total travel.

## 0.1.3

### Changed

- **A change of expression takes longer and starts from rest.** 0.45s on an
  ease-out quintic still read as a snap, because that curve puts about 15% of
  the whole distance into the first frame: the eyes arrive before the eye can
  follow them. Expressions get their own `EXPRESSION_MORPH` (0.8s) on a
  symmetric ease now, separate from `SHAPE_MORPH`, which stays where it is
  because a silhouette swap is masked by a blink and wants to be over quickly.
  Measured on the same transition, the largest single frame went from 18% of
  the trip to 6%.

## 0.1.2

### Fixed

- **Adopting or clearing an expression eases, instead of cutting.** The blend
  collapsed to the target outright whenever either end was null, so only
  expression-to-expression transitions interpolated: putting the FIRST
  expression on a face jumped, and taking one off jumped back. A cycling
  avatar, which clears between holds, therefore jumped on every change.

  Null is not "no pose", it is "the state's own face", so both ends are real
  poses now and all three cases run the same interpolation. Blended through
  the expression blend rather than the pose blend, because the pose blend also
  interpolates decor and routing a held face through it bled the expression
  into the state's own dots and arcs.

## 0.1.1

### Added

- **`play(state, { for })`: give a state a window to cover.** `hold` freezes a
  finished pose for a beat; `for` hands the state a slot and lets it fill that
  slot the way its own choreography allows, which is not one rule:

  - a state with a `period` (orbit, wink) simply keeps running, since its
    timeline already wraps seamlessly;
  - most states (swirl, play, the rest) **stretch** their own timeline so a
    single pass covers the window, with their decor entering and leaving
    exactly once;
  - burst and comet **hold**: a collapse and regrow cannot be slowed without
    becoming a different gesture, or repeated without exploding twice, so they
    play at their own speed and keep the settled pose for the remainder.

  Nothing repeats, which was the first attempt and the wrong one: repeating
  made swirl's rings vanish and reappear on every pass. A window shorter than
  the state is a floor, never a truncation.

- `runSequence()` takes `play`'s options, so a sequence can be given `for`,
  `hold` or `rest` without the caller having to know which state the name maps
  to.

### Changed

- **A one-shot state now dwells on its finished pose, then blends back into
  the face it interrupted.** Two things were wrong with the hand-back. It
  fired the instant the state's `duration` elapsed, which is the exact moment
  the choreography settles, so the settled pose was never actually seen and a
  burst or an orbit read as "it did something and immediately undid it". And
  it handed back to a hard-coded `idle`, the still neutral, so a bot that was
  alive before the gesture went static after it.

  `play()` takes `hold` (seconds to dwell, default `STATE_HOLD`, 0.45) and
  `rest` (where to settle, default: whatever was playing before). A looped
  state becomes the resting face automatically, so `play("wander", { loop:
  true })` followed by `play("burst")` returns to `wander` with the held
  expression still on. `hold: 0` restores the old immediate hand-back.

  The transition itself was already a cross-fade over the outgoing state's
  own `morph` and stays one. A test now steps frame by frame across a whole
  gesture, hand-back included, and fails on any single frame that moves the
  eyes further than a morph would.

### Fixed

- **The eyes reach the bottom of the body, and stay inside it.** Two bugs, and
  the second was hiding behind the first.

  0.1.1 mirrored the downward gaze against the upward one, which fixed the
  symmetry in degrees but not the distance: pitch maps to travel non-linearly,
  so -20 degrees puts the eyes barely a third of the way down a round body.
  The ask is -45 now, which lands them at two thirds.

  That much sweep does not fit every silhouette, and the containment tests
  never caught it because they check where an eye's CENTRE lands. An eye is
  about 15 units tall on a 100-unit body, so a centre that clears the edge by
  less than half of that still renders an eye hanging out of the bottom.
  Measured with the eye's own extent, the ambient drift alone already put a
  triangle seed's eyes at 1.05 of the local body radius: outside.

  `mountEngine` now solves the real limit per seed at mount, against the
  seed's own silhouette and counting the whole eye, and fits the tracked gaze
  inside it. A round or boxy body gets the full sweep (-38 to -45), a capsule
  -38, a triangle -32. The constant is the ceiling; the silhouette decides
  what it can wear.

- **The tracked gaze turns properly sideways too.** Yaw was still borrowing the
  ambient drift bound, which had been cut to 0.63 of its old amplitude for
  being busy at rest: 10 degrees, moving the eyes 17% of the way to the side,
  so a pointer crossing the whole screen barely registered. The ask is 35 now,
  which puts them at roughly half, and the same per-seed solve applies.

  The two axes are fitted as an ELLIPSE rather than a rectangle. Solving them
  jointly (pitch at full yaw) answers the corner case and throws away the
  straight-down reach: measured, it cut a round body from -45 to -14. Each axis
  is solved with the other centred, and at runtime the vertical budget shrinks
  by however much of the sideways one is spent, so the extremes stay reachable
  and the corners, where an eye actually leaves the body, stay inside.


- **The tracked gaze can look down.** `handle.follow()` treated the resting
  pitch bias (10 degrees above the equator, so the bot reads as attentive
  rather than absent) as the centre of one symmetric deflection. The top of
  the viewport therefore drove the eyes to +20 degrees while the bottom
  reached -0.1: on a 100-unit body, 23px of travel above the resting eye
  height against 0.1px below it. The two extremes are mirror images now,
  +20 and -20, so a pointer at the bottom of the page moves the eyes 57px
  down from rest instead of a tenth of a pixel.

  Not a containment problem, which is where this looked like it lived: the
  eyefit solve clears 30 degrees of downward gaze with the worst seed at 0.68
  of the local body radius. bloub has the same shape of bug and narrower
  numbers still (+23 up, -3 down), which is how the port inherited it; it
  shows less there because that bot sits beside the panel it watches, rather
  than above a page whose content is below it.

## 0.1.0

First release of this fork, published as `@luzir/bolota`. The version line
restarts here: the renderer it inherits is [blobatar][blobatar]'s gen2, but
the engine, the API surface and the package are new enough that carrying
upstream's numbering would claim a stability this has not earned yet. Faces
are identical to blobatar 2's for the same seed. Upstream's own release notes
are kept below for the seed-mapping record.

### Added

- **A live animation engine**, `@luzir/bolota/engine`, ported from
  [bloub][bloub]. `mountEngine()` drives a seeded face on a real `<svg>`
  through fourteen states and seventeen held expressions, follows the pointer,
  and honours `prefers-reduced-motion`.
- **Every engine state renders on the seed's own silhouette.** This is the
  divergence from bloub that the fork exists for: upstream swaps in its own
  built-in body shapes per state, which threw away the identity the seed is
  for. Body scale is still the state's to choose, and the eyes scale with it.
- `@luzir/bolota/sequences`, friendly names for four of the engine's states.

### Changed

- **Renamed to bolota**, published under the `@luzir` scope. The library, its
  entry points and its function names all follow (`blobatar()` is `bolota()`,
  `blobatarUri()` is `bolotaUri()`).
- **Eyes are always the fixed dark capsule pair**, bloub's, instead of
  flipping polarity against the body colour. The darkest body tone no longer
  clears the old 4.5:1 eye-contrast floor, and that floor is no longer
  enforced for `eye`/`head`: it ships as authored rather than walked back.
  `test/color.test.ts` names the tones that fall short.
- Golden fixtures regenerated for the eye rework: 1343 renders.

### Removed

- **The React adapter.** `parts()` is the published seam instead: one
  framework-agnostic split, rather than a component per framework.
- **Everything that was not the library**: the HTTP avatar endpoint, its
  server, the docs site and the monorepo around them. The library lives at the
  repository root, and `src/` plus `test/` is all there is.

***

## Upstream history (blobatar)

Kept verbatim from the fork point, because the seed-mapping churn it records
is what a face's stability depends on. The package names and version numbers
in this section are upstream's, not this package's.

### blobatar 2.0.0

**Every seed renders differently.** gen2's ten silhouettes replace gen1's six,
and a new shape is not additive — it takes its share of the band table from the
existing ones. Roughly a third of names come out byte-identical anyway, because
a round body with room for its eyes is drawn by the same arithmetic under both
vocabularies; the rest move. Stay on `blobatar@1` if that is not acceptable
yet, and upgrade when it is.

### Added

- Four silhouettes: `capsule`, `triangle`, `hexagon` and `droplet`, alongside
  `round`, `organic`, `boxy`, `nub`, `cloud` and `sun`. Weighted rather than
  uniform — round and organic stay the everyday shapes and the louder ones stay
  finds.
- Trait keys for what the new shapes read: `capsule.squat`, `poly.round`
  (triangle and hexagon) and `droplet.tip`. `body.rot` is now read on the
  polygons as well as on a boxy body.

### Changed

- `Shape` is the union of the ten silhouette names, and `layout` returns it —
  narrow enough that a typo in a bulk filter is a type error.
- Core bundle 3.7 KB → 4.4 KB gzipped, measured as `blob only` in
  `scripts/size.ts`. That is what the four silhouettes and the composition seam
  cost; the React and URI entries move by the same amount.
- **The endpoint's unversioned URLs move too.** `blobatar.dev/avatar/<name>`
  follows the current major and now serves gen2. Pin `?gen=1` before upgrading
  on any URL that must keep its old shapes — a pinned generation is never
  retired, and it is the spelling that earns the year-long immutable cache.

### Removed

- **`blobatar/generation`**, and with it the runtime `generation` option. The
  package major is the selector now: pinning a generation is choosing a major
  and letting the lockfile hold it, rather than passing a value at every call
  site. This keeps historical implementations out of the bundle entirely — a
  gen2 consumer no longer carries gen1's layout to pay for a choice it never
  makes — and it is why the endpoint, which does serve both, depends on the
  frozen majors under an alias instead.
- The `droplet.w` and `droplet.n` trait keys. The droplet's taper is drawn as
  the two tangents from its apex to the body, so how far the apex reaches is
  also how wide its base is and how sharp its point comes out: three knobs that
  could disagree became one that cannot. Only reachable through `traits`
  overrides, and only on a droplet.

### blobatar 1.0.0

- Stabilised the API at 1.0 and added `blobatar/generation`, making gen2
  available as an opt-in value while gen1 stayed the default for the whole
  major. Removed in 2.0.0, where the major became the selector instead.
- Published through npm's trusted publisher: releases are built and signed by
  the tag-driven `release.yml` workflow with provenance, and the repo holds no
  npm token.
- `blobatar.dev/avatar/<name>` went live — the same renderer as an HTTP
  endpoint, for the `<img src>` case that never wanted a dependency.

### blobatar 0.2.0

- Nine more expressions, for thirteen: `idle`, `happy`, `sad`, `mad`,
  `surprised`, `wink`, `sleepy`, `smug`, `unsure`, `scared`, `love`, `shy` and
  `sick`. Each is a value imported from `blobatar/expression`, so a consumer
  who uses none carries none.

### blobatar 0.1.0

- First release: deterministic blobatars from any string, the six-silhouette
  gen1 vocabulary, `blobatar/react`, `blobatar/uri`, animation through
  `blobatar/motion.css`, and full trait overrides.

[blobatar]: https://github.com/Alain00/blobatar
[bloub]: https://github.com/jeremy-prt/bloub
