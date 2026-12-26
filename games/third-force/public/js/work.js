/**
 * 出撃ルールの行ごとの働き（DOM は使わない）
 * 同じシードで対戦を流し直して、外から眺めて数える（対戦の計算は変えない）
 * 兵器の番号は出撃の出来事の順に 1 から付くので、出来事の行番号と結び付けられる
 */

import { createBattle, step } from './battle.js';
import { felledBy } from './report.js';

const blank = () => ({ fired: 0, spawned: 0, spent: 0, refund: 0, killed: 0, reached: 0 });

/**
 * side の行ごとの { fired 動いた回数, spawned 出した数, spent 使ったお金, refund 退却で戻ったお金, killed 倒した数, reached 敵陣に着いた数 }
 * side の戦術はルールの形（手の出撃の対戦には使わない）
 */
export function workOf({ seed, tactics, engine }, side = 0) {
    const battle = createBattle({ seed, tactics, engine });
    const lines = tactics[side].rules.map(blank);
    const lineOf = new Map(); // 兵器の番号 → 出した行
    let spawnedIds = 0;
    let read = 0;
    while (!battle.over) {
        const before = battle.sides.map((s) => s.arms.slice());
        const t = battle.time;
        step(battle);
        for (; read < battle.events.length; read++) {
            const e = battle.events[read];
            if (e.kind !== 'spawn') continue;
            spawnedIds++;
            if (e.side === side && lines[e.line]) lineOf.set(spawnedIds, e.line);
        }
        const now = new Set(battle.sides[side].arms);
        for (const arm of battle.sides[side].arms) {
            const line = lines[lineOf.get(arm.id)];
            if (line && !before[side].includes(arm)) { line.spawned++; line.spent += arm.cost; }
        }
        for (const arm of before[side]) {
            const line = lines[lineOf.get(arm.id)];
            if (!line || now.has(arm)) continue;
            // いなくなった理由：偶数の tick は退却、奇数の tick は、倒されたか敵陣に着いたか
            if (t % 2 === 0) line.refund += arm.cost;
            else if (arm.life > 0) line.reached++;
        }
        for (const { shooter } of felledBy(battle, before, t, side)) {
            const line = lines[lineOf.get(shooter.id)];
            if (line) line.killed++;
        }
    }
    lines.forEach((line, i) => { line.fired = battle.sides[side].counts[i] ?? 0; });
    return lines;
}

// 何戦かの合計
export const sumWork = (games) => games[0].map((_, i) => Object.fromEntries(Object.keys(blank()).map((key) => [key, games.reduce((n, g) => n + g[i][key], 0)])));

/**
 * 行の見立て。off 切ってある・idle 一度も動かない・save ためる行・best いちばん働いた（倒した＋敵陣に着いた数が最大）
 * none 出したのに何もなし・ok それ以外
 */
export function judgeLines(rules, lines) {
    const score = (w) => w.killed + w.reached;
    const best = Math.max(0, ...lines.map(score));
    return lines.map((w, i) => {
        if (!rules[i].on) return 'off';
        if (w.fired === 0) return 'idle';
        if (rules[i].act.k === 'save') return 'save';
        if (best > 0 && score(w) === best) return 'best';
        return score(w) === 0 ? 'none' : 'ok';
    });
}
