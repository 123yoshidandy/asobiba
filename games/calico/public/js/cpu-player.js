/**
 * CPU の判断（DOM に依存しない）
 * chooseCommand はビュー（自分の手札・全員のキルト・市場・猫）だけを見て決める。袋の順とほかの人の手札はのぞかない
 * ゲームの乱数は使わない（使うと記録の再現がずれる）。迷いは、ゲームが持つ cpuSalt と状態から作った別の乱数で決める
 *
 * ふつう：キルトの値（estimate）がいちばん上がる置き方・取り方を選ぶ
 * - 今の点：ボタン・虹のボタン・猫
 * - ボタンの見込み：まだボタンのない色のまとまり（3枚未満）で、まわりに空きがあるもの。(枚数/3)² × 3 × buttonHope
 * - 猫の見込み：まだ猫のいない模様のまとまりで、条件の枚数に届く空きがあるもの。(枚数/条件)² × 猫の点 × catHope
 * - 目標の見込み：色と模様のそれぞれで、まだ合わせられるなら、埋まった割合から見込みを出す（埋まって合えば確実）
 * - 置く：置いたあとの値に、手札に残す1枚の次の手番の伸びを keep 倍して足す
 * - 取る：市場の3枚それぞれについて、手札の1枚と合わせた2枚の「どちらを先に置くか」まで見て比べる
 * - 目標タイルは、点と合わせやすさ（EASE）を掛けた値の高い3枚を選ぶ
 * つよい：ふつうの評価で、置くときに「このあと市場から取れる3枚」まで見て、次の手番の置き方を比べる
 * やさしい：ほとんど（EASY_SENSIBLE を除く）合法な手からでたらめに選ぶ。ときどきだけ、ふつうと同じ手を選ぶ
 */

import { createRandom, hashSeed } from './random.js';
import { createGameView } from './game-view.js';
import { TILES, BOARDS, GOALS, CATS, COLORS, PATTERNS, BUTTON_POINTS, RAINBOW_POINTS } from './data.js';
import { OPEN_CELLS, NEIGHBORS, GOAL_CELLS, BORDER } from './board.js';
import { awardsFor, catFits } from './scoring.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };
const EASY_SENSIBLE = 0.15;

// 強さの id を easy / normal / strong にそろえる。旧 id（hard・expert・master…）と入門系は読み替え、知らない値は normal
export const normalizeLevel = createNormalizeLevel();
// 見込みの重み（scripts で比べて決めた。README を参照）
export const TUNING = { buttonHope: 0.55, catHope: 0.5, goalBase: 0.12, goalGrow: 0.9, rainbow: 0.5, keep: 0.8 };
// つよい だけの重み。目標の見込みは控えめに、ボタンと猫の見込みは大きめに見る
// deepTake：取るときに、その次に市場の残りから取れる1枚まで見て、手札の伸びを比べる割合
export const STRONG_TUNING = { ...TUNING, buttonHope: 0.85, catHope: 0.7, goalGrow: 0.6, deepTake: 0.5 };
// 手の評価に足す揺れ（点）。ふつうは大きめにして、ときどき次善の手を選ぶ。ヒントは CPU の強さによらず小さいまま
export const NOISE = { hint: 0.01, normal: 3, strong: 0.01 };
const EASE = { aabbcd: 0.9, aaabbc: 0.8, aabbcc: 0.7, diff: 0.55, aaabbb: 0.55, aaaabb: 0.5 };

// ---- 盤の値 ----

// CPU の読みは estimate を1手で1万回ほど呼ぶので、下の表と作業用の配列で配列の探索と作り直しを省く
const CELLS = BORDER.length + GOAL_CELLS.length + OPEN_CELLS.length;
const IS_BORDER = new Uint8Array(CELLS);
BORDER.forEach(c => { IS_BORDER[c] = 1; });
const IS_OPEN = new Uint8Array(CELLS);
OPEN_CELLS.forEach(c => { IS_OPEN[c] = 1; });
// 作業用。estimate を呼ぶたびに書き直す（局面の結果は覚えない）
const colorAt = new Int8Array(CELLS);
const patternAt = new Int8Array(CELLS);
const seen = new Uint8Array(CELLS);
const inGroup = new Uint32Array(CELLS);
const counted = new Uint32Array(CELLS);
let stamp = 0;

