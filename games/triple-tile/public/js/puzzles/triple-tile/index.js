/**
 * 三枚そろえ（重なった札から同じ絵を3枚集めて消す）
 * 問題・状態・入力の形は logic.js の先頭。先に「取る順」を決めてから、その順で置き場があふれないように絵を配るので、必ず解ける
 * 解き方は何通りもあるので、solve の count は「解ける」か（1 か 0）
 */

import { KINDS, SLOTS, validPuzzle, playedState, applyMove, isFree, solveFrom, encodeTake, overlaps } from './logic.js';
import { render, KIND_NAMES } from './render.js';
import examples from './examples.js';
import { createRandom, randomInt, shuffle } from '../../random.js';

// layers：下の段から順の枚数、kinds：絵の種類、tray：取る順どおりに取ったときの、置き場の枚数の上限
const LEVELS = {
    easy: { layers: [14, 7, 3], kinds: 6, tray: 3 },
    normal: { layers: [22, 15, 8], kinds: 11, tray: 5 },
    hard: { layers: [27, 19, 12, 5], kinds: 14, tray: 6 }
};
const SPAN = 12; // 札の左上の位置の最大（横・縦とも。7枚ぶんの幅）
const TRIES = 40;

// 段ごとに、位置を半分ずつずらして札を置く。同じ段の札は重ならない
function positions(random, layers) {
    const tiles = [];
    layers.forEach((count, z) => {
        const spots = [];
        for (let y = z % 2; y <= SPAN - (z % 2); y += 2) for (let x = z % 2; x <= SPAN - (z % 2); x += 2) spots.push([x, y]);
        let placed = 0;
        for (const [x, y] of shuffle(spots, random)) {
            if (placed >= count) break;
            // 上の段は、下の札に乗る所だけ
            if (z && !tiles.some(t => t[2] === z - 1 && overlaps(t, [x, y]))) continue;
            tiles.push([x, y, z, 0]);
            placed++;
        }
    });
    tiles.length -= tiles.length % 3;
    return tiles;
}

// 取れる札を順にでたらめに選び、置き場が上限を超えないように絵を配る
function assign(random, tiles, level) {
    const taken = new Array(tiles.length).fill(false);
    const order = [];
    while (order.length < tiles.length) {
        const free = tiles.map((_, i) => i).filter(i => isFree(tiles, taken, i));
        const i = free[randomInt(random, free.length)];
        taken[i] = true;
        order.push(i);
    }
    const triples = shuffle(Array.from({ length: tiles.length / 3 }, (_, i) => i % level.kinds), random);
    const open = new Map(); // 絵 → 置き場にある枚数
    let size = 0;
    let owed = 0; // そろえるのにあと必要な枚数
    order.forEach((i, step) => {
        const rest = tiles.length - step;
        const next = triples.findIndex(kind => !open.has(kind));
        const canStart = next >= 0 && size < level.tray && owed + 3 <= rest;
        let kind;
        if (canStart && (!open.size || random() < 0.6)) {
            kind = triples.splice(next, 1)[0];
            open.set(kind, 0);
            owed += 3;
        } else {
            let choices = [...open.keys()];
            const closing = choices.filter(k => open.get(k) === 2);
            if (size >= level.tray && closing.length) choices = closing;
            kind = choices[randomInt(random, choices.length)];
        }
        tiles[i][3] = kind;
        open.set(kind, open.get(kind) + 1);
        size++;
        owed--;
        if (open.get(kind) === 3) {
            open.delete(kind);
            size -= 3;
        }
    });
}

