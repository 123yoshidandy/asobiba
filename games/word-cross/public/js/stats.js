/**
 * 遊び方と大きさごとの記録（DOM に触れない）
 *   { '遊び方:大きさ': { solved（解いた数）, best（ヒントなしで解いた最短の秒。0 はまだない） } }
 */

import { MODES, LEVELS } from './game.js';

const count = (value) => (Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0);
const keyOf = (mode, level) => `${mode}:${level}`;
const RECENT = 3;   // 直前の何問の言葉を避けるか

export function normalizeStats(raw) {
    const stats = {};
    for (const mode of MODES) {
        for (const level of LEVELS) {
            const entry = raw?.[keyOf(mode, level)];
            stats[keyOf(mode, level)] = { solved: count(entry?.solved), best: count(entry?.best) };
        }
    }
    return stats;
}

export const formatTime = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

export function recordSolve(stats, state) {
    const entry = stats[keyOf(state.mode, state.level)];
    entry.solved++;
    const seconds = Math.max(1, state.seconds);
    const best = state.hints === 0 && (!entry.best || seconds < entry.best);
    if (best) entry.best = seconds;
    return { best };
}

export function recordText(stats, mode, level) {
    const { solved, best } = stats[keyOf(mode, level)];
    if (!solved) return 'まだ記録がありません';
    return `解いた数 ${solved}${best ? `・最短 ${formatTime(best)}` : ''}`;
}

export const normalizeRecent = (raw) => (Array.isArray(raw) ? raw.filter(Array.isArray).slice(-RECENT) : []);
export const addRecent = (recent, puzzle) => [...recent, puzzle.words.map((w) => w.word)].slice(-RECENT);
