'use client';

import { useEffect, useRef } from 'react';
import { useTranslations } from 'next-intl';

const GLYPHS = '01#%/<>=*+';

// The assembled word rests for HOLD ms, then decodes into the other word over
// TRANSITION ms. INTRO delays the first switch until the CSS load-in settles.
const HOLD = 3000;
const TRANSITION = 1400;
const INTRO = 1400;
const CYCLE = (HOLD + TRANSITION) * 2;

// Scroll distance (as a fraction of the hero height) over which the whole
// poster leaves the screen faster than the page itself.
const EXIT_SPAN = 0.8;

// Spread each letter's switch point over (0.15, 0.86) in a shuffled order so
// the word decodes letter by letter instead of left to right.
const thresholds = (n: number) =>
  Array.from({ length: n }, (_, i) => 0.15 + ((((i * 5) % n) + 0.5) / n) * 0.75);

// Same idea for the exit: every letter starts glitching and rising at a
// different scroll point, so the word dissolves out of order.
const exitThresholds = (n: number) =>
  Array.from({ length: n }, (_, i) => 0.02 + (((i * 4 + 1) % n) / n) * 0.45);

const smooth = (t: number) => t * t * (3 - 2 * t);
const clamp = (v: number, min = 0, max = 1) => Math.min(max, Math.max(min, v));

/**
 * Editorial poster hero. The giant word alternates between FROM and TO on a
 * timer and, as the visitor scrolls past the hero, every layer glitches,
 * rises faster than the page and fades out in a deliberately uneven order.
 * DOM updates are done imperatively from a rAF loop to keep animation smooth.
 */
