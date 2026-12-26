/**
 * しばり挑戦：突破した相手に、条件を1つ付けて挑み直す。条件を守っているかは、戦術の中身だけで決める
 * 数えるのは、切っていない行と、その行が使う編成だけ。「ランダム」の出撃は、どの兵種も出しうるものとして扱う
 * 兵器の強化は使える。達成は星とは別のキーに残す
 */

import { ARMS, ARM_TYPES } from './arms.js';
import { STAGES, BASE_COUNT } from './stages.js';
import { loadJson, saveJson } from './safe-storage.js';

const ban = (type) => ({ k: 'ban', type });
const noFormation = { k: 'noFormation' };
const noChance = { k: 'noChance' };
const types = (n) => ({ k: 'types', n });
const lines = (n) => ({ k: 'lines', n });

export const CHALLENGES = {
    wave: ban('infantry'), edge: ban('infantry'), wall: ban('bomber'), sky: ban('bomber'),
    decoy: noFormation, air: noFormation, tide: noFormation, charge: types(2),
    fort: types(2), range: ban('bomber'), counter: types(2), boss: ban('tank'),
    rush: lines(2), mirror: ban('attacker'), turn: lines(2), zenith: lines(2),
    cycle: ban('infantry'), sniper: noChance
};

export function conditionText(c) {
    switch (c.k) {
        case 'ban': return `${ARMS[c.type].name}を出さない`;
        case 'noFormation': return '編成を使わない';
        case 'noChance': return '「確率」の条件を使わない';
        case 'types': return `出す兵種は${c.n}種類まで`;
        default: return `出撃ルールは${c.n}行以内`;
    }
}

/** 条件に合わない所の列 [{ line（0 始まりの行番号）, text }]。空なら挑める */
export function violations(c, tactic) {
    const out = [];
    const seen = new Set();
    let count = 0;
    tactic.rules.forEach((rule, line) => {
        if (!rule.on) return;
        const add = (text) => out.push({ line, text: `${line + 1}行目：${text}` });
        count++;
        const act = rule.act;
        const random = act.k === 'spawn' && act.unit === 'random';
        const units = act.k === 'spawn' ? (random ? ARM_TYPES : [act.unit])
            : act.k === 'formation' ? (tactic.formations[act.i] ?? []).map((e) => e.type) : [];
        const how = random ? '「ランダム」の出撃' : act.k === 'formation' ? '使う編成' : '出撃';
        if (c.k === 'ban' && units.includes(c.type)) add(`${how}が${ARMS[c.type].name}を出す${random ? 'ことがある' : ''}`);
        if (c.k === 'noFormation' && act.k === 'formation') add('編成を使っている');
        if (c.k === 'noChance' && rule.when.some((w) => w.k === 'chance')) add('「確率」の条件を使っている');
        if (c.k === 'types') {
            const before = seen.size;
            for (const unit of units) seen.add(unit);
            if (seen.size > c.n && seen.size > before) add(`${how}で、兵種が${seen.size}種類になる`);
        }
        if (c.k === 'lines' && count > c.n) add(`${count}行目の行は使えない（切るか消す）`);
    });
    return out;
}

// ---------- 達成の保存 ----------

export const CHALLENGE_KEY = 'thirdforce.challenges';

// 達成したステージの id の列。壊れた値は、ないものとして読む
export function loadChallenges() {
    const done = loadJson(CHALLENGE_KEY, null)?.done;
    return Array.isArray(done) ? STAGES.filter((s) => done.includes(s.id)).map((s) => s.id) : [];
}

export function recordChallenge(id) {
    const done = loadChallenges();
    if (!CHALLENGES[id] || done.includes(id)) return done;
    const next = [...done, id];
    saveJson(CHALLENGE_KEY, { v: 1, done: next });
    return next;
}

// 一覧に出す達成数。分母は、上級編が開くまでは手前の人数（星の合計と同じ考え方）。1人も突破していなければ null
export function challengeTally(done, progress, upper) {
    const list = upper ? STAGES : STAGES.slice(0, BASE_COUNT);
    if (!list.some((s) => progress[s.id])) return null;
    return { done: list.filter((s) => done.includes(s.id)).length, total: list.length };
}
