/**
 * 対戦のふり返り：終わった対戦の記録を頭から打ち直して、形勢と「ほかによい手があった場面」を調べる
 * 手の良し悪しは、実際の手と「つよい」の手を、写しの上でいつも真ん中の乱数の値で最後まで（相手のフェイズまで）進めて比べる
 * 外れ・乱数の幅・まひ・追加効果で動いた分は、手の良し悪しに入れず、運として分ける
 * 対戦の状態・記録・保存は変えない（自分で作り直した対戦だけを進める）。相手の戦術ルールは使わない
 */

import Game from './game.js';
import { MOVES, STATUSES } from './data.js';
import { planTactics, dist } from './rules.js';
import { searchAction, playOut, copyOf, evaluate, applyTo, pushOf } from './cpu-player.js';

export const MAX_PICKS = 3;
// これより小さい差は取り上げない（1匹の値は、残っていて1、残り HP で最大1を足す）
export const MIN_LOSS = 0.6;
const MAX_MATERIAL = 12;

// 1つの席の戦力：残っている数と、残り HP の割合
const material = (game, seat) => game.sides[seat].units.reduce((sum, u) => sum + (u.fainted ? 0 : 1 + u.hp / u.maxHp), 0);
const balance = (game, seat) => material(game, seat) - material(game, 1 - seat);
// 画面の目盛り（-100〜+100）。勝率ではなく、残っている戦力の差
const scale = (game, seat) => Math.round(balance(game, seat) / MAX_MATERIAL * 100);

// 記録の手を、行き先・技・相手の形にする（戦術ルールで動かした手も）
function actionOf(game, seat, command) {
    if (command.type === 'end') return { type: 'end' };
    if (command.type === 'act') return { ...command };
    const plan = planTactics(game, seat, command.unit);
    return { type: 'act', unit: command.unit, to: { ...plan.to }, move: plan.move, target: plan.target };
}

export const sameAction = (a, b) => a.type === b.type && (a.type === 'end'
    || (a.unit === b.unit && a.move === b.move && a.target === b.target && a.to.x === b.to.x && a.to.y === b.to.y));

// 画面に出す形：誰が・何マス動いて・どの技を・誰に
export function moveText(game, seat, action) {
    if (action.type === 'end') return 'フェイズを終える';
    const u = game.sides[seat].units[action.unit];
    const steps = dist(u, action.to);
    const walk = steps ? `${steps}マス動いて` : 'その場で';
    if (action.move === null) return `${u.name}が${walk}待機`;
    const name = MOVES[u.moves[action.move]].name;
    const t = action.target === null ? null : game.sides[1 - seat].units[action.target];
    return `${u.name}が${walk}${name}${t ? ` → ${t.name}` : ''}`;
}

// 実際の手で、乱数のために真ん中の場合と違ったこと
export function luckNotes(before, seat, actual, after, expected) {
    const notes = [];
    for (const e of after.events) {
        if (e.type !== 'attack') continue;
        const attacker = after.sides[e.seat].units[e.unit];
        const target = after.sides[1 - e.seat].units[e.target];
        const name = MOVES[e.move].name;
        const usual = expected.events.find(x => x.type === 'attack' && x.seat === e.seat && x.unit === e.unit);
        if (e.guarded) continue;
        if (!e.hit) {
            if (usual?.hit) notes.push(`${attacker.name}の${name}は外れた`);
            continue;
        }
        if (usual && !usual.hit) notes.push(`当たりにくい${name}が当たった`);
        else if (usual && !!usual.fainted !== !!e.fainted) notes.push(e.fainted ? `ダメージが高めに出て、${target.name}をたおせた` : `ダメージが低めに出て、${target.name}が残った`);
        if (e.status && !usual?.status && MOVES[e.move].cat !== 'st') notes.push(`追加効果で${target.name}が${STATUSES[e.status].name}になった`);
    }
    // 記録は古い行から消えるので、増えた行数は通し番号（logTotal）で数える
    const added = (after.logTotal ?? after.logs.length) - before.logCount;
    for (const log of after.logs.slice(Math.max(0, after.logs.length - added))) {
        const stuck = /^(.+) は(体がしびれて|こおって)動けない$/.exec(log.text);
        if (stuck) notes.push(`${stuck[1]}は${stuck[2]}動けなかった`);
    }
    return notes;
}

/**
 * 調べる（少しずつ進められるように、1手ごとに { done, total } を渡して止まる）
 * 戻り値 { points: [{ turn, value }], picks: [...], luck: { total, misses, foeMisses }, checked }
 */
export function* analyze(record, seat = 0) {
    const { players, options, commands } = record;
    const game = new Game(players, options);
    const points = [];
    const found = [];
    const luck = { total: 0, misses: 0, foeMisses: 0 };
    let checked = 0;
    for (let index = 0; index < commands.length; index++) {
        const { seat: by, command } = commands[index];
        if (game.phase !== 'battle') {
            if (!game.applyCommand(by, command)) throw new Error(game.lastError);
            continue;
        }
        const round = game.round;
        const action = actionOf(game, by, command);
        // いつも真ん中の値なら、こうなるはずだった局面
        const expected = copyOf(game);
        applyTo(expected, by, action);
        let judged = null;
        if (by === seat) {
            checked++;
            const best = searchAction(game, seat);
            if (best && !sameAction(best, action)) {
                const push = pushOf(game, seat); // おすすめの手と同じ点の付け方で比べる
                const loss = evaluate(playOut(game, seat, best), seat, push) - evaluate(playOut(game, seat, action), seat, push);
                if (loss >= MIN_LOSS) judged = { index, turn: round, loss, gap: balance(game, seat), actual: action, best, actualText: moveText(game, seat, action), bestText: moveText(game, seat, best), auto: command.type === 'auto' };
            }
        }
        const before = { logCount: game.logTotal };
        if (!game.applyCommand(by, command)) throw new Error(game.lastError);
        luck.total += balance(game, seat) - balance(expected, seat);
        for (const e of game.events) {
            if (e.type === 'attack' && !e.hit && !e.guarded) luck[e.seat === seat ? 'misses' : 'foeMisses']++;
        }
        if (judged) found.push({ ...judged, luck: luckNotes(before, seat, action, game, expected) });
        if (game.round !== round || game.result) points.push({ turn: round, value: scale(game, seat) });
        yield { done: index + 1, total: commands.length };
    }
    const picks = found.sort((a, b) => b.loss - a.loss || a.index - b.index).slice(0, MAX_PICKS).sort((a, b) => a.index - b.index);
    return { points, picks, luck: { ...luck, total: Math.round(luck.total * 100) / 100 }, checked };
}

// はじめから終わりまで一度に調べる
export function analyzeAll(record, seat = 0) {
    const steps = analyze(record, seat);
    for (;;) {
        const { value, done } = steps.next();
        if (done) return value;
    }
}