export default function HeroPoster() {
  const t = useTranslations('hero');
  const from = t('wordFrom');
  const to = t('wordTo');
  const stack = t.raw('stack') as string[];
  const slots = Math.max(from.length, to.length);

  const posterRef = useRef<HTMLElement>(null);
  const meterBar = useRef<HTMLElement>(null);
  const meterDot = useRef<HTMLElement>(null);

  useEffect(() => {
    const poster = posterRef.current;
    if (!poster) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const fine = window.matchMedia('(hover: hover)').matches && !reduce;
    const words = [...poster.querySelectorAll<HTMLElement>('.bigword')];
    const sets = words.map((w) => [...w.querySelectorAll<HTMLElement>('span')]);
    const frame = poster.querySelector<HTMLElement>('.frame');
    const thr = thresholds(slots);
    const exitThr = exitThresholds(slots);

    const exits = [...poster.querySelectorAll<HTMLElement>('[data-exit]')].map((el) => ({
      el,
      speed: Number(el.dataset.exit),
      start: Number(el.dataset.exitStart ?? 0),
      window: Number(el.dataset.exitWindow ?? 0.6),
      x: Number(el.dataset.exitX ?? 0),
      rot: Number(el.dataset.exitRot ?? 0),
      keep: Number(el.dataset.exitFade ?? 0) >= 1,
    }));

    let lastKey = '';
    const paint = (tt: number, exit: number) => {
      const key = `${tt.toFixed(4)}|${exit.toFixed(4)}`;
      if (key === lastKey) return;
      lastKey = key;

      sets.forEach((spans) =>
        spans.forEach((sp, i) => {
          let visible = i < to.length || (i < from.length && thr[i] > tt);
          const k = thr[i];
          let ch: string;
          let cls = '';
          if (tt >= k + 0.12 && i < to.length) {
            ch = to[i];
            cls = 'to';
          } else if (tt > k - 0.1 && tt < k + 0.12) {
            ch = GLYPHS[(i * 7 + Math.floor(tt * 60)) % GLYPHS.length];
            cls = 'glitch';
          } else {
            ch = from[i] ?? to[i];
          }

          // Exit: each letter glitches for a moment, then rises and vanishes.
          let dy = 0;
          const e = exitThr[i];
          if (exit >= e + 0.13) {
            visible = false;
          } else if (exit > e - 0.03) {
            const step = (exit - (e - 0.03)) / 0.16;
            ch = GLYPHS[(i * 11 + Math.floor(exit * 90)) % GLYPHS.length];
            cls = 'glitch';
            dy = -step * (50 + (i % 4) * 18);
          }

          sp.hidden = !visible;
          sp.style.transform = dy ? `translate3d(0, ${dy}px, 0)` : '';
          if (!visible) return;
          if (sp.textContent !== ch) sp.textContent = ch;
          sp.className = cls;
        }),
      );

      const pct = `${tt * 100}%`;
      if (meterBar.current) meterBar.current.style.width = pct;
      if (meterDot.current) meterDot.current.style.left = pct;
    };

    // Stop the load-in animations so inline transforms/opacity take over.
    const settle = window.setTimeout(() => {
      words.forEach((w) => w.classList.add('settled'));
      frame?.classList.add('settled');
    }, INTRO);

    // Respect reduced motion: show the first word, fully assembled, no timer.
    if (reduce) {
      paint(0, 0);
      return () => window.clearTimeout(settle);
    }

    let tx = 0;
    let ty = 0;
    let cx = 0;
    let cy = 0;
    let elapsed = -INTRO; // let the intro animation finish before the first hold
    let last = performance.now();
    let raf = 0;
    let visible = true;

    const render = (now: number) => {
      raf = 0;
      elapsed += Math.min(64, Math.max(0, now - last));
      last = now;
      const cycle = elapsed > 0 ? elapsed % CYCLE : 0;
      let tt: number;
      if (cycle < HOLD) tt = 0;
      else if (cycle < HOLD + TRANSITION) tt = smooth((cycle - HOLD) / TRANSITION);
      else if (cycle < HOLD * 2 + TRANSITION) tt = 1;
      else tt = 1 - smooth((cycle - (HOLD * 2 + TRANSITION)) / TRANSITION);

      const rect = poster.getBoundingClientRect();
      const exit = clamp(-rect.top / (rect.height * EXIT_SPAN));
      paint(tt, exit);

      cx += (tx - cx) * 0.08;
      cy += (ty - cy) * 0.08;
      const h = poster.offsetHeight;
      exits.forEach(({ el, speed, start, window, x, rot, keep }) => {
        const m = Number(el.dataset.mx ?? 0);
        // Each element only starts leaving after its own scroll delay and has
        // its own travel window, so the group breaks apart instead of moving
        // as a single block.
        const local = clamp((exit - start) / window);
        const eased = smooth(local);
        const lift = eased * h * speed;
        el.style.transform = `translate3d(${cx * m + eased * x}px, ${cy * m * 0.5 - lift}px, 0) rotate(${eased * rot}deg)`;
        if (keep) return;
        const fade = 1 - clamp((local - 0.2) / 0.8);
        el.style.opacity = fade.toFixed(3);
        el.style.visibility = fade < 0.01 ? 'hidden' : '';
      });

      if (visible) raf = requestAnimationFrame(render);
    };
    const kick = () => {
      if (!raf && visible) raf = requestAnimationFrame(render);
    };
    const onMove = (e: PointerEvent) => {
      const r = poster.getBoundingClientRect();
      tx = (e.clientX - r.left) / r.width - 0.5;
      ty = (e.clientY - r.top) / r.height - 0.5;
    };
    const onLeave = () => {
      tx = ty = 0;
    };
    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) {
        last = performance.now();
        kick();
      }
    });

    if (fine) {
      poster.addEventListener('pointermove', onMove);
      poster.addEventListener('pointerleave', onLeave);
    }
    io.observe(poster);
    paint(0, 0);
    kick();

    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(settle);
      io.disconnect();
      poster.removeEventListener('pointermove', onMove);
      poster.removeEventListener('pointerleave', onLeave);
    };
  }, [from, to, slots]);

  const letters = Array.from({ length: slots }, (_, i) => from[i] ?? '');

  return (
    <section className="poster" id="top" ref={posterRef} aria-label={t('wordLabel')}>
      <div
        className="layer"
        data-depth="0.45"
        data-mx="-16"
        data-exit="0.55"
        data-exit-start="0.18"
        data-exit-window="0.55"
        data-exit-x="-30"
        data-exit-fade="1"
      >
        <h1 className="bigword" aria-label={t('wordLabel')}>
          {letters.map((c, i) => (
            <span key={i} aria-hidden="true">
              {c}
            </span>
          ))}
        </h1>
      </div>

      <div
        className="layer"
        data-depth="0.12"
        data-mx="10"
        data-exit="0.25"
        data-exit-start="0.1"
        data-exit-window="0.65"
        data-exit-fade="1"
      >
        <div className="frame">
          <i
            className="bg"
            data-exit="1.5"
            data-exit-start="0"
            data-exit-window="0.42"
            data-exit-x="16"
            data-exit-rot="-5"
          />
          <i
            className="bg"
            data-exit="2.5"
            data-exit-start="0.12"
            data-exit-window="0.32"
            data-exit-x="-10"
            data-exit-rot="4"
          />
          <i
            className="bg"
            data-exit="1.15"
            data-exit-start="0.05"
            data-exit-window="0.48"
            data-exit-x="24"
            data-exit-rot="-7"
          />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/hero/me-cut.webp"
            alt={t('photoAlt')}
            fetchPriority="high"
            data-exit="0.9"
            data-exit-start="0.1"
            data-exit-window="0.62"
          />
        </div>
      </div>

      {/* Outline copy of the word, drawn over the photo windows. */}
      <div
        className="layer"
        data-depth="0.45"
        data-mx="-16"
        data-exit="0.85"
        data-exit-start="0.15"
        data-exit-window="0.5"
        data-exit-x="22"
        data-exit-fade="1"
        aria-hidden="true"
      >
        <div className="bigword bigword-outline">
          {letters.map((c, i) => (
            <span key={i}>{c}</span>
          ))}
        </div>
      </div>

      <div
        className="layer thirds"
        data-exit="0.5"
        data-exit-start="0.02"
        data-exit-window="0.3"
        aria-hidden="true"
      />
      <div
        className="layer"
        data-depth="0.3"
        data-mx="22"
        data-exit="1.6"
        data-exit-start="0"
        data-exit-window="0.45"
        data-exit-x="44"
        aria-hidden="true"
      >
        <div className="orbit" />
      </div>

      <div className="layer" data-depth="0" data-mx="0">
        <div
          className="mc tl"
          data-exit="0.55"
          data-exit-start="0.02"
          data-exit-window="0.55"
          data-exit-x="-12"
          data-exit-rot="2"
        >
          <b>Lucas Silva Mendes</b>
          {t('role')}
          <br />
          {t('cities')}
        </div>
        <div
          className="mc tr"
          data-exit="0.8"
          data-exit-start="0.12"
          data-exit-window="0.5"
          data-exit-x="20"
          data-exit-rot="-3"
        >
          {t('focus')}
        </div>
        <div
          className="mc ml"
          data-exit="0.8"
          data-exit-start="0.05"
          data-exit-window="0.6"
          data-exit-x="-32"
          data-exit-rot="-2"
        >
          {stack.map((s) => (
            <span key={s}>
              {s}
              <br />
            </span>
          ))}
          <hr />
        </div>
        <div
          className="mc mr"
          data-exit="1.1"
          data-exit-start="0.18"
          data-exit-window="0.45"
          data-exit-x="26"
          data-exit-rot="3"
        >
          <div className="meter" aria-hidden="true">
            <div className="ends">
              <span>{t('meterFrom')}</span>
              <span>{t('meterTo')}</span>
            </div>
            <div className="track">
              <b ref={meterBar} />
              <i ref={meterDot} />
            </div>
          </div>
          <span className="av">
            <i />
            {t('available')}
          </span>
        </div>
        <div
          className="mc bl"
          data-exit="1.3"
          data-exit-start="0.1"
          data-exit-window="0.5"
          data-exit-x="-22"
          data-exit-rot="-4"
        >
          {t('degree')}
          <span className="yr">{t('year')}</span>
        </div>
      </div>
    </section>
  );
}
