// 札の人数・時間の目安と、ジャンルの下の分類のテスト
// 使い方: node --test scripts/portal/card-info.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { playersText, minutesText } from './card-info.js';
import {
    EMPTY_STATE, matches, parseState, stateToSearch, cycleGenre, clearFilters, activeFilterCount, searchRank, searchKeywords, normalize,
    SUBGENRES, availableSubgenres
} from './filter.js';
import { SUBGENRE_GAMES, subgenresOf } from './metadata.mjs';
import { listGames } from '../lib/games.mjs';

const GENRES = ['カードゲーム', 'トランプ', 'パズル'];
const state = (overrides) => ({ ...EMPTY_STATE, ...overrides });
const game = (overrides) => ({ search: 'x', name: 'x', keywords: '', description: '', players: [1], genres: ['パズル'], subs: [], ...overrides });

test('人数と時間の目安の文字', () => {
    assert.equal(playersText([2]), '2人');
    assert.equal(playersText([1, 2, 3, 4]), '1〜4人');
    assert.equal(playersText([2, 4]), '2・4人');
    assert.equal(playersText([]), '');
    assert.equal(minutesText([10, 10]), '10分');
    assert.equal(minutesText([15, 30]), '15〜30分');
    assert.equal(minutesText(null), '');
});

test('分類の名前は filter.js と metadata.mjs で同じ。一覧のゲームは実在し、重なりがない', () => {
    assert.deepEqual(Object.keys(SUBGENRE_GAMES).sort(), [...SUBGENRES].sort());
    const games = new Set(listGames(fileURLToPath(new URL('../../games', import.meta.url))));
    for (const [name, list] of Object.entries(SUBGENRE_GAMES)) {
        assert.deepEqual(list.filter((g) => !games.has(g)), [], name);
        assert.equal(new Set(list).size, list.length, name);
    }
    assert.deepEqual(subgenresOf('hearts'), ['トリックを取る']);
    assert.deepEqual(subgenresOf('chess'), []);
});

test('分類は、親のジャンルを含めているときだけ効く。ほかのジャンルのゲームは残る', () => {
    const solitaire = game({ genres: ['カードゲーム', 'パズル'], subs: ['ソリティア'] });
    const sudoku = game({ subs: ['数字'] });
    const hearts = game({ genres: ['カードゲーム'], subs: ['トリックを取る'] });
    const all = [solitaire, sudoku, hearts];
    const shown = (s) => all.map((g) => matches(g, s));
    assert.deepEqual(shown(state({ genres: ['カードゲーム'], subs: ['ソリティア'] })), [true, false, false]);
    assert.deepEqual(shown(state({ genres: ['パズル'], subs: ['数字'] })), [false, true, false]);
    assert.deepEqual(shown(state({ genres: ['カードゲーム', 'パズル'], subs: ['ソリティア'] })), [true, true, false]);
    assert.deepEqual(availableSubgenres([]), []);
});

test('分類は URL に出入りし、親のジャンルを外すと一緒に外れる', () => {
    const picked = state({ genres: ['パズル'], subs: ['数字'] });
    assert.deepEqual(parseState(stateToSearch(picked), GENRES), picked);
    assert.deepEqual(parseState('?sub=数字', GENRES).subs, []);
    assert.deepEqual(cycleGenre(picked, 'パズル', GENRES).subs, []);
    assert.deepEqual(clearFilters(picked).subs, []);
    assert.equal(activeFilterCount(picked), 2);
    assert.ok(searchKeywords({ subs: ['ソリティア'] }).includes(normalize('ソリティア')));
});

test('説明の文でも検索でき、名前や言い換えに当たったものより後ろに並ぶ', () => {
    const byName = game({ search: normalize('地雷'), name: normalize('地雷') });
    const byText = game({ description: normalize('地雷を避けて、安全なマスを開く') });
    assert.ok(matches(byText, state({ q: '地雷' })));
    assert.ok(!matches(byText, state({ q: '雷' })), '1文字は説明に当てない');
    assert.ok(searchRank(byName, ['地雷']) < searchRank(byText, ['地雷']));
    assert.equal(searchRank(byText, ['地雷']), 4);
});
