// 入口のページの検索・絞り込みのテスト
// 使い方: node --test scripts/portal/portal.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
    normalize, parseState, stateToSearch, matches, toggleChoice, activeFilterCount, clearFilters, isEmptyState, EMPTY_STATE,
    sortGames, nextPlayed, timeLevels, weightLevels, levelRange, normalizeRank, readingKey, compareByReading, hasReading, isBeginnerPreset, toggleBeginner, resultsHeading, searchKeywords, searchRank,
    isNewGame, pickRandom, pickCandidates, CANDIDATES, todayString, NEW_DAYS,
    cycleGenre, hasExplicitConditions, createFilterMemory, LAST_FILTERS_KEY, variantHits
} from './filter.js';
import { memoryStorage } from './settings-model.js';
import { loadAdded } from './added.mjs';
import { gameMetadata, playersFromCode, parseMinutes, GENRES as ALL_GENRES, NON_BOARD_GENRE } from './metadata.mjs';

const GENRES = ['ボードゲーム', '協力', 'パズル'];
const game = (overrides) => ({
    search: normalize('カタン/catan'), players: [2, 3, 4], genres: ['ボードゲーム'], minutes: [45, 60], timeRank: 50, weightRank: 50, weight: 3, played: false, ...overrides
});
const state = (overrides) => ({ ...EMPTY_STATE, ...overrides });

test('正規化で、カタカナとひらがな・大文字と小文字・全角と半角・区切りとアクセントをそろえる', () => {
    assert.equal(normalize('カタン'), normalize('かたん'));
    assert.equal(normalize('ＡＺＵＬ'), 'azul');
    assert.equal(normalize('キャント・ストップ'), normalize('キャントストップ'));
    assert.equal(normalize('Pokémon'), 'pokemon');
    assert.equal(normalize("Can't Stop"), 'cantstop');
});

test('検索は語ごとに部分一致で、すべての語が当たったものだけ残す', () => {
    assert.ok(matches(game(), state({ q: 'かた' })));
    assert.ok(matches(game(), state({ q: 'CAT' })));
    assert.ok(matches(game(), state({ q: 'かた cat' })));
    assert.ok(!matches(game(), state({ q: 'かた azul' })));
});

test('人数・ジャンルで絞り込み、組み合わせると全部を満たすものだけ残す', () => {
    assert.ok(matches(game(), state({ players: [2, 2] })));
    assert.ok(!matches(game(), state({ players: [1, 1] })));
    assert.ok(!matches(game(), state({ players: [5, 5] })));
    assert.ok(matches(game(), state({ genres: ['ボードゲーム'] })));
    assert.ok(!matches(game(), state({ genres: ['協力'] })));
    assert.ok(matches(game(), state({ q: 'かたん', players: [4, 4], genres: ['ボードゲーム'] })));
    assert.ok(!matches(game(), state({ q: 'かたん', players: [4, 4], genres: ['協力'] })));
});

test('人数は範囲で絞る：範囲の中の人数で遊べるものが残り、5〜5 なら5人ちょうど、6は「6人以上」', () => {
    const upTo5 = game({ players: [3, 4, 5] });
    const upTo6 = game({ players: [3, 4, 5, 6] });
    const only7 = game({ players: [7] });
    assert.ok(matches(upTo5, state({ players: [5, 5] })));
    assert.ok(!matches(upTo5, state({ players: [6, 6] })), '5人までのものは、6人以上に入らない');
    assert.ok(matches(upTo6, state({ players: [5, 5] })));
    assert.ok(matches(upTo6, state({ players: [6, 6] })));
    assert.ok(!matches(only7, state({ players: [5, 5] })));
    assert.ok(matches(only7, state({ players: [6, 6] })), '7人だけのものも、6人以上に入る');
    assert.ok(!matches(game({ players: [2, 4] }), state({ players: [3, 3] })), '人数が飛んでいれば、間の人数には入らない');
    // 範囲：1つでも範囲の中の人数があれば残す
    assert.ok(matches(game({ players: [2, 4] }), state({ players: [3, 5] })));
    assert.ok(matches(game({ players: [2, 4] }), state({ players: [1, 2] })));
    assert.ok(!matches(game({ players: [2, 4] }), state({ players: [5, 6] })));
    assert.ok(matches(game({ players: [1] }), state({ players: null })), '範囲がなければ（全体なら）すべて');
    assert.deepEqual(parseState('?players=1-6', GENRES).players, null, '1〜6 は全体なので、絞らない');
    assert.deepEqual(parseState('?players=2-4', GENRES).players, [2, 4]);
    assert.deepEqual(parseState('?players=4-2', GENRES).players, [2, 4], '逆なら入れ替える');
    assert.deepEqual(parseState('?players=0-9', GENRES).players, null, '範囲の外は端に丸める（1〜6 になって全体）');
    assert.deepEqual(parseState('?players=3', GENRES).players, [3, 3], '古い URL（人数ちょうど）も読める');
    assert.deepEqual(parseState('?players=6', GENRES).players, [6, 6]);
    assert.deepEqual(parseState('?players=x', GENRES).players, null);
    assert.equal(stateToSearch(state({ players: [2, 4] })), '?players=2-4');
});

test('ジャンルはいくつでも選べ、どれか1つに当たれば残し、ほかの条件とはすべてを満たすものだけ残す', () => {
    const coop = game({ genres: ['協力'] });
    const both = game({ genres: ['ボードゲーム', '協力'] });
    const puzzle = game({ genres: ['パズル'] });
    const picked = state({ genres: ['ボードゲーム', '協力'] });
    assert.ok(matches(game(), picked));
    assert.ok(matches(coop, picked));
    assert.ok(matches(both, picked));
    assert.ok(!matches(puzzle, picked));
    assert.ok(matches(puzzle, state({ genres: [] })), '選んでいなければすべて');
    // 種類の違う条件とは、すべてを満たすもの
    assert.ok(!matches(coop, state({ genres: ['ボードゲーム', '協力'], players: [5, 5] })));
    assert.ok(!matches(both, state({ genres: ['協力', 'パズル'], players: [5, 5] })));
    assert.ok(matches(puzzle, state({ genres: ['協力', 'パズル'] })));
    assert.ok(!matches(both, state({ genres: ['協力', 'パズル'], q: 'azul' })));
});