function loadPatches(player) {
    const edges = BOARDS[player.board].edges;
    colorAt.fill(-1);
    patternAt.fill(-1);
    const put = (cell, patch) => {
        colorAt[cell] = COLORS.indexOf(patch.color);
        patternAt[cell] = PATTERNS.indexOf(patch.pattern);
    };
    for (let i = 0; i < BORDER.length; i++) put(BORDER[i], edges[i]);
    let filled = 0;
    for (let cell = 0; cell < player.quilt.length; cell++) {
        const id = player.quilt[cell];
        if (id == null) continue;
        filled++;
        if (!IS_BORDER[cell]) put(cell, TILES[id]);
    }
    return filled;
}

// cell から、values の同じ値のつながりを集める（並びは使わない）
function collect(values, cell) {
    const value = values[cell];
    const group = [cell];
    seen[cell] = 1;
    for (let i = 0; i < group.length; i++) {
        const near = NEIGHBORS[group[i]];
        for (let k = 0; k < near.length; k++) {
            const n = near[k];
            if (!seen[n] && values[n] === value) {
                seen[n] = 1;
                group.push(n);
            }
        }
    }
    return group;
}

// まとまりのまわりの、空いているマスの数
function emptyAround(quilt, group) {
    stamp++;
    let count = 0;
    for (let i = 0; i < group.length; i++) {
        const near = NEIGHBORS[group[i]];
        for (let k = 0; k < near.length; k++) {
            const n = near[k];
            if (IS_OPEN[n] && counted[n] !== stamp && quilt[n] == null) {
                counted[n] = stamp;
                count++;
            }
        }
    }
    return count;
}

// marks（ボタンや猫の置かれたマス）のどれかが、まとまりの中にあるか
function holds(group, marks) {
    stamp++;
    for (let i = 0; i < group.length; i++) inGroup[group[i]] = stamp;
    for (let i = 0; i < marks.length; i++) if (inGroup[marks[i].cell] === stamp) return true;
    return false;
}

const onlyBorder = (group) => group.every(c => IS_BORDER[c]);

// 目標のまわり6枚の数の並びが、まだ counts の中に収まるか（goalFeasible と同じ）
const tally = new Uint8Array(6);
function feasible(values, spot, counts) {
    tally.fill(0);
    const near = NEIGHBORS[GOAL_CELLS[spot]];
    for (let i = 0; i < near.length; i++) if (values[near[i]] >= 0) tally[values[near[i]]]++;
    tally.sort();
    for (let i = 0; i < 6 && tally[5 - i] > 0; i++) if (i >= counts.length || tally[5 - i] > counts[i]) return false;
    return true;
}

// キルトの値（今の点＋見込み）。player：{ board, quilt, goals, buttons, rainbow, cats }
export function estimate(player, cats, w = TUNING) {
    let value = player.buttons.length * BUTTON_POINTS + (player.rainbow ? RAINBOW_POINTS : 0)
        + player.cats.reduce((s, c) => s + CATS[c.cat].points, 0);
    const filled = loadPatches(player);
    const late = filled / OPEN_CELLS.length;
    // ボタンの見込み（3枚以上は対象外）
    seen.fill(0);
    for (let cell = 0; cell < CELLS; cell++) {
        if (seen[cell] || colorAt[cell] < 0) continue;
        const g = collect(colorAt, cell);
        if (g.length >= 3 || holds(g, player.buttons) || onlyBorder(g)) continue;
        if (emptyAround(player.quilt, g) >= 3 - g.length) value += BUTTON_POINTS * (g.length / 3) ** 2 * w.buttonHope * (1 - late * 0.5);
    }
    if (!player.rainbow) {
        const kinds = new Set(player.buttons.map(b => b.color)).size;
        value += RAINBOW_POINTS * (kinds / COLORS.length) ** 2 * w.rainbow;
    }
    // 猫の見込み
    seen.fill(0);
    for (let cell = 0; cell < CELLS; cell++) {
        if (seen[cell] || patternAt[cell] < 0) continue;
        const g = collect(patternAt, cell);
        const pattern = PATTERNS[patternAt[cell]];
        const cat = cats.find(c => c.patterns.includes(pattern));
        if (!cat || holds(g, player.cats) || onlyBorder(g)) continue;
        const need = CATS[cat.id].size;
        if (catFits(cat.id, g)) continue;
        if (emptyAround(player.quilt, g) >= Math.max(1, need - g.length)) {
            value += CATS[cat.id].points * Math.min(1, g.length / need) ** 2 * w.catHope * (1 - late * 0.6);
        }
    }
    // 目標の見込み
    (player.goals ?? []).forEach((goalId, spot) => {
        const goal = GOALS[goalId];
        const near = NEIGHBORS[GOAL_CELLS[spot]];
        let around = 0;
        for (let i = 0; i < near.length; i++) if (colorAt[near[i]] >= 0) around++;
        const done = around / 6;
        const chance = (values) => {
            if (!feasible(values, spot, goal.counts)) return 0;
            return done === 1 ? 1 : w.goalBase + w.goalGrow * done ** 2;
        };
        const pc = chance(colorAt);
        const pp = chance(patternAt);
        value += pc * pp * goal.both + (pc * (1 - pp) + pp * (1 - pc)) * goal.one;
    });
    return value;
}

