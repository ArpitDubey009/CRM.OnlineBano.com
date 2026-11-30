import { useEffect, useRef, type ReactNode } from 'react';
import { gsap } from 'gsap';

const reduced = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Fade + rise a block on mount. */
export function Reveal({ children, delay = 0, y = 26, className, style }: { children: ReactNode; delay?: number; y?: number; className?: string; style?: React.CSSProperties }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || reduced()) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(el, { opacity: 0, y }, { opacity: 1, y: 0, duration: 0.7, delay, ease: 'power3.out' });
    }, el);
    return () => ctx.revert();
  }, [delay, y]);
  return <div ref={ref} className={className} style={style}>{children}</div>;
}

/** Stagger direct children (add class "stagger-item" to each). */
export function Stagger({ children, className, style, selector = '.stagger-item', delay = 0.05 }: { children: ReactNode; className?: string; style?: React.CSSProperties; selector?: string; delay?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || reduced()) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(el.querySelectorAll(selector), { opacity: 0, y: 22, scale: 0.98 }, { opacity: 1, y: 0, scale: 1, duration: 0.6, stagger: 0.07, delay, ease: 'power3.out' });
    }, el);
    return () => ctx.revert();
  }, [selector, delay]);
  return <div ref={ref} className={className} style={style}>{children}</div>;
}

/** Animated number counter (GSAP). */
export function CountUp({ value, duration = 1.1 }: { value: number; duration?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const prev = useRef(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (reduced()) { el.textContent = value.toLocaleString('en-IN'); prev.current = value; return; }
    const obj = { v: prev.current };
    const tween = gsap.to(obj, {
      v: value, duration, ease: 'power2.out',
      onUpdate: () => { el.textContent = Math.round(obj.v).toLocaleString('en-IN'); },
    });
    prev.current = value;
    return () => { tween.kill(); };
  }, [value, duration]);
  return <span ref={ref}>{value.toLocaleString('en-IN')}</span>;
}

/** Subtle continuous float for hero elements. */
export function Float({ children, amplitude = 8, duration = 3.4, className, style }: { children: ReactNode; amplitude?: number; duration?: number; className?: string; style?: React.CSSProperties }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || reduced()) return;
    const tween = gsap.to(el, { y: -amplitude, duration, ease: 'sine.inOut', yoyo: true, repeat: -1 });
    return () => { tween.kill(); };
  }, [amplitude, duration]);
  return <div ref={ref} className={className} style={style}>{children}</div>;
}

/** Page-level entrance transition keyed on route. */
export function usePageTransition(dep: string) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || reduced()) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(el, { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 0.5, ease: 'power2.out' });
    }, el);
    return () => ctx.revert();
  }, [dep]);
  return ref;
}
