import { test } from 'node:test';
import assert from 'node:assert/strict';
import { slope, growth, formatMarkdown, parseArgs, HOME } from './long-play.mjs';

const samples = (nodes) => nodes.map((n) => ({ heap: 1000, nodes: n, listeners: 5, timers: 1 }));

test('増え方の判定', () => {
    assert.equal(slope([1, 3, 5, 7]), 2);
    assert.equal(growth(samples([1, 2, 3])), null);
    assert.equal(growth(samples([0, 100, 200, 300, 400, 500, 600])).nodes.growing, true);
    // 初めだけ増えて止まるものは、挙げない
    assert.equal(growth(samples([0, 100, 500, 500, 500, 500, 500, 500])).nodes.growing, false);
});

test('表と引数', () => {
    const data = samples([0, 100, 200, 300, 400, 500, 600]);
    const text = formatMarkdown([{ game: 'aa', samples: data, growth: growth(data) }, { game: 'bb', samples: [], growth: null, reason: '理由' }]);
    assert.match(text, /\| aa \| DOM の数 \|/);
    assert.match(text, /理由（1本）：bb/);
    assert.equal(parseArgs(['go', '--rounds', '6']).rounds, 6);
    assert.throws(() => parseArgs(['--rounds', '0']));
});

test('ホームに戻るボタンは、ゲームごとの付け方の違いを拾う', () => {
    for (const selector of ['#result-home', '[data-act="home"]', '[data-action="home"]', '#home', '#home-btn', '#menu-button']) {
        assert.ok(HOME.includes(selector), selector);
    }
});
