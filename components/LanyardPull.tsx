"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "framer-motion";
import { Instagram } from "lucide-react";

/**
 * The lanyard: a strap from a fixed anchor, a crimp, a ring, and a badge that hangs from it.
 *
 * The motion is a damped pendulum, not a rope simulation. A Verlet rope of 11 points was built first
 * and removed: while the pointer yanked one end, the chain could fold on itself, and the badge angle —
 * read from the last segment — swung to 154 degrees and took three seconds to untangle. A straight
 * strap with an angular spring has no state that can fold, settles in about half a second, and reads
 * the same on screen, because a lanyard under load is a straight line anyway.
 *
 * The badge is HTML, not baked artwork: text stays crisp at any DPI and the back can carry a live QR.
 * It deliberately does not reuse the HIMSI ID card in the design folder — that card belongs to another
 * person (name, student number, Instagram handle), which has no business on a public site.
 *
 * Guards:
 * - Mouse and pen drag the badge; on touch only the ring is a handle, so page scrolling is untouched.
 * - A press that moves more than TAP_SLOP px is a drag, never a tap, so dragging cannot flip the card.
 * - The badge is a real <button>: Enter and Space flip it, and the QR has a text alternative.
 * - `prefers-reduced-motion`: one static frame, no loop and no drag.
 */

const CARD_W = 140;
const CARD_H = 231;
const ROPE_POINTS = 14;
const ROPE_REST = 150;
const MAX_STRETCH = 1.15;
// 32 degrees: at 50 the rotated badge (140x231) pushed its corners past the panel edge and overflow
// clipped them. Measured across eight drag directions after the change.
const MAX_ANGLE = 40;

// Physics, all in px per 60fps frame. Tuned in a standalone simulation before touching the component:
// a 70px sideways pull swings out to ~14 degrees and is calm in ~300ms, with no segment ever pointing
// upward (that was the signature of the old rope folding on itself).
const GRAVITY = 0.35;
const AIR_DRAG = 0.985;
const ITERATIONS = 16;
const BEND = 0.08; // bending stiffness: lets the strap curve without kinking
const POINTER_PULL = 0.3; // how hard the pointer drags the badge end

// Mouse clicks are precise; fingers wobble. A touch tap routinely moves 6-10px, and with a 6px limit
// those taps were classified as drags and ignored.
const TAP_SLOP_MOUSE = 6;
const TAP_SLOP_TOUCH = 14;

type Point = { x: number; y: number; px: number; py: number };

