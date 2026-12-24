/**
 * CPU の手を決める（DOM に依存しない）
 * 使うのは全員に見える情報だけ（園・柵の本数・市場）。袋の中身は見ない
 * ゲームの乱数は使わず、迷いは、シードと手数と席から作った別の乱数を使う
 *
 * 強さ
 * - やさしい：打てる手からでたらめに選ぶ
 * - ふつう：すぐに点が増えるタイルを置く。置けなければ、小さな囲いを作るか柵を集める
 * - つよい：空きのある囲いが埋まる見込み、柵の残り、施設の場所まで考える
 * - ヒント：つよいと同じ
 */

import { WOOD, WOOD_MAX } from './game.js';
import { CELLS, SHAPES, shapeCells, fenceCost, tileCells, putTile, areasOf, neighbors, scoreOf } from './zoo.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { kind: 'easy' },
    normal: { kind: 'normal' },
    strong: { kind: 'strong' },
    hint: { kind: 'strong' }
};

export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

export const normalizeLevel = createNormalizeLevel();

export function cpuActors(game) {
    return game.actors().filter(seat => game.players[seat].isCPU);
}

const cpuRandom = (game, seat) => createRandom((game.options.seed ^ Math.imul(game.commands.length + 1, 2654435761) ^ Math.imul(seat + 1, 40503)) >>> 0);
const pickOne = (list, random) => list[Math.floor(random() * list.length)];

function tileMoves(grid, market) {
    return market.flatMap((tile, slot) => tileCells(grid, tile).map(cell => ({ type: 'tile', slot, cell, tile })));
}

function fenceMoves(grid, fences) {
    const moves = [];
    for (const shape of Object.keys(SHAPES)) {
        for (let cell = 0; cell < CELLS; cell++) {
            const cells = shapeCells(grid, shape, cell);
            if (!cells) continue;
            const cost = fenceCost(grid, cells);
            if (cost <= fences) moves.push({ type: 'fence', shape, cell, cells, cost });
        }
    }
    return moves;
}

const command = ({ type, slot, shape, cell }) => (type === 'tile' ? { type, slot, cell } : type === 'fence' ? { type, shape, cell } : { type });

const after = (grid, move) => {
    const next = [...grid];
    if (move.type === 'tile') putTile(next, move.tile, move.cell);
    else move.cells.forEach(c => { next[c] = { area: 100 + move.cell, animal: null }; });
    return next;
};

// 園の見込みの値打ち。left は自分に残る番の数（重みは、手元で対戦させて決めた値）
function value(grid, fences, left) {
    const hope = Math.min(1, left / 1.8);
    let v = scoreOf(grid).total;
    for (const area of areasOf(grid)) {
        // 空きのある囲いは、埋まれば1マス2点になる分の一部を見込む
        if (area.full) continue;
        v += (area.cells.length * 2 + (area.cells.length === 4 ? 2 : 0) - area.count) * hope * 0.34;
    }
    const open = grid.filter(c => !c).length;
    v += Math.min(fences, 8) * 0.22 * hope + Math.min(open, 8) * 0.12 * hope;
    // 売店は囲いのとなり、木かげは空きのある囲いのとなりがよい
    grid.forEach((c, i) => {
        if (c?.facility === 'shop') v += new Set(neighbors(i).map(n => grid[n]?.area).filter(a => a !== undefined)).size * 0.4 * hope;
        if (c?.facility === 'tree') v += neighbors(i).filter(n => grid[n]?.area !== undefined && grid[n].animal === null).length * 0.4 * hope;
    });
    return v;
}

function decideStrong(game, seat) {
    const me = game.players[seat];
    const n = game.players.length;
    const left = Math.ceil((game.rounds * n - game.turns) / n) - 1;
    let pick = { move: { type: 'wood' }, v: value(me.grid, Math.min(WOOD_MAX, me.fences + WOOD), left) };
    const consider = (move, v) => { if (v > pick.v) pick = { move, v }; };
    for (const move of tileMoves(me.grid, game.market)) consider(move, value(after(me.grid, move), me.fences, left));
    for (const move of fenceMoves(me.grid, me.fences)) consider(move, value(after(me.grid, move), me.fences - move.cost, left));
    return command(pick.move);
}

function decideNormal(game, seat, random) {
    const me = game.players[seat];
    const now = scoreOf(me.grid).total;
    const tiles = tileMoves(me.grid, game.market).map(move => ({ move, gain: scoreOf(after(me.grid, move)).total - now }));
    const good = tiles.filter(t => t.gain > 0);
    if (good.length) {
        const top = Math.max(...good.map(t => t.gain));
        return command(pickOne(good.filter(t => t.gain === top), random).move);
    }
    const room = areasOf(me.grid).filter(a => !a.full).length;
    const fences = fenceMoves(me.grid, me.fences).filter(m => m.cells.length <= 3);
    if (room < 2 && fences.length) {
        const low = Math.min(...fences.map(m => m.cost / m.cells.length));
        return command(pickOne(fences.filter(m => m.cost / m.cells.length === low), random));
    }
    return { type: 'wood' };
}

function decideEasy(game, seat, random) {
    const me = game.players[seat];
    const kinds = [[{ type: 'wood' }], tileMoves(me.grid, game.market), fenceMoves(me.grid, me.fences)].filter(list => list.length);
    return command(pickOne(pickOne(kinds, random), random));
}

function choose(game, seat, profile) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    if (profile.kind === 'strong') return decideStrong(game, seat);
    if (profile.kind === 'normal') return decideNormal(game, seat, cpuRandom(game, seat));
    return decideEasy(game, seat, cpuRandom(game, seat));
}

// CPU が1手打つ。打てたら true
export function runCpuStep(game, seat, profile = PROFILES.normal) {
    const move = choose(game, seat, profile);
    return move ? game.applyCommand(seat, move) : false;
}

// おすすめの手（選んだ強さには左右されない）。打てなければ null
export function suggest(game, seat) {
    return choose(game, seat, PROFILES.hint);
}
