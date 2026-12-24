/**
 * CPU とヒント。使うのは、盤と自分の手元の牌だけ（ほかの人の手元と山の並びは見ない）
 * 言葉の一覧の言葉を、すべての行と列のすべての位置に当てて、置ける手を調べる（1手は 1秒もかからない）
 * 強さは、思いつける言葉の割合と、手の選び方。乱れはシードと局面から作る
 */

import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';
import { KEYS } from './dictionary.js';
import { SIZE, CENTER, evaluate, isEmptyBoard } from './rules.js';
import { TILE_POINTS } from './tiles.js';

export const normalizeLevel = createNormalizeLevel();
export const CPU_OPTIONS = [{ value: 'easy', label: 'やさしい' }, { value: 'normal', label: 'ふつう' }, { value: 'strong', label: 'つよい' }];
export const PROFILES = { easy: { known: 0.11 }, normal: { known: 0.25 }, strong: { known: 1 } };

const hash = (text) => [...text].reduce((h, ch) => Math.imul(h ^ ch.codePointAt(0), 16777619) >>> 0, 2166136261);

const LINES = [
    ...Array.from({ length: SIZE }, (_, r) => Array.from({ length: SIZE }, (_, c) => r * SIZE + c)),
    ...Array.from({ length: SIZE }, (_, c) => Array.from({ length: SIZE }, (_, r) => r * SIZE + c))
];

// 置ける手をすべて返す：[{ tiles, points, words }]
export function allMoves(board, rack, words = KEYS) {
    const moves = new Map();
    const first = isEmptyBoard(board);
    const have = new Map();
    for (const tile of rack) have.set(tile, (have.get(tile) ?? 0) + 1);
    // 盤の牌と隣り合うマス（どの手も、ここか盤の牌を通る）
    const near = board.map((_, at) => (first ? at === CENTER : [at - SIZE, at + SIZE, at % SIZE ? at - 1 : -1, at % SIZE < SIZE - 1 ? at + 1 : -1]
        .some((i) => i >= 0 && i < SIZE * SIZE && board[i])));
    for (const line of LINES) {
        const letters = line.map((at) => board[at]);
        if (!letters.some(Boolean) && !line.some((at) => near[at])) continue;
        const usable = new Set([...rack, ...letters.filter(Boolean)]);
        for (const word of words) {
            const length = word.length;
            if (length > SIZE || [...word].some((ch) => !usable.has(ch))) continue;
            for (let start = 0; start + length <= SIZE; start++) {
                if (letters[start - 1] || letters[start + length]) continue;
                const tiles = [];
                const used = new Map();
                let touches = false;
                let ok = true;
                for (let i = 0; i < length; i++) {
                    const at = line[start + i];
                    const ch = word[i];
                    if (near[at] || board[at]) touches = true;
                    if (board[at]) {
                        if (board[at] !== ch) { ok = false; break; }
                        continue;
                    }
                    used.set(ch, (used.get(ch) ?? 0) + 1);
                    if (used.get(ch) > (have.get(ch) ?? 0)) { ok = false; break; }
                    tiles.push({ at, tile: ch });
                }
                if (!ok || !touches || !tiles.length) continue;
                const key = tiles.map((t) => `${t.at}${t.tile}`).join();
                if (moves.has(key)) continue;
                const result = evaluate(board, rack, tiles);
                if (!result.error) moves.set(key, { tiles, points: result.points, words: result.words });
            }
        }
    }
    return [...moves.values()];
}

// 点の高い順。同じ点なら、出しにくい牌を多く使う手を先に
const worth = (move) => move.points + move.tiles.reduce((sum, t) => sum + TILE_POINTS[t.tile], 0) * 0.3;
const byWorth = (a, b) => worth(b) - worth(a);

function exchangeOr(game, seat) {
    const count = Math.min(game.racks[seat].length, game.bag.length);
    if (!count) return { type: 'pass' };
    // 出しにくい牌から返す
    const tiles = [...game.racks[seat]].sort((a, b) => TILE_POINTS[b] - TILE_POINTS[a]).slice(0, count);
    return { type: 'exchange', tiles };
}

export function cpuMove(game, level = 'normal') {
    const seat = game.turn;
    const { known } = PROFILES[normalizeLevel(level)];
    const salt = `${game.options.seed}:${seat}`;
    const words = known >= 1 ? KEYS : KEYS.filter((word) => hash(`${salt}:${word}`) % 1000 < known * 1000);
    const moves = allMoves(game.board, game.racks[seat], words).sort(byWorth);
    if (!moves.length) return exchangeOr(game, seat);
    const random = createRandom(hash(`${salt}:${game.commands.length}`));
    let pick = moves[0];
    if (level === 'normal') pick = moves[Math.floor(random() * Math.min(5, moves.length))];
    else if (level === 'easy') pick = moves[Math.floor(moves.length * (0.4 + random() * 0.6))];
    return { type: 'place', tiles: pick.tiles };
}

export function runCpuStep(game, level = normalizeLevel(game.options.cpuLevel)) {
    if (game.isOver()) return false;
    return game.applyCommand(game.turn, cpuMove(game, level));
}

// ヒント：一覧のすべてから、いちばんよい手
export function suggest(game, seat) {
    if (game.isOver() || game.turn !== seat) return null;
    const best = allMoves(game.board, game.racks[seat]).sort(byWorth)[0];
    return best ? { type: 'place', tiles: best.tiles } : exchangeOr(game, seat);
}
