/**
 * CPU の手を決める（DOM に依存しない）
 * - 隠れた情報は読まない。CPU が使うのは、game.knowledge(seat)（撃った結果・沈めた艦・残りの艦の長さ）だけ
 * - ゲームの乱数は使わない。揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - 配置はどの強さもでたらめ（置ける場所からランダムに）
 * - やさしい：90% は撃っていないマスからでたらめに撃ち、残りの10% だけふつうと同じ撃ち方をする
 *   ふつう：命中して沈めていない艦があれば、そのまわり（上下左右）を撃つ。なければ、でたらめに探す。12% は適当に撃つ
 *          （2つ並んだら延長線の先を優先する読みは、profile.extend で入れられるが、ふつうでは入れない）
 *   つよい：残りの艦の長さから、艦が置けるすべての並べ方を数え、重なりの多いマスを撃つ。探すときは市松（偶数マス）だけを撃ち、
 *          命中があれば、その命中を説明する並べ方だけを数える
 * - 一斉射撃では、1マス選ぶたびに「そこははずれた」と仮に置いて、次のマスを同じ読みで選ぶ（狙いが散る）
 * - 艦が動ける遊び方では、撃つ前に自分の艦を動かすことがある。やさしい・ふつうはときどきでたらめに、
 *   つよいは相手の知っていること（撃たれた結果と沈んだ艦）から数えて、狙われやすい艦を狙われにくい方へ動かす
 * - ヒントは強さによらず、つよいと同じ読み（揺れなし）で選ぶ
 */

import { SIZE, CELLS, NONE, MISS, HIT, MOVES, cellOf, xOf, yOf, inBoard, shipCells, randomFleet, salvoSize, shipMoves, knowledge, other } from './rules.js';
import { createRandom } from './random.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { randomRate: 0.9, strategy: 'adjacent', moveRate: 0.1 },
    normal: { randomRate: 0.12, strategy: 'adjacent', extend: false, moveRate: 0.25 }, // ときどき、手がかりを無視して適当に撃つ
    strong: { randomRate: 0, strategy: 'density' },
    random: { randomRate: 1, strategy: 'adjacent' } // 撃っていないマスからでたらめに選ぶ（強さを測る比較用）
};

// 画面で選ぶ強さ
export { CPU_LEVELS };

// 旧い強さの id（hard・expert・practice など）を今の id に読み替える（保存した設定や部屋の設定を読むときに通す）
export const normalizeLevel = createNormalizeLevel();

// 今、操作できる CPU の席（なければ null）
export function cpuSeat(game) {
    if (game.isOver()) return null;
    return game.actors().find(seat => game.players[seat].isCPU) ?? null;
}

export const isCpuTurn = (game) => cpuSeat(game) !== null;