// 置いたあとの player（ボタンと猫の判定も行う）
export function afterPlace(player, cats, tileId, cell) {
    const next = { ...player, quilt: [...player.quilt], buttons: [...player.buttons], cats: [...player.cats] };
    next.quilt[cell] = tileId;
    const award = awardsFor(next, cats, cell);
    if (award.button) next.buttons.push({ color: award.button, cell });
    if (award.rainbow) next.rainbow = true;
    if (award.cat) next.cats.push({ cat: award.cat, cell });
    return next;
}

const openCells = (player) => OPEN_CELLS.filter(c => player.quilt[c] == null);

// いちばんよい置き場とその値
function bestCell(player, cats, tileId, w) {
    let best = null;
    openCells(player).forEach(cell => {
        const v = estimate(afterPlace(player, cats, tileId, cell), cats, w);
        if (!best || v > best.value) best = { cell, value: v };
    });
    return best;
}

// ---- 手を選ぶ ----

function chooseGoals(view, level, rand) {
    const offered = view.players[view.you].offered;
    const order = offered.map((g, i) => ({ i, v: GOALS[g].one * EASE[g] + rand() * 0.01 }))
        .sort((a, b) => b.v - a.v);
    return { type: 'goals', pick: order.slice(0, 3).map(o => o.i) };
}

// rand を渡さないときの迷い。見えている局面から作るので、同じ局面なら同じ手を選ぶ
function viewRandom(view) {
    const s = JSON.stringify(view);
    return createRandom(hashSeed(s));
}

// ヒント：自分が操作する番に、CPU（ふつう）が選ぶ操作。ビュー（自分に見えるもの）だけで決める
export function suggest(view) {
    if (!view.answering.includes(view.you)) return null;
    return decide(view, 'hint', viewRandom(view));
}

// やさしい：合法な手からでたらめに選ぶ（ときどきだけ、ふつうの手）
function chooseEasy(view, rand) {
    if (rand() < EASY_SENSIBLE) return chooseCommand(view, 'normal', rand);
    const me = view.players[view.you];
    if (view.phase === 'goals') {
        const idx = view.players[view.you].offered.map((_, i) => i);
        const pick = [];
        while (pick.length < 3 && idx.length > 0) pick.push(idx.splice(Math.floor(rand() * idx.length), 1)[0]);
        return { type: 'goals', pick };
    }
    if (view.phase === 'place') {
        const cells = openCells(me);
        return { type: 'place', hand: Math.floor(rand() * me.hand.length), cell: cells[Math.floor(rand() * cells.length)] };
    }
    if (view.phase === 'take') {
        const choices = view.market.map((tileId, market) => ({ tileId, market })).filter(x => x.tileId != null);
        return { type: 'take', market: choices[Math.floor(rand() * choices.length)].market };
    }
    return null;
}

// つよい：置いたあと、市場から取る1枚（見えている）まで含めて、次の手番の値を見る
function nextTurnValue(cats, afterPlayer, kept, market, w) {
    let best = -Infinity;
    // この呼び出しの中だけで覚える。同じ柄（色と模様）は、置き場も値も同じ
    const firsts = new Map();
    const bestFirst = (tileId) => {
        const patch = TILES[tileId];
        const key = `${patch.color}/${patch.pattern}`;
        if (!firsts.has(key)) firsts.set(key, bestCell(afterPlayer, cats, tileId, w));
        return firsts.get(key);
    };
    market.forEach((tileId) => {
        if (tileId == null) return;
        [[tileId, kept], [kept, tileId]].forEach(([first, second]) => {
            if (first == null) return;
            const b = bestFirst(first);
            if (!b) return;
            let value = b.value;
            if (second != null) {
                const c = bestCell(afterPlace(afterPlayer, cats, first, b.cell), cats, second, w);
                if (c) value += w.keep * (c.value - b.value);
            }
            best = Math.max(best, value);
        });
    });
    return best;
}