test('遊んだことがあるかないかで絞り、URL に残す', () => {
    const played = game({ played: true });
    assert.ok(matches(played, state({ played: 'yes' })));
    assert.ok(!matches(game(), state({ played: 'yes' })));
    assert.ok(matches(game(), state({ played: 'no' })));
    assert.ok(!matches(played, state({ played: 'no' })));
    assert.ok(matches(played, state()));
    const s = state({ played: 'yes' });
    assert.equal(stateToSearch(s), '?played=yes');
    assert.deepEqual(parseState(stateToSearch(s), GENRES), s);
    assert.deepEqual(parseState('?played=maybe', GENRES), EMPTY_STATE);
    assert.equal(activeFilterCount(s), 0, '欄の外のボタンなので、欄の数には数えない');
    assert.ok(!isEmptyState(s));
    assert.deepEqual(clearFilters(state({ played: 'no', players: [2, 2] })), state({ played: 'no' }));
    assert.deepEqual([null, 'yes', 'no'].map(nextPlayed), ['yes', 'no', null]);
});

test('古いブックマークの ?online=yes は、無視される（絞り込みは効かない）', () => {
    assert.deepEqual(parseState('?online=yes', GENRES), EMPTY_STATE);
    assert.ok(matches(game(), parseState('?online=yes', GENRES)));
});

test('ジャンルのボタンで、選んでいなければ足し、選んでいれば外し、並びは一覧の順にそろえる', () => {
    assert.deepEqual(toggleChoice([], 'パズル', GENRES), ['パズル']);
    assert.deepEqual(toggleChoice(['パズル'], 'ボードゲーム', GENRES), ['ボードゲーム', 'パズル']);
    assert.deepEqual(toggleChoice(['ボードゲーム', 'パズル'], 'パズル', GENRES), ['ボードゲーム']);
    assert.deepEqual(toggleChoice(['ボードゲーム'], 'ボードゲーム', GENRES), []);
});

test('URL の状態を読み書きでき、おかしな値は無視する', () => {
    const s = state({ q: 'かたん', players: [6, 6], genres: ['ボードゲーム', 'パズル'] });
    assert.deepEqual(parseState(stateToSearch(s), GENRES), s);
    assert.equal(stateToSearch(s), `?q=${encodeURIComponent('かたん')}&players=6-6&genre=${encodeURIComponent('ボードゲーム')}&genre=${encodeURIComponent('パズル')}`);
    assert.equal(stateToSearch(EMPTY_STATE), '');
    assert.deepEqual(parseState('?players=x&genre=xyz', GENRES), EMPTY_STATE);
    // ジャンル1つだけの前の形の URL も読め、重なりと知らない値は捨て、並びは一覧の順にする
    assert.deepEqual(parseState('?genre=協力', GENRES).genres, ['協力']);
    assert.deepEqual(parseState('?genre=パズル&genre=xyz&genre=協力&genre=パズル', GENRES).genres, ['協力', 'パズル']);
});

test('絞り込みの欄の開け閉めは URL に残し、条件には数えない', () => {
    assert.equal(stateToSearch(state({ open: true })), '?panel=open');
    assert.equal(parseState('?panel=open', GENRES).open, true);
    assert.equal(parseState('?panel=xyz', GENRES).open, false);
    assert.deepEqual(parseState(stateToSearch(state({ players: [5, 5], open: true })), GENRES), state({ players: [5, 5], open: true }));
    assert.ok(isEmptyState(state({ open: true })), '開いているだけなら、絞っていない');
});

test('欄の中で選んでいる条件の数を数え、「解除」は欄の中の条件だけを外す', () => {
    assert.equal(activeFilterCount(EMPTY_STATE), 0);
    assert.equal(activeFilterCount(state({ q: 'かたん' })), 0, '検索の文字は数えない');
    assert.equal(activeFilterCount(state({ players: [2, 6], genres: ['協力', 'パズル'] })), 3);
    const cleared = clearFilters(state({ q: 'かたん', players: [2, 6], genres: ['協力'], open: true }));
    assert.deepEqual(cleared, state({ q: 'かたん', open: true }));
});

test('お気に入りだけを出す（fav=1）。欄の外の条件なので、数と「解除」には入らない', () => {
    assert.ok(matches(game({ fav: true }), state({ fav: true })));
    assert.ok(!matches(game({ fav: false }), state({ fav: true })));
    assert.ok(matches(game({ fav: false }), state()));
    assert.equal(stateToSearch(state({ fav: true })), '?fav=1');
    assert.deepEqual(parseState('?fav=1', GENRES), state({ fav: true }));
    assert.equal(parseState('?fav=yes', GENRES).fav, false);
    assert.ok(!isEmptyState(state({ fav: true })));
    assert.equal(activeFilterCount(state({ fav: true })), 0);
    assert.equal(clearFilters(state({ fav: true, players: [2, 2] })).fav, true);
});

// 時間 5段階（20本）・難しさ 3段階（30本）の、段階ごとの本数と順位の数
const SCALE = {
    time: { total: 20, levels: [4, 4, 4, 4, 4].map((count, i) => ({ level: String(i + 1), count })) },
    weight: { total: 30, levels: [10, 10, 10].map((count, i) => ({ level: ['easy', 'normal', 'hard'][i], count })) }
};

