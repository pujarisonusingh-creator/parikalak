/**
 * PARIKALAK PK-01 — Kinetic & Procedural Calculator
 * ------------------------------------------------------------------
 * Single-file React artifact.
 *   React · Tailwind CSS · framer-motion · lucide-react · Web Audio API
 *
 * Sections
 *   1. Math engine      — token model, recursive-descent parser, formatting
 *   2. Input reducer    — pure keypress → expression state machine
 *   3. Sound engine     — procedural Web Audio synthesis, 3 sound profiles
 *   4. Theme engine     — material / lighting / physics tokens per theme
 *   5. UI components    — keycaps, switches, OLED display, tape, backdrop
 *   6. Main component   — orchestration, keyboard parity, persistence
 */
import React, { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { KEY_SAMPLES } from './keySamples.js';
import {
  AnimatePresence,
  animate,
  motion,
  useAnimationControls,
  useMotionTemplate,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
} from 'framer-motion';
import {
  AudioLines,
  Delete,
  Divide,
  Download,
  Equal,
  Layers3,
  Maximize2,
  Minus,
  Percent,
  Plus,
  Rotate3d,
  RotateCcw,
  ScrollText,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';

/* ================================================================== */
/* 1. MATH ENGINE                                                      */
/* ================================================================== */

/**
 * Expressions are arrays of tokens:
 *   { k, t: 'num',   v: '12.5', locked?, pillId? }   number literal (locked = result/injected, not editable)
 *   { k, t: 'op',    v: '+' | '-' | '*' | '/' | '^' } binary (or unary minus, decided by context)
 *   { k, t: 'fn',    v: 'sin' | 'asin' | 'log' | 'sqrt' … } function incl. its opening paren
 *   { k, t: 'lp' } / { k, t: 'rp' }                  parentheses
 *   { k, t: 'const', v: 'π' | 'e' }
 *   { k, t: 'post',  v: '%' | '!' }                  postfix operators
 */
export class CalcError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}
const fail = (code) => {
  throw new CalcError(code);
};

/** Round away binary floating-point noise: 0.1 + 0.2 → 0.3. */
export function cleanNumber(v) {
  if (v === 0) return 0;
  const c = parseFloat(v.toPrecision(12));
  return Object.is(c, -0) ? 0 : c;
}

function factorial(n) {
  const r = cleanNumber(n);
  if (r < 0 || !Number.isInteger(r)) fail('DOMAIN');
  if (r > 170) fail('OVERFLOW');
  let out = 1;
  for (let k = 2; k <= r; k += 1) out *= k;
  return out;
}

/** Safe recursive-descent evaluator (no eval). Unclosed parens are auto-closed. */
export function evaluateTokens(tokens, angle = 'DEG') {
  if (!tokens.length) fail('EMPTY');
  let i = 0;
  const peek = () => tokens[i];
  const isOp = (t, ...vs) => !!t && t.t === 'op' && vs.includes(t.v);
  const startsOperand = (t) => !!t && (t.t === 'num' || t.t === 'const' || t.t === 'lp' || t.t === 'fn');
  const toRad = (x) => (angle === 'DEG' ? (x * Math.PI) / 180 : x);
  const fromRad = (x) => (angle === 'DEG' ? (x * 180) / Math.PI : x);
  const snap = (x) => (Math.abs(x) < 1e-12 ? 0 : x);

  const applyFn = (name, x) => {
    switch (name) {
      case 'sin':
        return snap(Math.sin(toRad(x)));
      case 'cos':
        return snap(Math.cos(toRad(x)));
      case 'tan': {
        if (angle === 'DEG' && Math.abs((((x % 180) + 180) % 180) - 90) < 1e-9) fail('DOMAIN');
        if (Math.abs(Math.cos(toRad(x))) < 1e-15) fail('DOMAIN');
        return snap(Math.tan(toRad(x)));
      }
      case 'asin':
        if (x < -1 || x > 1) fail('DOMAIN');
        return fromRad(Math.asin(x));
      case 'acos':
        if (x < -1 || x > 1) fail('DOMAIN');
        return fromRad(Math.acos(x));
      case 'atan':
        return fromRad(Math.atan(x));
      case 'log':
        if (x <= 0) fail('DOMAIN');
        return Math.log10(x);
      case 'ln':
        if (x <= 0) fail('DOMAIN');
        return Math.log(x);
      case 'sqrt':
        if (x < 0) fail('DOMAIN');
        return Math.sqrt(x);
      case 'cbrt':
        return Math.cbrt(x);
      default:
        return fail('SYNTAX');
    }
  };

  const closeParen = () => {
    const t = peek();
    if (!t) return; // auto-close at end of input
    if (t.t === 'rp') {
      i += 1;
      return;
    }
    fail('SYNTAX');
  };

  // primary := num | const | '(' expr ')' | fn expr ')'
  const primary = () => {
    const t = tokens[i++];
    if (!t) fail('SYNTAX');
    switch (t.t) {
      case 'num': {
        const v = parseFloat(t.v);
        if (!Number.isFinite(v)) fail('SYNTAX');
        return { v };
      }
      case 'const':
        return { v: t.v === 'π' ? Math.PI : Math.E };
      case 'lp': {
        const e = expr();
        closeParen();
        return { v: e.v };
      }
      case 'fn': {
        const e = expr();
        closeParen();
        return { v: applyFn(t.v, e.v) };
      }
      default:
        return fail('SYNTAX');
    }
  };

  // postfix := primary ('%' | '!')*
  const postfix = () => {
    let p = primary();
    while (peek() && peek().t === 'post') {
      const op = tokens[i++].v;
      p = op === '%' ? { v: p.v / 100, pct: true, raw: p.v } : { v: factorial(p.v) };
    }
    return p;
  };

  // power := postfix ('^' unary)?   — right associative via unary → power
  const power = () => {
    const base = postfix();
    if (isOp(peek(), '^')) {
      i += 1;
      if (!peek()) fail('SYNTAX');
      const ex = unary();
      if (base.v === 0 && ex.v < 0) fail('DIV0');
      return { v: Math.pow(base.v, ex.v) };
    }
    return base;
  };

  // unary := ('-' | '+') unary | power      → -2^2 = -4
  const unary = () => {
    const t = peek();
    if (isOp(t, '-')) {
      i += 1;
      if (!peek()) fail('SYNTAX');
      const r = unary();
      return { ...r, v: -r.v, raw: r.raw != null ? -r.raw : undefined };
    }
    if (isOp(t, '+')) {
      i += 1;
      return unary();
    }
    return power();
  };

  // term := unary (('*' | '/') unary | implicit-multiplication unary)*
  const term = () => {
    let left = unary();
    for (;;) {
      const t = peek();
      if (isOp(t, '*', '/')) {
        i += 1;
        if (!peek()) fail('SYNTAX');
        const right = unary();
        if (t.v === '*') left = { v: left.v * right.v };
        else {
          if (right.v === 0) fail('DIV0');
          left = { v: left.v / right.v };
        }
      } else if (startsOperand(t)) {
        const right = unary();
        left = { v: left.v * right.v };
      } else break;
    }
    return left;
  };

  // expr := term (('+' | '-') term)*     — "200 + 10%" adds 10 % of 200
  function expr() {
    let left = term();
    while (isOp(peek(), '+', '-')) {
      const op = tokens[i++].v;
      if (!peek()) fail('SYNTAX');
      const right = term();
      const r = right.pct ? (left.v * right.raw) / 100 : right.v;
      left = { v: op === '+' ? left.v + r : left.v - r };
    }
    return left;
  }

  const result = expr();
  if (i < tokens.length) fail('SYNTAX');
  if (Number.isNaN(result.v)) fail('DOMAIN');
  if (!Number.isFinite(result.v)) fail('OVERFLOW');
  return cleanNumber(result.v);
}

const SUPERSCRIPT = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '-': '⁻' };

/** Number → raw token string (plain decimal, or exponential when extreme). */
export function numberToRaw(v) {
  const a = Math.abs(v);
  if (a !== 0 && (a >= 1e15 || a < 1e-6)) {
    const [m, e] = v.toExponential(10).split('e');
    return `${m.replace(/\.?0+$/, '')}e${e}`;
  }
  return String(v);
}

/** Raw token string → display string with thousands separators and ×10ⁿ notation. */
export function formatRaw(raw) {
  if (/e/i.test(raw)) {
    const [m, e] = raw.toLowerCase().split('e');
    const exp = String(parseInt(e, 10))
      .split('')
      .map((ch) => SUPERSCRIPT[ch] ?? ch)
      .join('');
    return `${formatRaw(m)}×10${exp}`;
  }
  const neg = raw.startsWith('-');
  const body = neg ? raw.slice(1) : raw;
  const dot = body.indexOf('.');
  const int = dot === -1 ? body : body.slice(0, dot);
  const frac = dot === -1 ? '' : body.slice(dot);
  return `${neg ? '−' : ''}${(int || '0').replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${frac}`;
}

export const formatValue = (v) => formatRaw(numberToRaw(v));

const FN_LABEL = { sin: 'sin', cos: 'cos', tan: 'tan', asin: 'sin⁻¹', acos: 'cos⁻¹', atan: 'tan⁻¹', log: 'log', ln: 'ln', sqrt: '√', cbrt: '∛' };
const OP_LABEL = { '+': '+', '-': '−', '*': '×', '/': '÷', '^': '^' };

const isUnaryAt = (tokens, idx) =>
  tokens[idx]?.t === 'op' && tokens[idx].v === '-' && (idx === 0 || ['op', 'lp', 'fn'].includes(tokens[idx - 1].t));

export function tokenText(t) {
  switch (t.t) {
    case 'num':
      return formatRaw(t.v);
    case 'op':
      return OP_LABEL[t.v];
    case 'fn':
      return `${FN_LABEL[t.v]}(`;
    case 'lp':
      return '(';
    case 'rp':
      return ')';
    default:
      return t.v;
  }
}

export function exprToText(tokens) {
  return tokens
    .map((t, idx) => (t.t === 'op' && t.v !== '^' && !isUnaryAt(tokens, idx) ? ` ${OP_LABEL[t.v]} ` : tokenText(t)))
    .join('');
}

// Errors roast you (gently): a random one-liner, with the technical name underneath in brackets.
export const ERROR_ROASTS = {
  SYNTAX: {
    note: 'syntax error',
    lines: [
      'Did you type that with your elbow?',
      'Bold of you to call that math',
      'Keyboard smash detected',
      'My circuits just filed a complaint',
      'That’s not math, that’s chaos',
      'Even autocorrect gave up on you',
    ],
  },
  DIV0: {
    note: 'division by zero',
    lines: [
      'Zero said no. Respect it.',
      'Nice try, black hole maker',
      'You just tried to break physics',
      'Infinity called. It’s embarrassed.',
      'Dividing by zero? Bold. Wrong.',
    ],
  },
  DOMAIN: {
    note: 'domain error',
    lines: [
      'Math said: not in my house',
      'Wrong neighbourhood, buddy',
      'That number isn’t on the list',
      'Even your teacher would wince',
      'Nope. Not even in theory.',
    ],
  },
  OVERFLOW: {
    note: 'overflow',
    lines: [
      'Easy there, billionaire',
      'That number needs its own planet',
      'I’m a calculator, not a galaxy',
      'Too big. Go touch grass.',
    ],
  },
  EMPTY: { note: 'empty', lines: ['You pressed = on nothing. Iconic.'] },
};
const FALLBACK_ROAST = { note: 'error', lines: ['Something went sideways'] };
const errorText = (code) => {
  const r = ERROR_ROASTS[code] ?? FALLBACK_ROAST;
  return { line: r.lines[0], note: r.note };
};
/** A random roast for this error, never the same line twice in a row. */
export function pickRoast(code, previous) {
  const r = ERROR_ROASTS[code] ?? FALLBACK_ROAST;
  const pool = r.lines.length > 1 ? r.lines.filter((l) => l !== previous) : r.lines;
  return { line: pool[Math.floor(Math.random() * pool.length)], note: r.note };
}

/* ================================================================== */
/* 2. INPUT REDUCER                                                    */
/* ================================================================== */

let tokSeq = 0;
const mk = (t, v, extra) => ({ k: `t${(tokSeq += 1)}`, t, v, ...extra });
const isOperandEnd = (t) => !!t && (t.t === 'num' || t.t === 'const' || t.t === 'rp' || t.t === 'post');
export const countOpen = (tokens) =>
  tokens.reduce((n, t) => n + (t.t === 'lp' || t.t === 'fn' ? 1 : t.t === 'rp' ? -1 : 0), 0);
const lastOf = (arr) => arr[arr.length - 1];
const MAX_TOKENS = 64;
const MAX_DIGITS = 15;

export const INITIAL_CALC = { tokens: [], justEvaluated: false, lastExpr: [], error: null };

/**
 * Pure state transition. Returns { state, fx } where fx is a side-effect
 * hint for the UI: ok | deny | swap | back | clear | rewind | inject | equals | error | repeat.
 */
export function reduceInput(s, input, angle = 'DEG') {
  const deny = { state: s, fx: 'deny' };
  if (input.type === 'clear') return { state: { ...INITIAL_CALC, lastExpr: s.lastExpr }, fx: 'clear' };

  const tokens = s.tokens;
  const fresh = s.justEvaluated;
  const result = fresh ? tokens[0] : null;
  const done = (next, fx = 'ok') => ({ state: { tokens: next, justEvaluated: false, lastExpr: s.lastExpr, error: null }, fx });
  const startFresh = () => (fresh ? [] : tokens);
  // Insert an explicit × when a number would otherwise butt against an operand ("π2" → "π×2").
  const withOperand = (arr, tok) => {
    const out = [...arr];
    if (isOperandEnd(lastOf(out)) && tok.t === 'num') out.push(mk('op', '*'));
    out.push(tok);
    return out;
  };

  const growing = !['back', 'equals', 'neg', 'load'].includes(input.type);
  if (growing && !fresh && tokens.length >= MAX_TOKENS) return deny;

  switch (input.type) {
    case 'digit': {
      const base = startFresh();
      const l = lastOf(base);
      if (l && l.t === 'num' && !l.locked) {
        if (l.v.replace(/\D/g, '').length >= MAX_DIGITS) return deny;
        return done([...base.slice(0, -1), { ...l, v: l.v === '0' ? input.v : l.v + input.v }]);
      }
      return done(withOperand(base, mk('num', input.v)));
    }
    case 'dot': {
      const base = startFresh();
      const l = lastOf(base);
      if (l && l.t === 'num' && !l.locked) {
        if (l.v.includes('.')) return deny;
        return done([...base.slice(0, -1), { ...l, v: `${l.v}.` }]);
      }
      return done(withOperand(base, mk('num', '0.')));
    }
    case 'op': {
      const l = lastOf(tokens);
      if (!l) return input.v === '-' ? done([mk('op', '-')]) : deny;
      if (l.t === 'lp' || l.t === 'fn') return input.v === '-' ? done([...tokens, mk('op', '-')]) : deny;
      if (l.t === 'op') {
        if (input.v === '-' && l.v !== '-' && l.v !== '+') return done([...tokens, mk('op', '-')]);
        let base = tokens.slice(0, -1);
        while (lastOf(base) && lastOf(base).t === 'op') base = base.slice(0, -1);
        if (!isOperandEnd(lastOf(base))) return input.v === '-' ? done([...base, mk('op', '-')]) : deny;
        return done([...base, mk('op', input.v)], 'swap');
      }
      return done([...tokens, mk('op', input.v)]);
    }
    case 'fn':
      if (fresh) return done([mk('fn', input.v), result]);
      return done([...tokens, mk('fn', input.v)]);
    case 'const':
      return done([...startFresh(), mk('const', input.v)]);
    case 'lp':
      return done([...startFresh(), mk('lp', '(')]);
    case 'rp': {
      if (fresh || countOpen(tokens) <= 0 || !isOperandEnd(lastOf(tokens))) return deny;
      return done([...tokens, mk('rp', ')')]);
    }
    case 'post': {
      const l = lastOf(tokens);
      if (!isOperandEnd(l) || (l.t === 'post' && l.v === input.v)) return deny;
      return done([...tokens, mk('post', input.v)]);
    }
    case 'square': {
      if (!isOperandEnd(lastOf(tokens))) return deny;
      return done([...tokens, mk('op', '^'), mk('num', '2', { locked: true })]);
    }
    case 'pow10': {
      if (fresh) return done([mk('num', '10', { locked: true }), mk('op', '^'), mk('lp', '('), result]);
      return done([...withOperand(tokens, mk('num', '10', { locked: true })), mk('op', '^'), mk('lp', '(')]);
    }
    case 'exp': {
      if (fresh) return done([mk('const', 'e'), mk('op', '^'), mk('lp', '('), result]);
      return done([...tokens, mk('const', 'e'), mk('op', '^'), mk('lp', '(')]);
    }
    case 'neg': {
      const flip = (raw) => (raw.startsWith('-') ? raw.slice(1) : `-${raw}`);
      if (fresh) {
        if (parseFloat(result.v) === 0) return deny;
        return { state: { ...s, tokens: [{ ...result, v: flip(result.v) }], error: null }, fx: 'ok' };
      }
      const l = lastOf(tokens);
      if (l && l.t === 'num') {
        const idx = tokens.length - 1;
        const prev = tokens[idx - 1];
        if (l.locked) {
          if (parseFloat(l.v) === 0) return deny;
          return done([...tokens.slice(0, -1), { ...l, v: flip(l.v) }]);
        }
        if (prev && isUnaryAt(tokens, idx - 1)) return done([...tokens.slice(0, idx - 1), l]);
        if (prev && prev.t === 'op' && (prev.v === '-' || prev.v === '+')) {
          return done([...tokens.slice(0, idx - 1), mk('op', prev.v === '-' ? '+' : '-'), l]);
        }
        if (!prev || prev.t === 'op' || prev.t === 'lp' || prev.t === 'fn') {
          return done([...tokens.slice(0, idx), mk('op', '-'), l]);
        }
        return deny;
      }
      if (l && isUnaryAt(tokens, tokens.length - 1)) return done(tokens.slice(0, -1));
      if (!l || l.t === 'lp' || l.t === 'fn' || (l.t === 'op' && ['*', '/', '^'].includes(l.v))) {
        return done([...tokens, mk('op', '-')]);
      }
      return deny;
    }
    case 'back': {
      if (fresh) {
        // Time-travel: backspace after "=" re-opens the evaluated expression for editing.
        if (!s.lastExpr.length) return { state: { ...INITIAL_CALC }, fx: 'clear' };
        return done(s.lastExpr, 'rewind');
      }
      if (!tokens.length) return s.error ? done(tokens, 'back') : deny;
      const l = lastOf(tokens);
      if (l.t === 'num' && !l.locked && l.v.length > 1) return done([...tokens.slice(0, -1), { ...l, v: l.v.slice(0, -1) }], 'back');
      return done(tokens.slice(0, -1), 'back');
    }
    case 'inject': {
      const tok = mk('num', input.raw, { locked: true, pillId: input.pillId });
      if (fresh || !tokens.length) return done([tok], 'inject');
      return done(withOperand(tokens, tok), 'inject');
    }
    case 'load':
      return done(
        input.tokens.map((t) => mk(t.t, t.v, t.locked ? { locked: true } : undefined)),
        'rewind',
      );
    case 'equals': {
      if (fresh) return { state: s, fx: 'repeat' };
      if (!tokens.length) return deny;
      try {
        const value = evaluateTokens(tokens, angle);
        const closers = Array.from({ length: Math.max(0, countOpen(tokens)) }, () => mk('rp', ')'));
        const expr = [...tokens, ...closers];
        return {
          state: { tokens: [mk('num', numberToRaw(value), { locked: true })], justEvaluated: true, lastExpr: expr, error: null },
          fx: 'equals',
          value,
          expr,
        };
      } catch (e) {
        return { state: { ...s, error: e instanceof CalcError ? e.code : 'SYNTAX' }, fx: 'error' };
      }
    }
    default:
      return deny;
  }
}

