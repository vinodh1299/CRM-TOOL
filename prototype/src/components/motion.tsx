/**
 * Shared motion primitives used across every page. Only transform and
 * opacity are animated. MotionConfig reducedMotion="user" (main.tsx) turns
 * transform animations off for users who ask for reduced motion.
 */
import { useEffect, useRef } from 'react';
import { animate, useReducedMotion, type Variants } from 'framer-motion';
import { EASE_OUT, MOTION } from './dashboard/tokens';

const nf = new Intl.NumberFormat('en-IN');

export const PAGE = {
  enter: 0.35,
  exit: 0.15,
  rise: 12,
  exitRise: -8,
  stagger: 0.05,
  modalScale: 0.96,
  modalRise: 8,
  toastSlide: 24,
} as const;

/** Route-level transition. Children with variants stagger in. */
export const pageVariants: Variants = {
  hidden: { opacity: 0, y: PAGE.rise },
  show: {
    opacity: 1,
    y: 0,
    transition: { duration: PAGE.enter, ease: EASE_OUT, staggerChildren: PAGE.stagger, delayChildren: PAGE.stagger },
  },
  exit: { opacity: 0, y: PAGE.exitRise, transition: { duration: PAGE.exit, ease: 'easeIn' } },
};

/** Staggered entrance for groups. */
export const containerVariants: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: MOTION.stagger } },
};

/** Fade + rise for a single card or block. */
export const itemVariants: Variants = {
  hidden: { opacity: 0, y: MOTION.rise },
  show: { opacity: 1, y: 0, transition: { duration: MOTION.enter, ease: EASE_OUT } },
};

export const fadeSwap = {
  initial: { opacity: 0, y: 6 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -6 },
  transition: { duration: MOTION.crossFade, ease: EASE_OUT },
} as const;

export const modalMotion = {
  initial: { opacity: 0, scale: PAGE.modalScale, y: PAGE.modalRise },
  animate: { opacity: 1, scale: 1, y: 0 },
  transition: { duration: 0.22, ease: EASE_OUT },
} as const;

/** Counts up to `value` over 1 s by writing to the DOM directly (no re-renders). */
export function AnimatedNumber({ value, className }: { value: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const from = useRef(0);
  const reduce = useReducedMotion();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (reduce) {
      el.textContent = nf.format(value);
      from.current = value;
      return;
    }
    const controls = animate(from.current, value, {
      duration: MOTION.countUp,
      ease: EASE_OUT,
      onUpdate: (v) => {
        el.textContent = nf.format(Math.round(v));
      },
    });
    from.current = value;
    return () => controls.stop();
  }, [value, reduce]);
  return (
    <>
      <span ref={ref} aria-hidden className={['tabular-nums', className].filter(Boolean).join(' ')}>
        {reduce ? nf.format(value) : '0'}
      </span>
      <span className="sr-only">{nf.format(value)}</span>
    </>
  );
}
