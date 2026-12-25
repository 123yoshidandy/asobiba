/**
 * 遊んだ記録（端末に保存する。DOM に触れない）
 *
 * stats：{ played, marathon: { played, bestScore, bestLines }, sprint: { played, cleared, bestFrames }, ultra: { played, bestScore, bestLines } }
 *   マラソン・2分アタックは得点が高いほど、40列ランは 40 列を消したタイム（フレーム。60 で 1 秒）が短いほどよい
 * 遊び方（5 マス・見えない）を変えたゲームは、variants['penta'・'invisible'・'penta-invisible'] に、同じ形で分けて残す（遊んだときだけ作る）
 * 協力は variants['coop-two'・'coop-cpu']（2人・CPU と）
 * CPU との対戦は versus[強さ] に { played, won, lost }（遊んだときだけ作る。引き分けは played だけ）
 * 1ゲームは、終わりまで遊んだとき（出口がふさがれた・40 列を消した・2 分が経った。途中でやめたものは数えない）
 */

import { FPS, SPRINT_LINES, variantKey } from './game.js';

const VARIANT_KEYS = ['penta', 'invisible', 'penta-invisible', 'coop-two', 'coop-cpu'];
const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

const count = (value) => (Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0);

export const emptyStats = () => ({
    played: 0,
    marathon: { played: 0, bestScore: 0, bestLines: 0 },
    sprint: { played: 0, cleared: 0, bestFrames: 0 },
    ultra: { played: 0, bestScore: 0, bestLines: 0 }
});

// 保存から読んだ値を、決まった形にそろえる（壊れた値でも投げない）
export function normalizeStats(raw) {
    if (!raw || typeof raw !== 'object') return emptyStats();
    const stats = { played: count(raw.played), ...normalizeModes(raw) };
    for (const key of VARIANT_KEYS) {
        const slot = raw.variants?.[key];
        if (slot && typeof slot === 'object') (stats.variants ??= {})[key] = normalizeModes(slot);
    }
    for (const level of Object.keys(LEVELS)) {
        const slot = raw.versus?.[level];
        if (slot && typeof slot === 'object') (stats.versus ??= {})[level] = { played: count(slot.played), won: count(slot.won), lost: count(slot.lost) };
    }
    return stats;
}

function normalizeModes(raw) {
    const marathon = raw.marathon ?? {};
    const sprint = raw.sprint ?? {};
    const ultra = raw.ultra ?? {};
    return {
        marathon: { played: count(marathon.played), bestScore: count(marathon.bestScore), bestLines: count(marathon.bestLines) },
        sprint: { played: count(sprint.played), cleared: count(sprint.cleared), bestFrames: count(sprint.bestFrames) },
        ultra: { played: count(ultra.played), bestScore: count(ultra.bestScore), bestLines: count(ultra.bestLines) }
    };
}

/**
 * 1ゲームが終わった（result は game.js の summary）。返り値：{ best }（そのモードの最高を更新したか）
 * 40 列ランは、40 列を消したときだけタイムを残す（消せなかった回は回数だけ）。得点 0・消した列 0 のゲームは、最高を更新しない
 */
export function recordGame(stats, result) {
    if (result.versus) {
        const slot = ((stats.versus ??= {})[result.versus] ??= { played: 0, won: 0, lost: 0 });
        stats.played++;
        slot.played++;
        if (result.won) slot.won++;
        else if (!result.draw) slot.lost++;
        return { best: false };
    }
    if (!stats[result.mode]) return { best: false };
    const key = variantKey(result);
    if (key) {
        stats.variants ??= {};
        stats.variants[key] ??= normalizeModes({});
    }
    const mode = (key ? stats.variants[key] : stats)[result.mode];
    stats.played++;
    mode.played++;
    let best = false;
    if (result.mode === 'sprint') {
        if (result.cleared) {
            mode.cleared++;
            const frames = count(result.frames);
            if (frames > 0 && (mode.bestFrames === 0 || frames < mode.bestFrames)) { mode.bestFrames = frames; best = true; }
        }
        return { best };
    }
    const score = count(result.score);
    if (score > mode.bestScore) { mode.bestScore = score; best = true; }
    mode.bestLines = Math.max(mode.bestLines, count(result.lines));
    return { best };
}

// 結果の窓の見出し（result は game.js の summary。best はそのモードの最高を更新したか）
export function resultTitle(result, best) {
    if (result.mode === 'sprint') return result.cleared ? (best ? '最速の新記録！' : 'クリア！') : `${SPRINT_LINES} 列に届きませんでした`;
    if (result.mode === 'ultra') {
        if (result.reason !== 'time') return 'ゲームオーバー'; // 2分より前に、出口がふさがれた
        return best ? '新記録！' : 'タイムアップ';
    }
    return best ? '新記録！' : 'ゲームオーバー';
}

// 点の表示（'12,340'）
export const formatScore = (score) => Math.floor(score).toLocaleString('en-US');

// タイムの表示（フレームから '1:05.37'）
export function formatFrames(frames) {
    const hundredths = Math.floor(Math.max(0, frames) * 100 / FPS);
    const minutes = Math.floor(hundredths / 6000);
    const seconds = Math.floor((hundredths % 6000) / 100);
    return `${minutes}:${String(seconds).padStart(2, '0')}.${String(hundredths % 100).padStart(2, '0')}`;
}

// モードごとの、タイトル画面の「最高」の一言
export function bestText(stats, mode, flags = null) {
    if (flags?.versus) {
        const slot = stats.versus?.[flags.versus];
        return slot ? `CPU（${LEVELS[flags.versus]}）に ${slot.won}勝 ${slot.lost}敗` : 'まだ遊んでいません';
    }
    const key = variantKey(flags);
    const m = (key ? stats.variants?.[key] : stats)?.[mode];
    if (!m || !m.played) return 'まだ遊んでいません';
    if (mode === 'sprint') return m.bestFrames ? `最速 ${formatFrames(m.bestFrames)}` : `まだ 40 列に届いていません（${m.played}回）`;
    return `最高 ${formatScore(m.bestScore)} 点（${m.bestLines} 列）`;
}

// 時間の表示（フレームから '2:05'。端数は切り捨て）
export function formatClock(frames) {
    const total = Math.floor(Math.max(0, frames) / FPS);
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}