/* ================================================================== */
/* 3. SOUND ENGINE — procedural Web Audio synthesis                    */
/* ================================================================== */

const PENTATONIC = [440, 523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51, 1567.98, 1760];

/**
 * Key sound packs. "theme" keeps each theme's own key sounds; the others replace only the
 * key press and release sounds (the "=" chord, error buzz and switch sounds stay with the theme).
 * "made" packs are synthesised in code; "recorded" packs play real keystrokes cut from
 * keyboard recordings (src/keySamples.js).
 */
export const SOUND_PACKS = [
  { id: 'theme', name: 'Theme', note: 'each theme\u2019s own sound', kind: 'made' },
  { id: 'creamy', name: 'Creamy', note: 'smooth, muted, lubed', kind: 'made' },
  { id: 'thocky', name: 'Thocky', note: 'deep, woody thock', kind: 'made' },
  { id: 'clicky', name: 'Clicky', note: 'crisp click and spring', kind: 'made' },
  { id: 'bubble', name: 'Bubble', note: 'soft water pops', kind: 'made' },
  { id: 'satisfying', name: 'Satisfying', note: 'deep mechanical', kind: 'recorded' },
  { id: 'clack', name: 'Clack', note: 'bright, crisp typing', kind: 'recorded' },
  { id: 'rapid', name: 'Rapid', note: 'fast typist', kind: 'recorded' },
];

/** `context` lets tests and demos render into an OfflineAudioContext instead of the speakers. */
export function createSoundEngine({ context } = {}) {
  let ctx = context ?? null;
  let out = null;
  let packBus = null;
  let noiseBuf = null;
  let muted = false;
  let pack = 'theme';

  const init = () => {
    if (!ctx) {
      if (typeof window === 'undefined') return null;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try {
        ctx = new AC();
      } catch {
        return null;
      }
    }
    if (!out) {
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.knee.value = 10;
      comp.ratio.value = 4;
      comp.attack.value = 0.002;
      comp.release.value = 0.15;
      out = ctx.createGain();
      out.gain.value = 0.75;
      out.connect(comp);
      comp.connect(ctx.destination);
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let n = 0; n < d.length; n += 1) d[n] = Math.random() * 2 - 1;

      // Sound packs play through a tiny "desk and room" reverb, which is most of what makes
      // recorded keyboard ASMR feel close and physical.
      packBus = ctx.createGain();
      const len = Math.floor(ctx.sampleRate * 0.3);
      const ir = ctx.createBuffer(2, len, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch += 1) {
        const data = ir.getChannelData(ch);
        for (let n = 0; n < len; n += 1) {
          const x = n / ctx.sampleRate;
          data[n] = (Math.random() * 2 - 1) * Math.exp(-x * 18) * Math.min(1, x / 0.003);
        }
      }
      const room = ctx.createConvolver();
      room.buffer = ir;
      const roomTone = ctx.createBiquadFilter();
      roomTone.type = 'lowpass';
      roomTone.frequency.value = 3200;
      const wet = ctx.createGain();
      wet.gain.value = 0.16;
      packBus.connect(out);
      packBus.connect(room);
      room.connect(roomTone);
      roomTone.connect(wet);
      wet.connect(out);
    }
    if (!context && ctx.state === 'suspended') ctx.resume().catch(() => {});
    if (KEY_SAMPLES[pack]) loadBank(pack);
    return ctx;
  };

  const envelope = (g, t, a, peak, dec) => {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec);
  };

  const tone = ({ type = 'sine', f, f2, t, a = 0.002, d = 0.1, g = 0.2, detune = 0, filter, dest = out }) => {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + a + d);
    o.detune.value = detune;
    const gain = ctx.createGain();
    envelope(gain, t, a, g, d);
    let node = o;
    if (filter) {
      const fl = ctx.createBiquadFilter();
      fl.type = filter.type;
      fl.frequency.setValueAtTime(filter.f, t);
      if (filter.f2) fl.frequency.exponentialRampToValueAtTime(filter.f2, t + a + d);
      fl.Q.value = filter.q ?? 1;
      o.connect(fl);
      node = fl;
    }
    node.connect(gain);
    gain.connect(dest);
    o.start(t);
    o.stop(t + a + d + 0.05);
  };

  const burst = ({ t, d = 0.03, a = 0.001, type = 'bandpass', f = 3000, f2, q = 1, g = 0.3, dest = out }) => {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const fl = ctx.createBiquadFilter();
    fl.type = type;
    fl.frequency.setValueAtTime(f, t);
    if (f2) fl.frequency.exponentialRampToValueAtTime(f2, t + a + d);
    fl.Q.value = q;
    const gain = ctx.createGain();
    envelope(gain, t, a, g, d);
    src.connect(fl);
    fl.connect(gain);
    gain.connect(dest);
    src.start(t, Math.random() * 0.6);
    src.stop(t + a + d + 0.05);
  };

  const jitter = (amt = 0.08) => 1 + (Math.random() - 0.5) * amt;

  const PROFILES = {
    /* TE-01 — crisp mechanical switch, bell-like confirmation chime */
    te: {
      press() {
        const t = ctx.currentTime;
        const j = jitter();
        burst({ t, d: 0.022, type: 'bandpass', f: 4200 * j, q: 1.6, g: 0.55 });
        burst({ t, d: 0.008, type: 'highpass', f: 8000, q: 0.7, g: 0.2 });
        tone({ type: 'triangle', f: 2400 * j, t, d: 0.014, g: 0.05 });
        tone({ type: 'sine', f: 330 * j, f2: 170, t, d: 0.04, g: 0.15 });
      },
      release() {
        const t = ctx.currentTime;
        burst({ t, d: 0.012, type: 'bandpass', f: 5600 * jitter(), q: 2, g: 0.16 });
        tone({ type: 'sine', f: 2900, t, d: 0.008, g: 0.02 });
      },
      equals() {
        const t = ctx.currentTime + 0.03;
        [1046.5, 1318.51, 1567.98, 2093].forEach((f, n) => {
          tone({ type: 'sine', f, t: t + n * 0.045, a: 0.004, d: 1.1, g: 0.11 });
          tone({ type: 'sine', f: f * 2.76, t: t + n * 0.045, a: 0.002, d: 0.35, g: 0.022 });
        });
      },
      error() {
        const t = ctx.currentTime;
        [0, 0.13].forEach((o) =>
          tone({ type: 'square', f: 118, f2: 92, t: t + o, a: 0.004, d: 0.1, g: 0.11, filter: { type: 'lowpass', f: 900, q: 1 } }),
        );
      },
      deny() {
        tone({ type: 'square', f: 190, f2: 160, t: ctx.currentTime, d: 0.05, g: 0.05, filter: { type: 'lowpass', f: 700 } });
      },
    },
    /* OBSIDIAN — deep sub-bass thock, warm pad chord */
    obsidian: {
      press() {
        const t = ctx.currentTime;
        const j = jitter(0.06);
        tone({ type: 'sine', f: 150 * j, f2: 52, t, a: 0.002, d: 0.12, g: 0.55 });
        burst({ t, d: 0.035, type: 'lowpass', f: 900, q: 0.8, g: 0.22 });
        tone({ type: 'triangle', f: 620 * j, f2: 300, t, d: 0.03, g: 0.04 });
      },
      release() {
        tone({ type: 'sine', f: 96, f2: 62, t: ctx.currentTime, d: 0.05, g: 0.12 });
      },
      equals() {
        const t = ctx.currentTime + 0.02;
        [110, 220, 329.63, 440, 554.37, 659.25].forEach((f, n) => {
          tone({
            type: n === 0 ? 'sine' : 'triangle',
            f,
            t: t + n * 0.025,
            a: 0.03,
            d: 1.6,
            g: n === 0 ? 0.28 : 0.07,
            filter: { type: 'lowpass', f: 3200, f2: 500, q: 0.7 },
          });
          tone({ type: 'sine', f: f * 2, detune: 7, t: t + n * 0.025, a: 0.05, d: 1.2, g: 0.018 });
        });
      },
      error() {
        const t = ctx.currentTime;
        tone({ type: 'sawtooth', f: 72, f2: 46, t, a: 0.005, d: 0.45, g: 0.22, filter: { type: 'lowpass', f: 420, f2: 120, q: 6 } });
        tone({ type: 'sawtooth', f: 76.5, f2: 48, t, a: 0.005, d: 0.45, g: 0.16, filter: { type: 'lowpass', f: 420, f2: 120, q: 6 } });
      },
      deny() {
        tone({ type: 'sine', f: 92, f2: 70, t: ctx.currentTime, d: 0.07, g: 0.22 });
      },
    },
    /* CYBER-BRUTALIST — pitched square blips, acid arpeggio */
    cyber: {
      press(note = 0) {
        const t = ctx.currentTime;
        const f = PENTATONIC[Math.abs(note) % PENTATONIC.length];
        tone({ type: 'square', f, f2: f * 0.5, t, a: 0.001, d: 0.05, g: 0.08, filter: { type: 'lowpass', f: 5200, f2: 700, q: 5 } });
        burst({ t, d: 0.01, type: 'highpass', f: 6000, g: 0.14 });
      },
      release(note = 0) {
        const f = PENTATONIC[Math.abs(note) % PENTATONIC.length] * 2;
        tone({ type: 'square', f, t: ctx.currentTime, d: 0.012, g: 0.025 });
      },
      equals() {
        const t = ctx.currentTime + 0.02;
        [220, 261.63, 329.63, 440, 523.25, 659.25, 880].forEach((f, n) => {
          const tt = t + n * 0.055;
          tone({ type: 'sawtooth', f, t: tt, a: 0.002, d: 0.14, g: 0.09, filter: { type: 'lowpass', f: 300 + n * 500, f2: 4200, q: 14 } });
          tone({ type: 'square', f: f / 2, t: tt, d: 0.1, g: 0.035 });
        });
        tone({ type: 'square', f: 880, t: t + 0.4, a: 0.004, d: 0.35, g: 0.05, filter: { type: 'lowpass', f: 3000, f2: 600, q: 8 } });
      },
      error() {
        const t = ctx.currentTime;
        tone({ type: 'sawtooth', f: 55, f2: 38, t, a: 0.002, d: 0.32, g: 0.2, filter: { type: 'lowpass', f: 1600, f2: 200, q: 10 } });
        tone({ type: 'square', f: 58, f2: 40, t, a: 0.002, d: 0.3, g: 0.12 });
        burst({ t, d: 0.08, type: 'bandpass', f: 1800, q: 3, g: 0.2 });
      },
      deny() {
        tone({ type: 'square', f: 110, t: ctx.currentTime, d: 0.04, g: 0.06 });
      },
    },
  };

  // Each key gets its own slightly different voice, like keys across a real board.
  const keyVoice = (key) => {
    if (!key) return 1;
    let h = 0;
    for (const c of String(key)) h = (h * 31 + c.charCodeAt(0)) % 997;
    return 0.94 + (h / 997) * 0.12;
  };
  // A pack sound: tone/burst routed through the pack bus, with per-key voice and a little randomness.
  const voice = (key) => ({ t: ctx.currentTime, k: keyVoice(key) * jitter(0.05), b: key === 'eq' ? 0.86 : 1 });
  const pt = (o) => tone({ ...o, dest: packBus });
  const pb = (o) => burst({ ...o, dest: packBus });

  const PACKS = {
    /* lubed linear switches: rounded, muted, no click */
    creamy: {
      press(key) {
        const { t, k, b } = voice(key);
        pt({ f: 190 * k * b, f2: 150 * k * b, t, a: 0.001, d: 0.06, g: 0.34 });
        pt({ f: 470 * k * b, f2: 420 * k * b, t, a: 0.001, d: 0.035, g: 0.12 });
        pb({ t, d: 0.028, type: 'lowpass', f: 1100 * k, q: 0.9, g: 0.32 });
        pb({ t, d: 0.006, type: 'bandpass', f: 2100 * k, q: 1.2, g: 0.07 });
      },
      release(key) {
        const { t, k } = voice(key);
        pt({ f: 260 * k, f2: 220 * k, t, a: 0.001, d: 0.03, g: 0.1 });
        pb({ t, d: 0.014, type: 'lowpass', f: 1500 * k, q: 0.8, g: 0.12 });
      },
    },
    /* deep, woody "thock" of a heavy gasket-mounted board */
    thocky: {
      press(key) {
        const { t, k, b } = voice(key);
        pt({ f: 150 * k * b, f2: 92 * k * b, t, a: 0.001, d: 0.09, g: 0.42 });
        pt({ type: 'triangle', f: 340 * k * b, f2: 300 * k * b, t, a: 0.001, d: 0.05, g: 0.12 });
        pt({ f: 980 * k, f2: 900 * k, t, a: 0.0008, d: 0.018, g: 0.05 });
        pb({ t, d: 0.04, type: 'bandpass', f: 420 * k * b, q: 2.2, g: 0.5 });
        pb({ t, d: 0.01, type: 'bandpass', f: 1800 * k, q: 1, g: 0.06 });
      },
      release(key) {
        const { t, k } = voice(key);
        pt({ f: 240 * k, f2: 200 * k, t, a: 0.001, d: 0.035, g: 0.11 });
        pb({ t, d: 0.015, type: 'bandpass', f: 700 * k, q: 2, g: 0.12 });
      },
    },
    /* click-jacket switches: a sharp click, then the bottom-out, then a faint spring */
    clicky: {
      press(key) {
        const { t, k, b } = voice(key);
        pb({ t, d: 0.005, type: 'bandpass', f: 4400 * k, q: 2.5, g: 0.743 });
        pt({ type: 'triangle', f: 3100 * k, t, a: 0.0005, d: 0.008, g: 0.081 });
        const bt = t + 0.014;
        pt({ f: 360 * k * b, f2: 300 * k * b, t: bt, a: 0.001, d: 0.04, g: 0.216 });
        pb({ t: bt, d: 0.014, type: 'bandpass', f: 2600 * k, q: 1.4, g: 0.405 });
        pt({ f: 5600 * k, t: bt, a: 0.001, d: 0.14, g: 0.016 });
      },
      release(key) {
        const { t, k } = voice(key);
        pb({ t, d: 0.004, type: 'bandpass', f: 5000 * k, q: 2.5, g: 0.432 });
        pt({ type: 'triangle', f: 3600 * k, t, a: 0.0005, d: 0.006, g: 0.041 });
        pb({ t, d: 0.01, type: 'bandpass', f: 2200 * k, q: 1.4, g: 0.162 });
      },
    },
    /* bubbles rising in water: the pitch glides upward as each one pops */
    bubble: {
      press(key) {
        const { t, k, b } = voice(key);
        pt({ f: 320 * k * b, f2: 980 * k * b, t, a: 0.002, d: 0.045, g: 0.3 });
        pt({ f: 640 * k * b, f2: 1900 * k * b, t, a: 0.002, d: 0.03, g: 0.05 });
        pb({ t, d: 0.003, type: 'highpass', f: 3500, q: 0.7, g: 0.05 });
      },
      release(key) {
        const { t, k } = voice(key);
        pt({ f: 520 * k, f2: 1500 * k, t, a: 0.002, d: 0.028, g: 0.12 });
      },
    },
  };

  /* ---------- recorded packs: decode each sound strip once, then split it into keystrokes ---------- */
  const SAMPLE_GAIN = 1.1;
  const banks = {};
  let pending = null;
  const findSlices = (buf) => {
    const x = buf.getChannelData(0);
    const sr = buf.sampleRate;
    const quiet = Math.round(sr * 0.05);
    const slices = [];
    let start = -1;
    let silent = 0;
    for (let n = 0; n < x.length; n += 1) {
      const loud = Math.abs(x[n]) > 0.004;
      if (start < 0) {
        if (Math.abs(x[n]) > 0.02) {
          start = Math.max(0, n - Math.round(sr * 0.001));
          silent = 0;
        }
      } else if (loud) silent = 0;
      else if ((silent += 1) > quiet) {
        slices.push([start / sr, (n - quiet) / sr]);
        start = -1;
      }
    }
    if (start >= 0) slices.push([start / sr, x.length / sr]);
    return slices.filter(([a, b]) => b - a > 0.03);
  };
  const loadBank = (id) => {
    if (banks[id] || !KEY_SAMPLES[id]) return banks[id]?.ready;
    const bin = atob(KEY_SAMPLES[id]);
    const bytes = new Uint8Array(bin.length);
    for (let n = 0; n < bin.length; n += 1) bytes[n] = bin.charCodeAt(n);
    const bank = { buf: null, slices: [] };
    bank.ready = ctx
      .decodeAudioData(bytes.buffer)
      .then((buf) => {
        bank.buf = buf;
        bank.slices = findSlices(buf);
        // A key pressed while the strip was still decoding still gets its sound, if it's recent.
        if (pending && pending.id === id && ctx.currentTime - pending.at < 0.15) playSample(id, pending.key);
        pending = null;
      })
      .catch(() => {
        delete banks[id];
      });
    banks[id] = bank;
    return bank.ready;
  };
  const playSample = (id, key) => {
    const bank = banks[id];
    if (!bank?.buf || !bank.slices.length) {
      loadBank(id);
      pending = { id, key, at: ctx.currentTime };
      return;
    }
    let h = 7;
    for (const c of String(key ?? Math.random())) h = (h * 31 + c.charCodeAt(0)) % 9973;
    const [a, b] = bank.slices[h % bank.slices.length];
    const src = ctx.createBufferSource();
    src.buffer = bank.buf;
    const rate = jitter(0.05);
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.value = SAMPLE_GAIN * jitter(0.2);
    src.connect(g);
    g.connect(out);
    src.start(ctx.currentTime, a, (b - a) / rate);
  };

  const SHARED = {
    switch(profile) {
      const t = ctx.currentTime;
      burst({ t, d: 0.05, type: 'lowpass', f: 1400, q: 1, g: 0.35 });
      tone({ type: 'sine', f: profile === 'obsidian' ? 80 : 120, f2: 55, t, d: 0.09, g: 0.3 });
      burst({ t: t + 0.06, d: 0.02, type: 'bandpass', f: 3800, q: 2, g: 0.2 });
    },
    drawer() {
      const t = ctx.currentTime;
      for (let n = 0; n < 7; n += 1) burst({ t: t + n * 0.024, d: 0.01, type: 'bandpass', f: 2600 + n * 260, q: 4, g: 0.16 });
      tone({ type: 'sine', f: 140, f2: 90, t, d: 0.18, g: 0.08 });
    },
    mode() {
      const t = ctx.currentTime;
      tone({ type: 'sawtooth', f: 160, f2: 420, t, a: 0.02, d: 0.24, g: 0.04, filter: { type: 'bandpass', f: 900, f2: 2400, q: 3 } });
      burst({ t, d: 0.015, type: 'bandpass', f: 4200, q: 2, g: 0.2 });
      burst({ t: t + 0.27, d: 0.02, type: 'bandpass', f: 3000, q: 2, g: 0.22 });
    },
    tick() {
      const t = ctx.currentTime;
      burst({ t, d: 0.012, type: 'bandpass', f: 4800, q: 2.5, g: 0.22 });
      tone({ type: 'sine', f: 1800, t, d: 0.02, g: 0.03 });
    },
    land() {
      const t = ctx.currentTime;
      tone({ type: 'sine', f: 1320, f2: 1980, t, a: 0.004, d: 0.12, g: 0.06 });
      burst({ t, d: 0.015, type: 'bandpass', f: 5000, q: 2, g: 0.12 });
    },
  };

  return {
    setMuted(m) {
      muted = m;
    },
    setPack(id) {
      pack = PACKS[id] || KEY_SAMPLES[id] ? id : 'theme';
      if (ctx && out && KEY_SAMPLES[pack]) loadBank(pack);
    },
    /** Resolves once a recorded pack's sounds are decoded (used for offline rendering). */
    whenReady() {
      if (!init()) return Promise.resolve();
      return Promise.resolve(KEY_SAMPLES[pack] ? loadBank(pack) : undefined);
    },
    /** Unlock the AudioContext from inside a user gesture. */
    unlock() {
      init();
    },
    /** `key` is the key id ("eq", "d7"…), used by sound packs to give each key its own voice. */
    play(name, profile = 'te', arg, key) {
      if (muted) return;
      if (!init()) return;
      try {
        if (SHARED[name]) SHARED[name](profile, arg);
        else if (name === 'press' && KEY_SAMPLES[pack]) playSample(pack, key);
        else if (name === 'release' && KEY_SAMPLES[pack]) {
          /* recorded keystrokes already include the key coming back up */
        } else if ((name === 'press' || name === 'release') && PACKS[pack]) PACKS[pack][name](key);
        else PROFILES[profile]?.[name]?.(arg);
      } catch {
        /* a dropped sound is never worth breaking the UI */
      }
    },
  };
}