function cpuRandom(game, seat) {
    let h = (game.options.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ game.commands.length, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

const pick = (list, random) => list[Math.floor(random() * list.length)];

// ---- 撃つマスの選び方 ----

// 沈めた艦のマスと、まだ沈めていない艦に当たったマス（命中したが、どの艦かは決まっていない）
function split(k) {
    const sunkCells = new Set();
    k.sunk.forEach(ship => shipCells(ship).forEach(c => sunkCells.add(cellOf(c.x, c.y))));
    const open = [];
    k.shots.forEach((v, cell) => { if (v === HIT && !sunkCells.has(cell)) open.push(cell); });
    return { sunkCells, open };
}

const unshot = (k) => {
    const list = [];
    k.shots.forEach((v, cell) => { if (v === NONE) list.push(cell); });
    return list;
};

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

// ふつう：当たったマスのまわりを撃つ（extend なら、2つ以上並んでいるとき、その延長線の先を優先する）。なければ、でたらめ
function adjacentShot(k, random, extend = true) {
    const { open } = split(k);
    if (open.length) {
        const openSet = new Set(open);
        const free = (x, y) => inBoard(x, y) && k.shots[cellOf(x, y)] === NONE;
        const line = [];
        const around = [];
        for (const cell of open) {
            const x = xOf(cell);
            const y = yOf(cell);
            for (const [dx, dy] of DIRS) {
                if (!free(x + dx, y + dy)) continue;
                const next = cellOf(x + dx, y + dy);
                // 反対側も当たっていれば、一列に並んでいる
                if (extend && openSet.has(cellOf(x - dx, y - dy)) && inBoard(x - dx, y - dy)) line.push(next);
                else around.push(next);
            }
        }
        if (line.length) return pick(line, random);
        if (around.length) return pick(around, random);
    }
    return pick(unshot(k), random);
}

// つよい：残りの艦の置き方を数えて、重なりの多いマスを撃つ
export function densityScores(k) {
    const { sunkCells, open } = split(k);
    const openSet = new Set(open);
    const target = open.length > 0;
    const score = Array(CELLS).fill(0);
    for (const len of k.remaining) {
        for (const o of ['h', 'v']) {
            const maxX = o === 'h' ? SIZE - len : SIZE - 1;
            const maxY = o === 'v' ? SIZE - len : SIZE - 1;
            for (let y = 0; y <= maxY; y++) {
                for (let x = 0; x <= maxX; x++) {
                    const cells = shipCells({ x, y, o, len }).map(c => cellOf(c.x, c.y));
                    // はずれたマスと、沈めた艦のマスには置けない
                    if (cells.some(c => k.shots[c] === MISS || sunkCells.has(c))) continue;
                    const covered = cells.filter(c => openSet.has(c)).length;
                    // 命中があるあいだは、その命中を説明する並べ方だけを数える（多く覆うほど重く）
                    if (target && covered === 0) continue;
                    const weight = target ? covered ** 3 : 1;
                    cells.forEach(c => { if (k.shots[c] === NONE) score[c] += weight; });
                }
            }
        }
    }
    return { score, target };
}

function densityShot(k, random) {
    const { score, target } = densityScores(k);
    let candidates = unshot(k).filter(c => score[c] > 0);
    if (!candidates.length) return pick(unshot(k), random);
    // 探すあいだは市松（偶数マス）だけを撃つ（どの艦も長さ2以上なので、必ずどれかのマスにかかる）
    if (!target) {
        const even = candidates.filter(c => (xOf(c) + yOf(c)) % 2 === 0);
        if (even.length) candidates = even;
    }
    const best = Math.max(...candidates.map(c => score[c]));
    return pick(candidates.filter(c => score[c] === best), random);
}

// 席の撃つマス（番号）を決める
export function chooseShot(game, seat, profile = PROFILES.normal) {
    return shotFor(game.knowledge(seat), cpuRandom(game, seat), profile);
}

function shotFor(k, random, profile) {
    if (profile.randomRate && random() < profile.randomRate) return pick(unshot(k), random);
    return profile.strategy === 'density' ? densityShot(k, random) : adjacentShot(k, random, profile.extend !== false);
}

// 一斉射撃で撃つマス（番号の配列）を決める。k は knowledge の写しなので、書き換えてよい
export function chooseSalvo(game, seat, profile = PROFILES.normal) {
    const k = game.knowledge(seat);
    const random = cpuRandom(game, seat);
    const cells = [];
    for (let i = salvoSize(game.state, seat); i > 0; i--) {
        const cell = shotFor(k, random, profile);
        cells.push(cell);
        k.shots[cell] = MISS;
    }
    return cells;
}

// 艦を動かすなら、その手（{ ship, dir }）。動かさないなら null
export function chooseShipMove(game, seat, profile = PROFILES.normal) {
    const moves = shipMoves(game.state, seat);
    if (!moves.length) return null;
    // 撃つマス選びと同じ乱数の並びにしない
    const random = cpuRandom(game, seat + 2);
    if (profile.strategy !== 'density') return random() < (profile.moveRate ?? 0) ? pick(moves, random) : null;
    const { score } = densityScores(knowledge(game.state, other(seat)));
    const danger = (ship) => shipCells(ship).reduce((sum, c) => sum + score[cellOf(c.x, c.y)], 0);
    let best = null;
    let bestGain = 0;
    for (const move of moves) {
        const ship = game.state.fleets[seat][move.ship];
        const [dx, dy] = MOVES[move.dir];
        const gain = danger(ship) - danger({ ...ship, x: ship.x + dx, y: ship.y + dy });
        if (gain > bestGain) {
            best = move;
            bestGain = gain;
        }
    }
    return best;
}

// 席の手を決める。配置の途中なら艦の配置、撃ち合いなら撃つマス
export function chooseCpuCommand(game, seat, profile = PROFILES.normal, { move = true } = {}) {
    if (!game.actors().includes(seat)) return null;
    if (game.phase === 'place') return { type: 'place', ships: randomFleet(cpuRandom(game, seat)) };
    const shipMove = move && game.options.mobile ? chooseShipMove(game, seat, profile) : null;
    if (shipMove) return { type: 'move', ...shipMove };
    if (game.options.salvo) return { type: 'salvo', cells: chooseSalvo(game, seat, profile).map(c => ({ x: xOf(c), y: yOf(c) })) };
    const cell = chooseShot(game, seat, profile);
    return { type: 'fire', x: xOf(cell), y: yOf(cell) };
}

// CPU の1手を進める。選んだ手が通らなければ、撃てるマスを順に試す（止まらないように）
export function runCpuStep(game, profile = PROFILES.normal, seat = cpuSeat(game)) {
    if (seat === null || game.isOver() || !game.actors().includes(seat)) return false;
    let command = null;
    try {
        command = chooseCpuCommand(game, seat, profile);
    } catch (error) {
        console.error(error);
    }
    if (command && game.applyCommand(seat, command)) return true;
    return game.legalActions().some(a => game.applyCommand(seat, a));
}

// ヒント：自分が操作できるときに、おすすめの手を返す（つよいと同じ読みで、強さによらない）
// 配置の途中は、でたらめな配置。状態は変えず、ゲームの乱数も使わないので、記録の再現に影響しない
export function suggest(game, seat) {
    return chooseCpuCommand(game, seat, PROFILES.strong, { move: false }); // おすすめは撃つマスだけ
}
