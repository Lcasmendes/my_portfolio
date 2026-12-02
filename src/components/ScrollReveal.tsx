'use client';

import { useEffect } from 'react';

// Content blocks that fade in as they enter the viewport. The hero is left
// out on purpose: it has its own scroll-driven exit animation.
const SELECTOR = [
  '.intro .lead',
  '.intro .fig',
  '.intro .btn',
  '.sec-head > *',
  '.work > .card',
  '.tabbar',
  '.sk-detail',
  '.constellation',
  '.ql > .q',
  '.contact-box > div:first-child > *',
  '.links > *',
  '.site-footer .wrap > *',
  '.notfound > *',
].join(',');

/**
 * Progressive scroll reveal: only elements that are still below the fold get
 * hidden, so nothing flashes on load. Classes are removed once the fade ends,
 * leaving each component's own hover transitions untouched.
 */
export default function ScrollReveal() {
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const seen = new WeakSet<HTMLElement>();
    const timers = new Set<number>();

    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          const el = entry.target as HTMLElement;
          io.unobserve(el);
          el.classList.add('is-in');
          const wait = Number(el.dataset.revealDelay ?? 0) + 900;
          const id = window.setTimeout(() => {
            timers.delete(id);
            el.classList.remove('reveal', 'is-in');
          }, wait);
          timers.add(id);
        });
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.08 },
    );

    const register = (el: HTMLElement) => {
      if (seen.has(el)) return;
      seen.add(el);

      // Stagger elements that share a parent (cards, header lines, links…).
      const siblings = el.parentElement
        ? [...el.parentElement.children].filter((child) => child.matches(SELECTOR))
        : [];
      const order = Math.max(0, siblings.indexOf(el));
      el.dataset.revealDelay = String(order * 70);

      const rect = el.getBoundingClientRect();
      const onScreen = rect.bottom > 0 && rect.top < window.innerHeight;
      if (onScreen) {
        // Already visible (initial paint, route change, deep link): keep it.
        el.classList.add('is-in');
        return;
      }
      el.classList.add('reveal');
      io.observe(el);
    };

    const scan = (root: ParentNode) => {
      root.querySelectorAll<HTMLElement>(SELECTOR).forEach(register);
    };

    scan(document);

    // Tab switches and locale changes can mount new blocks after hydration.
    const mo = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => {
        mutation.addedNodes.forEach((node) => {
          if (!(node instanceof HTMLElement)) return;
          if (node.matches(SELECTOR)) register(node);
          scan(node);
        });
      });
    });
    mo.observe(document.body, { childList: true, subtree: true });

    return () => {
      io.disconnect();
      mo.disconnect();
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, []);

  return null;
}