const tripleTile = {
    id: 'triple-tile',
    name: '三枚そろえ',
    rules: [
        '重なった札を取って、全部消すパズルです。上にほかの札が重なっていない札だけを取れます。',
        `取った札は下の置き場（${SLOTS}つ）に入ります。同じ絵が3枚そろうと、置き場から消えます。`,
        `置き場が${SLOTS}枚でいっぱいになると、それ以上は取れません。「待った」で戻しましょう。`,
        '全部の札を取り切ればクリアです。どの問題も、解ける順があることを確かめてあります。'
    ],
    controls: '取りたい札を押します。暗い札は、上に札が重なっていて取れません。',
    controlsShort: '明るい札を押して3枚そろえる',
    hintTarget: '次に取る札',
    answerNote: 'どの問題も必ず解けます。取る順は、何通りもあることがあります。',
    difficulties: { easy: `${LEVELS.easy.kinds}種類・約24枚`, normal: `${LEVELS.normal.kinds}種類・約45枚`, hard: `${LEVELS.hard.kinds}種類・約63枚` },
    cpuSecondsPerStep: 2,
    examples,

    generate(seed, difficulty) {
        const level = LEVELS[difficulty] ?? LEVELS.normal;
        const random = createRandom(seed);
        let puzzle = null;
        for (let i = 0; i < TRIES; i++) {
            const tiles = positions(random, level.layers);
            assign(random, tiles, level);
            puzzle = { tiles };
            // ヒントが同じ解き手を使うので、解き手が解けるものを出す
            if (solveFrom(puzzle, playedState(puzzle, { moves: '' })).status === 'solved') break;
        }
        return puzzle;
    },

    solve(puzzle) {
        if (!validPuzzle(puzzle)) return { count: 0, solution: null };
        const result = solveFrom(puzzle, playedState(puzzle, { moves: '' }));
        if (result.status !== 'solved') return { count: 0, solution: null };
        return { count: 1, solution: { moves: result.order.map(encodeTake).join('') } };
    },

    initialState: () => ({ moves: '' }),
    applyInput: applyMove,

    check(puzzle, state) {
        const now = playedState(puzzle, state);
        return { solved: Boolean(now) && now.count === puzzle.tiles.length && !now.tray.length, errors: [] };
    },

    hint(puzzle, state) {
        const now = playedState(puzzle, state);
        if (!now || (now.count === puzzle.tiles.length && !now.tray.length)) return null;
        const result = now.tray.length < SLOTS ? nextTake(puzzle, now) : { status: 'dead' };
        if (result.status === 'solved') {
            const i = result.take;
            return { input: { take: i }, cells: [i], message: `光っている「${KIND_NAMES[puzzle.tiles[i][3]]}」の札を取ります` };
        }
        if (!state.moves) return null;
        const reason = result.status === 'dead' ? 'ここからは、取り切れません' : 'ここから取り切る順は、見つかりません';
        return { input: { back: true }, cells: [], message: `${reason}。「待った」で戻りましょう` };
    },

    // 試験用：でたらめな1手（取れる札がなければ、1手戻す）
    randomInput(puzzle, state, random) {
        const now = playedState(puzzle, state);
        const open = now && now.tray.length < SLOTS ? puzzle.tiles.map((_, i) => i).filter(i => isFree(puzzle.tiles, now.taken, i)) : [];
        return open.length ? { take: open[randomInt(random, open.length)] } : { back: true };
    },

    render
};

// ヒントの手順は局面ごとに覚える（当て続けても、探すのは最初の1回だけ）
const cache = new Map();
function nextTake(puzzle, now) {
    const tiles = JSON.stringify(puzzle.tiles);
    const keyOf = (taken) => `${tiles}|${taken.map(t => (t ? 1 : 0)).join('')}`;
    const key = keyOf(now.taken);
    if (cache.has(key)) return cache.get(key);
    if (cache.size > 2000) cache.clear();
    const result = solveFrom(puzzle, now);
    if (result.status !== 'solved') {
        cache.set(key, { status: result.status });
        return { status: result.status };
    }
    const taken = now.taken.slice();
    for (const i of result.order) {
        cache.set(keyOf(taken), { status: 'solved', take: i });
        taken[i] = true;
    }
    return cache.get(key) ?? { status: 'dead' };
}

export default tripleTile;
