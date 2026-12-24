import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseShotArgs, chooseStop, overlapPairs, overlapTexts, barOutside, barOverButtons, cutTexts, squashedButtons, describeProblems, toastProblems, formatShots } from './play-shots-rules.mjs';

const players = [{ isCPU: false }, { isCPU: true }];
const turns = (n) => Array.from({ length: n }, (_, i) => ({ playerId: i % 2 }));

test('引数は、あるゲームの名前と --out・--site だけ', () => {
    assert.deepEqual(parseShotArgs(['games/go/', 'chess', 'go', '--out', 'x'], ['chess', 'go']), { games: ['go', 'chess'], out: 'x', site: null });
    assert.throws(() => parseShotArgs(['none'], ['go']), /ゲームがありません/);
    assert.throws(() => parseShotArgs([], ['go']), /1つ以上/);
    assert.throws(() => parseShotArgs(['--x'], ['go']), /知らない引数/);
});

test('切る場所は、次がもとの人の席になる、割合に近い番の切れ目', () => {
    assert.deepEqual(chooseStop(turns(20), players, 0.5), { cut: 10, human: 0 });
    assert.deepEqual(chooseStop(turns(20), players, 0.9), { cut: 18, human: 0 });
});

test('もとの人の席の番が近くになければ、ほかの席にする', () => {
    const commands = [{ playerId: 0 }, ...Array.from({ length: 19 }, () => ({ playerId: 1 }))];
    assert.deepEqual(chooseStop(commands, players, 0.5), { cut: 1, human: 1 });
});

test('決められないときは理由', () => {
    assert.ok(chooseStop(turns(10), [players[0]], 0.5).reason);
    assert.ok(chooseStop([], players, 0.5).reason);
    assert.ok(chooseStop([{}, {}, {}], players, 0.5).reason);
});

test('測った値を問題の文にする', () => {
    const viewport = { width: 375, height: 548 };
    assert.deepEqual(describeProblems({ scrollWidth: 375, buttons: [], texts: [] }, viewport), []);
    const found = describeProblems({ scrollWidth: 400, buttons: [{ axis: 'x', label: 'パス' }, { axis: 'y', label: '投了' }], texts: [['黒', '白']] }, viewport);
    assert.equal(found.length, 4);
    assert.match(found[3], /「黒」と「白」/);
});

test('知らせが盤に重なるか、画面の外に出れば拾う', () => {
    const viewport = { width: 375, height: 548 };
    const board = { left: 10, right: 365, top: 100, bottom: 455 };
    const toast = (top, left = 80) => ({ left, right: left + 200, top, bottom: top + 36 });
    assert.deepEqual(toastProblems({ toast: toast(56), board }, viewport), []);
    assert.deepEqual(toastProblems({ toast: toast(84), board }, viewport), ['知らせが盤に重なる（縦 20px）']);
    assert.deepEqual(toastProblems({ toast: toast(200), board: null }, viewport), []);
    assert.deepEqual(toastProblems({ toast: toast(56, 200), board }, viewport), ['知らせが画面の外に出る']);
});

test('帯の絵だけのボタンのうち、ほかより細くつぶれたものを拾う', () => {
    const icons = (...widths) => widths.map((width, i) => ({ label: `b${i}`, width }));
    assert.deepEqual(squashedButtons(icons(26, 38, 38, 38)), ['b0']);
    assert.deepEqual(squashedButtons(icons(34, 38, 38, 38)), []);
    assert.deepEqual(squashedButtons(icons(20, 38)), []);
});

test('表では、区切りの記号と改行を消す', () => {
    const table = formatShots([{ game: 'go', scene: '50%', image: 'a.png', problems: ['x|y\nz'], note: '' }]);
    assert.ok(table.includes('| go | 50% | a.png | x／y z | - |'));
});

const box = (el, left, extra = {}) => ({ el, path: [el, 0], block: el, text: `t${el}`, left, top: 0, right: left + 40, bottom: 20, ...extra });

