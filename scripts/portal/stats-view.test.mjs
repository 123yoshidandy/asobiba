// 入口のページの「自分の記録」の表示のテスト
// 使い方: node --test scripts/portal/stats-view.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { winLossText, cardBadgeText, sortedGames, offlineHtml, onlineHtml, nextRecord } from './stats-view.js';

const part = (plays = 0, wins = 0, losses = 0, draws = 0) => ({ plays, wins, losses, draws });
const game = (overrides) => ({ online: part(), offline: part(), legacy: null, plays: 0, wins: 0, losses: 0, draws: 0, vs: [], ...overrides });

test('勝ち負けの文字は、引き分けがあるときだけ「分」を付け、勝ち負けのないゲームは空', () => {
    assert.equal(winLossText({ wins: 2, losses: 1 }), '2勝1敗');
    assert.equal(winLossText({ wins: 0, losses: 0, draws: 1 }), '0勝0敗1分');
    assert.equal(winLossText({}), '');
});

test('カードの回数は、遊んだゲームだけに出す', () => {
    assert.equal(cardBadgeText(game({ plays: 3, wins: 2, losses: 1 })), '3回・2勝1敗');
    assert.equal(cardBadgeText(game({ plays: 2 })), '2回');
    assert.equal(cardBadgeText(game()), '');
    assert.equal(cardBadgeText(undefined), '');
});

test('ゲームは回数の多い順（同じなら名前の順）で、遊んでいないものは出さない', () => {
    const record = { games: { b: game({ plays: 1 }), a: game({ plays: 1 }), c: game({ plays: 5 }), d: game() } };
    assert.deepEqual(sortedGames(record, { a: 'あ', b: 'い', c: 'う' }).map((g) => g.name), ['う', 'あ', 'い']);
});

test('オフライン：オフラインの数だけを出し、オンラインの数・相手ごとの行・CPU は出さない。以前の記録は添える', () => {
    const html = offlineHtml({
        name: 'あお',
        games: {
            azul: game({ plays: 3, wins: 2, losses: 1, online: part(2, 1, 1), offline: part(1, 1), vs: [{ name: '<b>みどり</b>', cpu: false, plays: 2, wins: 1, losses: 1, draws: 0 }] }),
            'seven-wonders': game({ plays: 1, draws: 1, legacy: { ...part(1, 0, 0, 1), online: 0 } }),
            chess: game({ plays: 2, wins: 1, losses: 1, online: part(2, 1, 1) })
        }
    }, { azul: 'アズール', 'seven-wonders': '世界の七不思議', chess: 'チェス' });
    assert.match(html, /2 本・1回（1勝0敗）/, 'オンラインだけのゲームは数えない');
    assert.match(html, /<a href="azul\/">アズール<\/a><\/th><td>1<\/td><td>1<\/td><td>0<\/td><td>0<\/td>/);
    assert.doesNotMatch(html, /チェス|みどり|オンライン/);
    assert.match(html, /<small>以前の記録 1回・0勝0敗1分<\/small>/);
});

test('記録がなければ、そう知らせる', () => {
    assert.match(offlineHtml({ name: 'あお', games: {} }), /まだオフラインの記録はありません/);
    assert.match(offlineHtml(null), /まだオフラインの記録はありません/);
    assert.match(onlineHtml(null), /まだオンラインの記録はありません/);
});

test('オンライン：自分のゲームごとの成績を回数の多い順に出す。オンラインで遊んでいなければ空', () => {
    const record = { games: {
        a: game({ plays: 3, online: part(1, 1) }),
        b: game({ plays: 4, online: part(3, 1, 1, 1) }),
        c: game({ plays: 2, offline: part(2, 2) })
    } };
    const html = onlineHtml(record, { a: 'あ', b: '<い>', c: 'う' });
    assert.match(html, /2 本・4回（2勝1敗1分）/);
    assert.match(html, /<い>|&lt;い&gt;/);
    assert.ok(html.indexOf('&lt;い&gt;') < html.indexOf('>あ<'), '回数の多い順');
    assert.match(html, /<td>3<\/td><td>1<\/td><td>1<\/td><td>1<\/td>/);
    assert.doesNotMatch(html, /う/);
    assert.match(onlineHtml({ games: { c: game({ plays: 2, offline: part(2, 2) }) } }), /まだオンラインの記録はありません/);
});

test('ゲームのタイトルの横に、アイコンを小さく出す（記録のオフライン・オンラインの表）', async () => {
    const record = { games: { nim: { plays: 3, offline: { plays: 2, wins: 1, losses: 1, draws: 0 }, online: { plays: 1, wins: 1, losses: 0, draws: 0 } } } };
    const icons = { nim: 'nim/icon-192.png' };
    assert.match(offlineHtml(record, { nim: 'ニム' }, icons), /<img class="game-icon" src="nim\/icon-192\.png"[^>]*>ニム/);
    assert.match(onlineHtml(record, { nim: 'ニム' }, icons), /class="game-icon"/);
    assert.doesNotMatch(offlineHtml(record, { nim: 'ニム' }), /game-icon/);
});

test('記録の読み直しに失敗しても、同じ人の読めていた記録は捨てない', () => {
    const old = { games: { a: game({ plays: 1 }) } };
    const fresh = { games: {} };
    assert.deepEqual(nextRecord({ user: 'あお', record: old }, null, 'あお'), { user: 'あお', record: old });
    assert.deepEqual(nextRecord({ user: 'あお', record: old }, fresh, 'あお'), { user: 'あお', record: fresh });
    assert.deepEqual(nextRecord({ user: 'あお', record: old }, null, 'みどり'), { user: 'みどり', record: null }, '別の人の記録は持ち越さない');
    assert.deepEqual(nextRecord({ user: '', record: null }, null, 'あお'), { user: 'あお', record: null }, '初めから読めないときは記録なし');
});
