"use client";

import Image from "next/image";
import { useEffect, useRef } from "react";
import { useReducedMotion } from "framer-motion";

/**
 * The lanyard, rigged as a rope with a badge hanging from it.
 *
 * Modelled on how these are actually built (a strap, a crimp, a ring, a card), not on a single
 * stretched div: the strap is a Verlet rope of 11 points with one pinned end, so it curves and swings
 * instead of telescoping. The card is rigid and is rotated to the last rope segment's angle, which
 * keeps it hanging off the rope rather than floating beside it.
 *
 * Why the card is HTML and not baked artwork: text stays crisp at every DPI, and the badge carries
 * this site's own identity (Navyro's portrait, name and role from the profile data). It deliberately
 * does not reuse the HIMSI ID card found in the design folder — that card holds a different person's
 * name, student number and Instagram handle, which has no business on a public site.
 *
 * Interaction limits, all deliberate:
 * - Mouse and pen drag the card; on touch only the 40px ring is a handle, so the panel never swallows
 *   the page-scroll gesture.
 * - The loop stops when the rope settles and restarts on interaction or when the tab becomes visible.
 * - `prefers-reduced-motion`: drawn once at rest, no loop, no drag.
 */

const CARD_W = 140;
const CARD_H = 236;
const ROPE_POINTS = 11;
const ROPE_REST = 150;
const GRAVITY = 0.55;
const DAMPING = 0.994;
const ITERATIONS = 14;
// The strap is rigid at rest and only gives while it is actually being pulled. A uniformly elastic
// solver was tried first and settled at 226px instead of 150px — the rope sagged under its own gravity
// forever (reproduced in a standalone simulation before touching the component).
const MAX_STRETCH = 1.3;

type Point = { x: number; y: number; px: number; py: number };

