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

// 新しいキーに今の編成を、旧キーには前の版の画面でも読める写しを残す
export function saveTeam(team) {
    try {
        const copy = JSON.stringify(downgradeTeam(team, COPY_VERSION));
        localStorage.setItem(TEAM_KEY, copy);
        localStorage.setItem(TEAM_KEY5, JSON.stringify({ team, copy }));
    } catch { /* 保存できない環境でも遊べるようにする */ }
}
