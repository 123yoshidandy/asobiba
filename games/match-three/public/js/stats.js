/**
 * 遊んだ記録（端末に保存する。DOM に触れない）
 *
 * stats：{ played, score: { played, best, bestChain }, time: { played, best, bestChain }, mission: { played, cleared: [面の番号], best: { 面: 得点 } } }
 * 1ゲームは、終わりまで遊んだとき（手数を使い切った・時間が切れた・ミッションを達成した。途中でやめたものは数えない）
 */

import { SIZE, STAGE_COUNT, normalizeMode, normalizeStage } from './game.js';

const count = (value) => (Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0);

export const emptyStats = () => ({
    played: 0,
    score: { played: 0, best: 0, bestChain: 0 },
    time: { played: 0, best: 0, bestChain: 0 },
    mission: { played: 0, cleared: [], best: {} }
});

export function normalizeStats(raw) {
    const base = emptyStats();
    if (!raw || typeof raw !== 'object') return base;
    const part = (value) => ({ played: count(value?.played), best: count(value?.best), bestChain: count(value?.bestChain) });
    const cleared = Array.isArray(raw.mission?.cleared)
        ? [...new Set(raw.mission.cleared.map(Number).filter(n => Number.isInteger(n) && n >= 1 && n <= STAGE_COUNT))].sort((a, b) => a - b)
        : [];
    const best = {};
    if (raw.mission?.best && typeof raw.mission.best === 'object') {
        for (let stage = 1; stage <= STAGE_COUNT; stage++) {
            const v = count(raw.mission.best[stage]);
            if (v) best[stage] = v;
        }
    }
    return { played: count(raw.played), score: part(raw.score), time: part(raw.time), mission: { played: count(raw.mission?.played), cleared, best } };
}

// 終わったゲームの要約（記録に渡す）
export const summaryOf = (game) => ({ mode: game.mode, stage: game.stage, score: game.score, outcome: game.outcome, maxChain: game.maxChain, moves: game.moves, specials: game.specialsMade });

/**
 * 1ゲームが終わった。返り値：{ best }（最高の更新か、ミッションの初めてのクリアか）
 */
export function recordGame(stats, result) {
    const mode = stats[result.mode];
    if (!mode) return { best: false };
    stats.played++;
    mode.played++;
    let best = false;
    const score = count(result.score);
    if (result.mode === 'mission') {
        if (result.outcome === 'cleared') {
            if (!mode.cleared.includes(result.stage)) { mode.cleared.push(result.stage); mode.cleared.sort((a, b) => a - b); best = true; }
            if (score > (mode.best[result.stage] ?? 0)) mode.best[result.stage] = score;
        }
        return { best };
    }
    if (score > mode.best) { mode.best = score; best = true; }
    mode.bestChain = Math.max(mode.bestChain, count(result.maxChain));
    return { best };
}

// 次に遊べる面（クリアした最後の面の次。最初は 1）
export const unlockedStage = (stats) => Math.min(STAGE_COUNT, (stats.mission.cleared.length ? Math.max(...stats.mission.cleared) : 0) + 1);

export const formatScore = (score) => Math.floor(score).toLocaleString('en-US');

// 時間の表示（ミリ秒から '0:45'）
export function formatClock(ms) {
    const total = Math.max(0, Math.ceil(ms / 1000));
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

// モードごとの、タイトル画面の「最高」の一言
export function bestText(stats, mode, stage = 1) {
    if (mode === 'mission') {
        const m = stats.mission;
        const done = m.cleared.length;
        const best = m.best[stage];
        return `${done} / ${STAGE_COUNT} 面クリア${best ? `（${stage} 面の最高 ${formatScore(best)} 点）` : ''}`;
    }
    const m = stats[mode];
    if (!m || !m.played) return 'まだ遊んでいません';
    return `最高 ${formatScore(m.best)} 点（最大 ${m.bestChain} 連鎖）`;
}

// ---- 設定と、途中の保存（localStorage から読んだ値を、決まった形にそろえる） ----

export const normalizeSettings = (raw) => ({ mode: normalizeMode(raw?.mode), stage: normalizeStage(raw?.stage) });

// 途中の保存を、決まった形にそろえる（壊れていれば null）
export function normalizeResume(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const seed = Number(raw.seed);
    if (!Number.isInteger(seed) || seed < 0 || !Array.isArray(raw.log) || raw.log.length > 500) return null;
    const log = [];
    for (const item of raw.log) {
        if (item?.type === 'move' && [item.x1, item.y1, item.x2, item.y2].every(n => Number.isInteger(n) && n >= 0 && n < SIZE)) {
            log.push({ type: 'move', x1: item.x1, y1: item.y1, x2: item.x2, y2: item.y2, t: Number.isFinite(item.t) ? item.t : null });
        } else if (item?.type === 'end') {
            log.push({ type: 'end', t: Number.isFinite(item.t) ? item.t : null });
        } else return null;
    }
    const clock = Number.isFinite(raw.clock) && raw.clock >= 0 ? raw.clock : 0;
    return { seed, mode: normalizeMode(raw.mode), stage: normalizeStage(raw.stage), log, clock };
}

