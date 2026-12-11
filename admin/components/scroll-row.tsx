'use client';
import { createElement, useEffect, useRef, type ReactNode } from 'react';

/**
 * A row that may scroll sideways on phones (segment tabs, quick dates). On load it scrolls the current choice
 * (`aria-current`) into view, so the picked tab is never hidden off the edge. Wider screens wrap as before.
 */
export function ScrollRow({ as = 'div', className, children, ...rest }: {
  as?: 'div' | 'nav'; className?: string; children: ReactNode; role?: string; 'aria-label'?: string;
}) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const cur = el.querySelector<HTMLElement>('[aria-current]');
    if (cur && el.scrollWidth > el.clientWidth) {
      const box = el.getBoundingClientRect(), c = cur.getBoundingClientRect();
      el.scrollLeft += c.left - box.left - (box.width - c.width) / 2;
    }
    // Fade the edge(s) that have more to scroll to, so a hidden tab is never a surprise.
    const mark = () => {
      const more = [el.scrollLeft > 1 && 'left', el.scrollLeft + el.clientWidth < el.scrollWidth - 1 && 'right'].filter(Boolean).join(' ');
      if (more) el.dataset.more = more; else delete el.dataset.more;
    };
    mark();
    el.addEventListener('scroll', mark, { passive: true });
    window.addEventListener('resize', mark);
    return () => { el.removeEventListener('scroll', mark); window.removeEventListener('resize', mark); };
  }, []);
  return createElement(as, { ref, className, ...rest }, children);
}
