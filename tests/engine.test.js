import { describe, expect, it } from 'vitest';
import { KEY_SAMPLES } from '../src/keySamples.js';
import { ERROR_ROASTS, INITIAL_CALC, SOUND_PACKS, pickRoast, evaluateTokens, formatRaw, formatValue, reduceInput } from '../src/KineticCalculator.jsx';

/** Drive the reducer with a keystroke string, e.g. "0.1+0.2=". */
const KEYMAP = {
  '+': { type: 'op', v: '+' },
  '-': { type: 'op', v: '-' },
  '*': { type: 'op', v: '*' },
  '/': { type: 'op', v: '/' },
  '^': { type: 'op', v: '^' },
  '.': { type: 'dot' },
  '=': { type: 'equals' },
  '(': { type: 'lp' },
  ')': { type: 'rp' },
  '%': { type: 'post', v: '%' },
  '!': { type: 'post', v: '!' },
  '<': { type: 'back' },
  '~': { type: 'neg' },
  p: { type: 'const', v: 'π' },
  e: { type: 'const', v: 'e' },
  s: { type: 'fn', v: 'sin' },
  c: { type: 'fn', v: 'cos' },
  t: { type: 'fn', v: 'tan' },
  r: { type: 'fn', v: 'sqrt' },
  l: { type: 'fn', v: 'log' },
};
function run(keys, angle = 'DEG') {
  let s = INITIAL_CALC;
  let fx;
  for (const ch of keys) {
    const input = /\d/.test(ch) ? { type: 'digit', v: ch } : KEYMAP[ch];
    ({ state: s, fx } = reduceInput(s, input, angle));
  }
  return { s, fx, value: s.justEvaluated ? parseFloat(s.tokens[0].v) : null };
}

describe('floating point & arithmetic', () => {
  it('0.1 + 0.2 = 0.3', () => expect(run('0.1+0.2=').value).toBe(0.3));
  it('respects precedence', () => expect(run('2+3*4=').value).toBe(14));
  it('power is right-associative and binds tighter than unary minus', () => {
    expect(run('2^3^2=').value).toBe(512);
    expect(run('-2^2=').value).toBe(-4);
  });
  it('auto-closes parentheses', () => expect(run('(2+3*4=').value).toBe(14));
  it('implicit multiplication', () => {
    expect(run('2(3+4)=').value).toBe(14);
    expect(run('2p=').value).toBeCloseTo(6.28318530718, 10);
  });
  it('percent of the left operand on +/−, plain fraction on ×', () => {
    expect(run('200+10%=').value).toBe(220);
    expect(run('200-10%=').value).toBe(180);
    expect(run('200*10%=').value).toBe(20);
    expect(run('50%=').value).toBe(0.5);
  });
  it('factorial', () => expect(run('5!=').value).toBe(120));
  it('chains from a result', () => expect(run('2+2=*3=').value).toBe(12));
  it('1/3*3 rounds clean', () => expect(run('1/3*3=').value).toBe(1));
});

describe('scientific', () => {
  it('trig in degrees is exact at landmarks', () => {
    expect(run('s30=').value).toBe(0.5);
    expect(run('c90=').value).toBe(0);
    expect(run('s180=').value).toBe(0);
  });
  it('tan 90° is a domain error', () => expect(run('t90=').s.error).toBe('DOMAIN'));
  it('radians', () => expect(run('sp=', 'RAD').value).toBe(0));
  it('sqrt and log', () => {
    expect(run('r16=').value).toBe(4);
    expect(run('l1000=').value).toBe(3);
  });
  it('domain errors', () => {
    expect(run('r~4=').s.error).toBe('DOMAIN');
    expect(run('l0=').s.error).toBe('DOMAIN');
  });
});

describe('errors', () => {
  it('divide by zero', () => {
    const { s, fx } = run('5/0=');
    expect(s.error).toBe('DIV0');
    expect(fx).toBe('error');
  });
  it('dangling operator is a syntax error', () => expect(run('5+').s.tokens.length).toBe(2));
  it('trailing operator on = errors', () => expect(run('5*(=').s.error).toBe('SYNTAX'));
  it('evaluateTokens never uses eval and rejects junk', () => {
    expect(() => evaluateTokens([{ t: 'rp' }])).toThrow();
  });
});