/* ================================================================== */
/* 4. THEME ENGINE                                                     */
/* ================================================================== */

// Every box-shadow keeps the same 4-layer, 3-length structure across themes so
// framer-motion can interpolate them continuously while morphing materials.
const THEMES = {
  te: {
    id: 'te',
    name: 'TE-01',
    blurb: 'Tactile industrial',
    sound: 'te',
    ui: '"Inter Tight", "Helvetica Neue", Helvetica, Arial, sans-serif',
    mono: '"IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
    digits: '"Doto", "IBM Plex Mono", ui-monospace, monospace',
    digitWeight: 800,
    keyWeight: 500,
    iconStroke: 2.2,
    ink: '#1D1D1B',
    inkDim: 'rgba(29,29,27,0.5)',
    accent: '#FF4F00',
    tilt: 6,
    glare: 'rgba(255,255,255,0.6)',
    glareBlend: 'soft-light',
    rim: 'rgba(255,255,255,0.95)',
    spot: 'rgba(255,255,255,0.5)',
    chassis: {
      bg: '#E6E6E2',
      radius: 30,
      border: 'rgba(255,255,255,0.75)',
      borderWidth: 1,
      shadow:
        'inset 0px 1px 0px rgba(255,255,255,0.95), inset 0px -3px 0px rgba(0,0,0,0.08), 0px 0px 0px rgba(40,38,30,0), 0px 0px 0px rgba(40,38,30,0)',
    },
    body: { edge: '#B4B4AD', edgeHi: '#F7F7F3', thickness: 26, back: '0px 36px 70px rgba(40,38,30,0.38)', material: 'anodised aluminium' },
    capLift: 0.17,
    display: {
      bg: '#0B0C0B',
      radius: 16,
      border: 'rgba(0,0,0,0.9)',
      shadow:
        'inset 0px 2px 8px rgba(0,0,0,0.9), inset 0px -1px 2px rgba(255,255,255,0.05), 0px 1px 0px rgba(255,255,255,0.95), 0px -1px 0px rgba(0,0,0,0.14)',
      text: '#F3F2EC',
      dim: 'rgba(243,242,236,0.45)',
      op: '#FF4F00',
      fn: '#5AC8FA',
      cnst: '#8BE36C',
      paren: 'rgba(243,242,236,0.4)',
      glow: '0 0 1px rgba(243,242,236,0.4)',
      error: '#FF453A',
      pillBg: 'rgba(255,79,0,0.2)',
      pillText: '#FF8A4C',
      sweep: 'rgba(255,79,0,0.55)',
      status: 'rgba(243,242,236,0.5)',
    },
    keys: {
      num: { cap: '#F4F4F0', text: '#1D1D1B', side: '#B8B8B1', hi: 'rgba(255,255,255,0.95)', lo: 'rgba(0,0,0,0.06)', drop: 'rgba(30,30,25,0.22)', border: 'rgba(0,0,0,0.05)' },
      util: { cap: '#D4D4CE', text: '#1D1D1B', side: '#A3A39C', hi: 'rgba(255,255,255,0.7)', lo: 'rgba(0,0,0,0.08)', drop: 'rgba(30,30,25,0.22)', border: 'rgba(0,0,0,0.06)' },
      op: { cap: '#2A2A28', text: '#F4F4F0', side: '#0E0E0D', hi: 'rgba(255,255,255,0.14)', lo: 'rgba(0,0,0,0.4)', drop: 'rgba(0,0,0,0.3)', border: 'rgba(0,0,0,0.5)' },
      eq: { cap: '#FF4F00', text: '#FFFFFF', side: '#B33800', hi: 'rgba(255,200,170,0.8)', lo: 'rgba(120,30,0,0.25)', drop: 'rgba(255,79,0,0.38)', border: 'rgba(160,50,0,0.4)' },
      sci: { cap: '#DEDED9', text: '#2A2A28', side: '#ADADA6', hi: 'rgba(255,255,255,0.85)', lo: 'rgba(0,0,0,0.06)', drop: 'rgba(30,30,25,0.2)', border: 'rgba(0,0,0,0.05)' },
    },
    legend: '#FF4F00',
    well: '#CBCBC5',
    wellShadow: 'inset 0px 2px 3px rgba(0,0,0,0.22)',
    keyRadius: 12,
    depth: 4,
    travel: 3,
    diagonal: false,
    ripple: 'rgba(255,79,0,0.28)',
    chip: {
      track: '#CDCDC7',
      trackShadow: 'inset 0px 1px 3px rgba(0,0,0,0.25), 0px 1px 0px rgba(255,255,255,0.9)',
      trackBorder: 'rgba(0,0,0,0.05)',
      knob: '#F6F6F2',
      knobText: '#1D1D1B',
      knobShadow: '0px 2px 0px #B3B3AC, 0px 4px 8px rgba(0,0,0,0.18)',
      label: 'rgba(29,29,27,0.55)',
      radius: 10,
    },
    paper: {
      bg: '#F8F7F1',
      ink: '#2B2B28',
      dim: 'rgba(43,43,40,0.5)',
      rule: 'rgba(43,43,40,0.18)',
      pillBg: '#FFFFFF',
      pillText: '#FF4F00',
      pillBorder: 'rgba(255,79,0,0.55)',
      shadow: '0px 18px 40px rgba(40,38,30,0.25)',
      border: 'rgba(0,0,0,0.06)',
      radius: 6,
    },
    springs: {
      press: { type: 'spring', stiffness: 900, damping: 32, mass: 0.5 },
      ui: { type: 'spring', stiffness: 520, damping: 36 },
      digits: { type: 'spring', stiffness: 700, damping: 34 },
      tilt: { stiffness: 140, damping: 18, mass: 0.6 },
    },
  },

  obsidian: {
    id: 'obsidian',
    name: 'OBSIDIAN',
    blurb: 'Spatial dark glass',
    sound: 'obsidian',
    ui: '"Geist", "Inter Tight", "Helvetica Neue", Arial, sans-serif',
    mono: '"Geist Mono", "IBM Plex Mono", ui-monospace, monospace',
    digits: '"Geist Mono", "IBM Plex Mono", ui-monospace, monospace',
    digitWeight: 300,
    keyWeight: 400,
    iconStroke: 1.6,
    ink: '#D3ECEC',
    inkDim: 'rgba(211,236,236,0.45)',
    accent: '#5CF2E3',
    tilt: 9,
    glare: 'rgba(140,255,240,0.16)',
    glareBlend: 'screen',
    rim: 'rgba(120,255,235,0.9)',
    spot: 'rgba(60,255,220,0.07)',
    chassis: {
      bg: 'rgba(14,17,23,0.72)',
      radius: 38,
      border: 'rgba(255,255,255,0.09)',
      borderWidth: 1,
      shadow:
        'inset 0px 1px 0px rgba(255,255,255,0.12), inset 0px -1px 0px rgba(0,0,0,0.6), 0px 0px 0px rgba(0,0,0,0), 0px 0px 70px rgba(40,240,220,0.12)',
    },
    body: { edge: '#121820', edgeHi: 'rgba(92,242,227,0.75)', thickness: 22, back: '0px 44px 90px rgba(0,0,0,0.75)', material: 'smoked glass' },
    capLift: 0.13,
    display: {
      bg: 'rgba(2,6,8,0.86)',
      radius: 26,
      border: 'rgba(92,242,227,0.16)',
      shadow:
        'inset 0px 1px 22px rgba(0,0,0,0.85), inset 0px -1px 1px rgba(92,242,227,0.08), 0px 1px 0px rgba(255,255,255,0.06), 0px -1px 0px rgba(0,0,0,0.4)',
      text: '#86FBEF',
      dim: 'rgba(134,251,239,0.42)',
      op: '#3DFFA8',
      fn: '#8FB2FF',
      cnst: '#D0A8FF',
      paren: 'rgba(134,251,239,0.38)',
      glow: '0 0 18px rgba(92,242,227,0.55)',
      error: '#FF5D73',
      pillBg: 'rgba(61,255,168,0.13)',
      pillText: '#3DFFA8',
      sweep: 'rgba(92,242,227,0.6)',
      status: 'rgba(134,251,239,0.55)',
    },
    keys: {
      num: { cap: 'rgba(255,255,255,0.055)', text: '#DDF8F5', side: 'rgba(0,0,0,0.7)', hi: 'rgba(255,255,255,0.16)', lo: 'rgba(0,0,0,0.35)', drop: 'rgba(0,0,0,0.55)', border: 'rgba(255,255,255,0.07)' },
      util: { cap: 'rgba(255,255,255,0.095)', text: '#9FB9BC', side: 'rgba(0,0,0,0.7)', hi: 'rgba(255,255,255,0.16)', lo: 'rgba(0,0,0,0.35)', drop: 'rgba(0,0,0,0.55)', border: 'rgba(255,255,255,0.08)' },
      op: { cap: 'rgba(61,255,168,0.10)', text: '#3DFFA8', side: 'rgba(0,0,0,0.7)', hi: 'rgba(160,255,210,0.22)', lo: 'rgba(0,0,0,0.35)', drop: 'rgba(0,0,0,0.55)', border: 'rgba(61,255,168,0.24)' },
      eq: { cap: 'rgba(92,242,227,0.92)', text: '#021416', side: 'rgba(10,80,76,0.95)', hi: 'rgba(255,255,255,0.6)', lo: 'rgba(0,40,40,0.3)', drop: 'rgba(92,242,227,0.45)', border: 'rgba(180,255,250,0.6)' },
      sci: { cap: 'rgba(143,178,255,0.07)', text: '#B7CBFF', side: 'rgba(0,0,0,0.7)', hi: 'rgba(200,215,255,0.16)', lo: 'rgba(0,0,0,0.35)', drop: 'rgba(0,0,0,0.55)', border: 'rgba(143,178,255,0.15)' },
    },
    legend: '#3DFFA8',
    well: 'rgba(0,0,0,0.38)',
    wellShadow: 'inset 0px 2px 4px rgba(0,0,0,0.6)',
    keyRadius: 18,
    depth: 3,
    travel: 2,
    diagonal: false,
    ripple: 'rgba(92,242,227,0.3)',
    chip: {
      track: 'rgba(0,0,0,0.45)',
      trackShadow: 'inset 0px 1px 3px rgba(0,0,0,0.6), 0px 1px 0px rgba(255,255,255,0.05)',
      trackBorder: 'rgba(255,255,255,0.07)',
      knob: 'rgba(255,255,255,0.13)',
      knobText: '#E8FFFC',
      knobShadow: '0px 1px 0px rgba(0,0,0,0.6), 0px 4px 14px rgba(92,242,227,0.28)',
      label: 'rgba(211,236,236,0.5)',
      radius: 999,
    },
    paper: {
      bg: 'rgba(10,13,18,0.82)',
      ink: '#CFF7F2',
      dim: 'rgba(207,247,242,0.45)',
      rule: 'rgba(92,242,227,0.12)',
      pillBg: 'rgba(61,255,168,0.12)',
      pillText: '#3DFFA8',
      pillBorder: 'rgba(61,255,168,0.35)',
      shadow: '0px 24px 60px rgba(0,0,0,0.6)',
      border: 'rgba(255,255,255,0.08)',
      radius: 22,
    },
    springs: {
      press: { type: 'spring', stiffness: 420, damping: 24, mass: 0.8 },
      ui: { type: 'spring', stiffness: 260, damping: 28 },
      digits: { type: 'spring', stiffness: 380, damping: 30 },
      tilt: { stiffness: 90, damping: 16, mass: 0.9 },
    },
  },

  cyber: {
    id: 'cyber',
    name: 'CYBER',
    blurb: 'Acid kinetic brutalist',
    sound: 'cyber',
    ui: '"Space Grotesk", "Arial Black", Arial, sans-serif',
    mono: '"Space Mono", ui-monospace, monospace',
    digits: '"Space Mono", ui-monospace, monospace',
    digitWeight: 700,
    keyWeight: 700,
    iconStroke: 2.8,
    ink: '#CCFF00',
    inkDim: 'rgba(204,255,0,0.5)',
    accent: '#CCFF00',
    tilt: 4,
    glare: 'rgba(204,255,0,0.10)',
    glareBlend: 'screen',
    rim: 'rgba(204,255,0,0)',
    spot: 'rgba(204,255,0,0.06)',
    chassis: {
      bg: '#050505',
      radius: 0,
      border: '#CCFF00',
      borderWidth: 2,
      shadow:
        'inset 0px 0px 0px rgba(0,0,0,0), inset 0px 0px 0px rgba(0,0,0,0), 0px 0px 0px rgba(204,255,0,0), 0px 0px 0px rgba(0,0,0,0)',
    },
    body: { edge: '#CCFF00', edgeHi: '#EEFF99', thickness: 32, back: '0px 0px 0px rgba(0,0,0,0)', material: 'raw steel, acid lime' },
    capLift: 0.2,
    display: {
      bg: '#000000',
      radius: 0,
      border: '#CCFF00',
      shadow:
        'inset 0px 0px 0px rgba(0,0,0,0), inset 0px 0px 0px rgba(0,0,0,0), 0px 0px 0px rgba(0,0,0,0), 0px 0px 0px rgba(0,0,0,0)',
      text: '#CCFF00',
      dim: 'rgba(204,255,0,0.42)',
      op: '#FFFFFF',
      fn: '#FF2BD6',
      cnst: '#FFFFFF',
      paren: 'rgba(204,255,0,0.45)',
      glow: '0 0 10px rgba(204,255,0,0.45)',
      error: '#FF2A2A',
      pillBg: '#CCFF00',
      pillText: '#000000',
      sweep: 'rgba(204,255,0,0.7)',
      status: 'rgba(204,255,0,0.6)',
    },
    keys: {
      num: { cap: '#050505', text: '#CCFF00', side: '#CCFF00', hi: 'rgba(0,0,0,0)', lo: 'rgba(0,0,0,0)', drop: 'rgba(0,0,0,0)', border: '#CCFF00' },
      util: { cap: '#050505', text: '#FFFFFF', side: '#FFFFFF', hi: 'rgba(0,0,0,0)', lo: 'rgba(0,0,0,0)', drop: 'rgba(0,0,0,0)', border: '#FFFFFF' },
      op: { cap: '#CCFF00', text: '#000000', side: '#FFFFFF', hi: 'rgba(0,0,0,0)', lo: 'rgba(0,0,0,0)', drop: 'rgba(0,0,0,0)', border: '#CCFF00' },
      eq: { cap: '#FFFFFF', text: '#000000', side: '#CCFF00', hi: 'rgba(0,0,0,0)', lo: 'rgba(0,0,0,0)', drop: 'rgba(0,0,0,0)', border: '#FFFFFF' },
      sci: { cap: '#050505', text: '#FF2BD6', side: '#FF2BD6', hi: 'rgba(0,0,0,0)', lo: 'rgba(0,0,0,0)', drop: 'rgba(0,0,0,0)', border: '#FF2BD6' },
    },
    legend: '#FF2BD6',
    well: 'rgba(204,255,0,0.05)',
    wellShadow: 'inset 0px 0px 0px rgba(0,0,0,0)',
    keyRadius: 0,
    depth: 4,
    travel: 4,
    diagonal: true,
    ripple: 'rgba(204,255,0,0.35)',
    chip: {
      track: '#000000',
      trackShadow: 'inset 0px 0px 0px rgba(0,0,0,0), 0px 0px 0px rgba(0,0,0,0)',
      trackBorder: '#CCFF00',
      knob: '#CCFF00',
      knobText: '#000000',
      knobShadow: '3px 3px 0px #FFFFFF, 0px 0px 0px rgba(0,0,0,0)',
      label: 'rgba(204,255,0,0.6)',
      radius: 0,
    },
    paper: {
      bg: '#000000',
      ink: '#CCFF00',
      dim: 'rgba(204,255,0,0.5)',
      rule: 'rgba(204,255,0,0.3)',
      pillBg: '#CCFF00',
      pillText: '#000000',
      pillBorder: '#CCFF00',
      shadow: '8px 8px 0px rgba(255,255,255,1)',
      border: '#CCFF00',
      radius: 0,
    },
    springs: {
      press: { type: 'spring', stiffness: 1400, damping: 13, mass: 0.45 },
      ui: { type: 'spring', stiffness: 700, damping: 13 },
      digits: { type: 'spring', stiffness: 900, damping: 12 },
      tilt: { stiffness: 260, damping: 11, mass: 0.5 },
    },
  },
};
const THEME_ORDER = ['te', 'obsidian', 'cyber'];

