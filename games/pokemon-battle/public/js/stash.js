/**
 * 編成の控え：3枠。今の編成の保存とは別のキーに持つ
 */

import { normalizeTeam } from './game.js';
import { RULES_VERSION } from './data.js';
import { loadJson, saveJson } from './safe-storage.js';

export const STASH_KEY = 'pokemon-battle.team-stash';
export const STASH_SLOTS = 3;

function loadRaw() {
    const slots = loadJson(STASH_KEY, null)?.slots;
    return Array.from({ length: STASH_SLOTS }, (_, i) => (Array.isArray(slots) ? slots[i] ?? null : null));
}

// 枠ごとの編成。空の枠と、壊れた値・今は使えない編成は null
export function loadStash() {
    return loadRaw().map((team) => {
        try {
            return normalizeTeam(team, RULES_VERSION);
        } catch {
            return null;
        }
    });
}

// 枠 at に入れる。保存できたら true
export function putStash(at, team) {
    const slots = loadRaw();
    slots[at] = team;
    return saveJson(STASH_KEY, { v: 1, slots });
}

// 編成を残しておける枠：{ at, had }。had は、同じ編成がもう入っているとき。空きがなければ null
// 読めない値の枠は、空きとみなさない（だまって上書きしないため）
export function keepSpot(team) {
    const key = JSON.stringify(normalizeTeam(team, RULES_VERSION));
    const same = loadStash().findIndex(t => t && JSON.stringify(t) === key);
    if (same >= 0) return { at: same, had: true };
    const at = loadRaw().indexOf(null);
    return at >= 0 ? { at, had: false } : null;
}
