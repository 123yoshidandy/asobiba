/**
 * 記録：ジムの相手ごとに、最後に勝った編成を残す（星・解いた問題・連勝は、それぞれの保存をそのまま読む）
 */

import { normalizeTeam } from './game.js';
import { RULES_VERSION } from './data.js';
import { GYMS } from './gym.js';
import { loadJson, saveJson } from './safe-storage.js';

export const GYM_TEAMS_KEY = 'pokemon-battle.gym-teams';
export const BIND_TEAMS_KEY = 'pokemon-battle.gym-bind-teams'; // しばりを守って勝った編成
export const RULE_WINS_KEY = 'pokemon-battle.gym-rule-wins';

// 手で動かした手がないか。おまかせ・全員おまかせ・AUTO は { type: 'auto' }、「フェイズを終える」は { type: 'end' } で残る
export const isRuleOnly = (commands, seat = 0) => !commands.some(c => c.seat === seat && c.command?.type === 'act');

// おまかせ勝ちの印が付いた相手の id の列（保存の名前は、前の呼び方のまま）。壊れた値・いない id は、ないものとして読む
export function loadRuleWins() {
    const done = loadJson(RULE_WINS_KEY, null)?.done;
    return Array.isArray(done) ? GYMS.filter(g => done.includes(g.id)).map(g => g.id) : [];
}

export function saveRuleWin(gym) {
    const done = loadRuleWins();
    if (!done.includes(gym)) saveJson(RULE_WINS_KEY, { v: 1, done: [...done, gym] });
}

function loadRaw(key) {
    const saved = loadJson(key, {});
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
}

// 勝った対戦の記録から、自分（席0）の編成を残す
export function saveWin(gym, commands, key = GYM_TEAMS_KEY) {
    const sent = commands.find(c => c.seat === 0 && c.command?.type === 'team');
    if (sent) saveJson(key, { ...loadRaw(key), [gym]: sent.command.team });
}

// { ジムの番号: 編成 }。残っていても今は使えない編成（壊れた値・今はない技など）は false
export function loadWins(key = GYM_TEAMS_KEY) {
    const saved = loadRaw(key);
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

// 2つの編成（loadWins で形をそろえたもの）が、同じ中身か
export const sameWin = (a, b) => !!a && !!b && JSON.stringify(a) === JSON.stringify(b);
