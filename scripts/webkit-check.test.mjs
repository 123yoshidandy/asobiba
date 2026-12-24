// WebKit の検査（scripts/webkit-check.mjs）の、ブラウザを使わない部分のテスト（Playwright は読み込まない）
// 使い方: node --test scripts/webkit-check.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkedIssues, emptyTypeOf, isServerMissing, webkitMarkdown } from './webkit-check.mjs';
import { issue } from './layout-check-rules.mjs';

test('数えるのは、はみ出し・画面の外・エラー・読み込みなど。押す場所の大きさや重なりは数えない', () => {
    const issues = ['h-overflow', 'offscreen', 'console-error', 'request-failed', 'load', 'missing', 'start-failed', 'small', 'tap-size', 'overlap', 'v-overflow']
        .map((kind) => issue('title', kind, kind));
    assert.deepEqual(checkedIssues(issues).map((item) => item.kind), ['h-overflow', 'offscreen', 'console-error', 'request-failed', 'load', 'missing', 'start-failed']);
});

test('外への要求には、種類に合った空の中身を返す', () => {
    assert.equal(emptyTypeOf('stylesheet'), 'text/css');
    assert.equal(emptyTypeOf('script'), 'text/javascript');
    assert.equal(emptyTypeOf('fetch'), 'text/plain');
});

test('手元の対戦サーバーにつながらないエラーだけは数えない', () => {
    assert.equal(isServerMissing("WebSocket connection to 'ws://localhost:8787/?game=x' failed: Could not connect"), true);
    assert.equal(isServerMissing("WebSocket connection to 'wss://example.com/' failed"), false);
    assert.equal(isServerMissing('TypeError: undefined is not an object'), false);
});

test('表は layout-check と同じ形で、見出しだけが違う', () => {
    const markdown = webkitMarkdown([{ game: 'hex', size: 'portrait', status: 'fail', issues: [issue('play', 'h-overflow', 'はみ出す')], audio: null }]);
    assert.match(markdown, /^# WebKit（iPhone の大きさ）の検査の結果/);
    assert.match(markdown, /\| hex \| portrait \| NG \|/);
});