export default function LanyardPull() {
  const reduceMotion = useReducedMotion();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const pathRef = useRef<SVGPathElement | null>(null);
  const highlightRef = useRef<SVGPathElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const clampRef = useRef<SVGGElement | null>(null);
  const ringRef = useRef<SVGGElement | null>(null);
  const ringTopRef = useRef<SVGGElement | null>(null);
  const points = useRef<Point[]>([]);
  const dragging = useRef(false);
  const grab = useRef({ dx: 0, dy: 0 });
  const raf = useRef(0);
  const lastDraw = useRef({ x: -1, y: -1 });

  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;

    const width = panel.clientWidth;
    const anchor = { x: width / 2, y: 8 };
    const seg = ROPE_REST / (ROPE_POINTS - 1);
    points.current = Array.from({ length: ROPE_POINTS }, (_, i) => {
      const y = anchor.y + seg * i;
      return { x: anchor.x, y, px: anchor.x, py: y };
    });

    const draw = () => {
      const pts = points.current;
      const path = pts.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
      const total = pts.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - pts[i].x, p.y - pts[i].y), 0);
      if (pathRef.current) {
        pathRef.current.setAttribute("d", path);
        // Narrower as it stretches: 30px at rest down to ~24px at full pull.
        const width = 30 * (1 - Math.min(0.2, (total / ROPE_REST - 1) * 0.45));
        pathRef.current.setAttribute("stroke-width", width.toFixed(1));
        highlightRef.current?.setAttribute("d", path);
        highlightRef.current?.setAttribute("stroke-width", (width * 0.34).toFixed(1));
      }

      const end = pts[pts.length - 1];
      const prev = pts[pts.length - 2];
      // Negative: CSS rotates clockwise, so a card leaning right needs a negative angle.
      const angle = (-Math.atan2(end.x - prev.x, end.y - prev.y) * 180) / Math.PI;
      if (cardRef.current) {
        cardRef.current.style.transform = `translate3d(${(end.x - CARD_W / 2).toFixed(1)}px, ${(end.y + 24).toFixed(1)}px, 0) rotate(${angle.toFixed(2)}deg)`;
      }
      for (const group of [clampRef.current, ringRef.current, ringTopRef.current]) {
        if (group) group.setAttribute("transform", `translate(${end.x.toFixed(1)} ${end.y.toFixed(1)})`);
      }
    };

    const step = () => {
      const pts = points.current;
      const end = pts[pts.length - 1];

      {
        for (let i = 1; i < pts.length; i++) {
          const p = pts[i];
          const vx = (p.x - p.px) * DAMPING;
          const vy = (p.y - p.py) * DAMPING;
          p.px = p.x;
          p.py = p.y;
          p.x += vx;
          p.y += vy + GRAVITY;
        }
      }

      for (let k = 0; k < ITERATIONS; k++) {
        for (let i = 0; i < pts.length - 1; i++) {
          const a = pts[i];
          const b = pts[i + 1];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dist = Math.hypot(dx, dy) || 0.0001;
          const limit = seg * (dragging.current ? MAX_STRETCH : 1);
          const diff = ((dist - Math.min(dist, limit)) / dist);
          // The pinned end never moves, so it absorbs the whole correction.
          const ax = i === 0 ? 0 : dx * diff * 0.5;
          const ay = i === 0 ? 0 : dy * diff * 0.5;
          a.x += ax;
          a.y += ay;
          b.x -= i === 0 ? dx * diff : dx * diff * 0.5;
          b.y -= i === 0 ? dy * diff : dy * diff * 0.5;
        }
        pts[0].x = anchor.x;
        pts[0].y = anchor.y;
      }

      // Always keep the loop alive. Stopping on "end point looks slow" froze the rope mid-swing when a
      // drag ended without velocity; instead, only skip the DOM write when nothing visibly moved.
      if (Math.abs(end.x - lastDraw.current.x) + Math.abs(end.y - lastDraw.current.y) > 0.05) {
        lastDraw.current = { x: end.x, y: end.y };
        draw();
      }

      raf.current = requestAnimationFrame(step);
    };

    const start = () => {
      if (raf.current) return;
      raf.current = requestAnimationFrame(step);
    };

    draw();
    // Reduced motion: one static, correctly positioned frame and no loop or listeners at all.
    if (reduceMotion) return;
    start();

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement;
      const isRing = !!target.closest('[data-testid="lanyard-ring"],[data-testid="lanyard-ring-hit"]');
      // Touch drags only from the ring: letting the whole card capture a touch would block scrolling.
      if (event.pointerType === "touch" && !isRing) return;
      const rect = panel.getBoundingClientRect();
      const end = points.current[points.current.length - 1];
      dragging.current = true;
      grab.current = { dx: event.clientX - rect.left - end.x, dy: event.clientY - rect.top - end.y };
      (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
      start();
      event.preventDefault();
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!dragging.current) return;
      const rect = panel.getBoundingClientRect();
      const end = points.current[points.current.length - 1];
      const nx = Math.min(rect.width - 24, Math.max(24, event.clientX - rect.left - grab.current.dx));
      // Cap the pull so the badge can never be dragged past the bottom of its panel.
      const ny = Math.min(rect.height - CARD_H - 20, Math.max(20, event.clientY - rect.top - grab.current.dy));
      end.px = end.x;
      end.py = end.y;
      end.x = nx;
      end.y = ny;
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
          The print work from this group, rigged as a rope: pull the badge and the strap stretches,
          swings and settles. The badge carries this portfolio&apos;s own identity — the HIMSI pattern
          stays on the tiles above.
        </p>

        <div
          ref={panelRef}
          data-testid="lanyard-canvas"
          className="relative mt-4 h-[470px] select-none overflow-hidden rounded-card border border-border bg-surface"
          aria-hidden="true"
        >
          <svg className="absolute inset-0 h-full w-full" role="presentation">
            <path
              data-testid="lanyard-rope"
              ref={pathRef}
              data-role="strap"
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

          {/* Touch handle: a 40px target sitting exactly on the ring. */}
          {/* Touch handle: 44px on the ring, above the card so a finger can actually reach it. */}
          <span
            data-testid="lanyard-ring-hit"
            className="absolute left-1/2 top-[calc(0.5rem+150px+24px)] z-30 h-11 w-11 -translate-x-1/2 touch-none"
          />

          <svg className="pointer-events-none absolute inset-0 z-20 h-full w-full" role="presentation">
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
            <div className="overflow-hidden rounded-[10px] bg-white shadow-[0_12px_28px_rgba(0,0,0,0.38)] ring-1 ring-black/10">
              <div className="relative flex items-center justify-center bg-[#0E1450] px-2 py-2">
                <span className="absolute left-1/2 top-[3px] h-[7px] w-[58px] -translate-x-1/2 rounded-full border border-white/25 bg-[#05070F]" />
                <span className="text-[12px] font-semibold uppercase leading-none tracking-[0.10em] text-white">
                  Navyro
                </span>
              </div>
              <div className="relative w-full" style={{ height: Math.round(CARD_W * 1.25) }}>
                <Image src="/images/profile-navyro.jpg" alt="" fill sizes="140px" />
              </div>
              <div className="bg-white px-2 py-2">
                <p className="text-center text-[12px] font-semibold uppercase leading-none tracking-[0.02em] text-[#0E1450]">
                  UI/UX Designer
                </p>
              </div>
            </div>
          </div>
        </div>

        <figcaption className="mt-3 text-meta leading-relaxed text-text-secondary">
          Rope physics, no library. Mouse and pen drag the badge; on touch the ring is the handle, so
          page scrolling is untouched.
        </figcaption>
      </div>
    </figure>
  );
}
