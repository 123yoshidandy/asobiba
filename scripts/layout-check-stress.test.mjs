// 画面の検査の任意の指定の判定（scripts/layout-check-stress-rules.mjs）のテスト。ブラウザは使わない
// 使い方: node --test scripts/layout-check-stress.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseArgs } from './layout-check-rules.mjs';
import { newProblems, boardProblems, rankGames, formatStress, screenProblems } from './layout-check-stress-rules.mjs';
import { measureStress } from './layout-check-stress.mjs';

const p = (key, weight = 1) => ({ key, weight, text: key });
const viewport = { width: 390, height: 664 };

test('任意の指定は、書いたときだけ入る', () => {
    assert.equal('turn' in parseArgs([]), false);
    assert.equal(parseArgs(['--turn']).turn, true);
    assert.equal(parseArgs(['--text', '1.3']).text, 1.3);
    assert.equal(parseArgs(['--zoom', '1.5']).zoom, 1.5);
    assert.throws(() => parseArgs(['--text', '1']));
    assert.throws(() => parseArgs(['--zoom', 'big']));
});

test('元より増えた問題だけを出す', () => {
    assert.deepEqual(newProblems([p('a'), p('a'), p('b')], [p('a')]).map((x) => x.key), ['a', 'b']);
    assert.deepEqual(newProblems([p('a')], [p('a')]), []);
});

test('盤：消える・戻すと大きさが違う', () => {
    const board = { width: 360, height: 360, cut: false };
    assert.equal(boardProblems(board, null, viewport)[0].weight, 3);
    assert.equal(boardProblems(board, { width: 0, height: 0 }, viewport, { back: true })[0].weight, 3);
    assert.equal(boardProblems(board, { width: 200, height: 200 }, viewport, { back: true }).length, 1);
    assert.deepEqual(boardProblems(board, { ...board }, viewport, { back: true }), []);
    assert.deepEqual(boardProblems(null, null, viewport), []);
});

test('結果の表：重い順に、ゲームごとに1行', () => {
    const results = [
        { game: 'light', variant: 'v', scenes: [{ scene: 's', problems: [p('x', 1)], shot: 'l.png' }] },
        { game: 'heavy', variant: 'v', scenes: [{ scene: 's', problems: [p('y', 1), p('z', 3)], shot: 'h.png' }] },
        { game: 'info', variant: 'v', scenes: [{ scene: 's', problems: [p('w', 0)], shot: 'i.png' }] },
        { game: 'fine', variant: 'v', scenes: [] }
    ];
    assert.deepEqual(rankGames(results).map((g) => g.game), ['heavy', 'light', 'info', 'fine']);
    const rows = formatStress(results).split('\n').filter((line) => /^\| [重中軽] \|/.test(line));
    assert.equal(rows.length, 2);
    assert.match(rows[0], /heavy/);
});

// 縦に送れる欄（0〜100px）の下に隠れたボタン（真ん中が y=140）だけを持つ、最小の画面。欄の外の点には overlay がある
function fakeList({ scrollable = true, sticky = false } = {}) {
    const rectOf = (top, height) => ({ x: 0, y: top, left: 0, top, width: 100, height, right: 100, bottom: top + height });
    const node = (tagName, parentElement, more) => ({ tagName, id: '', classList: [], parentElement, contains(other) { return other === this; }, checkVisibility: () => true, ...more });
    const style = { display: 'block', visibility: 'visible', opacity: '1', pointerEvents: 'auto', overflowX: 'visible', overflowY: 'visible' };
    const body = node('BODY', null, { getBoundingClientRect: () => rectOf(0, 200), styles: style });
    const list = node('DIV', body, {
        styles: { ...style, overflowY: scrollable ? 'auto' : 'hidden' }, scrollTop: 0, scrollHeight: 200, clientHeight: 100, scrollWidth: 100, clientWidth: 100,
        getBoundingClientRect: () => rectOf(0, 100), scrollTo({ top }) { this.scrollTop = Math.max(0, Math.min(100, top)); }
    });
    const button = node('BUTTON', list, { id: 'item', styles: style, disabled: false, getBoundingClientRect: () => rectOf(120 - list.scrollTop, 40) });
    const overlay = node('DIV', body, { id: 'overlay', styles: style });
    body.querySelectorAll = (selector) => (selector.startsWith('a[href]') ? [button] : []);
    const document = {
        body, documentElement: node('HTML', null, { styles: style }),
        querySelectorAll: () => [],
        createTreeWalker: () => ({ nextNode: () => null }),
        elementFromPoint: (x, y) => (sticky || y > 100 ? overlay : button)
    };
    return { list, globals: { document, window: {}, NodeFilter: { SHOW_TEXT: 4 }, getComputedStyle: (el) => el.styles } };
}

function measureFake(options) {
    const { list, globals } = fakeList(options);
    const saved = Object.keys(globals).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]);
    Object.assign(globalThis, globals);
    try {
        const page = measureStress({ width: 100, height: 200 });
        return { list, problems: screenProblems([], page).map((x) => x.text) };
    } finally {
        for (const [key, descriptor] of saved) {
            if (descriptor) Object.defineProperty(globalThis, key, descriptor);
            else delete globalThis[key];
        }
    }
}

test('欄に切り取られて見えない部分は、重なりに数えない', () => {
    const rect = { x: 0, y: 100, width: 50, height: 50 };
    const control = (label, shownRect) => ({ label, rect, shownRect, reachable: true, top: true, covered: null, related: [] });
    const page = (a) => ({ controls: [control('a', a), control('b', rect)], clipped: [], spilled: [], rects: [] });
    assert.deepEqual(screenProblems([], page(null)), []);
    assert.deepEqual(screenProblems([], page({ ...rect, height: 2 })), []);
    assert.deepEqual(screenProblems([], page(rect)).map((x) => x.text), ['aとbが重なる']);
});

test('送れる欄の外の要素は、送ってから覆われているかを見る（位置は戻す）', () => {
    const scrolled = measureFake();
    assert.deepEqual(scrolled.problems, []);
    assert.equal(scrolled.list.scrollTop, 0);
    // 送っても何かが上にある・送れない欄のときは、今までどおり見つける
    assert.deepEqual(measureFake({ sticky: true }).problems, ['#itemが #overlay に覆われて押せない']);
    assert.deepEqual(measureFake({ scrollable: false }).problems, ['#itemが #overlay に覆われて押せない']);
});
