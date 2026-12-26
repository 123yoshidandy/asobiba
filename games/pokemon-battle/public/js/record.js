/**
 * 記録：ジムの相手ごとに、最後に勝った編成を残す（星・解いた問題・連勝は、それぞれの保存をそのまま読む）
 */

import { normalizeTeam } from './game.js';
import { RULES_VERSION } from './data.js';
import { GYMS } from './gym.js';
import { loadJson, saveJson } from './safe-storage.js';

export const GYM_TEAMS_KEY = 'pokemon-battle.gym-teams';

function loadRaw() {
    const saved = loadJson(GYM_TEAMS_KEY, {});
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
}

// 勝った対戦の記録から、自分（席0）の編成を残す
export function saveWin(gym, commands) {
    const sent = commands.find(c => c.seat === 0 && c.command?.type === 'team');
    if (sent) saveJson(GYM_TEAMS_KEY, { ...loadRaw(), [gym]: sent.command.team });
}

// { ジムの番号: 編成 }。残っていても今は使えない編成（壊れた値・今はない技など）は false
export function loadWins() {
    const saved = loadRaw();
    const out = {};
    for (const { id } of GYMS) {
        if (!Object.hasOwn(saved, id)) continue;
        try {
            out[id] = normalizeTeam(saved[id], RULES_VERSION) ?? false;
        } catch {
            out[id] = false;
        }
    }
    return out;
}