const capShadow = (k, d, dx) =>
  `inset 0px 1px 0px ${k.hi}, inset 0px -2px 0px ${k.lo}, ${dx}px ${d}px 0px ${k.side}, 0px ${d + 4}px ${d * 2 + 8}px ${k.drop}`;

/* ================================================================== */
/* 5. KEY MAP                                                          */
/* ================================================================== */

const digitKey = (d) => ({ kind: 'num', label: d, input: { type: 'digit', v: d }, note: Number(d) });

const KEYS = {
  ...Object.fromEntries('0123456789'.split('').map((d) => [d, digitKey(d)])),
  dot: { kind: 'num', label: '.', input: { type: 'dot' }, hint: '.', note: 10 },
  add: { kind: 'op', icon: Plus, input: { type: 'op', v: '+' }, hint: '+', aria: 'Add', note: 4 },
  sub: { kind: 'op', icon: Minus, input: { type: 'op', v: '-' }, hint: '−', aria: 'Subtract', note: 3 },
  mul: { kind: 'op', icon: X, input: { type: 'op', v: '*' }, hint: '*', aria: 'Multiply', note: 2 },
  div: { kind: 'op', icon: Divide, input: { type: 'op', v: '/' }, hint: '/', aria: 'Divide', note: 1 },
  eq: { kind: 'eq', icon: Equal, input: { type: 'equals' }, hint: '↵', aria: 'Equals', note: 0 },
  clear: { kind: 'util', label: 'AC', input: { type: 'clear' }, hint: 'esc', aria: 'All clear', note: 0 },
  back: { kind: 'util', icon: Delete, input: { type: 'back' }, hint: '⌫', aria: 'Backspace', note: 1 },
  pct: { kind: 'util', icon: Percent, input: { type: 'post', v: '%' }, hint: '%', aria: 'Percent', note: 2 },
  neg: { kind: 'util', label: '±', input: { type: 'neg' }, aria: 'Toggle sign', note: 3 },
  second: { kind: 'sci', label: '2nd', toggle: 'second', aria: 'Second function', note: 5 },
  angle: { kind: 'sci', label: 'DEG', toggle: 'angle', aria: 'Toggle degrees or radians', note: 6 },
  pi: { kind: 'sci', label: 'π', input: { type: 'const', v: 'π' }, hint: 'p', aria: 'Pi', note: 7 },
  sin: { kind: 'sci', label: 'sin', alt: 'sin⁻¹', input: { type: 'fn', v: 'sin' }, altInput: { type: 'fn', v: 'asin' }, hint: 's', note: 5 },
  cos: { kind: 'sci', label: 'cos', alt: 'cos⁻¹', input: { type: 'fn', v: 'cos' }, altInput: { type: 'fn', v: 'acos' }, hint: 'c', note: 6 },
  tan: { kind: 'sci', label: 'tan', alt: 'tan⁻¹', input: { type: 'fn', v: 'tan' }, altInput: { type: 'fn', v: 'atan' }, hint: 't', note: 7 },
  log: { kind: 'sci', label: 'log', alt: '10ˣ', input: { type: 'fn', v: 'log' }, altInput: { type: 'pow10' }, hint: 'l', note: 8 },
  ln: { kind: 'sci', label: 'ln', alt: 'eˣ', input: { type: 'fn', v: 'ln' }, altInput: { type: 'exp' }, hint: 'n', note: 9 },
  e: { kind: 'sci', label: 'e', input: { type: 'const', v: 'e' }, hint: 'e', aria: 'Euler number', note: 10 },
  sqrt: { kind: 'sci', label: '√', alt: '∛', input: { type: 'fn', v: 'sqrt' }, altInput: { type: 'fn', v: 'cbrt' }, hint: 'r', aria: 'Square root', note: 6 },
  sq: { kind: 'sci', label: 'x²', input: { type: 'square' }, aria: 'Square', note: 7 },
  pow: { kind: 'sci', label: 'xʸ', input: { type: 'op', v: '^' }, hint: '^', aria: 'Power', note: 8 },
  lp: { kind: 'sci', label: '(', input: { type: 'lp' }, hint: '(', aria: 'Open parenthesis', note: 4 },
  rp: { kind: 'sci', label: ')', input: { type: 'rp' }, hint: ')', aria: 'Close parenthesis', note: 5 },
  fact: { kind: 'sci', label: 'x!', input: { type: 'post', v: '!' }, hint: '!', aria: 'Factorial', note: 9 },
};

const MAIN_LAYOUT = ['clear', 'back', 'pct', 'div', '7', '8', '9', 'mul', '4', '5', '6', 'sub', '1', '2', '3', 'add', 'neg', '0', 'dot', 'eq'];
const SCI_LAYOUT = ['second', 'angle', 'pi', 'sin', 'cos', 'tan', 'log', 'ln', 'e', 'sqrt', 'sq', 'pow', 'lp', 'rp', 'fact'];

const KEYBOARD_MAP = {
  ...Object.fromEntries('0123456789'.split('').map((d) => [d, d])),
  '.': 'dot',
  ',': 'dot',
  '+': 'add',
  '-': 'sub',
  '*': 'mul',
  x: 'mul',
  X: 'mul',
  '/': 'div',
  Enter: 'eq',
  '=': 'eq',
  Backspace: 'back',
  Delete: 'clear',
  Escape: 'clear',
  '%': 'pct',
  '^': 'pow',
  '(': 'lp',
  ')': 'rp',
  '!': 'fact',
  p: 'pi',
  s: 'sin',
  c: 'cos',
  t: 'tan',
  l: 'log',
  n: 'ln',
  r: 'sqrt',
  e: 'e',
};
const REPEATABLE = new Set(['back', ...'0123456789'.split('')]);

/* ================================================================== */
/* 6. HELPERS & HOOKS                                                  */
/* ================================================================== */

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
let uidSeq = 0;
const uid = (p = 'id') => `${p}-${Date.now().toString(36)}-${(uidSeq += 1)}`;
const STORAGE_KEY = 'parikalak.pk01.v1';
const FONT_HREF =
  'https://fonts.googleapis.com/css2?family=Doto:wght@600;800&family=Geist:wght@300;400;500;600&family=Geist+Mono:wght@300;400;500&family=IBM+Plex+Mono:wght@400;500;600&family=Inter+Tight:wght@400;500;600;700&family=Space+Grotesk:wght@500;700&family=Space+Mono:wght@400;700&display=swap';

function loadPersisted() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const p = JSON.parse(raw);
    const history = Array.isArray(p.history)
      ? p.history
          .filter((h) => h && typeof h.result === 'string' && Array.isArray(h.expr) && Number.isFinite(parseFloat(h.result)))
          .map((h) => ({
            id: String(h.id ?? uid('h')),
            result: h.result,
            ts: Number(h.ts) || Date.now(),
            expr: h.expr
              .filter((t) => t && typeof t.t === 'string' && typeof t.v === 'string')
              .map((t) => ({ t: t.t, v: t.v, locked: !!t.locked })),
          }))
          .slice(0, 40)
      : [];
    return {
      theme: THEMES[p.theme] ? p.theme : undefined,
      sci: typeof p.sci === 'boolean' ? p.sci : undefined,
      muted: typeof p.muted === 'boolean' ? p.muted : undefined,
      pack: SOUND_PACKS.some((sp) => sp.id === p.pack) ? p.pack : undefined,
      angle: p.angle === 'RAD' || p.angle === 'DEG' ? p.angle : undefined,
      history,
    };
  } catch {
    return {};
  }
}

function savePersisted(data) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    /* storage unavailable (sandboxed frame) — the calculator works without it */
  }
}

