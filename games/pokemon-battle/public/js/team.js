/**
 * 自分の編成（手持ち6体・技・戦術ルール）の保存と読み込み
 * 壊れた保存や古い形は、最初の編成に戻す
 */

import { DEFAULT_TEAM, START_RULES, SPECIES, RULES_VERSION } from './data.js';
import { normalizeTeam, downgradeTeam } from './game.js';
import { pickItems } from './traits.js';

const TEAM_KEY = 'pokemon-battle.team';
const TEAM_KEY5 = 'pokemon-battle.team5';
const COPY_VERSION = 4; // 旧キーに残す写しの版

// はじめの編成だけ、当たりやすい技を持たせる
const MOVES_OF = { pikachu: ['thunderbolt', 'wildcharge', 'irontail', 'thunderwave'] };
export const defaultTeam = () => {
    const items = pickItems(DEFAULT_TEAM.map(t => t.id));
    return DEFAULT_TEAM.map((t, n) => ({ id: t.id, moves: [...(MOVES_OF[t.id] ?? SPECIES[t.id].set)], rules: START_RULES.map(r => ({ ...r })), item: items[n] }));
};

const parse = (text) => {
    try {
        return JSON.parse(text ?? 'null');
    } catch {
        return null;
    }
};

export function loadTeam() {
    try {
        const old = localStorage.getItem(TEAM_KEY);
        const saved = parse(localStorage.getItem(TEAM_KEY5));
        // 前の版の画面があとから保存し直していたら（旧キーが写しと違う）、そちらを読む
        const current = saved && saved.copy === old ? normalizeTeam(saved.team, RULES_VERSION) : null;
        // 前の版の保存（技2つ）は、選んでいた技を残して4つにする。持ち物のない保存は「なし」として読む
        return current ?? normalizeTeam(parse(old), RULES_VERSION) ?? defaultTeam();
    } catch {
        return defaultTeam();
    }
}

// 新しいキーに今の編成を、旧キーには前の版の画面でも読める写しを残す。書けたら true
export function saveTeam(team) {
    let before = null;
    try {
        const copy = JSON.stringify(downgradeTeam(team, COPY_VERSION));
        before = localStorage.getItem(TEAM_KEY);
        localStorage.setItem(TEAM_KEY, copy);
        localStorage.setItem(TEAM_KEY5, JSON.stringify({ team, copy }));
        return true;
    } catch {
        // 片方だけ書けると、前の版向けの写しを読んでしまうので、旧キーを戻して前の編成を残す
        try {
            if (before !== null) localStorage.setItem(TEAM_KEY, before);
        } catch { /* 戻せなくても遊べる */ }
        return false; // 保存できない環境でも遊べるようにする
    }
}

export const TEAM_KEYS = [TEAM_KEY, TEAM_KEY5];

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const tidy = (team) => normalizeTeam(team, RULES_VERSION) ?? team;

// base から mine への自分の変更だけを、ほかのタブが保存した theirs に当てる。
// ポケモンは種類で見分け、技・ルール・持ち物は項目ごと、並びは自分が替えたときだけ移す。同じ項目は自分の側
export function mergeTeam(base, mine, theirs) {
    const [was, now, other] = [base, mine, theirs].map(tidy);
    if (same(was, other)) return now;
    if (same(was, now)) return other;
    const find = (team, id) => team.find(t => t.id === id);
    let result = other.map(t => ({ ...t }));

    // 自分が入れ替えたポケモン
    const gone = was.filter(t => !find(now, t.id));
    now.forEach((t, i) => {
        if (find(was, t.id)) return;
        const old = gone.includes(was[i]) ? was[i] : gone[0];
        gone.splice(gone.indexOf(old), 1);
        let at = result.findIndex(r => r.id === t.id);
        if (at < 0) at = result.findIndex(r => r.id === old?.id);
        if (at < 0) at = result.findIndex(r => !find(was, r.id) && !find(now, r.id));
        result[at < 0 ? i : at] = { ...t };
    });

    // 自分が直した項目（相手が外したポケモンは、戻さない）
    const mineItems = new Set();
    for (const t of now) {
        const before = find(was, t.id);
        const at = result.findIndex(r => r.id === t.id);
        if (at < 0) continue;
        for (const k of ['moves', 'rules', 'item']) {
            if (before && same(before[k], t[k])) continue;
            result[at] = { ...result[at], [k]: t[k] };
            if (k === 'item' && t.item) mineItems.add(t.id);
        }
    }

    // 自分が並びを替えたときだけ、自分の順にする
    if (was.some((t, i) => now.some((n, j) => n.id === t.id && j !== i))) {
        const slots = Array(result.length).fill(null);
        const rest = [];
        for (const r of result) {
            const j = now.findIndex(t => t.id === r.id);
            if (j >= 0) slots[j] = r;
            else rest.push(r);
        }
        result = slots.map(r => r ?? rest.shift());
    }

    // 持ち物は1チームに1つ。重なったら、自分が持たせた方を残す
    result = result.map(r => (r.item && !mineItems.has(r.id) && result.some(o => o !== r && o.item === r.item && mineItems.has(o.id)) ? { ...r, item: null } : r));
    return normalizeTeam(result, RULES_VERSION) ?? now;
}

// 編成を書く道はここだけ。直前に読み直してから当てる
export function createTeamStore() {
    let unsaved = []; // 書けなかった変更
    const read = () => unsaved.reduce((team, apply) => apply(team), loadTeam());
    const write = (apply) => {
        const team = apply(read());
        const ok = saveTeam(team);
        unsaved = ok ? [] : [...unsaved, apply];
        return { team, ok };
    };
    return {
        read,
        // 一部を直す（base は直す前にこのタブが見ていた編成）
        change: (base, mine) => write((now) => mergeTeam(base, mine, now)),
        // 編成を丸ごと入れる
        replace: (team) => write(() => team)
    };
}
