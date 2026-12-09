// 入口のページの「記録」の「履歴」タブの表示のテスト
// 使い方: node --test scripts/portal/history-view.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    monthRange, dayRange, monthLabel, dayLabel, timeLabel, summaryUrl, historyUrl, fetchSummary, fetchPlays,
    gameCounts, monthsHtml, daysHtml, playsHtml, outcomeText, opponentsText, CHIPS_SHOWN
} from './history-view.js';

const JST = 9 * 3600 * 1000;
const at = (y, m, d, h = 0, min = 0) => Date.UTC(y, m - 1, d, h, min) - JST; // 日本時間の日時

test('月・日の範囲は日本時間で、両端を含む', () => {
    assert.deepEqual(monthRange('2026-12'), { from: at(2026, 12, 1), to: at(2027, 1, 1) - 1 });
    assert.deepEqual(monthRange('2026-02'), { from: at(2026, 2, 1), to: at(2026, 3, 1) - 1 });
    assert.deepEqual(dayRange('2026-12-07'), { from: at(2026, 12, 7), to: at(2026, 12, 8) - 1 });
    assert.equal(monthRange('2026-1'), null);
    assert.equal(dayRange('x'), null);
});

test('月・日・時刻の文字（曜日つき、日本時間）', () => {
    assert.equal(monthLabel('2026-12'), '2026年12月');
    assert.equal(dayLabel('2026-12-07'), '12月7日（月）');
    assert.equal(timeLabel(at(2026, 12, 7, 21, 5)), '21:05');
    assert.equal(timeLabel(at(2026, 12, 8, 0, 30)), '00:30');
});

test('API の URL：空の値は付けず、名前は逃がす', () => {
    assert.equal(summaryUrl('https://x', { name: 'あお', by: 'month' }), `https://x/history/summary?name=${encodeURIComponent('あお')}&by=month`);
    assert.equal(summaryUrl('https://x', { name: 'a', by: 'day', mode: 'online' }), 'https://x/history/summary?name=a&by=day&mode=online');
    assert.equal(historyUrl('https://x', { name: 'a&b', from: 1, to: 2, cursor: null, limit: 5 }), 'https://x/history?name=a%26b&from=1&to=2&limit=5');
});

test('読み込み：失敗や 200 以外は null', async () => {
    const ok = async () => ({ ok: true, json: async () => ({ periods: [] }) });
    assert.deepEqual(await fetchSummary(ok, 'https://x', { name: 'a', by: 'month' }), { periods: [] });
    assert.equal(await fetchPlays(async () => ({ ok: false }), 'https://x', { name: 'a' }), null);
    assert.equal(await fetchPlays(async () => { throw new Error('offline'); }, 'https://x', { name: 'a' }), null);
});

test('ゲームごとの回数は多い順、同じなら名前の順', () => {
    assert.deepEqual(gameCounts({ b: 1, a: 1, c: 3 }, { a: 'あ', b: 'い', c: 'う' }).map((g) => g.name), ['う', 'あ', 'い']);
});

const names = { azul: 'アズール', chess: 'チェス', draftosaurus: 'ドラフトザウルス' };

test('月の一覧：月ごとの回数・棒・ゲームの回数。補った記録があれば印と説明。空なら案内', () => {
    const html = monthsHtml({ periods: [
        { period: '2026-12', total: 10, backfilled: 0, games: { azul: 6, chess: 4 } },
        { period: '2026-11', total: 5, backfilled: 5, games: { draftosaurus: 5 } }
    ] }, names);
    assert.match(html, /2 か月・15回/);
    assert.match(html, /data-action="month" data-period="2026-12"/);
    assert.match(html, /2026年12月<\/span><span class="hist-count">10回/);
    assert.match(html, /width:100%/);
    assert.match(html, /width:50%/);
    assert.match(html, /アズール <b>6<\/b>/);
    assert.match(html, /すべて補った記録/);
    assert.match(html, /日時は正確ではありません/);
    assert.match(monthsHtml({ periods: [] }), /まだ履歴はありません/);
    assert.match(monthsHtml(null), /まだ履歴はありません/);
});

test('ゲームが多い月は、先頭のいくつかだけ出して「ほか N 本」', () => {
    const games = Object.fromEntries(Array.from({ length: CHIPS_SHOWN + 2 }, (_, i) => [`g${i}`, i + 1]));
    const html = monthsHtml({ periods: [{ period: '2026-12', total: 99, backfilled: 0, games }] });
    assert.equal(html.match(/class="hist-chip"/g).length, CHIPS_SHOWN);
    assert.match(html, /ほか 2 本/);
    assert.doesNotMatch(html, /補った記録/);
});

test('日の一覧：戻るボタン・月の合計・日ごとの行', () => {
    const html = daysHtml('2026-12', { periods: [
        { period: '2026-12-07', total: 3, backfilled: 1, games: { azul: 3 } },
        { period: '2026-12-01', total: 1, backfilled: 0, games: { chess: 1 } }
    ] }, names);
    assert.match(html, /data-action="months"/);
    assert.match(html, /2026年12月・4回/);
    assert.match(html, /data-action="day" data-period="2026-12-07"/);
    assert.match(html, /12月7日（月）/);
    assert.match(html, /うち 1 回は補った記録/);
    assert.match(daysHtml('2026-12', { periods: [] }), /この月の履歴はありません/);
});

test('1回ずつ：時刻・ゲーム・オンライン／オフライン・相手・勝ち負け。補った記録は時刻の代わりに印。名前は逃がす', () => {
    const plays = [
        { at: at(2026, 12, 7, 21, 5), game: 'azul', mode: 'online', outcome: 'win', opponents: ['まゆん', '<b>'], cpus: 1 },
        { at: at(2026, 12, 7, 20, 0), game: 'chess', mode: 'offline', outcome: 'loss', opponents: [] },
        { at: at(2026, 12, 7, 19, 0), game: 'pandemic', mode: 'online', outcome: 'win', coop: true, opponents: [] },
        { at: at(2026, 12, 7, 9, 0), game: 'draftosaurus', mode: 'offline', outcome: null, opponents: [], backfilled: true }
    ];
    const html = playsHtml('2026-12-07', plays, names, { more: true });
    assert.match(html, /data-action="month" data-period="2026-12"/);
    assert.match(html, /12月7日（月）・4\+回/);
    assert.match(html, /21:05/);
    assert.match(html, /アズール<\/a><small>オンライン・相手 まゆん・&lt;b&gt;・CPU 1<\/small>/);
    assert.match(html, /チェス<\/a><small>オフライン<\/small>/);
    assert.match(html, /class="hist-outcome win">勝ち/);
    assert.match(html, /class="hist-outcome loss">負け/);
    assert.match(html, />クリア</);
    assert.match(html, /hist-time backfilled[^>]*>補った記録/);
    assert.doesNotMatch(html, /09:00/);
    assert.match(html, /data-action="more"/);
    assert.match(html, /pandemic\/">pandemic/);
    assert.doesNotMatch(playsHtml('2026-12-07', plays.slice(0, 1), names), /data-action="more"|日時は正確/);
    assert.match(playsHtml('2026-12-07', [], names), /この日の履歴はありません/);
});

test('結果と相手の文字', () => {
    assert.equal(outcomeText({ outcome: 'draw' }), '引き分け');
    assert.equal(outcomeText({ outcome: 'loss', coop: true }), '失敗');
    assert.equal(outcomeText({ outcome: null }), '―');
    assert.equal(opponentsText({ opponents: [], cpus: 0 }), '');
    assert.equal(opponentsText({ opponents: ['A', 'B'] }), 'A・B');
});
