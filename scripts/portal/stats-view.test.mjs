// 入口のページの「自分の記録」の表示のテスト
// 使い方: node --test scripts/portal/stats-view.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { winLossText, cardBadgeText, sortedGames, statsHtml, onlineHtml, onlineUrl, onlineGameChoices, onlineMineHtml, nextRecord } from './stats-view.js';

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
    const html = statsHtml({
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

test('オンラインの順位：順位・名前・勝ち負け引分・回数を出し、同じ勝ち負けは同じ順位、自分の行を目立たせ、名前は逃がす', () => {
    const user = (name, plays, wins, losses, draws = 0) => ({ name, plays, wins, losses, draws });
    const html = onlineHtml({ game: null, total: 40, users: [user('あお', 5, 4, 1), user('Midori', 4, 2, 2), user('<b>x</b>', 4, 2, 2), user('いろ', 1, 0, 1)], partial: false }, { me: 'ｍｉｄｏｒｉ' });
    assert.match(html, /オンラインで遊んだ人 40 人（上位 4 人）/);
    assert.match(html, /<td class="rank">1<\/td><th scope="row">あお<\/th><td>4<\/td><td>1<\/td><td>0<\/td><td>5<\/td>/);
    assert.match(html, /<tr class="me"><td class="rank">2<\/td><th scope="row">Midori<span class="rank-me">あなた<\/span>/, '大文字小文字・全角半角は同じ人');
    assert.match(html, /<td class="rank">2<\/td><th scope="row">&lt;b&gt;x&lt;\/b&gt;/, '同じ勝ち負けは同じ順位');
    assert.match(html, /<td class="rank">4<\/td>/);
    assert.equal((html.match(/class="me"/g) ?? []).length, 1);
    assert.doesNotMatch(html, /<b>/);
    assert.match(onlineHtml({ total: 0, users: [] }, { gameName: 'アズール' }), /「アズール」では、まだオンラインで遊んだ人がいません/);
    assert.match(onlineHtml({ total: 1, users: [user('あお', 1, 1, 0)], partial: true }), /一部の人の分/);
});

test('順位の API の URL：ゲームを絞るときだけ game を付ける', () => {
    assert.equal(onlineUrl('http://x'), 'http://x/stats/online?limit=30');
    assert.equal(onlineUrl('http://x', { game: 'azul', limit: 10 }), 'http://x/stats/online?game=azul&limit=10');
});

test('記録がなければ、そう知らせる', () => {
    assert.match(statsHtml({ name: 'あお', games: {} }), /まだオフラインの記録はありません/);
    assert.match(statsHtml(null), /まだオフラインの記録はありません/);
});

test('オンラインのゲームの選び：記録があれば遊んだものだけを回数順、なければ全ゲームを名前順（#152）', () => {
    const names = { a: 'いろは', b: 'ばなな', c: 'あいう' };
    const record = { games: { a: game({ plays: 2 }), b: game({ plays: 5 }), c: game({ plays: 0 }) } };
    assert.deepEqual(onlineGameChoices(record, names), [{ game: 'b', label: 'ばなな（5回）' }, { game: 'a', label: 'いろは（2回）' }]);
    assert.deepEqual(onlineGameChoices({ games: {} }, names), []);
    assert.deepEqual(onlineGameChoices(null, names).map((c) => c.game), ['c', 'a', 'b']);
});

test('オンライン：自分のゲームごとの成績を回数の多い順に出す。オンラインで遊んでいなければ空', () => {
    const record = { games: {
        a: game({ plays: 3, online: part(1, 1) }),
        b: game({ plays: 4, online: part(3, 1, 1, 1) }),
        c: game({ plays: 2, offline: part(2, 2) })
    } };
    const html = onlineMineHtml(record, { a: 'あ', b: '<い>', c: 'う' });
    assert.match(html, /<い>|&lt;い&gt;/);
    assert.ok(html.indexOf('&lt;い&gt;') < html.indexOf('>あ<'), '回数の多い順');
    assert.match(html, /<td>3<\/td><td>1<\/td><td>1<\/td><td>1<\/td>/);
    assert.doesNotMatch(html, /う/);
    assert.equal(onlineMineHtml({ games: { c: game({ plays: 2, offline: part(2, 2) }) } }), '');
    assert.equal(onlineMineHtml(null), '');
});

test('ゲームのタイトルの横に、アイコンを小さく出す（記録のオフライン・オンラインの表）', async () => {
    const { statsHtml, onlineMineHtml } = await import('./stats-view.js');
    const record = { games: { nim: { plays: 3, offline: { plays: 2, wins: 1, losses: 1, draws: 0 }, online: { plays: 1, wins: 1, losses: 0, draws: 0 } } } };
    const icons = { nim: 'nim/icon-192.png' };
    assert.match(statsHtml(record, { nim: 'ニム' }, icons), /<img class="game-icon" src="nim\/icon-192\.png"[^>]*>ニム/);
    assert.match(onlineMineHtml(record, { nim: 'ニム' }, icons), /class="game-icon"/);
    assert.doesNotMatch(statsHtml(record, { nim: 'ニム' }), /game-icon/);
});

test('記録の読み直しに失敗しても、同じ人の読めていた記録は捨てない', () => {
    const old = { games: { a: game({ plays: 1 }) } };
    const fresh = { games: {} };
    assert.deepEqual(nextRecord({ user: 'あお', record: old }, null, 'あお'), { user: 'あお', record: old });
    assert.deepEqual(nextRecord({ user: 'あお', record: old }, fresh, 'あお'), { user: 'あお', record: fresh });
    assert.deepEqual(nextRecord({ user: 'あお', record: old }, null, 'みどり'), { user: 'みどり', record: null }, '別の人の記録は持ち越さない');
    assert.deepEqual(nextRecord({ user: '', record: null }, null, 'あお'), { user: 'あお', record: null }, '初めから読めないときは記録なし');
});