test('初心者向けは、時間を「いちばん短い段階」・難しさを「いちばんかんたんな段階」の順位の範囲にするショートカット（古い easy=1 も同じ意味）', () => {
    const preset = state({ time: [0, 3], weight: [0, 9] });
    assert.ok(isBeginnerPreset(preset, SCALE));
    assert.ok(!isBeginnerPreset(state({ time: [0, 3], weight: [0, 19] }), SCALE));
    assert.ok(!isBeginnerPreset(state({ time: [0, 7], weight: [0, 9] }), SCALE));
    assert.ok(!isBeginnerPreset(state(), SCALE));
    assert.deepEqual(toggleBeginner(state({ players: [2, 2], genres: ['パズル'], time: [8, 11] }), SCALE), state({ players: [2, 2], genres: ['パズル'], time: [0, 3], weight: [0, 9] }), '押すと2つを範囲にする（ほかは変えない）');
    assert.deepEqual(toggleBeginner(state({ ...preset, players: [2, 2] }), SCALE), state({ players: [2, 2] }), 'もう一度押すと外す');
    assert.deepEqual(parseState('?easy=1', GENRES, SCALE), preset);
    assert.equal(stateToSearch(preset), '?time=0-3&weight=0-9', '書き出すときは、時間と難しさの順位の範囲');
    assert.equal(activeFilterCount(preset), 2);
});

test('遊ぶ時間は、短い順の順位で5つの段階に等分し、順位（0 始まり）の範囲で絞る。範囲の外・時間のないものは出ない', () => {
    const items = [];
    for (let k = 0; k < 20; k++) items.push({ game: 'g' + String(k).padStart(2, '0'), minutes: [5 + (k >> 1), 10 + k] });
    items.push({ game: 'none', minutes: null });
    const { levels, levelOf, rankOf, valueOf, total } = timeLevels(items);
    assert.deepEqual(levels.map((l) => l.count), [4, 4, 4, 4, 4], '時間のないゲームは数えない。本数は等分');
    assert.equal(total, 20);
    assert.equal(levelOf.size, 20);
    assert.equal(levelOf.get('g00'), '1');
    assert.equal(levelOf.get('g19'), '5');
    assert.equal(levelOf.has('none'), false);
    assert.equal(rankOf.get('g00'), 0);
    assert.equal(rankOf.get('g19'), 19);
    assert.equal(rankOf.has('none'), false);
    assert.ok(valueOf.get('g00') <= valueOf.get('g19'), '順位は短い順');
    const order = [...levelOf.values()].map(Number);
    assert.deepEqual(order, [...order].sort((a, b) => a - b), '短いほど、同じか前の段階');
    assert.deepEqual(timeLevels([{ game: 'a', minutes: [5, 5] }]).levels.map((l) => l.count), [1, 0, 0, 0, 0]);
    assert.ok(matches(game({ timeRank: 5 }), state({ time: [5, 5] })));
    assert.ok(matches(game({ timeRank: 5 }), state({ time: [2, 9] })));
    assert.ok(!matches(game({ timeRank: 5 }), state({ time: [6, 9] })));
    assert.ok(!matches(game({ timeRank: 5 }), state({ time: [0, 4] })));
    assert.ok(!matches(game({ timeRank: null }), state({ time: [0, 18] })), '時間を書いていないものは、範囲を狭めると出さない');
    assert.ok(matches(game({ timeRank: null }), state()), '範囲がなければ（全体なら）時間のないものも出る');
});

test('難しさは、かんたんな順の順位で3つの段階に等分し、順位の範囲で絞る。ほかの条件とはすべてを満たすものだけ残す', () => {
    const items = [];
    for (let k = 0; k < 30; k++) items.push({ game: 'g' + String(k).padStart(2, '0'), weight: 1 + Math.floor(k / 6) });
    items.push({ game: 'none', weight: null });
    const { levels, levelOf, rankOf, total } = weightLevels(items);
    assert.deepEqual(levels.map((l) => l.count), [10, 10, 10]);
    assert.equal(total, 30);
    assert.equal(levelOf.get('g00'), 'easy');
    assert.equal(levelOf.get('g29'), 'hard');
    assert.equal(levelOf.has('none'), false);
    assert.equal(rankOf.get('g29'), 29);
    assert.ok(matches(game({ weightRank: 3 }), state({ weight: [0, 9] })));
    assert.ok(!matches(game({ weightRank: 12 }), state({ weight: [0, 9] })));
    assert.ok(matches(game({ weightRank: 25 }), state({ weight: [10, 29] })));
    assert.ok(!matches(game({ weightRank: null }), state({ weight: [20, 29] })));
    assert.ok(matches(game(), state({ weight: [40, 60], time: [40, 60], players: [4, 4], genres: ['ボードゲーム'] })));
    assert.ok(!matches(game({ timeRank: 50 }), state({ weight: [40, 60], time: [60, 70] })));
    assert.ok(!matches(game(), state({ weight: [0, 9], time: [40, 60] })));
    assert.deepEqual(toggleChoice(['1'], '3', ['1', '2', '3']), ['1', '3']);
    assert.deepEqual(toggleChoice(['1', '3'], '1', ['1', '2', '3']), ['3']);
});

test('順位の範囲：順番にそろえ、範囲の外は端に丸め、全体（0〜最後）は null（絞らない）にする。段階は順位の範囲に読み替える', () => {
    assert.deepEqual(normalizeRank([5, 2], 20), [2, 5]);
    assert.deepEqual(normalizeRank([-3, 4], 20), [0, 4]);
    assert.deepEqual(normalizeRank([3, 99], 20), [3, 19]);
    assert.equal(normalizeRank([0, 19], 20), null);
    assert.equal(normalizeRank([0, 99], 20), null);
    assert.equal(normalizeRank([1, 2], 0), null, 'ゲームがなければ絞れない');
    assert.equal(normalizeRank(['a', 2], 20), null);
    assert.equal(normalizeRank(null, 20), null);
    const levels = SCALE.time.levels;
    assert.deepEqual(levelRange(levels, ['1']), [0, 3]);
    assert.deepEqual(levelRange(levels, ['2', '3']), [4, 11]);
    assert.deepEqual(levelRange(levels, ['1', '4']), [0, 15], '離れた段階は、間も含めた1つの範囲');
    assert.equal(levelRange(levels, ['1', '5']), null, '全体になれば null');
    assert.equal(levelRange(levels, []), null);
    assert.equal(levelRange(levels, ['9']), null);
});

