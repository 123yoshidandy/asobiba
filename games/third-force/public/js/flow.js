/**
 * 試合の流れ：対戦を同じシードで流し直して、一定の間隔で両軍の体力・戦力（盤の兵器の費用の合計）・お金を取る
 * 対戦の計算（battle.js）は変えず、外から眺めるだけ（DOM は使わない）
 */

import { ARMS, TICKS_PER_SECOND } from './arms.js';
import { createBattle, step } from './battle.js';
import { createCommandBattle } from './command.js';

export const SAMPLE_TICKS = 50;
export const LEAD_TICKS = 3 * TICKS_PER_SECOND; // 選んだ時刻の、この前からリプレイを始める

// tick(battle) は、始める前と step のたびに呼ぶ
export function createRecorder() {
    const samples = [];
    const raids = []; // { t, side: 攻めた側, type }
    let read = 0;
    let end = 0;
    const pair = (battle, of) => battle.sides.map(of);
    return {
        tick(battle) {
            for (; read < battle.events.length; read++) {
                const e = battle.events[read];
                if (e.kind === 'raid') raids.push({ t: e.t, side: e.side, type: e.type });
            }
            end = battle.time;
            if (battle.time % SAMPLE_TICKS !== 0 && !battle.over) return;
            if (samples.at(-1)?.t === battle.time) return;
            samples.push({
                t: battle.time,
                life: pair(battle, (s) => s.life),
                force: pair(battle, (s) => s.arms.reduce((n, a) => n + (a.life > 0 ? ARMS[a.type].cost : 0), 0)),
                money: pair(battle, (s) => s.money)
            });
        },
        result: () => ({ end, samples, raids })
    };
}

// 同じ対戦を2回流さないように、数えた流れを少しだけ覚えておく
const cache = new Map();
const keyOf = (record) => JSON.stringify([record.seed, record.tactics, record.manual ?? null]);
export function rememberFlow(record, flow) {
    cache.set(keyOf(record), flow);
    if (cache.size > 6) cache.delete(cache.keys().next().value);
}

export function flowOf(record) {
    const hit = cache.get(keyOf(record));
    if (hit) return hit;
    const { seed, tactics, manual } = record;
    const battle = manual ? createCommandBattle({ seed, tactics, manual }) : createBattle({ seed, tactics });
    const recorder = createRecorder();
    recorder.tick(battle);
    while (!battle.over) {
        step(battle);
        recorder.tick(battle);
    }
    const flow = recorder.result();
    rememberFlow(record, flow);
    return flow;
}

// 選んだ時刻から、リプレイを始める tick
export const replayStart = (flow, tick) => Math.max(0, Math.min(tick, flow.end) - LEAD_TICKS);

// その時刻の直前に取った値
export function sampleAt(flow, tick) {
    let found = flow.samples[0];
    for (const s of flow.samples) {
        if (s.t > tick) break;
        found = s;
    }
    return found;
}
