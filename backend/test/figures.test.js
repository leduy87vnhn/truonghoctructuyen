import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPlane, renderPlane } from '../src/lib/figures/geometry.js';
import { detectKind, normalizeIllustrationValue, renderFigure } from '../src/lib/figures/index.js';
import { compileFunction } from '../src/lib/figures/expr.js';
import { latexToOmml, latexToPlain, latexToSvg, plainMathText, splitMath } from '../src/lib/mathtex.js';
import { mathText } from '../src/lib/examPaper.js';
import { parseAiJson } from '../src/lib/ai.js';

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

test('plane geometry computes exact construction points', () => {
  const g = buildPlane('geometry\ntriangle ABC right=A AB=3 AC=4\nfoot H A BC\nmidpoint M BC\ncircle O circum ABC');
  assert.deepEqual(g.errors, []);
  const [A, B, C, H, M, O] = ['A', 'B', 'C', 'H', 'M', 'O'].map((n) => g.pts.get(n));
  assert.ok(Math.abs(dist(A, B) - 3) < 1e-9 && Math.abs(dist(A, C) - 4) < 1e-9);
  assert.ok(Math.abs(dist(A, H) - 2.4) < 1e-9, 'AH = AB·AC/BC = 12/5');
  assert.ok(dist(M, O) < 1e-9, 'tâm ngoại tiếp tam giác vuông là trung điểm cạnh huyền');
});

test('plane geometry reports unknown points and commands with line numbers', () => {
  const r = renderPlane('geometry\nfoot H A BC\nfrobnicate X');
  assert.equal(r.svg, null);
  assert.match(r.errors[0], /Dòng 2: Điểm A chưa được dựng/);
  assert.match(r.errors[1], /Dòng 3: Lệnh không hỗ trợ/);
});

test('figure kinds are detected and rendered', () => {
  assert.equal(detectKind('space\npyramid S.ABCD'), 'space');
  assert.equal(detectKind('graph y=x^2'), 'plot');
  assert.equal(detectKind("x: -inf, 1, +inf\ny': -, ||, -"), 'vartable');
  for (const spec of ['space\npyramid S.ABCD base=square side=4 h=5\nmidpoint M SC\nsegment AM', 'plot\ngraph y=(2x+1)/(x-1)\nasymptote x=1', "vartable\nx: -inf, -1, 1, +inf\ny': +, 0, -, 0, +\ny: -inf, 3, -1, +inf", 'space\ncone S O r=3 h=5']) {
    const r = renderFigure(spec);
    assert.deepEqual(r.errors, [], spec);
    assert.match(r.svg, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg"/);
  }
});

test('expression parser handles implicit multiplication and functions without eval', () => {
  const f = compileFunction('2x^2 - 3(x+1) + sqrt(x) + \\frac{1}{x}');
  assert.ok(Math.abs(f(4) - (32 - 15 + 2 + 0.25)) < 1e-9);
  assert.throws(() => compileFunction('process.exit()'));
  assert.equal(compileFunction('x^(1/3)')(-8), -2);
});

test('illustrations: server re-renders spec, ignores client svg, rejects external images', () => {
  const fig = normalizeIllustrationValue({ type: 'figure', spec: 'geometry\ntriangle ABC', svg: '<svg onload="alert(1)"/>' });
  assert.equal(fig.type, 'figure');
  assert.ok(!fig.svg.includes('onload'));
  assert.equal(normalizeIllustrationValue({ type: 'image', url: 'https://evil.example/x.png' }), null);
  assert.throws(() => normalizeIllustrationValue({ type: 'image', url: 'javascript:alert(1)' }, { strict: true }));
  assert.equal(normalizeIllustrationValue({ type: 'image', url: '/uploads/fig-1-abc.png', width: 10, height: 5 }).url, '/uploads/fig-1-abc.png');
  assert.throws(() => normalizeIllustrationValue({ type: 'figure', spec: 'geometry\nfoot H A BC' }, { strict: true }), /chưa được dựng/);
});

test('LaTeX converts to SVG, Word equations and readable text', () => {
  assert.deepEqual(splitMath('a $x^2$ b $$\\frac12$$').map((p) => p.type), ['text', 'math', 'text', 'math']);
  assert.ok(latexToSvg('\\frac{\\sqrt{3}}{2}').widthEx > 1);
  const omml = latexToOmml('\\frac{\\sqrt{3}}{2}');
  assert.match(omml, /^<m:oMath><m:f><m:num><m:rad>/);
  assert.equal(latexToPlain('\\frac{2x+1}{x-1}'), '(2x+1)/(x-1)');
  assert.equal(latexToPlain('\\widehat{ABC}=60^\\circ'), 'ABC=60°');
  assert.equal(plainMathText('Tính $\\sqrt{2}$ nhé'), 'Tính √2 nhé');
});

test('exam paper superscript shortcut does not touch LaTeX', () => {
  assert.equal(mathText('x^2 và $x^{10}$'), 'x² và $x^{10}$');
});

test('AI JSON with unescaped LaTeX backslashes is repaired', () => {
  const raw = String.raw`{"content":"$\frac{1}{2}$ và $\theta$, $a \neq b$\nCâu 2 $\alpha$ $\\beta$","figure":"geometry\ntriangle ABC"}`;
  const d = parseAiJson(raw);
  assert.equal(d.content, '$\\frac{1}{2}$ và $\\theta$, $a \\neq b$\nCâu 2 $\\alpha$ $\\beta$');
  assert.equal(d.figure, 'geometry\ntriangle ABC');
});