describe('input state machine', () => {
  it('replaces operators instead of stacking', () => {
    const { s } = run('5+*');
    expect(s.tokens.map((t) => t.v)).toEqual(['5', '*']);
  });
  it('allows unary minus after ×', () => expect(run('5*-3=').value).toBe(-15));
  it('ignores a second decimal point', () => expect(run('1.2.3=').value).toBe(1.23));
  it('no leading zeros', () => expect(run('007=').value).toBe(7));
  it('± flips a binary minus to plus', () => expect(run('5-3~=').value).toBe(8));
  it('± negates a fresh result', () => expect(run('2+3=~').s.tokens[0].v).toBe('-5'));
  it('backspace edits digits then tokens', () => expect(run('123+4<<<=').value).toBe(12));
  it('backspace after = re-opens the expression (time travel)', () => {
    const { s } = run('2+3=<');
    expect(s.justEvaluated).toBe(false);
    expect(s.tokens.map((t) => t.v)).toEqual(['2', '+', '3']);
  });
  it('injects a tape value as a locked pill with an explicit ×', () => {
    let { s } = run('2');
    ({ state: s } = reduceInput(s, { type: 'inject', raw: '5', pillId: 'p1' }));
    expect(s.tokens.map((t) => t.v)).toEqual(['2', '*', '5']);
    expect(s.tokens[2].pillId).toBe('p1');
    ({ state: s } = reduceInput(s, { type: 'equals' }));
    expect(parseFloat(s.tokens[0].v)).toBe(10);
  });
  it('caps digits per number', () => expect(run('1234567890123456789').s.tokens[0].v.length).toBe(15));
});

describe('formatting', () => {
  it('groups thousands and keeps typed decimals', () => {
    expect(formatRaw('1234567.50')).toBe('1,234,567.50');
    expect(formatRaw('-1000')).toBe('−1,000');
    expect(formatRaw('0.')).toBe('0.');
  });
  it('uses ×10ⁿ for extremes', () => {
    expect(formatValue(1e21)).toBe('1×10²¹');
    expect(formatValue(1.5e-9)).toBe('1.5×10⁻⁹');
  });
});

describe('error roasts', () => {
  it('every error code has roast lines short enough for the display, and a bracketed note', () => {
    for (const code of ['SYNTAX', 'DIV0', 'DOMAIN', 'OVERFLOW', 'EMPTY']) {
      const r = ERROR_ROASTS[code];
      expect(r.note.length).toBeGreaterThan(0);
      expect(r.lines.length).toBeGreaterThan(0);
      for (const line of r.lines) expect(line.length).toBeLessThanOrEqual(34);
    }
    expect(ERROR_ROASTS.SYNTAX.note).toBe('syntax error');
    for (const code of ['SYNTAX', 'DIV0', 'DOMAIN', 'OVERFLOW']) expect(ERROR_ROASTS[code].lines.length).toBeGreaterThanOrEqual(4);
  });
  it('never repeats the same roast twice in a row', () => {
    let prev = null;
    for (let n = 0; n < 50; n += 1) {
      const r = pickRoast('SYNTAX', prev);
      expect(r.line).not.toBe(prev);
      expect(r.note).toBe('syntax error');
      prev = r.line;
    }
  });
});

describe('sound packs', () => {
  it('offers the theme sound first, then the made-in-code packs, then the recorded ones', () => {
    expect(SOUND_PACKS[0].id).toBe('theme');
    expect(SOUND_PACKS.map((p) => p.id)).toEqual(['theme', 'creamy', 'thocky', 'clicky', 'bubble', 'satisfying', 'clack', 'rapid']);
  });
  it('has a sound strip for every recorded pack', () => {
    for (const p of SOUND_PACKS.filter((sp) => sp.kind === 'recorded')) {
      expect(KEY_SAMPLES[p.id]?.length).toBeGreaterThan(10000);
      expect(atob(KEY_SAMPLES[p.id].slice(0, 8)).startsWith('ID3') || atob(KEY_SAMPLES[p.id].slice(0, 4)).charCodeAt(0) === 0xff).toBe(true);
    }
  });
});
