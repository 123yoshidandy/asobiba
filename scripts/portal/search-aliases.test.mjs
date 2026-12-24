// 検索の別の呼び名と、表記の違いの吸収、おまかせの引き直しのテスト
// 使い方: node --test scripts/portal/search-aliases.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { SEARCH_ALIASES, withAliases } from './search-aliases.js';
import { EMPTY_STATE, matches, normalize, pickAgain } from './filter.js';

const gameDir = (game) => new URL(`../../games/${game}/`, import.meta.url);
const card = (game, name) => ({ search: withAliases(normalize(name), game, normalize), players: [2], genres: [] });
const found = (target, q) => matches(target, { ...EMPTY_STATE, q });

test('呼び名の表は、あるゲームだけを指す', () => {
    for (const game of Object.keys(SEARCH_ALIASES)) assert.ok(existsSync(gameDir(game)), game);
});

test('別の呼び名・ひらがなと半角カナ・長音・中黒の違いがあっても見つかる', () => {
    assert.ok(found(card('reversi', 'リバーシ'), 'おせろ'));
    assert.ok(found(card('reversi', 'リバーシ'), 'ｵｾﾛ'));
    assert.ok(found(card('nonogram', 'お絵かきロジック'), 'ピクロス'));
    assert.ok(found(card('x', 'コンピューター'), 'こんぴゅた'));
    assert.ok(found(card('x', 'チケット・トゥ・ライド'), 'ちけっととぅらいど'));
    assert.ok(!found(card('x', 'チェス'), 'ー ろ'));
});

test('おまかせは、直前のゲームを続けて出さない', () => {
    assert.equal(pickAgain(['a', 'b'], 'a', () => 0), 'b');
    assert.equal(pickAgain(['a', 'b'], 'b', () => 0.99), 'a');
    assert.equal(pickAgain(['a'], 'a'), 'a', '1本しかなければ、それを出す');
    assert.equal(pickAgain([], 'a'), null);
});