test('文字の範囲が縦横とも3px以上重なる組を拾う', () => {
    const rects = [box(1, 0), box(2, 37)];
    assert.deepEqual(overlapPairs(rects), [{ a: 0, b: 1, x: 38.5, y: 10 }]);
    assert.deepEqual(overlapTexts(rects, overlapPairs(rects)), [['t1', 't2']]);
    assert.deepEqual(overlapPairs([box(1, 0), box(2, 38)]), []);
    assert.deepEqual(overlapPairs([box(1, 0), box(2, 0, { top: 16, bottom: 36 })]), []);
});

test('同じ要素・親子・同じ文の中は拾わない', () => {
    assert.deepEqual(overlapPairs([box(1, 0), box(1, 10)]), []);
    assert.deepEqual(overlapPairs([box(1, 0), box(2, 10, { path: [2, 1, 0] })]), []);
    assert.deepEqual(overlapPairs([box(1, 0), box(2, 10, { block: 1 })]), []);
});

test('重なる文字の知らせは3件まで', () => {
    const texts = [['a', 'b'], ['c', 'd'], ['e', 'f'], ['g', 'h']];
    const [problem] = describeProblems({ scrollWidth: 0, buttons: [], texts }, { width: 375 });
    assert.equal(problem, '文字が重なる：「a」と「b」、「c」と「d」、「e」と「f」 ほか1件');
});

test('帯の文字は、画面の上か親の枠から上下に出たものだけを拾う', () => {
    const rect = (text, top, bottom) => ({ label: '#topbar', text, top, bottom, frameTop: 0, frameBottom: 44 });
    const found = barOutside([rect('中', 12, 30), rect('少し', -2, 16), rect('上', -12, 6), rect('下', 36, 58)]);
    assert.deepEqual(found.map((f) => f.text), ['上', '下']);
});

test('切り取る要素の切れだけを、内側の1件にする', () => {
    const item = (el, extra) => ({ el, path: [el], label: `.e${el}`, text: `t${el}`, clips: true, scrollWidth: 100, clientWidth: 100, centered: false, left: 0, textLeft: 0, ...extra });
    const found = cutTexts([
        item(1, { scrollWidth: 140 }),
        item(2, { path: [2, 1], scrollWidth: 120 }),
        item(3, { scrollWidth: 140, clips: false }),
        item(4, { centered: true, textLeft: -20 }),
        item(5, { scrollWidth: 101 })
    ]);
    assert.deepEqual(found, [{ label: '.e2', text: 't2' }, { label: '.e4', text: 't4' }]);
});

test('帯の問題の文', () => {
    const [outside, cut] = describeProblems({ scrollWidth: 0, buttons: [], texts: [], outside: [{ label: 'header', text: '点' }], cut: [{ label: '#status', text: 'あなたの番' }] }, { width: 375 });
    assert.equal(outside, '帯の文字が上下にはみ出す：header「点」');
    assert.equal(cut, '帯の文字が切れる：#status「あなたの番」');
});

test('帯の文字が、自分を含まないボタンの上に乗っていれば拾う', () => {
    const buttons = [{ left: 100, right: 134, top: 0, bottom: 34 }];
    const text = (name, left, right, inside = []) => ({ label: '#opp', text: name, left, right, top: 8, bottom: 26, inside });
    const found = barOverButtons([text('乗る', 90, 112), text('触れるだけ', 80, 102), text('離れる', 40, 60), text('ボタンの中', 104, 130, [0])], buttons);
    assert.deepEqual(found, [{ label: '#opp', text: '乗る' }]);
    const base = { scrollWidth: 375, buttons: [], texts: [] };
    assert.deepEqual(describeProblems({ ...base, covered: found }, { width: 375, height: 548 }), ['帯の文字がボタンに重なる：#opp「乗る」']);
    assert.deepEqual(describeProblems(base, { width: 375, height: 548 }), []);
});
