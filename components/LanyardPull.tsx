"use client";

import { motion, useMotionValue, useReducedMotion, useTransform } from "framer-motion";

/**
 * The lanyard, rigged so it can be pulled.
 *
 * Physics, and why it is written this way: the strap is pinned at the top, so the clip can never
 * detach from its end. Both the angle and the length of the strap are derived from the clip's offset
 * instead of being animated separately:
 *
 *   angle  = atan2(x, base + y)
 *   length = hypot(base + y, x)
 *
 * That means the strap's tip lands exactly on the clip at every position — no rubber-banding gap
 * between rope and clip, which is the artefact you get when a strap is translated and rotated while
 * the handle follows the pointer independently. Stretching also narrows the strap slightly, the way
 * fabric does when pulled.
 *
 * Deliberate limits:
 * - The strap is drawn flat navy, in the colours sampled from the real print (#02014F..#131647).
 *   The printed HIMSI pattern stays on the archive tiles; a 10px-wide photo strap could not be
 *   enlarged without turning to mush, so this does not pretend to be the printed artwork.
 * - Only the clip is a drag handle, and only it sets `touch-action: none`. Dragging anywhere in the
 *   canvas would swallow page scroll on a phone; a 44px handle does not.
 * - `prefers-reduced-motion`: the drag still works, but the return is instant instead of springing.
 */

const BASE = 188; // resting strap length, px
const STRAP_WIDTH = 30;
const PULL_DOWN = 100;
const PULL_SIDE = 70;
// Hard ceiling on the rope, so even a runaway pointer cannot draw a strap longer than the canvas.
const MAX_REACH = Math.hypot(BASE + PULL_DOWN, PULL_SIDE);

export default function LanyardPull() {
  const reduceMotion = useReducedMotion();
  const x = useMotionValue(0);
  const y = useMotionValue(0);

  // Only downward/sideways travel lengthens the strap; pushing up compresses nothing.
  const reach = useTransform([x, y] as const, ([latestX, latestY]: number[]) =>
    Math.min(MAX_REACH, Math.hypot(BASE + Math.max(0, latestY), latestX))
  );
  const angle = useTransform([x, y] as const, ([latestX, latestY]: number[]) =>
    // Negated on purpose: CSS rotates clockwise, which swings a downward-pointing strap to the LEFT,
    // so a clip pulled to the right needs a negative rotation to keep the tip on the handle.
    (-Math.atan2(latestX, BASE + Math.max(0, latestY)) * 180) / Math.PI
  );
  const stretch = useTransform(reach, (value) => value / BASE);
  // Fabric narrows as it stretches, but only slightly — 1.0 at rest, ~0.94 at full pull.
  const narrow = useTransform(stretch, (value) => 1 - Math.min(0.06, (value - 1) * 0.14));

  const spring = reduceMotion
    ? { duration: 0 }
    : { type: "spring" as const, stiffness: 260, damping: 18, mass: 0.6 };

  return (
    <figure className="border-t border-border pt-10 lg:pt-12">
      <div className="mx-auto w-full max-w-[420px]">
        <p className="text-meta font-semibold uppercase tracking-wider text-accent">Interaction study</p>
        <h2 className="mt-2 font-heading text-h3 font-extrabold tracking-tight text-text-primary">
          The strap, pulled
        </h2>
        <p className="mt-2 text-control leading-relaxed text-text-secondary">
          The lanyard from this group, rigged so it can be pulled: the strap stretches, swings, and
          snaps back. The strap is drawn flat navy — the printed HIMSI pattern stays on the tiles above.
        </p>

        <div
          data-testid="lanyard-canvas"
          className="relative mt-5 h-[340px] select-none overflow-hidden rounded-card border border-border bg-surface"
          aria-hidden="true"
        >
          {/* Anchor the strap hangs from. */}
          <div className="absolute left-1/2 top-0 h-3 w-16 -translate-x-1/2 rounded-b-md bg-border/60" />
          <div className="absolute left-1/2 top-3 h-2 w-2 -translate-x-1/2 rounded-full bg-text-muted shadow-sm" />

          {/* The strap: rotation and stretch live on two separate layers.
              Framer Motion composes the transform as scale-then-rotate, so a non-uniform scale and a
              rotation on the SAME element skews the direction — measured in the browser: the strap
              pointed 14.5° while the clip sat at 8.5°, i.e. the tip visibly left the clip. Splitting
              them (outer rotates, inner stretches) keeps the rope aimed at the handle at every pull. */}
          <motion.div
            data-testid="lanyard-strap"
            className="absolute left-1/2 top-3 origin-top"
            style={{ width: STRAP_WIDTH, height: BASE, marginLeft: -STRAP_WIDTH / 2, rotate: angle }}
          >
            <motion.div
              data-testid="lanyard-strap-fill"
              className="h-full w-full origin-top rounded-[3px]"
              style={{
                scaleY: stretch,
                scaleX: narrow,
                background:
                  "linear-gradient(90deg, #070A2E 0%, #131647 14%, #0E1450 50%, #131647 86%, #070A2E 100%)",
                boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.06)",
              }}
            >
              {/* Woven twill: faint horizontal ribs, the only texture a flat navy strap needs. */}
              <div
                className="h-full w-full rounded-[3px] opacity-40"
                style={{
                  backgroundImage:
                    "repeating-linear-gradient(0deg, rgba(255,255,255,0.10) 0px, rgba(255,255,255,0.10) 1px, rgba(0,0,0,0) 1px, rgba(0,0,0,0) 5px)",
                }}
              />
            </motion.div>
          </motion.div>

          {/* The clip: the only drag handle, positioned at the strap's tip and moved in canvas space. */}
          <motion.div
            data-testid="lanyard-clip"
            className="absolute top-[calc(0.75rem+188px)] z-10 grid h-9 w-14 cursor-grab touch-none place-items-center rounded-md active:cursor-grabbing"
            style={{
              // Explicit left offset instead of -translate-x-1/2: Framer Motion rewrites the
              // transform it needs for x/y, which silently dropped the CSS centring and left the
              // clip 28px to the right of the strap (measured in the browser).
              left: "calc(50% - 28px)",
              x,
              y,
              background: "linear-gradient(180deg, #C9CFD8 0%, #8A939F 45%, #5E6773 100%)",
              boxShadow: "0 1px 2px rgba(0,0,0,0.35), inset 0 1px 0 rgba(255,255,255,0.55)",
            }}
            drag
            dragSnapToOrigin
            dragMomentum={false}
            // No elastic overshoot: with `dragElastic` set, a long pull took the clip 186px sideways and
            // stretched the strap to 446px inside a 340px canvas — measured, and it left the frame.
            // The spring on release is what supplies the give; the limits stay hard.
            dragElastic={0}
            dragConstraints={{ top: 0, bottom: PULL_DOWN, left: -PULL_SIDE, right: PULL_SIDE }}
            transition={spring}
          >
            <span className="h-1.5 w-7 rounded-full bg-black/35" />
          </motion.div>

          <p className="pointer-events-none absolute left-3 top-3 text-meta uppercase tracking-wider text-text-muted">
            Drag the clip
          </p>
        </div>

        <figcaption className="mt-3 text-meta leading-relaxed text-text-secondary">
          Drawn flat in the print colours, not the HIMSI pattern. Pointer and pen only — on touch the
          clip still moves, but page scrolling is left alone.
        </figcaption>
      </div>
    </figure>
  );
}
