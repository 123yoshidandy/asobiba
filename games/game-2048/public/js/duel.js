/**
 * 置く側と動かす側の対戦（DOM に触れない。CPU・オンラインの定義も使う）
 *
 * 4×4 の 2048。片方（置く側）が空きマスに 2 か 4 を置き、もう片方（動かす側）が盤を滑らせる
 * はじめに置く側が2枚置き、そのあと 動かす → 1枚置く をくり返す。置いたあと動かせなくなったら、その回は終わり
 * 役を入れ替えてもう1回遊び、動かす側のときの得点が高い方が勝ち。長引いた回は MOVE_LIMIT 手で打ち切る
 * 滑らせると必ず1マス以上空くので、置く側はいつでも置ける
 *
 * game：{ seed, first（1回目に置く席）, round（0・1）, turn（'place'・'move'）, toPlace, board, size, scores（席ごと）, moves, over, winner（席。引き分けは -1）, commands, last }
 * command（記録には打った席 seat も残す）：{ type: 'place', i, value: 2|4 } か { type: 'move', dir }
 */

import { slide, canMove, emptyCells, DIRS, emptyBoard } from './game.js';
import { evaluate } from './hint.js';
import { createRandom } from './random.js';

export const DUEL_SIZE = 4;
export const MOVE_LIMIT = 300;
export const PLACE_VALUES = [2, 4];
export const DUEL_LEVELS = ['easy', 'normal', 'strong'];

export function createDuel({ seed, first = seed % 2 }) {
    return {
        seed: seed >>> 0, first: first === 1 ? 1 : 0, round: 0, turn: 'place', toPlace: 2,
        size: DUEL_SIZE, board: emptyBoard('normal', 'classic'), scores: [0, 0], moves: 0,
        over: false, winner: null, commands: [], last: null
    };
}

export const placerOf = (game) => (game.round === 0 ? game.first : 1 - game.first);
export const moverOf = (game) => 1 - placerOf(game);
export const actorOf = (game) => (game.turn === 'place' ? placerOf(game) : moverOf(game));

export function commandError(game, command) {
    if (!command || typeof command !== 'object') return '操作の形が正しくありません';
    if (game.over) return '対戦は終わっています';
    if (command.type !== game.turn) return game.turn === 'place' ? '置く番です' : '動かす番です';
    if (command.type === 'place') {
        if (!PLACE_VALUES.includes(command.value)) return '置けるのは 2 か 4 です';
        if (!Number.isInteger(command.i) || command.i < 0 || command.i >= game.board.length || game.board[command.i]) return '空いているマスに置きます';
        return null;
    }
    if (!DIRS.includes(command.dir) || !slide(game.board, game.size, command.dir).moved) return 'その向きには動きません';
    return null;
}

function endRound(game) {
    if (game.round === 0) {
        game.round = 1;
        game.turn = 'place';
        game.toPlace = 2;
        game.board = emptyBoard('normal', 'classic');
        game.moves = 0;
        return;
    }
    game.over = true;
    game.winner = game.scores[0] === game.scores[1] ? -1 : game.scores[0] > game.scores[1] ? 0 : 1;
}

// 操作を1つ打つ（game を書き換える）。{ ok, moves（滑ったタイル）, roundOver } か { ok: false, error }
export function applyDuel(game, command) {
    const error = commandError(game, command);
    if (error) return { ok: false, error };
    const actor = actorOf(game);
    let moves = null;
    if (command.type === 'place') {
        game.board[command.i] = command.value;
        game.commands.push({ seat: actor, type: 'place', i: command.i, value: command.value });
        game.last = { seat: actor, type: 'place', i: command.i, round: game.round };
        game.toPlace--;
        if (game.toPlace > 0) return { ok: true, roundOver: false };
        game.turn = 'move';
        if (!canMove(game.board, game.size) || game.moves >= MOVE_LIMIT) {
            endRound(game);
            return { ok: true, roundOver: true };
        }
        return { ok: true, roundOver: false };
    }
    const result = slide(game.board, game.size, command.dir);
    moves = result.moves;
    game.board = result.board;
    game.scores[actor] += result.gained;
    game.moves++;
    game.turn = 'place';
    game.toPlace = 1;
    game.commands.push({ seat: actor, type: 'move', dir: command.dir });
    game.last = { seat: actor, type: 'move', dir: command.dir, gained: result.gained, round: game.round };
    return { ok: true, moves, roundOver: false };
}