export function chooseCommand(view, level = 'normal', rand = viewRandom(view)) {
    const seat = view.you;
    if (!view.answering.includes(seat)) return null;
    level = normalizeLevel(level);
    if (level === 'easy') return chooseEasy(view, rand);
    return decide(view, level, rand);
}

function decide(view, level, rand) {
    const seat = view.you;
    const w = level === 'strong' ? STRONG_TUNING : TUNING;
    const noise = NOISE[level] ?? NOISE.normal;
    const me = view.players[seat];
    if (view.phase === 'goals') return chooseGoals(view, level, rand);
    const cats = view.cats;
    if (view.phase === 'place') {
        const cells = openCells(me);
        let best = null;
        me.hand.forEach((tileId, hand) => cells.forEach(cell => {
            const next = afterPlace(me, cats, tileId, cell);
            let v = estimate(next, cats, w);
            // 手札に残す1枚の、次の手番の伸び
            const kept = me.hand[1 - hand];
            if (kept != null && w.keep > 0 && cells.length > 1) {
                if (level === 'strong') {
                    const nv = nextTurnValue(cats, next, kept, view.market, w);
                    if (nv > -Infinity) v += w.keep * (nv - v);
                } else {
                    const b = bestCell(next, cats, kept, w);
                    if (b) v += w.keep * (b.value - v);
                }
            }
            v += rand() * noise;
            if (!best || v > best.value) best = { value: v, command: { type: 'place', hand, cell } };
        }));
        return best.command;
    }
    if (view.phase === 'take') {
        const choices = view.market.map((tileId, market) => ({ tileId, market })).filter(x => x.tileId != null);
        if (openCells(me).length === 0) return { type: 'take', market: choices[Math.floor(rand() * choices.length)].market };
        let best = null;
        const held = me.hand[0];
        choices.forEach(({ tileId, market }) => {
            // 次の手番：手札の2枚のどちらを置き、どちらを残すか
            let v = -Infinity;
            [[tileId, held], [held, tileId]].forEach(([first, second]) => {
                if (first == null) return;
                const b = bestCell(me, cats, first, w);
                if (!b) return;
                let value = b.value;
                if (second != null && w.keep > 0) {
                    const after = afterPlace(me, cats, first, b.cell);
                    const c = bestCell(after, cats, second, w);
                    let next = c?.value;
                    if (c && w.deepTake) {
                        const rest = view.market.filter((_, i) => i !== market);
                        const nv = nextTurnValue(cats, after, second, rest, w);
                        if (nv > -Infinity) next += w.deepTake * (nv - next);
                    }
                    if (c) value += w.keep * (next - b.value);
                }
                v = Math.max(v, value);
            });
            v += rand() * noise;
            if (!best || v > best.value) best = { value: v, market };
        });
        return { type: 'take', market: best.market };
    }
    return null;
}

// CPU 用の乱数（ゲームの乱数とは別）
export const cpuRandom = (game, seat) => createRandom((game.cpuSalt ^ Math.imul(game.commands.length + 1, 0x9E3779B1) ^ Math.imul(seat + 1, 0x85EBCA6B)) >>> 0);

// ---- 進める ----

export function nextCpuSeat(game) {
    return game.actors().find(seat => game.players[seat].isCPU) ?? null;
}

export function isCpuTurn(game) {
    return !game.isOver() && nextCpuSeat(game) !== null;
}

// 操作を待っている CPU に1手打たせる。思わぬことで断られたら、いちばん単純な手で進める
export function runCpuStep(game, seat = nextCpuSeat(game), level) {
    if (seat === null) return null;
    const view = createGameView(game, seat);
    let command = null;
    try {
        command = chooseCommand(view, normalizeLevel(level ?? game.players[seat].cpuLevel), cpuRandom(game, seat));
    } catch (error) {
        console.error(error);
    }
    if (command && game.applyCommand(seat, command)) return command;
    const fallback = game.phase === 'goals' ? { type: 'goals', pick: [0, 1, 2] }
        : game.phase === 'take' ? { type: 'take', market: game.market.findIndex(t => t != null) }
            : { type: 'place', hand: 0, cell: OPEN_CELLS.find(c => game.players[seat].quilt[c] == null) };
    return game.applyCommand(seat, fallback) ? fallback : null;
}

export { TILES };
