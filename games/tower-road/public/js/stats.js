/**
 * 面と難しさごとの最高記録（端末に保存する。DOM に触れない）
 *   { '面:難しさ': { played, wave（守りきった波の数の最高）, lives（クリアしたときの残り体力の最高） } }
 */

import { MAPS } from './maps.js';
import { DIFFICULTIES, WAVE_COUNT } from './game.js';

const count = (value) => (Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0);
export const recordKey = (map, level) => `${map}:${level}`;

export function normalizeStats(raw) {
    const stats = {};
    for (const { id } of MAPS) {
        for (const level of DIFFICULTIES) {
            const key = recordKey(id, level);
            const entry = raw?.[key];
            stats[key] = { played: count(entry?.played), wave: Math.min(WAVE_COUNT, count(entry?.wave)), lives: count(entry?.lives) };
        }
    }
    return stats;
}

// 終わったゲームを記録する。戻り値：{ best }（記録を更新した）
export function recordGame(stats, state) {
    const entry = stats[recordKey(state.map, state.level)];
    if (!entry) return { best: false };
    entry.played++;
    let best = false;
    if (state.wave > entry.wave) { entry.wave = state.wave; best = true; }
    if (state.phase === 'won' && state.lives > entry.lives) { entry.lives = state.lives; best = true; }
    return { best };
}

export function bestText(stats, map, level) {
    const entry = stats[recordKey(map, level)];
    if (!entry?.played) return 'まだ記録がありません';
    if (entry.lives > 0) return `最高：クリア（残り体力 ${entry.lives}）`;
    return `最高：${entry.wave} 波まで守った`;
}
