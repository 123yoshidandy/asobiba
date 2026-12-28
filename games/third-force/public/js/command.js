/**
 * 指揮（手で出撃する遊び方）。こちら（席0）の出撃は手で決め、兵器の動きは自分の戦術の「兵器の動き」を使う
 * 対戦の計算（battle.js）は変えず、こちらの戦術を関数にして渡す。手の出撃は { t, type, y }（t は対戦の tick）の列で、
 * 同じシード・同じ戦術・同じ列なら、いつも同じ対戦になる。手伝い（help）を入れると、出撃ルールも一緒に動く
 */

import { ARMS, ARM_TYPES, HEIGHT, OVERLAP, MAX_TICKS, costOf } from './arms.js';
import { createBattle } from './battle.js';
import { armOrders, decideSpawns, normalizeTactic } from './rules.js';

export const MAX_INPUTS = 2000;

const validInput = (i) => Boolean(i) && Number.isInteger(i.t) && i.t >= 0 && i.t < MAX_TICKS && ARM_TYPES.includes(i.type)
    && Number.isInteger(i.y) && i.y >= 0 && i.y <= HEIGHT;

// 保存から読んだ手の記録を確かめる。おかしければ例外
export function normalizeManual(manual) {
    const inputs = manual?.inputs;
    if (!Array.isArray(inputs) || inputs.length > MAX_INPUTS || !inputs.every(validInput)
        || inputs.some((input, i) => i > 0 && input.t < inputs[i - 1].t)) throw new Error('指揮の記録が正しくありません');
    return { help: manual.help === true, inputs: inputs.map(({ t, type, y }) => ({ t, type, y })) };
}

// manual.inputs は呼んだ側と同じ配列（対戦の途中で足していける）
export function createCommandBattle({ seed, tactics, manual, engine }) {
    const own = normalizeTactic(tactics[0]);
    const waits = [];
    const counts = [];
    let next = 0;
    let battle = null;
    const commander = ({ time, own: mine, enemy, random }) => {
        const { inputs } = manual;
        const spawns = [];
        let money = mine.money;
        while (next < inputs.length && inputs[next].t <= time) {
            const { t, type, y } = inputs[next++];
            if (t !== time) continue;
            spawns.push([y, type]);
            // 頼んだあとに味方が出口へ下がってくると出せない（お金は減らない）。画面で知らせるために控えるだけ
            const near = (ay) => Math.abs(ay - y) <= OVERLAP;
            if (mine.arms.some((a) => a.x <= OVERLAP && near(a.y))) (battle.dropped ??= []).push({ t, type });
            // 手伝いの出撃に回すお金は、出せなかったときも引いて数える（変えると、前の記録の再生が変わる）
            if (money >= ARMS[type].cost) money -= ARMS[type].cost;
        }
        if (manual.help) {
            const auto = decideSpawns(own, {
                time, random,
                own: { money, life: mine.life, arms: mine.arms, waits, counts },
                enemy: { life: battle.sides[1].life, arms: enemy.arms }
            });
            for (const { type, y } of auto.spawns) spawns.push([y, type]);
        }
        return { spawns, orders: armOrders({ own: mine, enemy }, own) };
    };
    commander.boost = own.boost; // 兵器の強化は、指揮でも使う
    battle = createBattle({ seed, tactics: [commander, normalizeTactic(tactics[1])], engine });
    return battle;
}

// 今出撃に使えるお金（頼んでまだ出ていない分は引く）
export const spendable = (battle, manual) => battle.sides[0].money - costOf(manual.inputs.filter((i) => i.t >= battle.time));

// 出撃を頼む。出せれば列に足して { ok: true }、出せなければ { ok: false, reason }
export function orderSpawn(battle, manual, type, y) {
    if (battle.over || !ARMS[type]) return { ok: false, reason: '対戦は終わりました' };
    const t = battle.time + (battle.time % 2); // 出撃は偶数の tick
    if (t >= MAX_TICKS || manual.inputs.length >= MAX_INPUTS) return { ok: false, reason: 'もう出せません' };
    const pending = manual.inputs.filter((i) => i.t >= battle.time);
    const money = spendable(battle, manual);
    if (money < ARMS[type].cost) return { ok: false, reason: `お金が足りない（あと ${ARMS[type].cost - money}）` };
    const near = (ay) => Math.abs(ay - y) <= OVERLAP;
    if (battle.sides[0].arms.some((a) => a.x <= OVERLAP && near(a.y)) || pending.some((i) => near(i.y))) {
        return { ok: false, reason: 'そこは味方でふさがっている' };
    }
    manual.inputs.push({ t, type, y });
    return { ok: true };
}
