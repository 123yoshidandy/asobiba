/**
 * 2手詰めを確かめる：node scripts/puzzle2-check.mjs [番号…]
 * ①解の手順で解ける ②1回目の1手目の全部の合法手のあと「1手だけ読むつよい」で解ける割合
 * ③おまかせ（どの順でも）で解けない ④全員が「1手だけ読むつよい」で解けない ⑤1回目のフェイズだけでは全員たおせない
 * ①③④⑤のどれかが外れたら、終了コード 1
 */

import { pathToFileURL } from 'node:url';
import { PUZZLES2 } from '../public/js/puzzle2-data.js';
import { puzzleGame, foeStep } from '../public/js/puzzle-engine.js';
import { bestAction } from '../public/js/cpu-player.js';
import { reachable, rangeOf, dist, planTactics, isSelfMove, selfUsable } from '../public/js/rules.js';
import { strike } from '../public/js/traits.js';
import { DEFAULT_RULES2 } from '../public/js/data.js';
import { SOLUTIONS, toCommand } from '../test/puzzle2-solutions.js';

export function clone(game) {
    const copy = Object.assign(Object.create(Object.getPrototypeOf(game)), game);
    copy.sides = game.sides.map(side => ({ units: side.units.map(u => ({ ...u, stages: { ...u.stages } })) }));
    copy.logs = [];
    copy.events = [];
    copy.commands = [];
    copy.log = () => {};
    return copy;
}

export function actions(game) {
    const out = [];
    game.sides[0].units.forEach((u, unit) => {
        if (u.fainted || u.acted) return;
        for (const c of reachable(game, 0, unit).values()) {
            const to = { x: c.x, y: c.y };
            out.push({ unit, to, move: null, target: null });
            u.moves.forEach((id, move) => {
                if (isSelfMove(id)) {
                    if (selfUsable(game, u, id)) out.push({ unit, to, move, target: null });
                    return;
                }
                const range = rangeOf(game, id, to);
                game.sides[1].units.forEach((t, target) => {
                    if (!t.fainted && dist(to, t) <= range) out.push({ unit, to, move, target });
                });
            });
        }
    });
    return out;
}

export function apply(game, c) {
    const next = clone(game);
    next.resolve(0, c.unit, c.to, c.move, c.target);
    return next;
}

export const stateKey = (g) => `${g.current}${g.round}` + g.sides.map(s => s.units.map(u => (u.fainted ? '-' : [u.x, u.y, u.hp, +u.acted, u.status, Object.values(u.stages).join(''), +u.guard, +u.veil, +u.itemUsed].join(','))).join('/')).join('|');

// このフェイズで全員たおせる見込みがあるか（通れる範囲と威力を多めに見る）
function maybe(game) {
    const foes = game.sides[1].units.filter(u => !u.fainted);
    const own = game.sides[0].units.map((u, i) => ({ u, i })).filter(e => !e.u.fainted && !e.u.acted);
    if (foes.length > own.length) return false;
    const total = foes.map(() => 0);
    foes.forEach(t => { t.fainted = true; });
    const reach = own.map(e => [...reachable(game, 0, e.i).values()]);
    foes.forEach(t => { t.fainted = false; });
    own.forEach((e, n) => foes.forEach((t, j) => {
        let top = 0;
        for (const id of e.u.moves) {
            if (isSelfMove(id)) continue;
            for (const c of reach[n]) {
                if (dist(c, t) <= rangeOf(game, id, c)) top = Math.max(top, strike(game, 0, e.u, t, id, 0.925, c).damage);
            }
        }
        total[j] += top;
    }));
    return foes.every((t, j) => total[j] * 1.5 >= t.hp);
}

// 今のフェイズのうちに全員たおせるか。true / false / null（節の数で打ち切り）
export function canFinish(game, budget = { left: Infinity }, seen = new Set()) {
    if (game.result) return game.result.winner === 0;
    if (game.current !== 0 || !maybe(game)) return false;
    const exact = game.sides[1].units.filter(u => !u.fainted).length
        === game.sides[0].units.filter(u => !u.fainted && !u.acted).length;
    for (const c of actions(game)) {
        if (exact && (c.move === null || c.target === null)) continue; // 人数がぎりぎりなら、全員が攻撃する
        if (budget.left-- <= 0) return null;
        const next = apply(game, c);
        if (next.result?.winner === 0) return true;
        if (next.result || next.current !== 0) continue;
        const key = stateKey(next);
        if (seen.has(key)) continue;
        seen.add(key);
        const found = canFinish(next, budget, seen);
        if (found !== false) return found;
    }
    return false;
}

export function greedy(game) {
    for (let n = 0; n < 40 && !game.result; n++) {
        if (foeStep(game)) continue;
        const c = bestAction(game, 0);
        if (c) game.resolve(0, c.unit, c.to, c.move, c.target);
        else game.doEnd(0);
    }
    return game.result?.winner === 0;
}

// おまかせ：どのポケモンから動かしても解けないか、全部の順を試す
export function autoSolves(game, seen = new Set()) {
    if (game.result) return game.result.winner === 0;
    if (game.current === 1) {
        const next = clone(game);
        while (foeStep(next));
        return autoSolves(next, seen);
    }
    return game.sides[0].units.some((u, i) => {
        if (u.fainted || u.acted) return false;
        const plan = planTactics(game, 0, i, DEFAULT_RULES2);
        return autoSolves(apply(game, { unit: i, ...plan }), seen);
    });
}

export function firstMoveRate(def) {
    const start = puzzleGame(def);
    const list = actions(start);
    const won = list.filter(c => greedy(apply(start, c))).length;
    return { won, total: list.length };
}

const main = () => {
    const ids = process.argv.slice(2).map(Number);
    let bad = 0;
    for (const def of PUZZLES2.filter(p => !ids.length || ids.includes(p.id))) {
        const game = puzzleGame(def);
        for (const c of (SOLUTIONS[def.id] ?? []).map(toCommand)) {
            if (!game.applyCommand(0, c)) break;
            while (foeStep(game));
        }
        const solved = game.result?.winner === 0;
        const rate = firstMoveRate(def);
        const auto = autoSolves(puzzleGame(def));
        const strong = greedy(puzzleGame(def));
        const budget = { left: 300000 };
        const one = canFinish(puzzleGame(def), budget);
        const ok = solved && !auto && !strong && one !== true;
        if (!ok) bad++;
        console.log(`${def.id} ${def.title} ①${solved ? '解ける' : 'NG'} ②${rate.won}/${rate.total}=${(100 * rate.won / rate.total).toFixed(1)}% ③${auto ? 'NG' : '解けない'} ④${strong ? 'NG' : '解けない'} ⑤${one === null ? '打ち切り（見つからず）' : one ? 'NG' : '全探索でなし'}`);
    }
    process.exit(bad ? 1 : 0);
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