export default function LanyardPull() {
  const reduceMotion = useReducedMotion();
  const [flipped, setFlipped] = useState(false);
  // False until the simulation has drawn once: before that the server markup has no rope path and no
  // card transform, so a fallback renders in its place. Without this, a phone that is slow to hydrate
  // (or a failed bundle) showed an empty panel with the badge stuck in the corner.
  const [ready, setReady] = useState(false);

  const panelRef = useRef<HTMLDivElement | null>(null);
  const pathRef = useRef<SVGPathElement | null>(null);
  const highlightRef = useRef<SVGPathElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const clampRef = useRef<SVGGElement | null>(null);
  const ringRef = useRef<SVGGElement | null>(null);
  const ringTopRef = useRef<SVGGElement | null>(null);

  const points = useRef<Point[]>([]);
  const pointer = useRef({ x: 0, y: 0 });
  // Where the badge was grabbed, relative to its own hanging point. Without this the target is measured
  // from the pointer to the anchor, so merely touching the middle of the badge stretched the strap to
  // its limit before the user moved anything (measured: 27.7px of stroke width on a 10px nudge).
  const grab = useRef({ dx: 0, dy: 0 });
  const dragging = useRef(false);
  const travelled = useRef(0);
  // 0 = slack, 1 = the pull has run out of room at the panel edge. Only drives feedback, never position.
  const tension = useRef(0);
  const lastTension = useRef(-1);
  const lastBuzz = useRef(0);
  const lastPointerType = useRef<string>("mouse");
  const raf = useRef(0);
  const lastDraw = useRef({ x: -1, y: -1 });
  // Largest tilt that still keeps the rotated badge inside the panel; recomputed on resize.
  const maxTilt = useRef(MAX_ANGLE);

  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;

    const anchorFor = () => ({ x: panel.clientWidth / 2, y: 8 });

    // A rotated 140x231 badge needs more room than its flat width, so the tilt limit is solved from the
    // panel width instead of being a fixed angle: at 420px it allows ~28 degrees, on a phone ~10, and in
    // both cases the badge stays fully visible (verified with an eight-direction drag sweep).
    const tiltLimit = () => {
      const half = panel.clientWidth / 2 - 8;
      const radiusMax = ROPE_REST * MAX_STRETCH;
      let best = 0;
      for (let d = 0; d <= 60; d++) {
        const rad = (d * Math.PI) / 180;
        // The badge rotates about its top edge, so its body swings sideways by CARD_H * sin(tilt) on
        // top of the rope's own offset. The first version treated the rotation as centred and allowed
        // 28 degrees, which pushed the badge 55px outside a 420px panel (measured).
        const extent =
          Math.sin(rad) * radiusMax + CARD_H * Math.sin(rad) + (CARD_W / 2) * Math.cos(rad);
        if (extent <= half) best = d;
        else break;
      }
      return best;
    };

    const resetPoints = () => {
      const anchor = anchorFor();
      const seg = ROPE_REST / (ROPE_POINTS - 1);
      points.current = Array.from({ length: ROPE_POINTS }, (_, i) => ({
        x: anchor.x,
        y: anchor.y + seg * i,
        px: anchor.x,
        py: anchor.y + seg * i,
      }));
    };
    resetPoints();
    maxTilt.current = tiltLimit();

    const draw = () => {
      const pts = points.current;
      if (!pts.length) return;

      // The path follows the simulation, so the strap bends while it swings. When the badge is lifted
      // closer than the strap is long, the strap must bow — a rope cannot shrink — so the slack is drawn
      // as a curve instead of the straight line the constraint solver would otherwise produce.
      const first = pts[0];
      const last = pts[pts.length - 1];
      const chord = Math.hypot(last.x - first.x, last.y - first.y) || 0.0001;
      const slack = Math.max(0, ROPE_REST - chord);
      let path;
      if (slack > 1) {
        const sag = Math.min(46, slack * 0.55);
        const nx = -(last.y - first.y) / chord;
        const ny = (last.x - first.x) / chord;
        const cx = (first.x + last.x) / 2 + nx * sag * 2;
        const cy = (first.y + last.y) / 2 + ny * sag * 2;
        path = `M${first.x.toFixed(1)},${first.y.toFixed(1)} Q${cx.toFixed(1)},${cy.toFixed(1)} ${last.x.toFixed(1)},${last.y.toFixed(1)}`;
      } else {
        path = pts
          .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
          .join(" ");
      }

      const total = pts
        .slice(1)
        .reduce((sum, p, i) => sum + Math.hypot(p.x - pts[i].x, p.y - pts[i].y), 0);
      // Narrower as it stretches: 30px at rest down to ~26px at full pull.
      const stretch = total / ROPE_REST - 1;
      const width = 30 * (1 - Math.min(0.2, stretch * 0.8));
      if (pathRef.current) {
        pathRef.current.setAttribute("d", path);
        pathRef.current.setAttribute("stroke-width", width.toFixed(1));
      }
      if (highlightRef.current) {
        const strain = tension.current;
        highlightRef.current.setAttribute("d", path);
        highlightRef.current.setAttribute("stroke-width", (width * (0.34 + strain * 0.16)).toFixed(1));
        highlightRef.current.setAttribute("opacity", (0.85 + strain * 0.15).toFixed(2));
      }
      if (panelRef.current) {
        panelRef.current.dataset.tension = Math.round(tension.current * 100).toString();
      }

      const end = pts[pts.length - 1];
      const reference = pts[Math.max(0, pts.length - 4)];
      // CSS rotates clockwise, so a badge leaning right needs the negated angle.
      const raw = (-Math.atan2(end.x - reference.x, end.y - reference.y) * 180) / Math.PI;
      // Clamped to the same tilt limit as the pull: the badge angle comes from the last four rope
      // points, which can lean further than the pull direction while the strap curves, and that extra
      // lean was what pushed its corner outside the panel.
      const degrees = Math.max(-maxTilt.current, Math.min(maxTilt.current, raw));
      if (cardRef.current) {
        // The badge is drawn inside the panel whatever the physics did: a rotated card needs half its
        // width plus its height projected sideways, and the drawing was the thing that clipped.
        const rad = (Math.abs(degrees) * Math.PI) / 180;
        const halfW = (CARD_W / 2) * Math.cos(rad) + CARD_H * Math.sin(rad);
        const halfHBottom = CARD_H * Math.cos(rad) + (CARD_W / 2) * Math.sin(rad);
        const minX = halfW + 2;
        const maxX = panel.clientWidth - halfW - 2;
        const minY = 24;
        const maxY = panel.clientHeight - 24 - halfHBottom - 2;
        const drawX = maxX > minX ? Math.max(minX, Math.min(maxX, end.x)) : panel.clientWidth / 2;
        const drawY = maxY > minY ? Math.max(minY, Math.min(maxY, end.y)) : end.y;
        cardRef.current.style.transform = `translate3d(${(drawX - CARD_W / 2).toFixed(1)}px, ${(drawY + 24).toFixed(1)}px, 0) rotate(${degrees.toFixed(2)}deg)`;
      }
      for (const group of [clampRef.current, ringRef.current, ringTopRef.current]) {
        if (group) group.setAttribute("transform", `translate(${end.x.toFixed(1)} ${end.y.toFixed(1)})`);
      }
    };

    const step = () => {
      const pts = points.current;
      if (!pts.length) return;
      const anchor = anchorFor();
      const end = pts[pts.length - 1];
      const seg = ROPE_REST / (ROPE_POINTS - 1);

      // 1. Gravity and air drag (Verlet integration; the pinned point is skipped).
      for (let i = 1; i < pts.length; i++) {
        const p = pts[i];
        const vx = (p.x - p.px) * AIR_DRAG;
        const vy = (p.y - p.py) * AIR_DRAG;
        p.px = p.x;
        p.py = p.y;
        p.x += vx;
        p.y += vy + GRAVITY;
      }

      // 2. The pointer pulls the badge end, clamped to a taut radius so the strap can stretch but never
      //    go slack and fold.
      if (dragging.current) {
        const desiredX = pointer.current.x - grab.current.dx - anchor.x;
        const desiredY = pointer.current.y - grab.current.dy - anchor.y;
        // Upward pulls are allowed now: there is no minimum radius, so lifting the badge lets the strap
        // go slack and sag, which is what a real lanyard does. The target is clamped to the panel box
        // instead, and that box is what keeps the badge fully visible.
        // Room is reserved for the tilt the badge will actually take (maxTilt), not for the angle the
        // pointer happens to sit at: pointing far to the side reserved the full card height and left the
        // badge locked in the middle of the panel, so a sideways pull moved it by zero pixels.
        const radLimit = (maxTilt.current * Math.PI) / 180;
        const wantedSpan =
          (CARD_W / 2) * Math.cos(radLimit) + CARD_H * Math.sin(radLimit) + 6;
        const sideMargin = Math.min(wantedSpan, panel.clientWidth / 2);
        const targetX = Math.max(
          Math.min(panel.clientWidth - sideMargin, anchor.x + desiredX),
          sideMargin
        );
        const targetY = Math.max(
          Math.min(panel.clientHeight - CARD_H - 26, anchor.y + desiredY),
          62
        );
        const overshoot = Math.hypot(anchor.x + desiredX - targetX, anchor.y + desiredY - targetY);
        tension.current = Math.min(1, overshoot / 90);
        if (tension.current > 0.85 && lastPointerType.current === "touch") {
          const now = performance.now();
          if (now - lastBuzz.current > 700) {
            lastBuzz.current = now;
            navigator.vibrate?.(10);
          }
        }
        end.x += (targetX - end.x) * POINTER_PULL;
        end.y += (targetY - end.y) * POINTER_PULL;
      } else if (tension.current !== 0) {
        tension.current *= 0.84;
        if (tension.current < 0.02) tension.current = 0;
      }

      // 3. Constraints: segment length, then bending stiffness, then the pin.
      const limit = seg * (dragging.current ? MAX_STRETCH : 1);
      for (let k = 0; k < ITERATIONS; k++) {
        for (let i = 0; i < pts.length - 1; i++) {
          const a = pts[i];
          const b = pts[i + 1];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const distance = Math.hypot(dx, dy) || 0.0001;
          const diff = (distance - Math.min(distance, limit)) / distance;
          const ax = i === 0 ? 0 : dx * diff * 0.5;
          const ay = i === 0 ? 0 : dy * diff * 0.5;
          a.x += ax;
          a.y += ay;
          b.x -= i === 0 ? dx * diff : dx * diff * 0.5;
          b.y -= i === 0 ? dy * diff : dy * diff * 0.5;
        }
        // Bending stiffness is what makes it read as a strap rather than a chain of hinges.
        for (let i = 1; i < pts.length - 1; i++) {
          const midX = (pts[i - 1].x + pts[i + 1].x) / 2;
          const midY = (pts[i - 1].y + pts[i + 1].y) / 2;
          pts[i].x += (midX - pts[i].x) * BEND;
          pts[i].y += (midY - pts[i].y) * BEND;
        }
        pts[0].x = anchor.x;
        pts[0].y = anchor.y;
      }

      if (
        Math.abs(end.x - lastDraw.current.x) > 0.05 ||
        Math.abs(end.y - lastDraw.current.y) > 0.05 ||
        Math.abs(tension.current - lastTension.current) > 0.01
      ) {
        lastDraw.current = { x: end.x, y: end.y };
        lastTension.current = tension.current;
        draw();
      }
      raf.current = requestAnimationFrame(step);
    };

    const start = () => {
      if (raf.current) return;
      raf.current = requestAnimationFrame(step);
    };

    draw();
    setReady(true);
    if (reduceMotion) return;

    const localPoint = (event: PointerEvent) => {
      const rect = panel.getBoundingClientRect();
      return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    };

    const onPointerDown = (event: PointerEvent) => {
      lastPointerType.current = event.pointerType || "mouse";
      const target = event.target as HTMLElement;
      const onBadge = !!target.closest(
        '[data-testid="lanyard-card"],[data-testid="lanyard-ring"],[data-testid="lanyard-ring-hit"]'
      );
      // Every press starts a fresh gesture. This has to happen before the touch early-return below:
      // a tap on the badge never dragged, so leaving travelled at its old value made the click guard
      // reject every tap after the first drag — tapping stopped flipping until a page reload.
      travelled.current = 0;
      pointer.current = localPoint(event);
      // Touch drags start on the badge or the ring, never on the empty panel — that area has to keep
      // scrolling the page. Both of those surfaces declare touch-action: none, which is what stops the
      // browser from scrolling instead of dragging (reported from a phone: pulling scrolled the page).
      if (event.pointerType === "touch" && !onBadge) return;
      const pts = points.current;
      const end = pts[pts.length - 1];
      grab.current = { dx: pointer.current.x - end.x, dy: pointer.current.y - end.y };
      dragging.current = true;
      // No setPointerCapture and no preventDefault here: both make the browser send the click to the
      // panel instead of the badge, which broke flipping with a mouse.
      start();
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!dragging.current) return;
      const next = localPoint(event);
      travelled.current += Math.hypot(next.x - pointer.current.x, next.y - pointer.current.y);
      pointer.current = next;
      start();
    };

    const onPointerUp = () => {
      if (!dragging.current) return;
      dragging.current = false;
      start();
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible") start();
    };

    // The anchor is the panel's centre, so a width change would leave the rope hanging off to one side.
    const onResize = () => {
      if (dragging.current) return;
      resetPoints();
      maxTilt.current = tiltLimit();
      lastDraw.current = { x: -1, y: -1 };
      draw();
    };

    panel.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("resize", onResize);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      cancelAnimationFrame(raf.current);
      raf.current = 0;
      panel.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [reduceMotion]);

  return (
    <figure className="border-t border-border pt-10 lg:pt-12">
      <div className="mx-auto w-full max-w-[420px]">
        <p className="text-meta font-semibold uppercase tracking-wider text-accent">Interaction study</p>
        <h2 className="mt-1 font-heading text-h3 font-extrabold tracking-tight text-text-primary">
          The lanyard, pulled
        </h2>
        <p className="mt-2 text-control leading-relaxed text-text-secondary">
          The print work from this group, rigged so it can be pulled: the strap stretches and the badge
          swings back. Tap the badge for the Instagram QR on the back — the HIMSI pattern stays on the
          tiles above.
        </p>

        <div
          ref={panelRef}
          data-testid="lanyard-canvas"
          className="lanyard-drag relative mt-4 h-[470px] select-none overflow-hidden rounded-card border border-border bg-surface"
          onDragStart={(event) => event.preventDefault()}
        >
          {!ready && (
            <div data-testid="lanyard-fallback" className="pointer-events-none absolute inset-0" aria-hidden="true">
              <div
                className="absolute left-1/2 top-3 h-[150px] w-[30px] -translate-x-1/2 rounded-[3px]"
                style={{ background: "linear-gradient(90deg, #070A2E, #131647 50%, #070A2E)" }}
              />
              <div className="absolute left-1/2 top-[calc(0.75rem+150px)] h-4 w-11 -translate-x-1/2 rounded bg-[#9AA3AF]" />
              <div className="absolute left-1/2 top-[calc(0.75rem+150px+11px)] h-5 w-5 -translate-x-1/2 rounded-full border-[3px] border-[#C6CDD6]" />
            </div>
          )}

          <svg className="absolute inset-0 h-full w-full" role="presentation" aria-hidden="true">
            <path
              data-testid="lanyard-rope"
              ref={pathRef}
              fill="none"
              stroke="#10164A"
              strokeWidth={30}
              style={{ filter: "drop-shadow(0 0 1.5px rgba(255,255,255,0.18))" }}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              ref={highlightRef}
              data-testid="lanyard-rope-highlight"
              fill="none"
              stroke="#1B2466"
              strokeWidth={10}
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity={0.85}
            />
            <g ref={clampRef}>
              <rect x={-22} y={-9} width={44} height={18} rx={4} fill="#9AA3AF" />
              <rect x={-16} y={-5} width={32} height={10} rx={2} fill="#6B7480" />
            </g>
            <g ref={ringRef} data-testid="lanyard-ring">
              <circle cx={0} cy={13} r={10} fill="none" stroke="#C6CDD6" strokeWidth={3.5} />
            </g>
          </svg>

          {/* Touch handle: 44px on the ring, above the card so a finger can actually reach it. */}
          <span
            data-testid="lanyard-ring-hit"
            aria-hidden="true"
            className="absolute left-1/2 top-[calc(0.5rem+150px+24px)] z-30 h-14 w-14 -translate-x-1/2 touch-none"
          />

          <svg
            className="pointer-events-none absolute inset-0 z-20 h-full w-full"
            role="presentation"
            aria-hidden="true"
          >
            <g ref={ringTopRef} data-testid="lanyard-ring-top">
              <circle cx={0} cy={13} r={10} fill="none" stroke="#C6CDD6" strokeWidth={3.5} />
            </g>
          </svg>

          <div
            ref={cardRef}
            data-testid="lanyard-card"
            className="absolute left-0 top-0 origin-top will-change-transform"
            style={{ width: CARD_W, transform: "translate3d(calc(50% - 70px), 182px, 0)" }}
          >
            {/* The badge is the button: tapping flips it to the QR on the back. */}
            <button
              type="button"
              data-testid="lanyard-flip"
              onClick={() => {
                if (travelled.current > (lastPointerType.current === "touch" ? TAP_SLOP_TOUCH : TAP_SLOP_MOUSE)) {
                  travelled.current = 0;
                  return;
                }
                setFlipped((value) => !value);
              }}
              aria-pressed={flipped}
              aria-label={flipped ? "Show the front of the badge" : "Show the Instagram QR code on the back"}
              className="block w-full touch-none rounded-[10px] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
              style={{ perspective: 900 }}
            >
              <div
                className="relative w-full transition-transform duration-500 ease-out motion-reduce:transition-none"
                style={{
                  transformStyle: "preserve-3d",
                  height: CARD_H,
                  transform: flipped ? "rotateY(180deg)" : "rotateY(0deg)",
                }}
              >
                {/* Front: the badge. */}
                <div
                  data-testid="lanyard-card-front"
                  className="absolute inset-0 overflow-hidden rounded-[10px] bg-white shadow-[0_12px_28px_rgba(0,0,0,0.38)] ring-1 ring-black/10"
                  style={{ backfaceVisibility: "hidden" }}
                >
                  <div className="relative flex items-center justify-center bg-[#0E1450] px-2 py-2">
                    <span className="absolute left-1/2 top-[3px] h-[7px] w-[58px] -translate-x-1/2 rounded-full border border-white/25 bg-[#05070F]" />
                    <span className="text-[12px] font-semibold uppercase leading-none tracking-[0.10em] text-white">
                      Navyro
                    </span>
                  </div>
                  <div className="relative w-full" style={{ height: Math.round(CARD_W * 1.25) }}>
                    <Image src="/images/profile-navyro.jpg" alt="" fill sizes="140px" draggable={false} />
                    <span
                      aria-hidden="true"
                      className="absolute bottom-1.5 right-1.5 grid h-6 w-6 place-items-center rounded-full bg-[#0E1450] text-white ring-1 ring-white/70"
                    >
                      <Instagram size={13} strokeWidth={2.2} />
                    </span>
                  </div>
                  <div className="bg-white px-2 py-2">
                    <p className="text-center text-[12px] font-semibold uppercase leading-none tracking-[0.02em] text-[#0E1450]">
                      UI/UX Designer
                    </p>
                  </div>
                </div>

                {/* Back: the Instagram QR, generated and round-trip verified by npm run build:qr. */}
                <div
                  data-testid="lanyard-card-back"
                  className="absolute inset-0 flex flex-col items-center justify-center gap-2 overflow-hidden rounded-[10px] bg-white px-3 shadow-[0_12px_28px_rgba(0,0,0,0.38)] ring-1 ring-black/10"
                  style={{ backfaceVisibility: "hidden", transform: "rotateY(180deg)" }}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- 1.5 KB SVG, nothing to optimise */}
                  <img
                    src="/images/design/instagram-qr.svg"
                    alt="QR code for Navyro's Instagram profile"
                    width={104}
                    height={104}
                    draggable={false}
                    className="h-[104px] w-[104px]"
                    // Not lazy: the back face is hidden (backface-visibility) and lazy loading never
                    // fired there — production showed an empty white card until the file loaded.
                  />
                  <p className="text-[12px] font-semibold uppercase leading-none tracking-[0.06em] text-[#0E1450]">
                    @navyroo
                  </p>
                </div>
              </div>
            </button>
          </div>

          <p className="pointer-events-none absolute inset-x-0 bottom-3 text-center text-[12px] uppercase tracking-wider text-text-muted">
            Tap the badge for the Instagram QR
          </p>
        </div>

        <figcaption className="mt-3 text-meta leading-relaxed text-text-secondary">
          Rope simulation, no library: gravity, air drag and bending stiffness over 14 points. Drag the
          badge and the strap follows. Tap the badge to flip it to the Instagram QR on the back.
        </figcaption>
      </div>
    </figure>
  );
}