test('時間・難しさ・並べる順を URL に残し、範囲を狭めたものを条件に数え、並べる順は数えない。古い段階の URL も範囲に読み替える', () => {
    const s = state({ time: [12, 19], weight: [20, 29], sort: 'weight' });
    assert.equal(stateToSearch(s), '?time=12-19&weight=20-29&sort=weight');
    assert.deepEqual(parseState(stateToSearch(s), GENRES, SCALE), s);
    assert.deepEqual(parseState('?time=45&weight=7&sort=name', GENRES, SCALE), EMPTY_STATE, '知らない値は無視する');
    assert.deepEqual(parseState('?time=0-19&weight=0-29', GENRES, SCALE), EMPTY_STATE, '全体の範囲は、絞らない');
    assert.deepEqual(parseState('?time=3-99', GENRES, SCALE).time, [3, 19], '範囲の外は端に丸める');
    assert.deepEqual(parseState('?time=5-2', GENRES, SCALE).time, [2, 5]);
    // 古い URL：段階を選んだ形
    assert.deepEqual(parseState('?time=4&time=5&weight=hard', GENRES, SCALE), state({ time: [12, 19], weight: [20, 29] }));
    assert.deepEqual(parseState('?time=5&time=2&time=2', GENRES, SCALE).time, [4, 19], '離れた段階は、間も含めた範囲');
    assert.deepEqual(parseState('?weight=easy&weight=normal', GENRES, SCALE).weight, [0, 19]);
    assert.deepEqual(parseState('?time=2', GENRES).time, null, '段階の本数が分からなければ、古い書き方は読まない');
    assert.equal(activeFilterCount(s), 2);
    assert.equal(activeFilterCount(state({ time: [1, 2], weight: [3, 4], players: [2, 3], genres: ['協力'] })), 4);
    assert.ok(isEmptyState(state({ sort: 'time' })), '並べ替えただけなら、絞っていない');
    assert.deepEqual(clearFilters(s), state({ sort: 'weight' }), '「解除」は並べる順を残す');
    assert.deepEqual(clearFilters(state({ players: [2, 3], time: [1, 2], weight: [1, 2] })), EMPTY_STATE, '範囲もすべて外す');
});

test('短い順・かんたん順は、シークバーと同じ順位で並べ、時間や難しさのないものは後ろにする', () => {
    const list = [
        { id: 'a', timeRank: 3, weightRank: 1 },
        { id: 'b', timeRank: null, weightRank: null },
        { id: 'c', timeRank: 0, weightRank: 3 },
        { id: 'd', timeRank: 1, weightRank: 2 },
        { id: 'e', timeRank: 2, weightRank: 0 }
    ];
    const ids = (games) => games.map((g) => g.id).join('');
    assert.equal(ids(sortGames(list, null)), 'abcde');
    assert.equal(ids(sortGames(list, 'time')), 'cdeab');
    assert.equal(ids(sortGames(list, 'weight')), 'eadcb');
    assert.equal(ids(list), 'abcde', 'もとの一覧は変えない');
});

test('範囲の上が端のときは番号を書かず、ゲームが増えても端のままにする。古い書き方も読む', () => {
    const scale = (total) => ({ time: { total, levels: [] }, weight: { total, levels: [] } });
    const s = { ...EMPTY_STATE, time: [100, 297], weight: [0, 9] };
    assert.equal(stateToSearch(s, scale(298)), '?time=100-&weight=0-9');
    assert.deepEqual(parseState('?time=100-', [], scale(300)).time, [100, 299]);
    assert.deepEqual(parseState('?time=100-297', [], scale(300)).time, [100, 297]);
    assert.equal(parseState('?time=0-', [], scale(300)).time, null);
    assert.equal(parseState('?time=100-', []).time, null);
});

test('標準の並びの鍵：仮名だけの名前はそのまま、漢字や英字の名前は仮名だけの別名（読み）を使い、なければ名前のまま', () => {
    assert.equal(readingKey('カルカソンヌ'), 'かるかそんぬ', 'カタカナはひらがなにそろえる');
    assert.equal(readingKey('ブラス：バーミンガム'), 'ぶらすばーみんがむ', '区切りの記号は除く');
    assert.equal(readingKey('街コロ', ['まちころ', 'Machi Koro']), 'まちころ');
    assert.equal(readingKey('KATAN', ['Catan', 'かたん']), 'かたん', '英字の別名は読みにしない');
    assert.equal(readingKey('禁断の島', []), '禁断の島', '読みがなければ名前のまま');
    assert.equal(hasReading('禁断の島', []), false);
    assert.equal(hasReading('チェス'), true);
    assert.equal(hasReading('街コロ', ['まちころ']), true);
});

test('標準の並びは名前の読みの順で、漢字・英字の名前も読みの場所に入り、フォルダ名の順とは関係しない', () => {
    const list = [
        { game: 'azul', name: 'アズール', aliases: [] },
        { game: 'katan', name: 'KATAN', aliases: ['かたん'] },
        { game: 'machi-koro', name: '街コロ', aliases: ['まちころ'] },
        { game: 'chess', name: 'チェス', aliases: [] },
        { game: 'carcassonne', name: 'カルカソンヌ', aliases: [] },
        { game: 'omaroke', name: 'お前、もしかしてロケット団？', aliases: ['おまえもしかしてろけっとだん'] },
        { game: 'ex-a', name: 'あ', aliases: [] },
        { game: 'ex-b', name: 'ア', aliases: [] }
    ];
    const names = [...list].sort(compareByReading).map((g) => g.name);
    assert.deepEqual(names, ['あ', 'ア', 'アズール', 'お前、もしかしてロケット団？', 'KATAN', 'カルカソンヌ', 'チェス', '街コロ']);
    assert.deepEqual([...list].sort(compareByReading).map((g) => g.game).slice(0, 2), ['ex-a', 'ex-b'], '読みも名前も同じ扱いなら、フォルダ名の順');
});