export function replayDuel({ seed, first, commands }) {
    const game = createDuel({ seed, first });
    for (const command of Array.isArray(commands) ? commands : []) if (!applyDuel(game, command).ok) break;
    return game;
}

// ---------- CPU ----------

const STUCK = -100000;

// 盤のよさ（動かす側から見て）。どの隅に寄せてもよいように、4つの向きで最もよい値
function value(board, size) {
    const at = (flip) => board.map((_, i) => {
        const r = Math.floor(i / size);
        const c = i % size;
        return board[(flip & 1 ? size - 1 - r : r) * size + (flip & 2 ? size - 1 - c : c)];
    });
    return Math.max(evaluate(board, size), evaluate(at(1), size), evaluate(at(2), size), evaluate(at(3), size));
}

const placements = (board) => emptyCells(board).flatMap(i => PLACE_VALUES.map(v => ({ type: 'place', i, value: v })));

// 動かす側の番の値。depth はあと何回動かすかを読むか。beta 以上と分かれば打ち切る
function moveValue(board, size, depth, alpha, beta) {
    let best = STUCK;
    for (const dir of DIRS) {
        const result = slide(board, size, dir);
        if (!result.moved) continue;
        const v = result.gained * 2 + (depth <= 1 ? value(result.board, size) : placeValue(result.board, size, depth - 1, Math.max(alpha, best) - result.gained * 2, beta - result.gained * 2));
        if (v > best) best = v;
        if (best >= beta) break;
    }
    return best;
}

// 置く側の番の値（動かす側から見て、いちばん悪くなる置き方）
function placeValue(board, size, depth, alpha, beta) {
    let worst = Infinity;
    for (const { i, value: tile } of placements(board)) {
        board[i] = tile;
        const v = moveValue(board, size, depth, alpha, Math.min(beta, worst));
        board[i] = 0;
        if (v < worst) worst = v;
        if (worst <= alpha) break;
    }
    return worst;
}

// 手ごとの値（大きいほど、打つ側によい）
function scoreCommands(game, depth) {
    const { board, size } = game;
    if (game.turn === 'move') {
        return DIRS.map(dir => ({ dir, result: slide(board, size, dir) })).filter(x => x.result.moved).map(({ dir, result }) => ({
            command: { type: 'move', dir },
            score: result.gained * 2 + (depth <= 1 ? value(result.board, size) : placeValue(result.board, size, depth - 1, -Infinity, Infinity))
        }));
    }
    const copy = board.slice();
    return placements(board).map(command => {
        copy[command.i] = command.value;
        const score = -moveValue(copy, size, depth, -Infinity, Infinity);
        copy[command.i] = 0;
        return { command, score };
    });
}

/** CPU の手。同じ局面（と seed）なら同じ手 */
export function chooseDuel(game, level = 'normal') {
    if (game.over) return null;
    const random = createRandom((game.seed ^ Math.imul(game.commands.length + 1, 0x9E3779B1)) >>> 0);
    const pick = (list) => list[Math.floor(random() * list.length)];
    const all = game.turn === 'move'
        ? DIRS.filter(dir => slide(game.board, game.size, dir).moved).map(dir => ({ type: 'move', dir }))
        : placements(game.board);
    // やさしい：7割はでたらめ
    if (level === 'easy' && random() < 0.7) return pick(all);
    const scored = scoreCommands(game, level === 'strong' ? 2 : 1);
    const best = Math.max(...scored.map(s => s.score));
    // ふつうは、ときどき次によい手も打つ
    const slack = level === 'normal' ? 30 : 0.001;
    return pick(scored.filter(s => s.score >= best - slack)).command;
}
