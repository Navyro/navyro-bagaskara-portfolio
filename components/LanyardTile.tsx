"use client";

import { motion, useReducedMotion } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

/**
 * Drag-with-spring for the two lanyard pieces in /design.
 *
 * Why this exists: a lanyard is a physical object, and the archive already shows it as a product
 * mockup. Letting the tile swing gives the piece a quality a caption cannot — but only if it never
 * costs a visitor anything. That constraint drives every rule below.
 *
 * - **Mouse and pen only.** Drag is enabled only for `(hover: hover) and (pointer: fine)`. On a phone
 *   or tablet the wrapper is a plain <div>: dragging inside a scrolling page means setting
 *   `touch-action: none`, and that hijacks the vertical scroll gesture over a tile that occupies a
 *   third of the screen. Tapping still opens the lightbox as before.
 * - **Never blocks the click.** A drag ends with a `click` on the parent <button>, which would open the
 *   lightbox after every pull. Movement is measured during the drag and any click that follows more
 *   than 4px of travel is cancelled in the capture phase, so a real click still works.
 * - **Never blocks the keyboard.** The drag wrapper is not focusable and adds no handler on the button,
 *   so Enter/Space on the focused tile behaves exactly as before.
 * - **Respects reduced motion.** With `prefers-reduced-motion` the wrapper is not animated at all.
 *
 * The pull is deliberately short (18px) and elastic: it reads as a badge on a strap returning to rest,
 * not as a draggable object that can be thrown across the page.
 */

const DRAG_LIMIT = 18;
const CLICK_TOLERANCE = 4;

export default function LanyardTile({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  const reduceMotion = useReducedMotion();
  const [finePointer, setFinePointer] = useState(false);
  const furthest = useRef(0);

  useEffect(() => {
    const query = window.matchMedia("(hover: hover) and (pointer: fine)");
    const sync = () => setFinePointer(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);

  const draggable = finePointer && !reduceMotion;

  if (!draggable) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      className={`lanyard-drag ${className ?? ""} cursor-grab active:cursor-grabbing`}
      // `touch-action` is forced in app/globals.css (.lanyard-drag) because the inline prop loses to
      // the style Framer Motion writes; see the comment there for the measurement.
      drag
      dragSnapToOrigin
      dragMomentum={false}
      dragElastic={0.4}
      dragConstraints={{ left: -DRAG_LIMIT, right: DRAG_LIMIT, top: -DRAG_LIMIT, bottom: DRAG_LIMIT }}
      whileDrag={{ scale: 1.015, rotate: -1.2 }}
      transition={{ type: "spring", stiffness: 260, damping: 20 }}
      onDragStart={() => {
        furthest.current = 0;
      }}
      onDrag={(_, info) => {
        furthest.current = Math.max(
          furthest.current,
          Math.abs(info.offset.x),
          Math.abs(info.offset.y)
        );
      }}
      onClickCapture={(event) => {
        if (furthest.current > CLICK_TOLERANCE) {
          event.preventDefault();
          event.stopPropagation();
        }
        furthest.current = 0;
      }}
    >
      {children}
    </motion.div>
  );
}