function useViewport() {
  const read = () => (typeof window === 'undefined' ? { w: 1280, h: 900 } : { w: window.innerWidth, h: window.innerHeight });
  const [vp, setVp] = useState(read);
  useEffect(() => {
    const on = () => setVp(read());
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return vp;
}

/** Fit text into its container by measuring a hidden twin at the base size. */
function useFitFontSize(containerRef, measureRef, text, base, min, margin = 6) {
  const [size, setSize] = useState(base);
  useLayoutEffect(() => {
    const c = containerRef.current;
    const m = measureRef.current;
    if (!c || !m) return undefined;
    const calc = () => {
      const avail = c.clientWidth - margin;
      const w = m.scrollWidth || 1;
      setSize(clamp((base * avail) / w, min, base));
    };
    calc();
    const ro = new ResizeObserver(calc);
    ro.observe(c);
    document.fonts?.ready?.then(calc).catch(() => {});
    return () => ro.disconnect();
  }, [containerRef, measureRef, text, base, min, margin]);
  return size;
}

/** Light up the mouse-down guard so pointer clicks never steal keyboard focus. */
const noFocus = (e) => e.preventDefault();

/* ================================================================== */
/* 7. UI COMPONENTS                                                    */
/* ================================================================== */

/** Per-character kinetic text: every changed glyph springs in, old ones spring out. */
function RollingText({ text, spring, charStyle }) {
  const chars = Array.from(text);
  return (
    <span className="relative inline-flex items-baseline whitespace-pre">
      <AnimatePresence initial={false} mode="popLayout">
        {chars.map((c, i) => (
          <motion.span
            key={`${i}-${c}`}
            layout="position"
            initial={{ y: '0.42em', opacity: 0, scale: 0.6, filter: 'blur(5px)' }}
            animate={{ y: '0em', opacity: 1, scale: 1, filter: 'blur(0px)' }}
            exit={{ y: '-0.42em', opacity: 0, scale: 0.6, filter: 'blur(5px)' }}
            transition={{ ...spring, filter: { duration: 0.18, ease: 'easeOut' } }}
            style={{ display: 'inline-block', ...charStyle }}
          >
            {c}
          </motion.span>
        ))}
      </AnimatePresence>
    </span>
  );
}

/** Mechanical keycap: base housing + travelling cap + ripple + legends. */
const Keycap = memo(function Keycap({ id, def, theme, ks, extPressed, pulse, second, angle, active, onPress, onRelease }) {
  const [down, setDown] = useState(false);
  const [ripples, setRipples] = useState([]);
  const capRef = useRef(null);
  const pressed = down || extPressed;
  const k = theme.keys[def.kind];
  // True 3D key travel: the cap floats `lift` px above the plate on extruded walls and sinks toward it when pressed.
  const lift = Math.max(5, Math.round(ks * theme.capLift));
  const capZ = pressed ? Math.round(lift * 0.22) : lift;
  const capShade = capShadow(k, 0, 0);

  const addRipple = useCallback((x, y) => {
    const rid = uid('r');
    setRipples((r) => [...r.slice(-3), { id: rid, x, y }]);
  }, []);

  useEffect(() => {
    if (!pulse) return;
    const el = capRef.current;
    if (el) addRipple(el.clientWidth / 2, el.clientHeight / 2);
  }, [pulse, addRipple]);

  const release = () => {
    if (!down) return;
    setDown(false);
    onRelease(id);
  };

  const showAlt = !!def.alt && second;
  const label = id === 'angle' ? angle : showAlt ? def.alt : def.label;
  const Icon = def.icon;
  const isSci = def.kind === 'sci';
  const fs = isSci ? ks * 0.25 : def.label === 'AC' ? ks * 0.27 : ks * 0.36;
  const radius = Math.min(theme.keyRadius, ks / 2);

  return (
    <motion.button
      type="button"
      aria-label={def.aria ?? (typeof label === 'string' ? label : id)}
      aria-pressed={def.toggle === 'second' ? !!active : undefined}
      onMouseDown={noFocus}
      onPointerDown={(e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        const rect = capRef.current?.getBoundingClientRect();
        if (rect) addRipple(e.clientX - rect.left, e.clientY - rect.top);
        setDown(true);
        onPress(id, false);
      }}
      onPointerUp={release}
      onPointerLeave={release}
      onPointerCancel={release}
      onClick={(e) => {
        // Keyboard activation of a focused key (Tab → Enter/Space) reports detail 0.
        if (e.detail === 0) onPress(id, true);
      }}
      whileTap={{ scale: 0.985 }}
      initial={false}
      animate={{ width: ks, height: ks }}
      transition={theme.springs.ui}
      className="group relative block cursor-pointer select-none outline-none focus-visible:ring-2 focus-visible:ring-offset-2 [-webkit-tap-highlight-color:transparent] [touch-action:manipulation]"
      style={{ borderRadius: radius, transformStyle: 'preserve-3d', '--tw-ring-color': theme.accent, '--tw-ring-offset-color': 'transparent' }}
    >
      {/* base housing — the recessed well the cap travels into */}
      <motion.span
        aria-hidden
        className="absolute -inset-[2px] block"
        animate={{ backgroundColor: theme.well, boxShadow: theme.wellShadow, borderRadius: radius + 2 }}
        transition={{ duration: 0.6 }}
      />
      {/* extruded switch walls between plate and cap */}
      {[1, 2, 3, 4].map((j) => (
        <motion.span
          key={j}
          aria-hidden
          className="absolute inset-0 block"
          initial={false}
          animate={{ z: (capZ * j) / 5, backgroundColor: k.side, borderRadius: radius }}
          transition={{ z: theme.springs.press, backgroundColor: { duration: 0.55 }, borderRadius: theme.springs.ui }}
        />
      ))}
      {/* top cap */}
      <motion.span
        ref={capRef}
        aria-hidden
        className="absolute inset-0 block overflow-hidden"
        style={{ borderStyle: 'solid', borderWidth: theme.id === 'cyber' ? 2 : 1 }}
        initial={false}
        animate={{
          z: capZ,
          boxShadow: capShade,
          backgroundColor: k.cap,
          borderColor: k.border,
          color: k.text,
          borderRadius: radius,
        }}
        transition={{
          z: theme.springs.press,
          boxShadow: { duration: 0.5 },
          backgroundColor: { duration: 0.55 },
          borderColor: { duration: 0.55 },
          color: { duration: 0.45 },
          borderRadius: theme.springs.ui,
        }}
      >
        {/* concave dish highlight */}
        <span
          className="pointer-events-none absolute inset-0 block transition-opacity duration-500"
          style={{
            opacity: theme.id === 'cyber' ? 0 : 1,
            background:
              theme.id === 'te'
                ? 'radial-gradient(120% 90% at 50% 0%, rgba(255,255,255,0.35), rgba(255,255,255,0) 55%), linear-gradient(180deg, rgba(0,0,0,0) 60%, rgba(0,0,0,0.05))'
                : 'linear-gradient(180deg, rgba(255,255,255,0.09), rgba(255,255,255,0) 45%)',
          }}
        />
        {/* ripples */}
        {ripples.map((r) => (
          <motion.span
            key={r.id}
            className="pointer-events-none absolute block rounded-full"
            style={{ left: r.x, top: r.y, width: ks * 1.6, height: ks * 1.6, marginLeft: -ks * 0.8, marginTop: -ks * 0.8, background: theme.ripple }}
            initial={{ scale: 0, opacity: 0.9 }}
            animate={{ scale: 1.25, opacity: 0 }}
            transition={{ duration: 0.5, ease: [0.2, 0.7, 0.3, 1] }}
            onAnimationComplete={() => setRipples((rs) => rs.filter((x) => x.id !== r.id))}
          />
        ))}
        {/* secondary legend (2nd function) */}
        {def.alt && ks >= 46 && (
          <span
            className="pointer-events-none absolute left-[7px] top-[4px] block leading-none transition-opacity duration-300"
            style={{ fontFamily: theme.mono, fontSize: Math.max(8, ks * 0.14), color: theme.legend, opacity: second ? 0.35 : 0.9 }}
          >
            {second ? def.label : def.alt}
          </span>
        )}
        {/* keyboard hint */}
        {def.hint && ks >= 52 && (
          <span
            className="pointer-events-none absolute right-[7px] top-[5px] block leading-none opacity-40"
            style={{ fontFamily: theme.mono, fontSize: Math.max(8, ks * 0.13) }}
          >
            {def.hint}
          </span>
        )}
        {/* 2nd LED */}
        {def.toggle === 'second' && (
          <motion.span
            className="pointer-events-none absolute bottom-[6px] left-1/2 block h-[4px] w-[4px] -translate-x-1/2 rounded-full"
            animate={{
              backgroundColor: active ? theme.legend : 'rgba(128,128,128,0.35)',
              boxShadow: active ? `0 0 8px ${theme.legend}` : '0 0 0px rgba(0,0,0,0)',
            }}
          />
        )}
        {/* primary legend */}
        <AnimatePresence initial={false}>
          <motion.span
            key={label}
            className="pointer-events-none absolute inset-0 flex items-center justify-center leading-none"
            style={{ fontFamily: isSci ? theme.mono : theme.ui, fontSize: fs, fontWeight: theme.keyWeight, letterSpacing: isSci ? '-0.02em' : '0' }}
            initial={{ y: 10, opacity: 0, filter: 'blur(3px)' }}
            animate={{ y: 0, opacity: 1, filter: 'blur(0px)' }}
            exit={{ y: -10, opacity: 0, filter: 'blur(3px)' }}
            transition={{ ...theme.springs.ui, filter: { duration: 0.16, ease: 'easeOut' } }}
          >
            {Icon ? <Icon size={ks * 0.34} strokeWidth={theme.iconStroke} /> : label}
          </motion.span>
        </AnimatePresence>
      </motion.span>
    </motion.button>
  );
});

/** Small physical header button. */
function MiniKey({ theme, onClick, ariaLabel, active, children, badge }) {
  const c = theme.chip;
  return (
    <motion.button
      type="button"
      aria-label={ariaLabel}
      aria-pressed={active}
      onMouseDown={noFocus}
      onClick={onClick}
      whileTap={{ y: theme.diagonal ? 3 : 2, x: theme.diagonal ? 3 : 0 }}
      className="relative flex h-[34px] min-w-[34px] items-center justify-center px-[9px] outline-none focus-visible:ring-2 [-webkit-tap-highlight-color:transparent]"
      style={{ borderStyle: 'solid', borderWidth: theme.id === 'cyber' ? 2 : 1, '--tw-ring-color': theme.accent }}
      animate={{
        backgroundColor: active ? theme.accent : c.knob,
        color: active ? (theme.id === 'te' ? '#FFFFFF' : '#020B0C') : c.knobText,
        boxShadow: c.knobShadow,
        borderRadius: Math.min(c.radius, 17),
        borderColor: theme.id === 'cyber' ? '#CCFF00' : c.trackBorder,
      }}
      transition={theme.springs.ui}
    >
      {children}
      <AnimatePresence>
        {badge > 0 && (
          <motion.span
            key="badge"
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            exit={{ scale: 0 }}
            transition={theme.springs.ui}
            className="absolute -right-[6px] -top-[6px] flex h-[17px] min-w-[17px] items-center justify-center px-[4px] text-[10px] leading-none"
            style={{
              fontFamily: theme.mono,
              background: theme.id === 'cyber' ? '#FF2BD6' : theme.accent,
              color: theme.id === 'te' ? '#FFFFFF' : '#000000',
              borderRadius: theme.id === 'cyber' ? 0 : 999,
            }}
          >
            {badge > 99 ? '99' : badge}
          </motion.span>
        )}
      </AnimatePresence>
    </motion.button>
  );
}

/** Three-detent physical slide switch for the theme engine (click or drag). */
function ThemeSwitch({ theme, themeId, onChange }) {
  const SLOT = 78;
  const idx = THEME_ORDER.indexOf(themeId);
  const x = useMotionValue(idx * SLOT);
  const c = theme.chip;

  useEffect(() => {
    const controls = animate(x, idx * SLOT, theme.springs.ui);
    return () => controls.stop();
  }, [idx, x, theme.springs.ui]);

  return (
    <div className="flex items-center gap-[10px]">
      <motion.div
        role="radiogroup"
        aria-label="Material theme"
        className="relative flex p-[3px]"
        style={{ borderStyle: 'solid', borderWidth: theme.id === 'cyber' ? 2 : 1 }}
        animate={{ backgroundColor: c.track, boxShadow: c.trackShadow, borderColor: c.trackBorder, borderRadius: Math.min(c.radius, 14) }}
        transition={{ duration: 0.5 }}
      >
        {THEME_ORDER.map((id) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={id === themeId}
            aria-label={`${THEMES[id].name} — ${THEMES[id].blurb}`}
            onMouseDown={noFocus}
            onClick={() => onChange(id)}
            className="relative z-0 flex h-[26px] items-center justify-center text-[10px] font-semibold leading-none outline-none focus-visible:underline"
            style={{ width: SLOT, fontFamily: theme.mono, color: c.label, letterSpacing: '0.06em' }}
          >
            {THEMES[id].name}
          </button>
        ))}
        <motion.div
          drag="x"
          dragConstraints={{ left: 0, right: SLOT * 2 }}
          dragElastic={0.08}
          dragMomentum={false}
          onDragEnd={() => {
            const next = clamp(Math.round(x.get() / SLOT), 0, 2);
            if (THEME_ORDER[next] !== themeId) onChange(THEME_ORDER[next]);
            else animate(x, next * SLOT, theme.springs.ui);
          }}
          className="absolute left-[3px] top-[3px] z-10 flex h-[26px] cursor-grab items-center justify-center gap-[5px] text-[10px] font-semibold leading-none active:cursor-grabbing"
          style={{ x, width: SLOT, fontFamily: theme.mono, letterSpacing: '0.02em', borderStyle: 'solid', borderWidth: theme.id === 'cyber' ? 0 : 1 }}
          animate={{
            backgroundColor: c.knob,
            color: c.knobText,
            boxShadow: c.knobShadow,
            borderRadius: Math.min(c.radius, 11),
            borderColor: c.trackBorder,
          }}
          transition={{ duration: 0.45 }}
          aria-hidden
        >
          <span className="flex gap-[2px] opacity-45" style={{ display: theme.name.length > 6 ? 'none' : undefined }}>
            {[0, 1].map((n) => (
              <span key={n} className="block h-[9px] w-[1.5px]" style={{ background: 'currentColor' }} />
            ))}
          </span>
          {theme.name}
        </motion.div>
      </motion.div>
    </div>
  );
}

/** STD ↔ SCI segmented switch. */
function ModeSwitch({ theme, sci, onChange }) {
  const c = theme.chip;
  const W = 40;
  return (
    <motion.div
      role="radiogroup"
      aria-label="Calculator mode"
      className="relative flex p-[3px]"
      style={{ borderStyle: 'solid', borderWidth: theme.id === 'cyber' ? 2 : 1 }}
      animate={{ backgroundColor: c.track, boxShadow: c.trackShadow, borderColor: c.trackBorder, borderRadius: Math.min(c.radius, 13) }}
      transition={{ duration: 0.5 }}
    >
      <motion.span
        aria-hidden
        className="absolute left-[3px] top-[3px] block h-[26px]"
        style={{ width: W }}
        animate={{ x: sci ? W : 0, backgroundColor: c.knob, boxShadow: c.knobShadow, borderRadius: Math.min(c.radius, 10) }}
        transition={{ x: theme.springs.ui, default: { duration: 0.45 } }}
      />
      {[
        ['STD', false],
        ['SCI', true],
      ].map(([label, val]) => (
        <button
          key={label}
          type="button"
          role="radio"
          aria-checked={sci === val}
          onMouseDown={noFocus}
          onClick={() => onChange(val)}
          className="relative z-10 flex h-[26px] items-center justify-center text-[10px] font-semibold leading-none outline-none focus-visible:underline"
          style={{ width: W, fontFamily: theme.mono, letterSpacing: '0.06em', color: sci === val ? c.knobText : c.label }}
        >
          {label}
        </button>
      ))}
    </motion.div>
  );
}

/** Token → syntax colour on the OLED breadcrumb. */
function tokenColor(t, d) {
  switch (t.t) {
    case 'op':
    case 'post':
    case 'eqsign':
      return d.op;
    case 'fn':
      return d.fn;
    case 'const':
      return d.cnst;
    case 'lp':
    case 'rp':
      return d.paren;
    case 'ghost':
      return d.paren;
    default:
      return d.text;
  }
}

function toBase(value) {
  if (value == null || !Number.isInteger(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER) return null;
  const neg = value < 0;
  const a = Math.abs(value);
  const bin = a.toString(2);
  const binShort = bin.length > 24 ? `…${bin.slice(-24)}` : bin;
  return {
    hex: `${neg ? '−' : ''}${a.toString(16).toUpperCase()}`,
    oct: `${neg ? '−' : ''}${a.toString(8)}`,
    bin: `${neg ? '−' : ''}${binShort.replace(/\B(?=(\d{4})+(?!\d))/g, ' ')}`,
  };
}

/** Callout that fades in next to a layer in exploded view. */
function ExplodeLabel({ ex, show, theme, index, title, sub, at = '50%' }) {
  const opacity = useTransform(ex, [0.35, 1], [0, 1]);
  const x = useTransform(ex, [0, 1], [-24, 0]);
  if (!show) return null;
  return (
    <motion.div
      aria-hidden
      className="pointer-events-none absolute left-full flex -translate-y-1/2 items-center gap-[10px] whitespace-nowrap pl-[18px]"
      style={{ top: at, opacity, x, fontFamily: theme.mono, color: theme.id === 'te' ? '#1D1D1B' : theme.accent }}
    >
      <span className="block h-px w-[46px]" style={{ background: 'currentColor', opacity: 0.6 }} />
      <span className="block h-[7px] w-[7px] rounded-full" style={{ background: theme.accent }} />
      <span className="text-[11px] leading-[1.35]">
        <span style={{ color: theme.accent }}>{index}</span> {title}
        <br />
        <span style={{ opacity: 0.6 }}>{sub}</span>
      </span>
    </motion.div>
  );
}

/** Dual-line OLED display. */
function Display({
  theme,
  calc,
  preview,
  lastPreview,
  sci,
  angle,
  second,
  ks,
  pulseKey,
  errorKey,
  glitch,
  hiddenPillId,
  activity,
  copied,
  onCopy,
  shake,
  land,
  ex,
  showLabels,
  errorMsg,
}) {
  const d = theme.display;
  const moduleZ = useTransform(ex, (v) => 8 + v * 110);
  const { tokens, justEvaluated, lastExpr, error } = calc;
  const topFs = clamp(ks * 0.27, 13, 18);
  const baseFs = clamp(ks * 0.92, 36, 64);

  // ----- top line: syntax-highlighted breadcrumb -----
  const open = countOpen(tokens);
  const top = justEvaluated
    ? [...lastExpr, { k: 'eq-sign', t: 'eqsign', v: '=' }]
    : [...tokens, ...Array.from({ length: Math.max(0, open) }, (_, n) => ({ k: `ghost-${n}`, t: 'ghost', v: ')' }))];

  // ----- bottom line: primary value / live preview -----
  const simple =
    (tokens.length === 1 && tokens[0].t === 'num') || (tokens.length === 2 && isUnaryAt(tokens, 0) && tokens[1].t === 'num');
  let big;
  let mode = 'solid';
  if (error) {
    big = errorMsg?.line ?? errorText(error).line;
    mode = 'error';
  } else if (justEvaluated) big = formatRaw(tokens[0].v);
  else if (!tokens.length) big = '0';
  else if (simple) big = (tokens.length === 2 ? '−' : '') + formatRaw(tokens[tokens.length - 1].v);
  else if (preview != null) {
    big = formatValue(preview);
    mode = 'preview';
  } else if (lastPreview != null) {
    big = formatValue(lastPreview);
    mode = 'stale';
  } else {
    big = '0';
    mode = 'stale';
  }
  const prefix = mode === 'preview' || mode === 'stale' ? '= ' : '';

  const boxRef = useRef(null);
  const measureRef = useRef(null);
  // Error lines are words, not digits: set them smaller, in the theme's text face.
  const isError = mode === 'error';
  const fitBase = isError ? Math.round(baseFs * 0.5) : baseFs;
  const valueFont = isError ? theme.ui : theme.digits;
  const valueWeight = isError ? (theme.id === 'obsidian' ? 300 : theme.id === 'cyber' ? 700 : 500) : theme.digitWeight;
  const fs = useFitFontSize(boxRef, measureRef, prefix + big, fitBase, isError ? 13 : 18, isError ? 18 : 6);
  const bigColor = mode === 'error' ? d.error : d.text;
  const opacity = mode === 'preview' ? 0.42 : mode === 'stale' ? 0.24 : 1;

  const numeric = justEvaluated
    ? parseFloat(tokens[0].v)
    : simple
      ? parseFloat(tokens[tokens.length - 1].v) * (tokens.length === 2 ? -1 : 1)
      : preview;
  const bases = sci && !error ? toBase(numeric) : null;
  const statusFs = clamp(ks * 0.15, 9, 10.5);

  return (
    <motion.div animate={shake} className="relative" style={{ contain: 'inline-size', z: moduleZ, transformStyle: 'preserve-3d' }}>
      {/* module body — the OLED sits on its own carrier board */}
      {[2, 4, 6, 8].map((zz) => (
        <motion.div
          key={zz}
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{ z: -zz }}
          animate={{ backgroundColor: theme.id === 'cyber' ? '#CCFF00' : theme.id === 'te' ? '#2B2C2B' : '#0A1216', borderRadius: d.radius }}
          transition={{ duration: 0.6 }}
        />
      ))}
      <ExplodeLabel ex={ex} show={showLabels} theme={theme} index="03" title="OLED module" sub="dual-line · 256 × 64" />
      <motion.div
        className="relative overflow-hidden"
        style={{ borderStyle: 'solid', borderWidth: theme.id === 'cyber' ? 2 : 1, padding: `${clamp(ks * 0.18, 10, 14)}px ${clamp(ks * 0.26, 14, 20)}px` }}
        animate={{ backgroundColor: d.bg, borderRadius: d.radius, boxShadow: d.shadow, borderColor: d.border }}
        transition={{ duration: 0.6, borderRadius: theme.springs.ui }}
      >
        {/* surface treatments: pixel grid (TE), glass sheen (Obsidian), scanlines (Cyber) */}
        <motion.div
          aria-hidden
          className="pointer-events-none absolute inset-0"
          animate={{ opacity: theme.id === 'te' ? 1 : 0 }}
          style={{
            backgroundImage:
              'linear-gradient(rgba(255,255,255,0.028) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.028) 1px, transparent 1px)',
            backgroundSize: '3px 3px',
          }}
        />
        <motion.div
          aria-hidden
          className="pointer-events-none absolute inset-0"
          animate={{ opacity: theme.id === 'obsidian' ? 1 : 0 }}
          style={{ background: 'linear-gradient(115deg, rgba(255,255,255,0.07) 0%, rgba(255,255,255,0) 32%, rgba(255,255,255,0) 70%, rgba(92,242,227,0.05) 100%)' }}
        />
        <motion.div
          aria-hidden
          className="pointer-events-none absolute inset-0"
          animate={{ opacity: theme.id === 'cyber' ? 1 : 0 }}
          style={{
            backgroundImage:
              'repeating-linear-gradient(0deg, rgba(204,255,0,0.06) 0px, rgba(204,255,0,0.06) 1px, transparent 1px, transparent 3px), linear-gradient(90deg, rgba(204,255,0,0.08) 1px, transparent 1px)',
            backgroundSize: '100% 3px, 24px 100%',
          }}
        />

        {/* status row */}
        <div className="relative flex items-center justify-between" style={{ fontFamily: theme.mono, fontSize: statusFs, color: d.status, letterSpacing: '0.08em' }}>
          <div className="flex items-center gap-[10px]">
            <motion.span layout="position">{sci ? 'SCI' : 'STD'}</motion.span>
            <motion.span layout="position">{angle}</motion.span>
            <AnimatePresence>
              {second && (
                <motion.span
                  key="2nd"
                  layout="position"
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  style={{ color: d.op }}
                >
                  2ND
                </motion.span>
              )}
              {open > 0 && !justEvaluated && (
                <motion.span key="paren" layout="position" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                  ({open}
                </motion.span>
              )}
            </AnimatePresence>
          </div>
          <div className="flex items-center gap-[10px]">
            <AnimatePresence>
              {copied && (
                <motion.span key="copied" initial={{ opacity: 0, x: 6 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }} style={{ color: d.op }}>
                  COPIED
                </motion.span>
              )}
            </AnimatePresence>
            {/* activity meter — bounces on every keystroke */}
            <div className="flex h-[10px] items-end gap-[2px]" aria-hidden>
              {[0, 1, 2, 3, 4].map((n) => (
                <motion.span
                  key={`${n}-${activity}`}
                  className="block w-[2px]"
                  style={{ background: n === 4 ? d.op : d.status }}
                  initial={{ height: activity ? 2 + ((activity * (n + 3) * 7) % 9) : 2 }}
                  animate={{ height: 2 }}
                  transition={{ duration: 0.45, delay: n * 0.02, ease: 'easeOut' }}
                />
              ))}
            </div>
          </div>
        </div>

        {/* top line: expression breadcrumb */}
        <div
          className="relative mt-[8px] flex justify-end overflow-hidden whitespace-nowrap"
          style={{
            height: topFs * 1.6,
            fontFamily: theme.mono,
            fontSize: topFs,
            lineHeight: `${topFs * 1.6}px`,
            maskImage: 'linear-gradient(90deg, transparent 0, #000 14%)',
            WebkitMaskImage: 'linear-gradient(90deg, transparent 0, #000 14%)',
          }}
          aria-hidden
        >
          <AnimatePresence initial={false} mode="popLayout">
            {top.map((t, idx) => {
              const binary = t.t === 'op' && t.v !== '^' && !isUnaryAt(top, idx);
              const isPill = t.t === 'num' && t.pillId;
              return (
                <motion.span
                  key={t.k}
                  layout="position"
                  data-pill={isPill ? t.pillId : undefined}
                  initial={{ opacity: 0, y: 10, scale: 0.85 }}
                  animate={{ opacity: isPill && hiddenPillId === t.pillId ? 0 : t.t === 'ghost' ? 0.45 : 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -10, scale: 0.85 }}
                  transition={theme.springs.digits}
                  className="inline-block shrink-0"
                  style={{
                    color: isPill ? d.pillText : tokenColor(t, d),
                    margin: binary || t.t === 'eqsign' ? '0 0.32em' : undefined,
                    background: isPill ? d.pillBg : undefined,
                    padding: isPill ? '0 0.4em' : undefined,
                    borderRadius: isPill ? (theme.id === 'cyber' ? 0 : 999) : undefined,
                    lineHeight: isPill ? `${topFs * 1.35}px` : undefined,
                    fontStyle: t.t === 'const' ? 'italic' : undefined,
                    textShadow: d.glow,
                  }}
                >
                  {t.t === 'ghost' || t.t === 'eqsign' ? t.v : tokenText(t)}
                </motion.span>
              );
            })}
          </AnimatePresence>
        </div>

        {/* bottom line: big value */}
        <button
          type="button"
          ref={boxRef}
          onMouseDown={noFocus}
          onClick={onCopy}
          aria-label="Copy value"
          className="relative mt-[2px] flex w-full items-end justify-end overflow-hidden text-right outline-none"
          style={{ height: baseFs * 1.18, cursor: 'copy' }}
        >
          <span
            ref={measureRef}
            aria-hidden
            className="invisible absolute left-0 top-0 whitespace-pre"
            style={{ fontFamily: valueFont, fontWeight: valueWeight, fontSize: fitBase, letterSpacing: isError ? '-0.01em' : '-0.02em' }}
          >
            {prefix + big}
          </span>
          <motion.span animate={land} className="block origin-right">
            <motion.span
              className="flex items-baseline justify-end leading-none"
              animate={{
                fontSize: fs,
                opacity,
                color: bigColor,
                x: glitch && theme.id === 'cyber' ? [0, -6, 5, -3, 0] : 0,
                skewX: glitch && theme.id === 'cyber' ? [0, 14, -10, 4, 0] : 0,
              }}
              transition={{ fontSize: theme.springs.digits, opacity: { duration: 0.25 }, color: { duration: 0.2 }, x: { duration: 0.35 }, skewX: { duration: 0.35 } }}
              style={{
                fontFamily: valueFont,
                fontWeight: valueWeight,
                letterSpacing: isError ? '-0.01em' : '-0.02em',
                lineHeight: 1.05,
                paddingBottom: '0.06em',
                textShadow: glitch
                  ? '-3px 0 rgba(255,0,72,0.85), 3px 0 rgba(0,240,255,0.85)'
                  : mode === 'error'
                    ? `0 0 14px ${d.error}`
                    : d.glow,
              }}
            >
              {prefix && (
                <span className="mr-[0.15em] opacity-70" style={{ fontSize: '0.55em' }}>
                  =
                </span>
              )}
              {isError ? (
                <motion.span
                  key={big}
                  className="flex flex-col items-end"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.3, ease: 'easeOut' }}
                >
                  <span className="whitespace-nowrap">{big}</span>
                  <span
                    className="whitespace-nowrap"
                    style={{
                      fontFamily: theme.mono,
                      fontWeight: 400,
                      fontSize: Math.max(statusFs + 1.5, 11),
                      letterSpacing: '0.08em',
                      marginTop: '0.55em',
                      opacity: 0.72,
                    }}
                  >
                    ({errorMsg?.note ?? errorText(error).note})
                  </span>
                </motion.span>
              ) : (
                <RollingText text={big} spring={theme.springs.digits} />
              )}
            </motion.span>
          </motion.span>
        </button>

        {/* programmer readout (scientific mode) */}
        <AnimatePresence initial={false}>
          {sci && (
            <motion.div
              key="bases"
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={theme.springs.ui}
              className="relative overflow-hidden"
            >
              <div
                className="mt-[6px] flex items-center gap-[14px] overflow-hidden whitespace-nowrap pt-[6px]"
                style={{ fontFamily: theme.mono, fontSize: statusFs, color: d.status, borderTop: `1px dashed ${d.paren}`, letterSpacing: '0.04em' }}
              >
                {bases ? (
                  <>
                    <span>
                      <span style={{ color: d.op }}>HEX</span> {bases.hex}
                    </span>
                    <span>
                      <span style={{ color: d.op }}>OCT</span> {bases.oct}
                    </span>
                    <span className="truncate">
                      <span style={{ color: d.op }}>BIN</span> {bases.bin}
                    </span>
                  </>
                ) : (
                  <span>
                    <span style={{ color: d.op }}>BASE</span> integer values only
                  </span>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* "=" shockwave: illuminated sweep + ring */}
        {pulseKey > 0 && (
          <React.Fragment key={`pulse-${pulseKey}`}>
            <motion.div
              aria-hidden
              className="pointer-events-none absolute inset-y-0 w-[55%]"
              style={{ background: `linear-gradient(90deg, transparent, ${d.sweep}, transparent)`, mixBlendMode: 'screen' }}
              initial={{ left: '-60%', opacity: 0 }}
              animate={{ left: '110%', opacity: [0, 1, 1, 0] }}
              transition={{ duration: 0.75, ease: [0.25, 0.7, 0.2, 1] }}
            />
            <motion.div
              aria-hidden
              className="pointer-events-none absolute right-[8%] top-[62%] h-[60px] w-[60px] rounded-full"
              style={{ border: `2px solid ${d.sweep}`, marginTop: -30, marginRight: -30 }}
              initial={{ scale: 0.2, opacity: 0.9 }}
              animate={{ scale: 7, opacity: 0 }}
              transition={{ duration: 0.8, ease: 'easeOut' }}
            />
          </React.Fragment>
        )}
        {/* error flash */}
        {errorKey > 0 && (
          <motion.div
            key={`err-${errorKey}`}
            aria-hidden
            className="pointer-events-none absolute inset-0"
            style={{ background: `radial-gradient(120% 120% at 70% 70%, ${d.error}, transparent 70%)`, mixBlendMode: 'screen' }}
            initial={{ opacity: 0 }}
            animate={{ opacity: [0, 0.55, 0.1, 0.35, 0] }}
            transition={{ duration: 0.55 }}
          />
        )}
      </motion.div>
    </motion.div>
  );
}

/** Slide-out paper tape / time-travel ledger. */
function Tape({ theme, history, onInject, onLoad, onClear, narrow }) {
  const p = theme.paper;
  return (
    <motion.div
      className="flex h-full flex-col overflow-hidden"
      style={{ borderStyle: 'solid', borderWidth: theme.id === 'cyber' ? 2 : 1, backdropFilter: 'blur(18px)', WebkitBackdropFilter: 'blur(18px)' }}
      animate={{ backgroundColor: p.bg, borderColor: p.border, boxShadow: p.shadow, borderRadius: p.radius, color: p.ink }}
      transition={{ duration: 0.5 }}
    >
      {/* perforated tear edge (TE thermal paper) */}
      <motion.div
        aria-hidden
        className="h-[8px] shrink-0"
        animate={{ opacity: theme.id === 'te' ? 1 : 0 }}
        style={{ background: 'radial-gradient(circle at 5px -1px, rgba(0,0,0,0.13) 3px, transparent 3.5px) 0 0 / 10px 8px repeat-x' }}
      />
      <div className="flex shrink-0 items-center justify-between px-[16px] pb-[8px] pt-[6px]">
        <div style={{ fontFamily: theme.mono, fontSize: 11, letterSpacing: '0.08em', color: p.dim }}>
          TAPE · {String(history.length).padStart(2, '0')}
        </div>
        <motion.button
          type="button"
          onMouseDown={noFocus}
          onClick={onClear}
          disabled={!history.length}
          whileTap={{ scale: 0.92 }}
          aria-label="Clear tape"
          className="flex h-[28px] items-center gap-[6px] px-[8px] text-[11px] outline-none focus-visible:underline disabled:opacity-30"
          style={{ fontFamily: theme.mono, color: p.dim }}
        >
          <Trash2 size={13} strokeWidth={2} /> Clear
        </motion.button>
      </div>
      <div className="mx-[16px] shrink-0" style={{ borderTop: `1px dashed ${p.rule}` }} />
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-[16px] py-[8px]" style={{ maxHeight: narrow ? 300 : undefined }}>
        {!history.length && (
          <div className="flex h-full min-h-[120px] flex-col items-center justify-center gap-[8px] text-center" style={{ color: p.dim, fontFamily: theme.mono, fontSize: 12 }}>
            <ScrollText size={20} strokeWidth={1.5} />
            Results print here.
            <br />
            Tap one to reuse it.
          </div>
        )}
        <AnimatePresence initial={false}>
          {history.map((h) => (
            <motion.div
              key={h.id}
              layout
              initial={{ opacity: 0, y: -24, scaleY: 0.6 }}
              animate={{ opacity: 1, y: 0, scaleY: 1 }}
              exit={{ opacity: 0, x: 40 }}
              transition={theme.springs.ui}
              className="origin-top py-[9px]"
              style={{ borderBottom: `1px dashed ${p.rule}` }}
            >
              <div className="flex items-center justify-between" style={{ fontFamily: theme.mono, fontSize: 10, color: p.dim }}>
                <span>{new Date(h.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                <button
                  type="button"
                  onMouseDown={noFocus}
                  onClick={() => onLoad(h)}
                  className="flex items-center gap-[4px] outline-none hover:opacity-100 focus-visible:underline"
                  style={{ opacity: 0.8 }}
                  aria-label={`Restore expression ${exprToText(h.expr)}`}
                >
                  <RotateCcw size={11} strokeWidth={2} /> edit
                </button>
              </div>
              <button
                type="button"
                onMouseDown={noFocus}
                onClick={() => onLoad(h)}
                className="mt-[3px] block w-full break-all text-left outline-none focus-visible:underline"
                style={{ fontFamily: theme.mono, fontSize: 12.5, color: p.dim, lineHeight: 1.4 }}
              >
                {exprToText(h.expr)}
              </button>
              <div className="mt-[5px] flex items-center justify-end gap-[8px]">
                <span style={{ fontFamily: theme.mono, fontSize: 12, color: p.dim }}>=</span>
                <motion.button
                  type="button"
                  onMouseDown={noFocus}
                  onClick={(e) => onInject(h, e.currentTarget.getBoundingClientRect())}
                  whileHover={{ scale: 1.04 }}
                  whileTap={{ scale: 0.95 }}
                  aria-label={`Insert ${formatRaw(h.result)} into expression`}
                  className="max-w-full truncate px-[10px] py-[3px] outline-none focus-visible:ring-2"
                  style={{
                    fontFamily: theme.mono,
                    fontSize: 15,
                    fontWeight: 600,
                    background: p.pillBg,
                    color: p.pillText,
                    border: `1px solid ${p.pillBorder}`,
                    borderRadius: theme.id === 'cyber' ? 0 : 999,
                    '--tw-ring-color': theme.accent,
                  }}
                >
                  {formatRaw(h.result)}
                </motion.button>
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </motion.div>
  );
}

/** Pill that physically flies from the tape into the expression (mounted once both ends are measured). */
function FlightPill({ flight, theme, onLanded }) {
  const d = theme.display;
  const { from, to } = flight;
  return createPortal(
    <motion.div
      aria-hidden
      className="pointer-events-none fixed left-0 top-0 z-[9999] flex items-center justify-center overflow-hidden whitespace-nowrap font-semibold"
      style={{
        fontFamily: theme.mono,
        fontSize: 15,
        background: theme.id === 'te' ? '#FF4F00' : d.pillBg,
        color: theme.id === 'te' ? '#FFFFFF' : d.pillText,
        borderRadius: theme.id === 'cyber' ? 0 : 999,
        boxShadow: theme.id === 'cyber' ? '4px 4px 0 #FFFFFF' : `0 10px 30px ${d.sweep}`,
        backdropFilter: 'blur(8px)',
      }}
      initial={{ x: from.x, y: from.y, width: from.w, height: from.h, scale: 1, rotate: 0 }}
      animate={{ x: to.x, y: to.y, width: to.w, height: to.h, scale: [1, 1.25, 1], rotate: [0, -6, 0] }}
      transition={{ ...theme.springs.ui, stiffness: 240, damping: 24, scale: { duration: 0.55 }, rotate: { duration: 0.55 } }}
      onAnimationComplete={() => onLanded(flight.pillId)}
    >
      {flight.text}
    </motion.div>,
    document.body,
  );
}

/** Studio backdrop: three crossfading environments + cursor-tracked ambient light. */
function Backdrop({ themeId, reduce, spotlight }) {
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 overflow-hidden">
      {/* TE-01: daylight product studio with spec-sheet registration marks */}
      <motion.div className="absolute inset-0" initial={false} animate={{ opacity: themeId === 'te' ? 1 : 0 }} transition={{ duration: 0.8 }}>
        <div className="absolute inset-0" style={{ background: 'radial-gradient(120% 90% at 50% -10%, #F7F6F2 0%, #E1E0DA 42%, #C3C2BB 100%)' }} />
        <div className="absolute inset-0" style={{ backgroundImage: 'radial-gradient(rgba(0,0,0,0.09) 1px, transparent 1.2px)', backgroundSize: '26px 26px' }} />
        <div className="absolute inset-x-0 bottom-0 h-[38%]" style={{ background: 'linear-gradient(180deg, rgba(0,0,0,0), rgba(60,58,50,0.12))' }} />
        {[
          ['left-[28px] top-[28px]', ''],
          ['right-[28px] top-[28px]', 'rotate-90'],
          ['left-[28px] bottom-[28px]', '-rotate-90'],
          ['right-[28px] bottom-[28px]', 'rotate-180'],
        ].map(([pos, rot]) => (
          <svg key={pos} className={`absolute ${pos} ${rot}`} width="34" height="34" viewBox="0 0 34 34" fill="none" stroke="rgba(29,29,27,0.4)">
            <path d="M1 12V1h11" strokeWidth="1.2" />
            <circle cx="17" cy="17" r="4" strokeWidth="1" />
            <path d="M17 9v16M9 17h16" strokeWidth="0.8" />
          </svg>
        ))}
        <div className="absolute bottom-[34px] left-[78px] hidden text-[10px] leading-[1.6] sm:block" style={{ fontFamily: '"IBM Plex Mono", monospace', color: 'rgba(29,29,27,0.5)' }}>
          PK-01 / REV C / SCALE 1:1
          <br />
          anodised aluminium · 6061-T6
        </div>
        <div className="absolute bottom-[34px] right-[78px] hidden items-center gap-[8px] text-[10px] sm:flex" style={{ fontFamily: '"IBM Plex Mono", monospace', color: 'rgba(29,29,27,0.5)' }}>
          <span className="block h-[8px] w-[8px] rounded-full" style={{ background: '#FF4F00' }} /> safety orange · #FF4F00
        </div>
      </motion.div>

      {/* OBSIDIAN: deep space with drifting phosphor nebulae */}
      <motion.div className="absolute inset-0" initial={false} animate={{ opacity: themeId === 'obsidian' ? 1 : 0 }} transition={{ duration: 0.8 }}>
        <div className="absolute inset-0" style={{ background: 'radial-gradient(140% 100% at 50% 0%, #0C1118 0%, #05070B 55%, #020305 100%)' }} />
        {[
          { c: 'rgba(40,240,220,0.20)', x: '18%', y: '22%', s: 620, dx: 60, dy: 40, dur: 18 },
          { c: 'rgba(52,245,160,0.14)', x: '82%', y: '78%', s: 700, dx: -50, dy: -60, dur: 22 },
          { c: 'rgba(120,110,255,0.10)', x: '75%', y: '15%', s: 520, dx: -40, dy: 50, dur: 26 },
        ].map((b) => (
          <motion.div
            key={b.c}
            className="absolute rounded-full"
            style={{ left: b.x, top: b.y, width: b.s, height: b.s, marginLeft: -b.s / 2, marginTop: -b.s / 2, background: `radial-gradient(circle, ${b.c}, transparent 65%)`, filter: 'blur(20px)' }}
            animate={reduce ? undefined : { x: [0, b.dx, 0], y: [0, b.dy, 0] }}
            transition={{ duration: b.dur, repeat: Infinity, ease: 'easeInOut' }}
          />
        ))}
        <div className="absolute inset-0 opacity-[0.12]" style={{ backgroundImage: 'radial-gradient(rgba(255,255,255,0.5) 0.6px, transparent 0.8px)', backgroundSize: '3px 3px' }} />
      </motion.div>

      {/* CYBER: raw grid, scanlines, marquee */}
      <motion.div className="absolute inset-0" initial={false} animate={{ opacity: themeId === 'cyber' ? 1 : 0 }} transition={{ duration: 0.5 }}>
        <div className="absolute inset-0" style={{ background: '#000' }} />
        <div
          className="absolute inset-0"
          style={{
            backgroundImage:
              'linear-gradient(rgba(204,255,0,0.07) 1px, transparent 1px), linear-gradient(90deg, rgba(204,255,0,0.07) 1px, transparent 1px), linear-gradient(rgba(204,255,0,0.16) 1px, transparent 1px), linear-gradient(90deg, rgba(204,255,0,0.16) 1px, transparent 1px)',
            backgroundSize: '44px 44px, 44px 44px, 220px 220px, 220px 220px',
          }}
        />
        <motion.div
          className="absolute bottom-[4%] left-0 flex whitespace-nowrap text-[clamp(64px,12vw,170px)] font-bold leading-none"
          style={{ fontFamily: '"Space Grotesk", sans-serif', color: 'transparent', WebkitTextStroke: '1.5px rgba(204,255,0,0.16)' }}
          animate={reduce ? undefined : { x: ['0%', '-50%'] }}
          transition={{ duration: 28, repeat: Infinity, ease: 'linear' }}
        >
          <span className="pr-[0.5em]">PARIKALAK ▲ KINETIC ▲ 0xCCFF00 ▲ PK-01 ▲</span>
          <span className="pr-[0.5em]">PARIKALAK ▲ KINETIC ▲ 0xCCFF00 ▲ PK-01 ▲</span>
        </motion.div>
        <div className="absolute inset-0" style={{ background: 'repeating-linear-gradient(0deg, rgba(0,0,0,0.25) 0px, rgba(0,0,0,0.25) 1px, transparent 1px, transparent 3px)' }} />
      </motion.div>

      {/* cursor-tracked ambient light */}
      <motion.div className="absolute inset-0" style={{ background: spotlight }} />
    </div>
  );
}

/* ================================================================== */
/* 8. MAIN COMPONENT                                                   */
/* ================================================================== */

/** Footer chip that opens a small OLED-style menu for choosing the key sound pack. */
function SoundPicker({ theme: t, pack, open, setOpen, onPick }) {
  const btnRef = useRef(null);
  const menuRef = useRef(null);
  const [pos, setPos] = useState(null);
  const current = SOUND_PACKS.find((sp) => sp.id === pack) ?? SOUND_PACKS[0];
  const d = t.display;
  const cyber = t.id === 'cyber';

  useLayoutEffect(() => {
    if (!open || !btnRef.current) return;
    const r = btnRef.current.getBoundingClientRect();
    const width = 240;
    setPos({ left: clamp(r.left, 8, window.innerWidth - width - 8), bottom: Math.max(8, window.innerHeight - r.top + 8), width });
  }, [open]);

  // Close on a click elsewhere or a resize; move keyboard focus into the menu while it's open.
  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => {
      if (btnRef.current?.contains(e.target) || menuRef.current?.contains(e.target)) return;
      setOpen(false);
    };
    const resize = () => setOpen(false);
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('resize', resize);
    return () => {
      window.removeEventListener('pointerdown', away, true);
      window.removeEventListener('resize', resize);
    };
  }, [open, setOpen]);
  useEffect(() => {
    if (open && pos) menuRef.current?.querySelector('[aria-checked="true"]')?.focus({ preventScroll: true });
  }, [open, pos]);

  const onMenuKey = (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const items = [...menuRef.current.querySelectorAll('[role="radio"]')];
    const at = items.indexOf(document.activeElement);
    items[(at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
  };

  return (
    <>
      <motion.button
        ref={btnRef}
        type="button"
        aria-label={`Key sound: ${current.name}. Change sound`}
        aria-haspopup="true"
        aria-expanded={open}
        onMouseDown={noFocus}
        onClick={() => setOpen((o) => !o)}
        whileTap={{ scale: 0.92 }}
        className="flex h-[24px] cursor-pointer items-center gap-[5px] px-[7px] outline-none focus-visible:underline"
        style={{
          borderRadius: cyber ? 0 : 99,
          border: `1px solid ${open ? t.accent : t.inkDim}`,
          background: open ? t.accent : 'transparent',
          color: open ? (t.id === 'te' ? '#FFFFFF' : '#000000') : t.inkDim,
          transition: 'background 0.3s, color 0.3s, border-color 0.3s',
        }}
      >
        <AudioLines size={12} strokeWidth={2} /> {current.name.toLowerCase()}
      </motion.button>
      {open &&
        pos &&
        createPortal(
          <motion.div
            ref={menuRef}
            role="radiogroup"
            aria-label="Key sound"
            onKeyDown={onMenuKey}
            initial={{ opacity: 0, y: 8, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={t.springs.ui}
            className="fixed z-[60] p-[6px]"
            style={{
              left: pos.left,
              bottom: pos.bottom,
              width: pos.width,
              // Obsidian's screen glass is see-through; the menu needs to be solid to stay readable.
              background: t.id === 'obsidian' ? 'rgba(9,16,20,0.96)' : d.bg,
              backdropFilter: 'blur(16px)',
              WebkitBackdropFilter: 'blur(16px)',
              color: d.text,
              borderRadius: cyber ? 0 : 14,
              border: cyber ? `2px solid ${t.accent}` : '1px solid rgba(255,255,255,0.08)',
              boxShadow: '0 18px 44px rgba(0,0,0,0.45)',
              transformOrigin: 'bottom left',
            }}
          >
            {SOUND_PACKS.map((sp, i) => {
              const on = sp.id === current.id;
              const heading = i === 0 || SOUND_PACKS[i - 1].kind !== sp.kind;
              return (
                <React.Fragment key={sp.id}>
                {heading && (
                  <div
                    className={`px-[10px] pb-[6px] text-[9.5px] ${i === 0 ? 'pt-[4px]' : 'mt-[4px] pt-[8px]'}`}
                    style={{ fontFamily: t.mono, color: d.status, letterSpacing: '0.12em', borderTop: i === 0 ? 'none' : `1px solid ${d.paren}` }}
                  >
                    {sp.kind === 'made' ? 'KEY SOUND \u00B7 MADE IN CODE' : 'REAL RECORDINGS'}
                  </div>
                )}
                <button
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => onPick(sp.id)}
                  className="flex w-full cursor-pointer items-baseline justify-between gap-[10px] px-[10px] py-[7px] text-left outline-none hover:bg-white/[0.06] focus-visible:bg-white/[0.1]"
                  style={{ borderRadius: cyber ? 0 : 8 }}
                >
                  <span className="flex items-center gap-[7px]" style={{ fontFamily: t.ui, fontSize: 13, fontWeight: on ? 600 : 400, color: on ? d.op : d.text }}>
                    <span aria-hidden className="inline-block h-[6px] w-[6px]" style={{ borderRadius: cyber ? 0 : 99, background: on ? d.op : 'transparent', border: `1px solid ${on ? d.op : d.dim}` }} />
                    {sp.name}
                  </span>
                  <span className="truncate text-[10px]" style={{ fontFamily: t.mono, color: d.dim }}>
                    {sp.note}
                  </span>
                </button>
                </React.Fragment>
              );
            })}
          </motion.div>,
          document.body,
        )}
    </>
  );
}

/**
 * Props (all optional):
 *   compact  — size the device for a small fixed window such as a browser-extension popup.
 *   onExpand — when given, the footer shows an "expand" button that calls it (e.g. open in a full tab).
 */
export default function KineticCalculator({ compact = false, onExpand } = {}) {
  const reduce = useReducedMotion();
  const persisted = useMemo(loadPersisted, []);
  const [themeId, setThemeId] = useState(persisted.theme ?? 'te');
  const [sci, setSci] = useState(persisted.sci ?? false);
  const [muted, setMuted] = useState(persisted.muted ?? false);
  const [pack, setPack] = useState(persisted.pack ?? 'theme');
  const [soundMenu, setSoundMenu] = useState(false);
  const [errorMsg, setErrorMsg] = useState(null);
  const [angle, setAngle] = useState(persisted.angle ?? 'DEG');
  const [second, setSecond] = useState(false);
  const [tapeOpen, setTapeOpen] = useState(false);
  const [history, setHistory] = useState(persisted.history ?? []);
  const [calc, setCalc] = useState(INITIAL_CALC);
  const [kbd, setKbd] = useState({});
  const [activity, setActivity] = useState(0);
  const [pulseKey, setPulseKey] = useState(0);
  const [errorKey, setErrorKey] = useState(0);
  const [glitch, setGlitch] = useState(false);
  const [flight, setFlight] = useState(null);
  const [copied, setCopied] = useState(false);
  const [announce, setAnnounce] = useState('');
  const [exploded, setExploded] = useState(false);
  const [orbiting, setOrbiting] = useState(false);
  const vp = useViewport();
  const theme = THEMES[themeId];

  const audio = useMemo(createSoundEngine, []);
  const calcRef = useRef(calc);
  const themeRef = useRef(theme);
  const secondRef = useRef(second);
  const angleRef = useRef(angle);
  const lastPreviewRef = useRef(null);
  const lastRoastRef = useRef(null);
  const soundMenuRef = useRef(false);
  soundMenuRef.current = soundMenu;
  const timers = useRef({});
  themeRef.current = theme;
  secondRef.current = second;
  angleRef.current = angle;

  const recoil = useAnimationControls();
  const shake = useAnimationControls();
  const land = useAnimationControls();

  useEffect(() => audio.setMuted(muted), [audio, muted]);
  useEffect(() => audio.setPack(pack), [audio, pack]);

  // Fonts (Google Fonts) — injected once so the file stays a single artifact.
  useEffect(() => {
    if (document.querySelector('link[data-pk01-fonts]')) return;
    const pre = document.createElement('link');
    pre.rel = 'preconnect';
    pre.href = 'https://fonts.gstatic.com';
    pre.crossOrigin = 'anonymous';
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = FONT_HREF;
    link.dataset.pk01Fonts = 'true';
    document.head.append(pre, link);
  }, []);

  useEffect(() => {
    const canvas = { te: '#D9D8D2', obsidian: '#05070B', cyber: '#000000' }[themeId];
    document.documentElement.style.background = canvas;
    document.body.style.background = canvas;
  }, [themeId]);

  useEffect(() => {
    savePersisted({
      theme: themeId,
      sci,
      muted,
      pack,
      angle,
      history: history.map((h) => ({ id: h.id, result: h.result, ts: h.ts, expr: h.expr })),
    });
  }, [themeId, sci, muted, pack, angle, history]);

  useEffect(() => {
    const t = timers.current;
    return () => Object.values(t).forEach(clearTimeout);
  }, []);

  /* ---------- live preview ---------- */
  const preview = useMemo(() => {
    if (calc.justEvaluated || !calc.tokens.length || calc.error) return null;
    try {
      return evaluateTokens(calc.tokens, angle);
    } catch {
      return null;
    }
  }, [calc, angle]);
  if (preview != null) lastPreviewRef.current = preview;
  if (!calc.tokens.length || calc.justEvaluated) lastPreviewRef.current = null;

  /* ---------- installable web app: offer an "install" button when the browser allows it ---------- */
  const [installPrompt, setInstallPrompt] = useState(null);
  useEffect(() => {
    const offer = (e) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    const installed = () => setInstallPrompt(null);
    window.addEventListener('beforeinstallprompt', offer);
    window.addEventListener('appinstalled', installed);
    return () => {
      window.removeEventListener('beforeinstallprompt', offer);
      window.removeEventListener('appinstalled', installed);
    };
  }, []);
  const install = useCallback(async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    try {
      await installPrompt.userChoice;
    } finally {
      setInstallPrompt(null);
    }
  }, [installPrompt]);

  /* ---------- geometry ---------- */
  const narrow = vp.w < 1000;
  const cols = sci ? 7 : 4;
  const padFrac = 0.34;
  const gapFrac = 0.17;
  const wingGapFrac = sci ? 0.3 : 0;
  const byW = (Math.min(vp.w, 1200) - 28) / (cols + (cols - 1) * gapFrac + 2 * padFrac + wingGapFrac + 0.1);
  const byH = (vp.h - (compact ? (sci ? 275 : 250) : 300)) / (5 + 4 * gapFrac + 2.6);
  // Desktop fits the whole device on screen; phones keep thumb-sized keys and may scroll a little;
  // compact windows (extension popup) always fit without scrolling.
  const ks = compact
    ? Math.round(clamp(Math.min(byW, byH), 30, 52))
    : Math.round(clamp(Math.min(byW, vp.w < 700 ? Math.max(byH, 58) : byH), 34, 68));
  const gap = Math.round(ks * gapFrac);
  const pad = Math.round(ks * padFrac);
  const wingGap = Math.round(ks * 0.3);
  const wingW = ks * 3 + gap * 2;
  const TAPE_W = 288;

  /* ---------- pointer tracking → tilt, glare, rim light, studio spotlight ---------- */
  const chassisRef = useRef(null);
  const nx = useMotionValue(0);
  const ny = useMotionValue(0);
  const lx = useMotionValue(50);
  const ly = useMotionValue(20);
  const gx = useMotionValue(vp.w / 2);
  const gy = useMotionValue(vp.h / 3);
  const tiltAmt = useMotionValue(reduce ? 0 : theme.tilt);
  useEffect(() => {
    animate(tiltAmt, reduce ? 0 : theme.tilt, { duration: 0.6 });
  }, [theme.tilt, reduce, tiltAmt]);

  useEffect(() => {
    const onMove = (e) => {
      gx.set(e.clientX);
      gy.set(e.clientY);
      const el = chassisRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      nx.set(clamp((e.clientX - (r.left + r.width / 2)) / (window.innerWidth / 2), -1, 1));
      ny.set(clamp((e.clientY - (r.top + r.height / 2)) / (window.innerHeight / 2), -1, 1));
      lx.set(((e.clientX - r.left) / r.width) * 100);
      ly.set(((e.clientY - r.top) / r.height) * 100);
    };
    const onLeave = () => {
      nx.set(0);
      ny.set(0);
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    document.documentElement.addEventListener('pointerleave', onLeave);
    return () => {
      window.removeEventListener('pointermove', onMove);
      document.documentElement.removeEventListener('pointerleave', onLeave);
    };
  }, [nx, ny, lx, ly, gx, gy]);

  // Pose = resting 3/4 view (or exploded view) + cursor tilt + user orbit.
  const poseX = useMotionValue(narrow ? 8 : 12);
  const poseY = useMotionValue(narrow ? -8 : -16);
  const orbitX = useMotionValue(0);
  const orbitY = useMotionValue(0);
  const ex = useMotionValue(0);
  useEffect(() => {
    const spring = { type: 'spring', stiffness: 110, damping: 20, mass: 1 };
    const a = animate(poseX, exploded ? 24 : narrow ? 8 : 12, spring);
    const b = animate(poseY, exploded ? (narrow ? -16 : -28) : narrow ? -8 : -16, spring);
    const c = animate(ex, exploded ? 1 : 0, reduce ? { duration: 0 } : spring);
    return () => [a, b, c].forEach((x) => x.stop());
  }, [exploded, narrow, reduce, poseX, poseY, ex]);

  // cursor tilt is damped in exploded view so the drawing stays readable
  const rotateY = useSpring(useTransform([nx, tiltAmt, poseY, orbitY, ex], ([v, a, p, o, e]) => v * a * (1 - e * 0.7) + p + o), theme.springs.tilt);
  const rotateX = useSpring(useTransform([ny, tiltAmt, poseX, orbitX, ex], ([v, a, p, o, e]) => -v * a * 0.8 * (1 - e * 0.7) + p + o), theme.springs.tilt);
  const stageScale = useTransform(ex, (v) => 1 - v * (narrow ? 0.24 : 0.2));
  const shadowX = useTransform(rotateY, (v) => -v * 3);
  const sheenPos = useTransform(rotateY, (v) => 38 - v * 1.6);
  const sheen = useMotionTemplate`linear-gradient(105deg, transparent ${sheenPos}%, var(--pk-sheen) calc(${sheenPos}% + 9%), transparent calc(${sheenPos}% + 20%))`;
  const keysZ = useTransform(ex, (v) => v * 60);
  const deckZ = useTransform(ex, (v) => 3 + v * 165);
  const footZ = useTransform(ex, (v) => 2 + v * 30);

  /* ---------- drag-to-orbit (turntable) ---------- */
  const dragRef = useRef(null);
  useEffect(() => {
    const move = (e) => {
      const d = dragRef.current;
      if (!d || e.pointerId !== d.id) return;
      // Limits keep pose + orbit + cursor tilt under ~80°, so the face (and its controls) never turns away.
      orbitY.set(clamp(d.oy + (e.clientX - d.x) * 0.38, -52, 68));
      orbitX.set(clamp(d.ox - (e.clientY - d.y) * 0.3, -40, 40));
    };
    const end = (e) => {
      if (!dragRef.current || e.pointerId !== dragRef.current.id) return;
      dragRef.current = null;
      setOrbiting(false);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
    };
  }, [orbitX, orbitY]);
  const startOrbit = (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (e.target.closest?.('button, [role="radiogroup"], [role="radio"], a, input')) return;
    dragRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY, ox: orbitX.get(), oy: orbitY.get() };
    setOrbiting(true);
  };
  const glare = useMotionTemplate`radial-gradient(520px circle at ${lx}% ${ly}%, var(--pk-glare) 0%, transparent 55%)`;
  const rim = useMotionTemplate`radial-gradient(320px circle at ${lx}% ${ly}%, var(--pk-rim) 0%, transparent 70%)`;
  const spotlight = useMotionTemplate`radial-gradient(700px circle at ${gx}px ${gy}px, var(--pk-spot), transparent 62%)`;

  /* ---------- feedback helpers ---------- */
  const later = (name, fn, ms) => {
    clearTimeout(timers.current[name]);
    timers.current[name] = setTimeout(fn, ms);
  };

  const fireEffects = useCallback(
    (fx) => {
      const t = themeRef.current;
      if (fx === 'deny') {
        audio.play('deny', t.sound);
        shake.start({ x: [0, -5, 4, -2, 0], transition: { duration: 0.22 } });
      } else if (fx === 'equals') {
        audio.play('equals', t.sound);
        setPulseKey((n) => n + 1);
        const hard = t.id === 'cyber';
        recoil.start({
          y: [0, hard ? 10 : 6, hard ? -5 : -2, 0],
          x: hard ? [0, -4, 3, 0] : [0, 0, 0, 0],
          scale: [1, 0.988, 1.004, 1],
          transition: { duration: hard ? 0.38 : 0.5, ease: [0.2, 0.8, 0.2, 1] },
        });
        land.start({ scale: [1.09, 1], filter: ['brightness(1.9)', 'brightness(1)'], transition: { duration: 0.55, ease: [0.2, 0.8, 0.2, 1] } });
      } else if (fx === 'repeat') {
        setPulseKey((n) => n + 1);
        land.start({ scale: [1.04, 1], transition: { duration: 0.35 } });
      } else if (fx === 'error') {
        audio.play('error', t.sound);
        setErrorKey((n) => n + 1);
        setGlitch(true);
        later('glitch', () => setGlitch(false), 420);
        shake.start({
          x: [0, -16, 13, -10, 7, -4, 2, 0],
          rotate: t.id === 'cyber' ? [0, -1.5, 1.2, -0.6, 0, 0, 0, 0] : 0,
          transition: { duration: 0.5, ease: 'easeOut' },
        });
      } else if (fx === 'rewind') {
        audio.play('tick', t.sound);
      }
    },
    [audio, recoil, shake, land],
  );

  const apply = useCallback(
    (input) => {
      const res = reduceInput(calcRef.current, input, angleRef.current);
      calcRef.current = res.state;
      setCalc(res.state);
      if (res.fx === 'equals') {
        const entry = {
          id: uid('h'),
          result: res.state.tokens[0].v,
          ts: Date.now(),
          expr: res.expr.map(({ t, v, locked }) => ({ t, v, locked: !!locked })),
        };
        setHistory((h) => [entry, ...h].slice(0, 40));
        setAnnounce(`${exprToText(res.expr)} equals ${formatRaw(entry.result)}`);
      } else if (res.fx === 'error') {
        const roast = pickRoast(res.state.error, lastRoastRef.current);
        lastRoastRef.current = roast.line;
        setErrorMsg(roast);
        setAnnounce(`${roast.line} (${roast.note})`);
      }
      fireEffects(res.fx);
      return res;
    },
    [fireEffects],
  );

  const flashKey = useCallback((id, autoRelease) => {
    setKbd((m) => ({ ...m, [id]: { down: true, n: (m[id]?.n ?? 0) + 1 } }));
    if (autoRelease) later(`k-${id}`, () => setKbd((m) => ({ ...m, [id]: { ...m[id], down: false } })), 130);
  }, []);

  /* ---------- the single dispatcher used by pointer, focus-activation & keyboard ---------- */
  const press = useCallback(
    (id, viaKeyboard = false) => {
      const def = KEYS[id];
      if (!def) return;
      const t = themeRef.current;
      audio.play('press', t.sound, def.note, id);
      setActivity((n) => n + 1);
      if (viaKeyboard) flashKey(id, true);
      if (def.toggle === 'second') {
        setSecond((s) => !s);
        return;
      }
      if (def.toggle === 'angle') {
        setAngle((a) => (a === 'DEG' ? 'RAD' : 'DEG'));
        return;
      }
      const useAlt = secondRef.current && def.altInput;
      if (useAlt) setSecond(false);
      apply(useAlt ? def.altInput : def.input);
    },
    [apply, audio, flashKey],
  );

  const release = useCallback(
    (id) => {
      audio.play('release', themeRef.current.sound, KEYS[id]?.note, id);
    },
    [audio],
  );

  /* ---------- physical keyboard parity ---------- */
  useEffect(() => {
    const down = (e) => {
      if (soundMenuRef.current) {
        if (e.key === 'Escape') {
          e.preventDefault();
          setSoundMenu(false);
        }
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || e.target?.isContentEditable) return;
      // Let a keyboard-focused control activate natively.
      if ((e.key === 'Enter' || e.key === ' ') && document.activeElement && document.activeElement !== document.body && document.activeElement.tagName === 'BUTTON') return;
      const id = KEYBOARD_MAP[e.key];
      if (!id) return;
      e.preventDefault();
      if (e.repeat && !REPEATABLE.has(id)) return;
      setKbd((m) => ({ ...m, [id]: { down: true, n: (m[id]?.n ?? 0) + 1 } }));
      later(`k-${id}`, () => setKbd((m) => ({ ...m, [id]: { ...m[id], down: false } })), 900);
      press(id, false);
    };
    const up = (e) => {
      if (soundMenuRef.current) return;
      const id = KEYBOARD_MAP[e.key];
      if (!id) return;
      clearTimeout(timers.current[`k-${id}`]);
      setKbd((m) => (m[id]?.down ? { ...m, [id]: { ...m[id], down: false } } : m));
      release(id);
    };
    const blur = () => setKbd((m) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, { ...v, down: false }])));
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    };
  }, [press, release]);

  /* ---------- chrome controls ---------- */
  const changeTheme = useCallback(
    (id) => {
      if (id === themeRef.current.id) return;
      audio.play('switch', THEMES[id].sound);
      setThemeId(id);
      recoil.start({ scale: [1, 0.985, 1], transition: { duration: 0.45, ease: [0.2, 0.8, 0.2, 1] } });
    },
    [audio, recoil],
  );
  const changeMode = (val) => {
    if (val === sci) return;
    audio.play('mode', theme.sound);
    setSci(val);
  };
  const toggleTape = () => {
    audio.play('drawer', theme.sound);
    setTapeOpen((o) => !o);
  };
  const resetView = () => {
    audio.play('mode', theme.sound);
    animate(orbitX, 0, { type: 'spring', stiffness: 90, damping: 16 });
    animate(orbitY, 0, { type: 'spring', stiffness: 90, damping: 16 });
  };
  const toggleExplode = () => {
    audio.play('drawer', theme.sound);
    animate(orbitX, 0, { type: 'spring', stiffness: 90, damping: 16 });
    animate(orbitY, 0, { type: 'spring', stiffness: 90, damping: 16 });
    setExploded((v) => !v);
  };
  // Choosing a sound pack switches sound on and plays a short typing preview of it.
  const pickPack = (id) => {
    setPack(id);
    audio.setPack(id);
    setSoundMenu(false);
    if (muted) {
      audio.setMuted(false);
      setMuted(false);
    }
    const t = themeRef.current;
    [['4', 0], ['2', 150], ['eq', 320]].forEach(([k, ms]) => {
      later(`preview-${k}`, () => {
        audio.play('press', t.sound, KEYS[k]?.note, k);
        later(`preview-up-${k}`, () => audio.play('release', t.sound, KEYS[k]?.note, k), 80);
      }, ms);
    });
  };

  const toggleMute = () => {
    const next = !muted;
    audio.setMuted(next);
    setMuted(next);
    if (!next) audio.play('tick', theme.sound);
  };

  const onCopy = async () => {
    const c = calcRef.current;
    let raw = null;
    if (c.justEvaluated) raw = c.tokens[0].v;
    else if (preview != null) raw = numberToRaw(preview);
    else if (c.tokens.length === 1 && c.tokens[0].t === 'num') raw = c.tokens[0].v;
    if (raw == null) return;
    try {
      await navigator.clipboard.writeText(String(parseFloat(raw)));
      setCopied(true);
      audio.play('tick', theme.sound);
      later('copied', () => setCopied(false), 1300);
    } catch {
      /* clipboard refused by the frame — nothing to do */
    }
  };

  /* ---------- tape: time travel & flying pill ---------- */
  const injectFromTape = (entry, rect) => {
    const pillId = uid('pill');
    audio.play('press', theme.sound, 7);
    apply({ type: 'inject', raw: entry.result, pillId });
    if (reduce) return;
    setFlight({ pillId, text: formatRaw(entry.result), from: { x: rect.left, y: rect.top, w: rect.width, h: rect.height }, to: null });
  };
  const loadFromTape = (entry) => {
    apply({ type: 'load', tokens: entry.expr });
  };
  const clearTape = () => {
    audio.play('drawer', theme.sound);
    setHistory([]);
  };

  useLayoutEffect(() => {
    if (!flight || flight.to) return;
    const el = document.querySelector(`[data-pill="${flight.pillId}"]`);
    if (!el) {
      setFlight(null);
      return;
    }
    const r = el.getBoundingClientRect();
    setFlight((f) => (f && f.pillId === flight.pillId ? { ...f, to: { x: r.left, y: r.top, w: r.width, h: r.height } } : f));
  }, [flight]);

  const landedRef = useRef(null);
  const onLanded = useCallback(
    (pillId) => {
      if (landedRef.current === pillId) return;
      landedRef.current = pillId;
      audio.play('land', themeRef.current.sound);
      setFlight((f) => (f && f.pillId === pillId ? null : f));
    },
    [audio],
  );

  /* ---------- render ---------- */
  const t = theme;
  const tapeShift = tapeOpen && !narrow ? -(TAPE_W / 2 + 10) : 0;

  return (
    <div
      className="relative flex min-h-[100dvh] w-full select-none items-center justify-center overflow-x-hidden px-[14px] py-[28px] antialiased"
      style={{
        fontFamily: t.ui,
        color: t.ink,
        cursor: orbiting ? 'grabbing' : 'grab',
        touchAction: 'pan-y',
        '--pk-glare': t.glare,
        '--pk-rim': t.rim,
        '--pk-spot': t.spot,
        '--pk-sheen': t.id === 'te' ? 'rgba(255,255,255,0.55)' : t.id === 'obsidian' ? 'rgba(140,255,240,0.09)' : 'rgba(204,255,0,0.07)',
      }}
      onPointerDownCapture={() => audio.unlock()}
      onPointerDown={startOrbit}
      onDoubleClick={(e) => {
        if (!e.target.closest?.('button, [role="radiogroup"]')) resetView();
      }}
    >
      <Backdrop themeId={themeId} reduce={reduce} spotlight={spotlight} />

      <div className="sr-only" aria-live="polite">
        {announce}
      </div>

      <motion.div className="relative z-10" style={{ perspective: 1150 }} animate={{ x: tapeShift }} transition={t.springs.ui}>
        <motion.div className="relative" style={{ rotateX, rotateY, scale: stageScale, transformStyle: 'preserve-3d' }}>
          {/* contact shadow on the studio floor */}
          <motion.div
            aria-hidden
            className="pointer-events-none absolute -bottom-[34px] left-[10%] right-[10%] h-[50px] rounded-[50%]"
            style={{ x: shadowX, z: -60, background: 'radial-gradient(closest-side, rgba(0,0,0,0.55), transparent)', filter: 'blur(14px)' }}
            animate={{ opacity: t.id === 'te' ? 0.55 : t.id === 'obsidian' ? 0.9 : 0 }}
          />

          {/* wide screens: the tape drawer slides out from behind the chassis */}
          {!narrow && (
            <motion.div
              className="absolute bottom-[56px] top-[56px] z-0"
              style={{ left: '100%', width: TAPE_W }}
              initial={false}
              animate={{ x: tapeOpen ? 14 : -TAPE_W - 30, z: -18, opacity: tapeOpen ? 1 : 0, rotateY: tapeOpen ? 6 : -14 }}
              transition={{ ...t.springs.ui, opacity: { duration: tapeOpen ? 0.15 : 0.35, delay: tapeOpen ? 0 : 0.12 } }}
              aria-hidden={!tapeOpen}
              inert={!tapeOpen ? true : undefined}
            >
              <Tape theme={t} history={history} onInject={injectFromTape} onLoad={loadFromTape} onClear={clearTape} narrow={false} />
            </motion.div>
          )}

          <motion.div animate={recoil} className="relative z-10" style={{ transformStyle: 'preserve-3d' }}>
           <div ref={chassisRef} className="relative" style={{ transformStyle: 'preserve-3d' }}>
            {/* solid body: stacked extrusion layers form the side walls */}
            {Array.from({ length: 16 }, (_, i) => (
              <div
                key={i}
                aria-hidden
                className="pointer-events-none absolute inset-0"
                style={{
                  transform: `translateZ(${-((i + 1) * t.body.thickness) / 16}px)`,
                  borderRadius: t.chassis.radius,
                  backgroundColor: i === 0 ? t.body.edgeHi : `color-mix(in srgb, ${t.body.edge} ${100 - Math.round((i / 15) * 42)}%, #000)`,
                  boxShadow: i === 15 ? t.body.back : 'none',
                  transition: 'background-color 0.7s, border-radius 0.5s, transform 0.5s, box-shadow 0.7s',
                }}
              />
            ))}
            <ExplodeLabel ex={ex} show={!narrow} theme={t} index="01" title="Chassis" sub={`${t.body.material} · ${t.body.thickness} mm`} at="90%" />
            <motion.div
              aria-hidden
              className="absolute inset-0 overflow-hidden"
              style={{
                borderStyle: 'solid',
                backdropFilter: 'blur(26px) saturate(150%)',
                WebkitBackdropFilter: 'blur(26px) saturate(150%)',
              }}
              initial={false}
              animate={{
                backgroundColor: t.chassis.bg,
                borderRadius: t.chassis.radius,
                boxShadow: t.chassis.shadow,
                borderColor: t.chassis.border,
                borderWidth: t.chassis.borderWidth,
              }}
              transition={{ duration: 0.7, ease: [0.4, 0, 0.2, 1], borderRadius: t.springs.ui }}
            >
              {/* material layers */}
              <motion.div
                aria-hidden
                className="pointer-events-none absolute inset-0"
                animate={{ opacity: themeId === 'te' ? 1 : 0 }}
                transition={{ duration: 0.6 }}
                style={{
                  backgroundImage:
                    "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='180' height='180'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 0.2 0'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>\"), repeating-linear-gradient(90deg, rgba(255,255,255,0.0) 0px, rgba(255,255,255,0.1) 1px, rgba(0,0,0,0.0) 2px, rgba(0,0,0,0.018) 3px), linear-gradient(180deg, rgba(255,255,255,0.45), rgba(255,255,255,0) 30%, rgba(0,0,0,0.04))",
                  opacity: 1,
                  mixBlendMode: 'multiply',
                }}
              />
              <motion.div
                aria-hidden
                className="pointer-events-none absolute inset-0"
                animate={{ opacity: themeId === 'obsidian' ? 1 : 0 }}
                transition={{ duration: 0.6 }}
                style={{ background: 'linear-gradient(180deg, rgba(255,255,255,0.08), rgba(255,255,255,0) 28%), linear-gradient(125deg, rgba(255,255,255,0.05) 0%, transparent 35%)' }}
              />
              <motion.div
                aria-hidden
                className="pointer-events-none absolute inset-0"
                animate={{ opacity: themeId === 'cyber' ? 1 : 0 }}
                transition={{ duration: 0.4 }}
                style={{
                  backgroundImage: 'linear-gradient(rgba(204,255,0,0.08) 1px, transparent 1px), linear-gradient(90deg, rgba(204,255,0,0.08) 1px, transparent 1px)',
                  backgroundSize: `${gap + ks}px ${gap + ks}px`,
                  backgroundPosition: `${pad - gap / 2}px ${pad - gap / 2}px`,
                }}
              />
              {/* light sheen that sweeps across the face as the body rotates */}
              <motion.div aria-hidden className="pointer-events-none absolute inset-0 z-20" style={{ background: sheen, mixBlendMode: t.glareBlend }} />
              {/* specular glare that tracks the cursor */}
              <motion.div aria-hidden className="pointer-events-none absolute inset-0 z-20" style={{ background: glare, mixBlendMode: t.glareBlend }} />
              {/* rim light — a 1.5px masked ring lit from the cursor position */}
              <motion.div
                aria-hidden
                className="pointer-events-none absolute inset-0 z-20"
                style={{
                  background: rim,
                  padding: 1.5,
                  borderRadius: 'inherit',
                  WebkitMask: 'linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)',
                  WebkitMaskComposite: 'xor',
                  mask: 'linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0)',
                }}
              />
              {/* corner hardware: screws (TE) / crosshairs (Cyber) */}
              {[
                'left-[10px] top-[10px]',
                'right-[10px] top-[10px]',
                'left-[10px] bottom-[10px]',
                'right-[10px] bottom-[10px]',
              ].map((pos, n) => (
                <motion.span
                  key={pos}
                  aria-hidden
                  className={`pointer-events-none absolute ${pos} block h-[9px] w-[9px]`}
                  animate={{ opacity: themeId === 'obsidian' ? 0 : 1 }}
                  style={{
                    borderRadius: themeId === 'cyber' ? 0 : 999,
                    background:
                      themeId === 'cyber'
                        ? 'linear-gradient(#CCFF00,#CCFF00) center/100% 1.5px no-repeat, linear-gradient(#CCFF00,#CCFF00) center/1.5px 100% no-repeat'
                        : 'radial-gradient(circle at 35% 30%, #FBFBF8, #B9B9B2 70%)',
                    boxShadow: themeId === 'cyber' ? 'none' : 'inset 0 0 0 0.5px rgba(0,0,0,0.25), 0 1px 0 rgba(255,255,255,0.8)',
                  }}
                >
                  {themeId === 'te' && (
                    <span className="absolute left-1/2 top-1/2 block h-[1.2px] w-[7px] -translate-x-1/2 -translate-y-1/2 bg-[rgba(0,0,0,0.35)]" style={{ rotate: `${[24, -38, 71, 5][n]}deg` }} />
                  )}
                </motion.span>
              ))}

            </motion.div>

              <div className="relative z-10" style={{ padding: pad, transformStyle: 'preserve-3d' }}>
               <motion.div className="relative" style={{ z: deckZ }}>
                <ExplodeLabel ex={ex} show={!narrow} theme={t} index="04" title="Control deck" sub="theme · mode · tape · audio" />
                {/* top bar: theme engine + speaker grille + status LED */}
                <div className="mb-[12px] flex items-center justify-between gap-[12px]">
                  <ThemeSwitch theme={t} themeId={themeId} onChange={changeTheme} />
                  <div className="flex items-center gap-[12px]" aria-hidden>
                    <div className="hidden grid-cols-6 gap-[3px] min-[420px]:grid">
                      {Array.from({ length: 18 }, (_, n) => (
                        <span
                          key={n}
                          className="block h-[3px] w-[3px] transition-colors duration-500"
                          style={{ background: t.inkDim, borderRadius: t.id === 'cyber' ? 0 : 99, opacity: 0.7 }}
                        />
                      ))}
                    </div>
                    <span className="relative block h-[7px] w-[7px]">
                      <span className="absolute inset-0 block transition-colors duration-500" style={{ background: t.inkDim, opacity: 0.4, borderRadius: t.id === 'cyber' ? 0 : 99 }} />
                      <motion.span
                        key={activity}
                        className="absolute inset-0 block"
                        style={{ background: t.accent, borderRadius: t.id === 'cyber' ? 0 : 99, boxShadow: `0 0 10px ${t.accent}` }}
                        initial={{ opacity: activity ? 1 : 0.6 }}
                        animate={{ opacity: muted ? 0.15 : 0.6 }}
                        transition={{ duration: 0.5 }}
                      />
                    </span>
                  </div>
                </div>

                {/* header: brand + mode + tape + mute */}
                <div className="mb-[14px] flex items-center justify-between gap-[10px]">
                  <div className="min-w-0 leading-none">
                    <div className="truncate text-[15px] font-bold" style={{ letterSpacing: t.id === 'cyber' ? '0.02em' : '-0.01em' }}>
                      {t.id === 'cyber' ? 'PARIKALAK//' : 'parikalak'}
                    </div>
                    <div className="mt-[4px] truncate text-[10px]" style={{ fontFamily: t.mono, color: t.inkDim }}>
                      PK-01 · {t.blurb.toLowerCase()}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-[8px]">
                    <ModeSwitch theme={t} sci={sci} onChange={changeMode} />
                    <MiniKey theme={t} onClick={toggleTape} ariaLabel={tapeOpen ? 'Close tape' : 'Open tape'} active={tapeOpen} badge={history.length}>
                      <ScrollText size={16} strokeWidth={t.iconStroke} />
                    </MiniKey>
                    <MiniKey theme={t} onClick={toggleMute} ariaLabel={muted ? 'Unmute sound' : 'Mute sound'} active={false}>
                      {muted ? <VolumeX size={16} strokeWidth={t.iconStroke} /> : <Volume2 size={16} strokeWidth={t.iconStroke} />}
                    </MiniKey>
                  </div>
                </div>
               </motion.div>

                {/* OLED display */}
                <Display
                  theme={t}
                  calc={calc}
                  errorMsg={errorMsg}
                  preview={preview}
                  lastPreview={lastPreviewRef.current}
                  sci={sci}
                  angle={angle}
                  second={second}
                  ks={ks}
                  pulseKey={pulseKey}
                  errorKey={errorKey}
                  glitch={glitch}
                  hiddenPillId={flight?.pillId}
                  activity={activity}
                  copied={copied}
                  onCopy={onCopy}
                  shake={shake}
                  land={land}
                  ex={ex}
                  showLabels={!narrow}
                />

                {/* keypad: scientific wing unfolds from behind the main block */}
                <motion.div className="relative mt-[16px] flex justify-center" style={{ z: keysZ, transformStyle: 'preserve-3d' }}>
                  <ExplodeLabel ex={ex} show={!narrow} theme={t} index="02" title="Key matrix" sub={`${sci ? 35 : 20} mechanical switches`} />
                  <motion.div
                    className="flex shrink-0 justify-end"
                    initial={false}
                    animate={{ width: sci ? wingW + wingGap : 0 }}
                    transition={t.springs.ui}
                    style={{ overflow: 'visible', transformStyle: 'preserve-3d' }}
                  >
                    <AnimatePresence initial={false}>
                      {sci && (
                        <motion.div
                          key="wing"
                          className="grid shrink-0 origin-right"
                          style={{ gridTemplateColumns: 'repeat(3, auto)', gap, marginRight: wingGap, transformStyle: 'preserve-3d' }}
                          initial={{ rotateY: 100, opacity: 0, x: 24 }}
                          animate={{ rotateY: 0, opacity: 1, x: 0 }}
                          exit={{ rotateY: 100, opacity: 0, x: 24, transition: { duration: 0.26 } }}
                          transition={t.springs.ui}
                        >
                          {SCI_LAYOUT.map((id, n) => {
                            const col = n % 3;
                            const row = Math.floor(n / 3);
                            return (
                              <motion.div
                                key={id}
                                style={{ transformStyle: 'preserve-3d' }}
                                initial={{ opacity: 0, scale: 0.5, rotateX: -50 }}
                                animate={{ opacity: 1, scale: 1, rotateX: 0 }}
                                transition={{ ...t.springs.ui, delay: (2 - col) * 0.05 + row * 0.025 }}
                              >
                                <Keycap
                                  id={id}
                                  def={KEYS[id]}
                                  theme={t}
                                  ks={ks}
                                  extPressed={!!kbd[id]?.down}
                                  pulse={kbd[id]?.n ?? 0}
                                  second={second}
                                  angle={angle}
                                  active={id === 'second' ? second : false}
                                  onPress={press}
                                  onRelease={release}
                                />
                              </motion.div>
                            );
                          })}
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </motion.div>
                  <div className="grid shrink-0" style={{ gridTemplateColumns: 'repeat(4, auto)', gap, transformStyle: 'preserve-3d' }}>
                    {MAIN_LAYOUT.map((id) => (
                      <Keycap
                        key={id}
                        id={id}
                        def={KEYS[id]}
                        theme={t}
                        ks={ks}
                        extPressed={!!kbd[id]?.down}
                        pulse={kbd[id]?.n ?? 0}
                        second={false}
                        angle={angle}
                        active={false}
                        onPress={press}
                        onRelease={release}
                      />
                    ))}
                  </div>
                </motion.div>

                {/* footer: 3D view controls */}
                <motion.div
                  className="mt-[16px] flex items-center justify-between gap-[10px] text-[10px] leading-none"
                  style={{ fontFamily: t.mono, color: t.inkDim, letterSpacing: '0.04em', contain: 'inline-size', z: footZ }}
                >
                  <div className="flex shrink-0 items-center gap-[6px]">
                    {[
                      { label: 'orbit', aria: 'Reset 3D view', Icon: Rotate3d, onClick: resetView, active: false },
                      { label: 'explode', aria: exploded ? 'Assemble device' : 'Exploded view', Icon: Layers3, onClick: toggleExplode, active: exploded },
                      installPrompt && { label: 'install', aria: 'Install as an app', Icon: Download, onClick: install, active: false },
                      onExpand && { label: 'expand', aria: 'Open full size in a tab', Icon: Maximize2, onClick: onExpand, active: false },
                    ].filter(Boolean).map(({ label, aria, Icon, onClick, active }) => (
                      <motion.button
                        key={label}
                        type="button"
                        aria-label={aria}
                        aria-pressed={label === 'explode' ? active : undefined}
                        onMouseDown={noFocus}
                        onClick={onClick}
                        whileTap={{ scale: 0.92 }}
                        className="flex h-[24px] cursor-pointer items-center gap-[5px] px-[7px] outline-none focus-visible:underline"
                        style={{
                          borderRadius: t.id === 'cyber' ? 0 : 99,
                          border: `1px solid ${active ? t.accent : t.inkDim}`,
                          background: active ? t.accent : 'transparent',
                          color: active ? (t.id === 'te' ? '#FFFFFF' : '#000000') : t.inkDim,
                          transition: 'background 0.3s, color 0.3s, border-color 0.3s',
                        }}
                      >
                        <Icon size={12} strokeWidth={2} /> {label}
                      </motion.button>
                    ))}
                    <SoundPicker theme={t} pack={pack} open={soundMenu} setOpen={setSoundMenu} onPick={pickPack} />
                  </div>
                  <span className={`hidden truncate ${compact || installPrompt ? '' : 'min-[420px]:inline'}`}>{orbiting ? 'orbiting…' : 'drag to rotate · double-click resets'}</span>
                </motion.div>
              </div>
           </div>
          </motion.div>

          {/* narrow screens: the tape drops down beneath the chassis */}
          {narrow && (
            <AnimatePresence initial={false}>
              {tapeOpen && (
                <motion.div
                  key="tape-narrow"
                  className="relative z-0 overflow-hidden"
                  initial={{ height: 0, opacity: 0, y: -30 }}
                  animate={{ height: 'auto', opacity: 1, y: 0 }}
                  exit={{ height: 0, opacity: 0, y: -30 }}
                  transition={t.springs.ui}
                >
                  <div className="pt-[18px]">
                    <Tape theme={t} history={history} onInject={injectFromTape} onLoad={loadFromTape} onClear={clearTape} narrow />
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          )}
        </motion.div>
      </motion.div>

      {flight?.to && <FlightPill key={flight.pillId} flight={flight} theme={t} onLanded={onLanded} />}
    </div>
  );
}
