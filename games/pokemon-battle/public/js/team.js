/**
 * 自分の編成（手持ち6体・技・戦術ルール）の保存と読み込み
 * 壊れた保存や古い形は、最初の編成に戻す
 */

import { DEFAULT_TEAM, DEFAULT_RULES2, SPECIES, RULES_VERSION } from './data.js';
import { normalizeTeam } from './game.js';
import { pickItems } from './traits.js';

const TEAM_KEY = 'pokemon-battle.team';

// はじめの編成だけ、当たりやすい技を持たせる
const MOVES_OF = { pikachu: ['thunderbolt', 'wildcharge', 'irontail', 'thunderwave'] };
export const defaultTeam = () => {
    const items = pickItems(DEFAULT_TEAM.map(t => t.id));
    return DEFAULT_TEAM.map((t, n) => ({ id: t.id, moves: [...(MOVES_OF[t.id] ?? SPECIES[t.id].set)], rules: DEFAULT_RULES2.map(r => ({ ...r })), item: items[n] }));
};

export function loadTeam() {
    try {
        // 前の版の保存（技2つ）は、選んでいた技を残して4つにする。持ち物のない保存は「なし」として読む
        return normalizeTeam(JSON.parse(localStorage.getItem(TEAM_KEY) ?? 'null'), RULES_VERSION) ?? defaultTeam();
    } catch {
        return defaultTeam();
    }
}

export function saveTeam(team) {
    try {
        localStorage.setItem(TEAM_KEY, JSON.stringify(team));
    } catch { /* 保存できない環境でも遊べるようにする */ }
}