test('portal.minutes は分数か小さい順の2つ、portal.weight は 1〜5。誤りは errors、書いていなければ warnings に入れる', () => {
    assert.deepEqual(parseMinutes(20), [20, 20]);
    assert.deepEqual(parseMinutes([20, 30]), [20, 30]);
    for (const bad of [0, 1.5, 601, '20', [30, 20], [20, 20], [20], [20, 30, 40]]) assert.equal(parseMinutes(bad), null, JSON.stringify(bad));
    const dir = mkdtempSync(join(tmpdir(), 'portal-'));
    try {
        const make = (name, portal) => {
            mkdirSync(join(dir, name, 'public'), { recursive: true });
            writeFileSync(join(dir, name, 'package.json'), JSON.stringify({ portal: { original: 'X', genres: ['協力'], players: [2], ...portal } }));
        };
        make('ok', { minutes: [20, 30], weight: 2 });
        make('none', {});
        make('bad', { minutes: '20分', weight: 2.5 });
        const ok = gameMetadata(dir, 'ok');
        assert.deepEqual([ok.minutes, ok.weight, ok.errors, ok.warnings], [[20, 30], 2, [], []]);
        const none = gameMetadata(dir, 'none');
        assert.deepEqual([none.minutes, none.weight, none.errors.length, none.warnings.length], [null, null, 0, 2]);
        const bad = gameMetadata(dir, 'bad');
        assert.deepEqual([bad.minutes, bad.weight, bad.errors.length, bad.warnings.length], [null, null, 2, 0]);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('人数はコードの export から読み、オンライン対戦は画面とサーバーの両方があるときだけとし、portal の情報が足りなければ errors に入れる', () => {
    const dir = mkdtempSync(join(tmpdir(), 'portal-'));
    try {
        // online：画面側の js/netplay/ とサーバーの server/src/game-definition.js を置く。definition：ゲームの定義だけを置く
        const make = (name, pkg, code, { online = false, definition = false } = {}) => {
            mkdirSync(join(dir, name, 'public', 'js'), { recursive: true });
            writeFileSync(join(dir, name, 'package.json'), JSON.stringify(pkg));
            writeFileSync(join(dir, name, 'public', 'js', 'game.js'), code);
            if (online || definition) mkdirSync(join(dir, name, 'server', 'src'), { recursive: true });
            if (definition) writeFileSync(join(dir, name, 'server', 'src', 'game-definition.js'), '');
            if (online) {
                mkdirSync(join(dir, name, 'public', 'js', 'netplay'));
                writeFileSync(join(dir, name, 'server', 'src', 'game-definition.js'), '');
            }
        };
        make('a', { portal: { original: 'A', genres: ['協力'] } }, 'export const MIN_PLAYERS = 2;\nexport const MAX_PLAYERS = 4;', { online: true });
        make('b', { portal: { original: 'B', genres: ['協力'], players: [2] } }, 'const PLAYERS = {};', { definition: true });
        make('c', {}, 'export const PLAYER_COUNTS = [2, 4];');
        make('d', { portal: { original: 'D', genres: ['協力'], players: [3] } }, 'export const PLAYERS = 2;');
        make('e', { portal: { original: 'E', genres: ['なにか'] } }, '');
        make('f', { portal: { original: 'F', genres: ['協力'] } }, 'export const MIN_PLAYERS = 2;\nexport const MAX_PLAYERS = 4;', { online: true });

        assert.deepEqual(playersFromCode(join(dir, 'c', 'public')), { players: [2, 4] });
        // 配備先の接続先は、全ゲームで1つのファイル（サイトの直下の online-url.js）
        const deployedFile = join(dir, 'deployed-url.js');
        const emptyFile = join(dir, 'empty-url.js');
        writeFileSync(deployedFile, "globalThis.DEPLOYED_SERVER_URL = 'wss://example.execute-api.ap-northeast-1.amazonaws.com/prod';");
        writeFileSync(emptyFile, "globalThis.DEPLOYED_SERVER_URL = ''; // デプロイしたら書く");
        const a = gameMetadata(dir, 'a', { urlFile: deployedFile });
        assert.deepEqual([a.players, a.online, a.errors], [[2, 3, 4], true, []]);
        // 手元では遊べても、配備先の URL がなければ「オンライン」と出さない
        assert.equal(gameMetadata(dir, 'f', { urlFile: emptyFile }).online, false);
        assert.equal(gameMetadata(dir, 'a', { urlFile: emptyFile }).online, false);
        assert.equal(gameMetadata(dir, 'a', { urlFile: join(dir, 'none.js') }).online, false, 'ファイルがなければ、オンラインなし');
        const b = gameMetadata(dir, 'b', { urlFile: deployedFile });
        assert.deepEqual([b.players, b.online, b.errors], [[2], false, []], 'ゲームの定義だけでは、オンライン対戦できるとしない');
        assert.equal(gameMetadata(dir, 'c').errors.length, 1, 'portal がない');
        assert.match(gameMetadata(dir, 'd').errors.join(), /コードの人数/);
        assert.equal(gameMetadata(dir, 'e').errors.length, 2, '決めていないジャンルと、人数が分からないこと');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('一覧の見出しは、絞っていなければ全部の本数、絞っていれば合う本数を出す', () => {
    assert.equal(resultsHeading(false, 176, 176), 'すべてのゲーム（176本）');
    assert.equal(resultsHeading(true, 12, 176), '条件に合うゲーム（12本）');
    assert.equal(resultsHeading(true, 0, 176), '条件に合うゲーム（0本）');
});

test('ジャンル「トランプ」は、portal.playingCards のゲームに自動で付き、ジャンルの並び順に入る', () => {
    const dir = mkdtempSync(join(tmpdir(), 'portal-'));
    try {
        for (const name of ['poker-like', 'other']) {
            mkdirSync(join(dir, name, 'public'), { recursive: true });
            writeFileSync(join(dir, name, 'package.json'), JSON.stringify({ portal: { original: 'X', genres: ['パズル', 'カードゲーム'], players: [2], playingCards: name === 'poker-like' } }));
        }
        assert.deepEqual(gameMetadata(dir, 'poker-like').genres, ['ボードゲーム以外', 'カードゲーム', 'トランプ', 'パズル']);
        assert.deepEqual(gameMetadata(dir, 'other').genres, ['ボードゲーム以外', 'カードゲーム', 'パズル']);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
    assert.ok(ALL_GENRES.includes('トランプ'));
});

test('ジャンル「ボードゲーム以外」は、「ボードゲーム」を持たないゲームだけに自動で付く', () => {
    const dir = mkdtempSync(join(tmpdir(), 'portal-'));
    try {
        const write = (name, genres) => {
            mkdirSync(join(dir, name, 'public'), { recursive: true });
            writeFileSync(join(dir, name, 'package.json'), JSON.stringify({ portal: { original: 'X', genres, players: [2] } }));
        };
        write('board', ['ボードゲーム', 'アブストラクト']);
        write('puzzle', ['パズル']);
        write('manual', ['パズル', NON_BOARD_GENRE]);
        assert.deepEqual(gameMetadata(dir, 'board').genres, ['ボードゲーム', 'アブストラクト']);
        assert.deepEqual(gameMetadata(dir, 'puzzle').genres, ['ボードゲーム以外', 'パズル']);
        assert.match(gameMetadata(dir, 'manual').errors.join(), /自動で付く/);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
    assert.deepEqual(ALL_GENRES.slice(0, 2), ['ボードゲーム', NON_BOARD_GENRE]);
});

test('ジャンルの絞り込みは OR：「ボードゲーム」と「ボードゲーム以外」を両方選ぶとすべて残る', () => {
    const g = (genres) => ({ search: '', players: [2], genres, minutes: null, weight: null, fav: false, played: false });
    const board = g(['ボードゲーム']);
    const other = g([NON_BOARD_GENRE, 'パズル']);
    assert.deepEqual([board, other].filter((x) => matches(x, state({ genres: [NON_BOARD_GENRE] }))), [other]);
    assert.deepEqual([board, other].filter((x) => matches(x, state({ genres: ['ボードゲーム', NON_BOARD_GENRE] }))), [board, other]);
});

test('「ボードゲーム以外」のボタンはなくなった：古い URL の genre=ボードゲーム以外 は「ボードゲームを除外」に読み替え、壊れない', () => {
    const chips = ['ボードゲーム', '協力', 'パズル'];
    assert.deepEqual(parseState(`?genre=${encodeURIComponent(NON_BOARD_GENRE)}`, chips), state({ excludeGenres: ['ボードゲーム'] }));
    assert.deepEqual(parseState(`?genre=${encodeURIComponent(NON_BOARD_GENRE)}&genre=パズル`, chips), state({ genres: ['パズル'], excludeGenres: ['ボードゲーム'] }));
    assert.deepEqual(parseState(`?nogenre=${encodeURIComponent(NON_BOARD_GENRE)}`, chips), EMPTY_STATE, 'ボタンにないジャンルの除外は、無視する');
    assert.deepEqual(parseState(`?genre=ボードゲーム&genre=${encodeURIComponent(NON_BOARD_GENRE)}`, chips).genres, ['ボードゲーム'], '含めるほうを優先する');
});

test('検索：ジャンル・人数・遊びやすさの言い換えでも見つかる（1文字の語には使わない）', () => {
    const keywords = searchKeywords({ genres: ['トランプ', '協力'], players: [1, 2], minutes: [10, 15], weight: 1, online: true });
    const target = game({ keywords });
    const hit = (q) => matches(target, { ...EMPTY_STATE, q });
    for (const q of ['ひとり', 'ヒトリ', 'とらんぷ', 'きょうりょく', '2人', '初心者', 'オンライン', 'サクッと', 'カタン ふたり']) assert.equal(hit(q), true, q);
    assert.equal(hit('ダイス'), false);
    assert.equal(hit('2'), false);
    assert.equal(matches({ ...game(), keywords: searchKeywords({ players: [2] }) }, { ...EMPTY_STATE, q: 'ひとり' }), false);
});

test('検索：名前に当たったものを、言い換えに当たったものより先に並べる', () => {
    const mk = (id, name, search, keywords = '') => ({ id, name: normalize(name), search: normalize(search), keywords });
    const list = [mk('a', 'ポーカー風', 'ぽーかー/other', 'ひとり'), mk('b', 'テキサスポーカー', 'texas/poker'), mk('c', 'ポーカー', 'ぽーかー'), mk('d', 'x', 'x/ぽーかー')];
    const order = (q) => sortGames(list, null, q).map((g) => g.id).join('');
    assert.equal(order('ぽーかー'), 'acbd');
    assert.equal(order(''), 'abcd');
    assert.equal(sortGames(list, 'time', 'ぽーかー').map((g) => g.id).join(''), 'abcd');
    assert.equal(searchRank({ name: '', search: 'abc' }, ['z']), 3);
});

test('新着：追加から14日以内（当日を含む）だけ。日付がない・未来・形が違うものは新着にしない', () => {
    assert.equal(NEW_DAYS, 14);
    assert.ok(isNewGame('2026-12-18', '2026-12-18'));
    assert.ok(isNewGame('2026-12-04', '2026-12-18'), '14日前は新着');
    assert.ok(!isNewGame('2026-12-03', '2026-12-18'), '15日前は新着でない');
    assert.ok(!isNewGame('2026-12-19', '2026-12-18'), '未来の日付');
    assert.ok(!isNewGame(null, '2026-12-18'));
    assert.ok(!isNewGame('', '2026-12-18'));
    assert.ok(!isNewGame('12/18', '2026-12-18'));
    assert.equal(todayString(new Date(2026, 0, 5)), '2026-01-05');
});

test('新着順：追加日の新しい順、同じなら一覧の順のまま、追加日のないものは最後。URL にも出入りする', () => {
    const list = [
        { id: 'a', added: '2026-11-01' }, { id: 'b', added: null }, { id: 'c', added: '2026-12-10' },
        { id: 'd', added: '2026-11-01' }, { id: 'e' }, { id: 'f', added: '2026-12-17' }
    ];
    assert.equal(sortGames(list, 'new').map((g) => g.id).join(''), 'fcadbe');
    assert.equal(sortGames(list, 'new', 'かた').map((g) => g.id).join(''), 'fcadbe', '検索語があっても、並べる順を選んでいればそちら');
    assert.equal(stateToSearch(state({ sort: 'new' })), '?sort=new');
    assert.equal(parseState('?sort=new', GENRES).sort, 'new');
    assert.ok(isEmptyState(state({ sort: 'new' })));
});

test('ランダム：表示中の本数の中から、差し替えた乱数で1本選ぶ。0本なら null。乱数が 1 に近くても範囲を出ない', () => {
    const list = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    assert.equal(pickRandom(list, () => 0).id, 'a');
    assert.equal(pickRandom(list, () => 0.5).id, 'b');
    assert.equal(pickRandom(list, () => 0.999).id, 'c');
    assert.equal(pickRandom(list, () => 1).id, 'c');
    assert.equal(pickRandom([], () => 0.3), null);
    assert.ok(list.includes(pickRandom(list)), '乱数を渡さなければ Math.random');
});

test('ランダムの候補：最大9本を重ならずに選ぶ。9本未満なら全部。0本なら空。元の配列は変えない。乱数は差し替えられる', () => {
    const list = 'abcdefghijkl'.split('').map((id) => ({ id }));
    const ids = (xs) => xs.map((g) => g.id).join('');
    assert.equal(CANDIDATES, 9);
    assert.equal(ids(pickCandidates(list, () => 0)), 'abcdefghi');
    assert.equal(ids(pickCandidates(list, () => 0.999)), 'lkjihgfed');
    const got = pickCandidates(list);
    assert.equal(got.length, 9);
    assert.equal(new Set(got).size, 9, '重ならない');
    assert.ok(got.every((g) => list.includes(g)));
    assert.equal(list.length, 12);
    assert.equal(ids(pickCandidates(list.slice(0, 4), () => 0)), 'abcd', '9本未満なら全部');
    assert.equal(pickCandidates([], () => 0.3).length, 0);
    assert.equal(ids(pickCandidates(list, () => 0, 3)), 'abc', '本数も引数で変えられる');
    // 候補の中から1本選ぶのは、pickRandom
    assert.equal(pickRandom(pickCandidates(list, () => 0), () => 0.5).id, 'e');
});

test('ランダムは、いま表示されている（絞り込んだ）ゲームの中から選ぶ。絞り込みなしなら全体から', () => {
    const list = Array.from({ length: 30 }, (_, i) => game({ id: i, genres: [i % 3 === 0 ? 'パズル' : 'ボードゲーム'], timeRank: i, weightRank: i }));
    const shownOf = (st) => list.filter((g) => matches(g, st));
    const filtered = shownOf(state({ genres: ['パズル'] }));
    assert.equal(filtered.length, 10);
    const got = pickCandidates(filtered);
    assert.equal(got.length, CANDIDATES);
    assert.ok(got.every((g) => g.genres.includes('パズル')), '絞り込んだ中だけから選ぶ');
    const narrow = shownOf(state({ time: [0, 3] }));
    assert.deepEqual(pickCandidates(narrow, () => 0).map((g) => g.id), [0, 1, 2, 3], '9本未満なら絞り込みの全部');
    assert.equal(pickCandidates(shownOf(state())).length, CANDIDATES, '絞り込みなしなら全体から9本');
    assert.equal(pickCandidates(shownOf(state({ time: [5, 5], genres: ['パズル'] }))).length, 0, '0本なら空');
});

test('追加日のデータ：読めない・壊れている・形の違う値は、ないものとして扱う', () => {
    const dir = mkdtempSync(join(tmpdir(), 'added-'));
    try {
        assert.deepEqual(loadAdded(join(dir, 'none.json')), {});
        writeFileSync(join(dir, 'bad.json'), '{oops');
        assert.deepEqual(loadAdded(join(dir, 'bad.json')), {});
        writeFileSync(join(dir, 'arr.json'), '[1]');
        assert.deepEqual(loadAdded(join(dir, 'arr.json')), {});
        writeFileSync(join(dir, 'ok.json'), JSON.stringify({ a: '2026-12-01', b: 'yesterday', c: 5 }));
        assert.deepEqual(loadAdded(join(dir, 'ok.json')), { a: '2026-12-01' });
        assert.ok(Object.keys(loadAdded()).length > 0, 'リポジトリの added.json が読める');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('一覧のカードに「新着」の印は出さない（並び順の「新着順」と追加日のデータは残す。#128）', async () => {
    const { readFileSync } = await import('node:fs');
    const build = readFileSync(new URL('../build-site.mjs', import.meta.url), 'utf8');
    const page = readFileSync(new URL('./page.js', import.meta.url), 'utf8');
    assert.doesNotMatch(build, /class="new"|<span class="new/);
    assert.doesNotMatch(page, /\.badge|querySelector\('\.new'\)/);
    assert.match(build, /chip\('sort', 'new', '新着順'\)/);
});

test('一覧の「要望・不具合」は a.feedback-link で、pwa.js を読み、ダイアログで開く（#127）', async () => {
    const { readFileSync } = await import('node:fs');
    const build = readFileSync(new URL('../build-site.mjs', import.meta.url), 'utf8');
    assert.match(build, /class="tool feedback-link" href="feedback\/"/);
    assert.match(build, /<script src="\$\{PORTAL_DIR\}\/pwa\.js"><\/script>/);
    assert.match(build, /'packages', 'pwa', 'src', 'pwa\.js'/);
});

test('ジャンルのボタンは、押すたびに 含める → 除外 → 解除（並びは選択肢の順）', () => {
    let s = state({});
    const press = (value) => { s = { ...s, ...cycleGenre(s, value, GENRES) }; };
    press('パズル');
    assert.deepEqual([s.genres, s.excludeGenres], [['パズル'], []]);
    press('協力');
    assert.deepEqual(s.genres, ['協力', 'パズル']);
    press('パズル');
    assert.deepEqual([s.genres, s.excludeGenres], [['協力'], ['パズル']]);
    press('パズル');
    assert.deepEqual([s.genres, s.excludeGenres], [['協力'], []]);
});

test('除外したジャンルのゲームは出さない。含めるジャンルとの組み合わせ・URL・数・解除も合う', () => {
    const puzzle = game({ genres: ['パズル'] });
    const coop = game({ genres: ['協力'] });
    const both = game({ genres: ['協力', 'パズル'] });
    const only = state({ excludeGenres: ['パズル'] });
    assert.deepEqual([puzzle, coop, both].map((g) => matches(g, only)), [false, true, false]);
    const mixed = state({ genres: ['協力'], excludeGenres: ['パズル'] });
    assert.deepEqual([puzzle, coop, both].map((g) => matches(g, mixed)), [false, true, false]);
    assert.equal(stateToSearch(only), '?nogenre=%E3%83%91%E3%82%BA%E3%83%AB');
    assert.deepEqual(parseState(stateToSearch(mixed), GENRES).excludeGenres, ['パズル']);
    // 含めると除外の両方に書いてあれば、含めるほうを優先する
    assert.deepEqual(parseState('?genre=パズル&nogenre=パズル', GENRES).excludeGenres, []);
    assert.equal(activeFilterCount(mixed), 2);
    assert.equal(isEmptyState(only), false);
    assert.deepEqual(clearFilters(mixed).excludeGenres, []);
});

test('絞り込みの保存：URL に条件があれば URL が優先。検索の文字と欄の開け閉めは保存しない。空なら「なし」', () => {
    assert.equal(hasExplicitConditions(''), false);
    assert.equal(hasExplicitConditions('?panel=open'), false);
    assert.equal(hasExplicitConditions('?nogenre=パズル'), true);
    assert.equal(hasExplicitConditions('?sort=new'), true);
    const storage = memoryStorage();
    const memory = createFilterMemory({ storage });
    assert.equal(memory.load(), '');
    memory.save(state({ q: 'かたん', open: true, genres: ['協力'], excludeGenres: ['パズル'], sort: 'time' }));
    assert.deepEqual(parseState(memory.load(), GENRES), { ...EMPTY_STATE, genres: ['協力'], excludeGenres: ['パズル'], sort: 'time' });
    memory.save(EMPTY_STATE);
    assert.equal(memory.load(), '');
    // 壊れた値・使えない保存先でも投げない
    storage.setItem(LAST_FILTERS_KEY, 'oops');
    assert.equal(memory.load(), '');
    const broken = { getItem() { throw new Error('x'); }, setItem() { throw new Error('x'); } };
    assert.equal(createFilterMemory({ storage: broken }).load(), '');
    createFilterMemory({ storage: broken }).save(state({ fav: true }));
});

test('検索：変わった遊び方の名前（と「霧のチェス」の形）で見つかり、当たった遊び方を返す', () => {
    const chess = game({ search: normalize('チェス/chess'), name: normalize('チェス'), variants: ['霧', '王手3回'] });
    for (const q of ['霧', 'きりがない', '霧のチェス', '霧ちぇす']) {
        const expected = q !== 'きりがない';
        assert.equal(matches(chess, state({ q })), expected, q);
        assert.deepEqual(variantHits(chess, q), expected ? ['霧'] : [], q);
    }
    assert.deepEqual(variantHits(chess, 'チェス'), [], '名前に当たった語は、遊び方を出さない');
    assert.deepEqual(variantHits(chess, 'ちぇす 王手'), ['王手3回']);
    assert.ok(!matches(chess, state({ q: '王手 ごもく' })));
    const gomoku = game({ search: normalize('五目並べ'), name: normalize('五目並べ'), variants: ['目隠し'] });
    assert.ok(matches(gomoku, state({ q: '目隠し五目並べ' })));
    assert.ok(!matches(gomoku, state({ q: '目隠しチェス' })));
});

test('portal.variants は短い名前の一覧。形が違えば errors に入れ、空にする', () => {
    const dir = mkdtempSync(join(tmpdir(), 'variants-'));
    try {
        const read = (variants) => {
            mkdirSync(join(dir, 'a', 'public'), { recursive: true });
            writeFileSync(join(dir, 'a', 'package.json'), JSON.stringify({ portal: { original: 'A', genres: ['協力'], players: [2], variants } }));
            return gameMetadata(dir, 'a');
        };
        assert.deepEqual(read(['霧', '逆ルール']).variants, ['霧', '逆ルール']);
        assert.deepEqual(read(['霧', '逆ルール']).errors, []);
        for (const bad of ['霧', [''], ['霧', '霧'], ['a|b'], ['あ'.repeat(13)], [1]]) {
            assert.equal(read(bad).errors.length, 1, JSON.stringify(bad));
            assert.deepEqual(read(bad).variants, []);
        }
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('games/ の全ゲームが rank.json に載っている（余りもない）', async () => {
    const { listGames } = await import('../lib/games.mjs');
    const rank = JSON.parse(readFileSync(new URL('./rank.json', import.meta.url), 'utf8'));
    const games = listGames(new URL('../../games', import.meta.url).pathname);
    assert.deepEqual(games.filter((name) => !rank[name]), [], '載っていないゲーム');
    assert.deepEqual(Object.keys(rank).filter((name) => !games.includes(name)), [], 'ないゲーム');
});
