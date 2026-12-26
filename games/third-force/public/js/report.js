/**
 * 負けた理由のまとめ。対戦（battle.js）を同じシードで流し直しながら、外から眺めて数える（対戦の計算は変えない）
 * こちらは席0、相手は席1
 */

import { ARMS, ARM_TYPES, canHit } from './arms.js';
import { createBattle, step } from './battle.js';
import { createRecorder, rememberFlow } from './flow.js';

const zero = () => Object.fromEntries(ARM_TYPES.map((t) => [t, 0]));

// 1戦を流して数える
export function observe({ seed, tactics }, battle = createBattle({ seed, tactics })) {
    const tally = {
        winner: null,
        raids: zero(),        // こちらの陣地を攻撃した敵の兵種ごとの回数
        ownRaids: 0,          // こちらが敵の陣地を攻撃した回数
        ownRaiders: 0,        // こちらが出した歩兵・爆撃機の数
        killers: zero(),      // こちらの兵器を倒した敵の兵種ごとの数
        victims: Object.fromEntries(ARM_TYPES.map((t) => [t, zero()])), // victims[敵の兵種][こちらの兵種]
        enemySpawns: zero(),
        ownSpawns: zero(),
        counts: [],
        money: 0              // こちらのお金の、時間の平均
    };
    let samples = 0;
    let read = 0;
    const recorder = createRecorder(); // 試合の流れの図も、同じ流し直しで取る
    recorder.tick(battle);
    while (!battle.over) {
        // 射撃の前にいた兵器を控える（撃った兵器も撃たれた兵器も、この tick のうちに消えることがある）
        const before = battle.sides.map((s) => s.arms.slice());
        const t = battle.time;
        step(battle);
        recorder.tick(battle);
        const fallen = new Set();
        for (const shot of battle.shots) {
            if (shot.t !== t || shot.side !== 1) continue;
            const shooter = before[1].find((a) => a.x === shot.x1 && a.y === shot.y1);
            const target = before[0].find((a) => a.x === shot.x2 && a.y === shot.y2);
            if (!shooter || !target || target.life > 0 || fallen.has(target)) continue;
            fallen.add(target);
            tally.killers[shooter.type]++;
            tally.victims[shooter.type][target.type]++;
        }
        for (; read < battle.events.length; read++) {
            const e = battle.events[read];
            if (e.kind === 'raid') {
                if (e.side === 1) tally.raids[e.type]++;
                else tally.ownRaids++;
            } else if (e.kind === 'spawn') {
                if (e.side === 1) tally.enemySpawns[e.type]++;
                else {
                    tally.ownSpawns[e.type]++;
                    if (e.type === 'infantry' || e.type === 'bomber') tally.ownRaiders++;
                }
            }
        }
        tally.money += battle.sides[0].money;
        samples++;
    }
    tally.money = Math.round(tally.money / Math.max(1, samples));
    tally.counts = (tactics[0].rules ?? []).map((_, i) => battle.sides[0].counts[i] ?? 0);
    tally.winner = battle.winner;
    tally.flow = recorder.result();
    return tally;
}

const top = (record) => ARM_TYPES.filter((t) => record[t] > 0).sort((a, b) => record[b] - record[a]);
export const MONEY_LEFT = 5000; // これより多く余らせていたら知らせる

/**
 * 観察（observe の配列）を短くまとめる。勝てなかった戦いを見る（全勝なら全部）
 * 返り値 { lines: [文…], mix: [{ type, percent }] }
 */
export function summarize(tallies, tactic, { manual = false } = {}) {
    const bad = tallies.filter((t) => t.winner !== 0);
    const list = bad.length > 0 ? bad : tallies;
    const sum = (key) => Object.fromEntries(ARM_TYPES.map((t) => [t, list.reduce((n, g) => n + g[key][t], 0)]));
    const lines = [];

    const raids = sum('raids');
    const raiders = top(raids);
    if (raiders.length > 0) {
        const parts = raiders.map((t) => `${ARMS[t].name} ${raids[t]}回`).join('、');
        const need = raids.bomber > raids.infantry ? '空を撃てる兵器' : '地上を撃てる兵器';
        lines.push(`陣地を攻撃された：${parts}。${need}で早めに止めよう`);
    }

    const killers = sum('killers');
    const worst = top(killers)[0];
    if (worst) {
        const victims = Object.fromEntries(ARM_TYPES.map((t) => [t, list.reduce((n, g) => n + g.victims[worst][t], 0)]));
        const prey = top(victims)[0];
        const helpless = !canHit(ARMS[prey], ARMS[worst]) ? `（${ARMS[prey].name}は撃ち返せない）` : '';
        lines.push(`いちばんの天敵：敵の${ARMS[worst].name}に${killers[worst]}体倒された。多いのは${ARMS[prey].name}${helpless}`);
    }

    if (list.every((g) => g.ownRaiders === 0)) lines.push('歩兵も爆撃機も出していないので、敵の陣地を削れない');
    else if (bad.length > 0 && list.every((g) => g.ownRaids === 0)) lines.push('こちらの歩兵や爆撃機は、一度も敵陣に着けなかった');

    const money = Math.round(list.reduce((n, g) => n + g.money, 0) / list.length);
    if (money >= MONEY_LEFT) lines.push(`お金が平均 ${money} 余っていた。${manual ? 'もっとこまめに出そう' : '出す行を増やすか、条件の数を下げよう'}`);

    const idle = tactic.rules.map((line, i) => (line.on && list.every((g) => !g.counts[i]) ? i + 1 : 0)).filter(Boolean);
    if (idle.length > 0) lines.push(`一度も動かなかったルール：${idle.join('・')}行目`);

    const spawns = sum('enemySpawns');
    const total = ARM_TYPES.reduce((n, t) => n + spawns[t], 0);
    const mix = top(spawns).map((type) => ({ type, percent: Math.round((spawns[type] * 100) / total) }));
    return { lines, mix };
}

export const report = (stage, tactic) => summarize(stage.seeds.map((seed) => {
    const record = { seed, tactics: [tactic, stage.tactic] };
    const tally = observe(record);
    rememberFlow(record, tally.flow);
    return tally;
}), tactic);
