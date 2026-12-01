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
const ROPE_POINTS = 11;
const ROPE_REST = 150;
const MAX_STRETCH = 1.14;
const MAX_ANGLE = 50;

// Pendulum spring. Tuned in a standalone simulation: ~17 degrees of overshoot after release, calm in
// ~0.6s, no oscillation loop. Higher stiffness or lower damping is what felt "too sensitive".
const K_ANGLE = 0.05;
const D_ANGLE = 0.08;
const K_LENGTH = 0.12;
const D_LENGTH = 0.2;

const TAP_SLOP = 6;

export default function LanyardPull() {
  const reduceMotion = useReducedMotion();
  const [flipped, setFlipped] = useState(false);

  const panelRef = useRef<HTMLDivElement | null>(null);
  const pathRef = useRef<SVGPathElement | null>(null);
  const highlightRef = useRef<SVGPathElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const clampRef = useRef<SVGGElement | null>(null);
  const ringRef = useRef<SVGGElement | null>(null);
  const ringTopRef = useRef<SVGGElement | null>(null);

  const theta = useRef(0); // radians, positive = badge to the right of the anchor
  const omega = useRef(0);
  const length = useRef(ROPE_REST);
  const velocityLength = useRef(0);
  const pointer = useRef({ x: 0, y: 0 });
  // Where the badge was grabbed, relative to its own hanging point. Without this the target is measured
  // from the pointer to the anchor, so merely touching the middle of the badge stretched the strap to
  // its limit before the user moved anything (measured: 27.7px of stroke width on a 10px nudge).
  const grab = useRef({ dx: 0, dy: 0 });
  const dragging = useRef(false);
  const travelled = useRef(0);
  const raf = useRef(0);
  const lastDraw = useRef({ a: -1, l: -1 });

  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;

    const anchorFor = () => ({ x: panel.clientWidth / 2, y: 8 });

    const draw = () => {
      const anchor = anchorFor();
      const end = {
        x: anchor.x + Math.sin(theta.current) * length.current,
        y: anchor.y + Math.cos(theta.current) * length.current,
      };

      const path = Array.from({ length: ROPE_POINTS }, (_, i) => {
        const t = i / (ROPE_POINTS - 1);
        const x = anchor.x + (end.x - anchor.x) * t;
        const y = anchor.y + (end.y - anchor.y) * t;
        return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
      }).join(" ");

      // Narrower as it stretches: 30px at rest down to ~26px at full pull.
      const stretch = length.current / ROPE_REST - 1;
      const width = 30 * (1 - Math.min(0.15, stretch * 0.55));
      if (pathRef.current) {
        pathRef.current.setAttribute("d", path);
        pathRef.current.setAttribute("stroke-width", width.toFixed(1));
      }
      if (highlightRef.current) {
        highlightRef.current.setAttribute("d", path);
        highlightRef.current.setAttribute("stroke-width", (width * 0.34).toFixed(1));
      }

      // CSS rotates clockwise, so a badge leaning right needs the negated angle.
      const degrees = (-theta.current * 180) / Math.PI;
      if (cardRef.current) {
        cardRef.current.style.transform = `translate3d(${(end.x - CARD_W / 2).toFixed(1)}px, ${(end.y + 24).toFixed(1)}px, 0) rotate(${degrees.toFixed(2)}deg)`;
      }
      for (const group of [clampRef.current, ringRef.current, ringTopRef.current]) {
        if (group) group.setAttribute("transform", `translate(${end.x.toFixed(1)} ${end.y.toFixed(1)})`);
      }
    };

    const step = () => {
      const anchor = anchorFor();
      let targetAngle = 0;
      let targetLength = ROPE_REST;

      if (dragging.current) {
        const desiredX = pointer.current.x - grab.current.dx;
        const desiredY = pointer.current.y - grab.current.dy;
        const dx = desiredX - anchor.x;
        const dy = Math.max(1, desiredY - anchor.y);
        targetAngle = Math.max(-MAX_ANGLE, Math.min(MAX_ANGLE, Math.atan2(dx, dy)));
        targetLength = Math.min(ROPE_REST * MAX_STRETCH, Math.max(ROPE_REST, Math.hypot(dx, dy)));
      }

      omega.current += (targetAngle - theta.current) * K_ANGLE - omega.current * D_ANGLE;
      theta.current += omega.current;
      velocityLength.current += (targetLength - length.current) * K_LENGTH - velocityLength.current * D_LENGTH;
      length.current += velocityLength.current;

      if (
        Math.abs(theta.current - lastDraw.current.a) > 0.0005 ||
        Math.abs(length.current - lastDraw.current.l) > 0.05
      ) {
        lastDraw.current = { a: theta.current, l: length.current };
        draw();
      }
      raf.current = requestAnimationFrame(step);
    };

    const start = () => {
      if (raf.current) return;
      raf.current = requestAnimationFrame(step);
    };

    draw();
    if (reduceMotion) return;

    const localPoint = (event: PointerEvent) => {
      const rect = panel.getBoundingClientRect();
      return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    };

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement;
      const isRing = !!target.closest('[data-testid="lanyard-ring"],[data-testid="lanyard-ring-hit"]');
      // Touch drags only from the ring: letting the whole badge capture a touch would block scrolling.
      if (event.pointerType === "touch" && !isRing) return;
      const point = localPoint(event);
      const anchor = anchorFor();
      const endX = anchor.x + Math.sin(theta.current) * length.current;
      const endY = anchor.y + Math.cos(theta.current) * length.current;
      grab.current = { dx: point.x - endX, dy: point.y - endY };
      dragging.current = true;
      travelled.current = 0;
      pointer.current = point;
      (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
      start();
      event.preventDefault();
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

    panel.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      cancelAnimationFrame(raf.current);
      raf.current = 0;
      panel.removeEventListener("pointerdown", onPointerDown);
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
          className="relative mt-4 h-[470px] select-none overflow-hidden rounded-card border border-border bg-surface"
        >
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
            className="absolute left-1/2 top-[calc(0.5rem+150px+24px)] z-30 h-11 w-11 -translate-x-1/2 touch-none"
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
            style={{ width: CARD_W }}
          >
            {/* The badge is the button: tapping flips it to the QR on the back. */}
            <button
              type="button"
              data-testid="lanyard-flip"
              onClick={() => {
                if (travelled.current > TAP_SLOP) {
                  travelled.current = 0;
                  return;
                }
                setFlipped((value) => !value);
              }}
              aria-pressed={flipped}
              aria-label={flipped ? "Show the front of the badge" : "Show the Instagram QR code on the back"}
              className="block w-full rounded-[10px] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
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
                    <Image src="/images/profile-navyro.jpg" alt="" fill sizes="140px" />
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
          Damped pendulum, no library. Drag the badge — or take the ring on touch — and tap it to flip
          to the Instagram QR on the back.
        </figcaption>
      </div>
    </figure>
  );
}
