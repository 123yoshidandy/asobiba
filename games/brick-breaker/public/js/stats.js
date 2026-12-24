/**
 * 遊んだ記録（端末に保存する。DOM に触れない）
 *
 * stats：{ played, easy: { played, won, bestScore, bestStage }, normal: {…}, hard: {…} }
 *   bestScore：最高の得点（ステージ 1 から始めた遊びだけを数える。途中のステージから始めた遊びは、得点を比べられないので数えない）
 *   bestStage：クリアしたステージの最高（0〜3。どのステージから始めても、そこまでクリアした数）
 *   won：全ステージをクリアした回数
 * 1回は、ライフがなくなるか、全ステージをクリアするまで（途中でやめたものは数えない）
 * ただし bestStage だけは、ステージをクリアした時点で残す（recordStage。途中でやめても、次のステージを選べる）
 */

import { DIFFICULTY_IDS, STAGES } from './game.js';

const count = (value) => (Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0);

const emptyLevel = () => ({ played: 0, won: 0, bestScore: 0, bestStage: 0 });

export const emptyStats = () => ({ played: 0, easy: emptyLevel(), normal: emptyLevel(), hard: emptyLevel() });

// 保存から読んだ値を、決まった形にそろえる（壊れた値でも投げない）
export function normalizeStats(raw) {
    const base = emptyStats();
    if (!raw || typeof raw !== 'object') return base;
    base.played = count(raw.played);
    for (const id of DIFFICULTY_IDS) {
        const level = raw[id] && typeof raw[id] === 'object' ? raw[id] : {};
        base[id] = {
            played: count(level.played),
            won: count(level.won),
            bestScore: count(level.bestScore),
            bestStage: Math.min(STAGES, count(level.bestStage))
        };
    }
    return base;
}

// ステージをクリアした（reached：クリアしたステージの番号）。到達したステージだけを残し、回数と得点は数えない。返り値：増えたか
export function recordStage(stats, difficulty, reached) {
    const level = stats[difficulty];
    const stage = Math.min(STAGES, count(reached));
    if (!level || stage <= level.bestStage) return false;
    level.bestStage = stage;
    return true;
}

/**
 * 1回が終わった（result は game.js の summary）。返り値：{ best }（その難しさの最高得点を更新したか）
 */
export function recordGame(stats, result) {
    const level = stats[result.difficulty];
    if (!level) return { best: false };
    stats.played++;
    level.played++;
    if (result.won) level.won++;
    level.bestStage = Math.max(level.bestStage, Math.min(STAGES, count(result.reached)));
    let best = false;
    const score = count(result.score);
    if (result.startStage === 1 && score > level.bestScore) {
        level.bestScore = score;
        best = true;
    }
    return { best };
}

// 次に始められるステージの数（クリアした次まで。最大は全ステージ）
export const unlockedStages = (stats, difficulty) => Math.min(STAGES, (stats[difficulty]?.bestStage ?? 0) + 1);

// 点の表示（'12,340'）
export const formatScore = (score) => Math.floor(score).toLocaleString('en-US');

// 時間の表示（フレームから '1:05'）
export function formatClock(frames) {
    const total = Math.floor(Math.max(0, frames) / 60);
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

// 難しさごとの、タイトル画面の「最高」の一言
export function bestText(stats, difficulty) {
    const level = stats[difficulty];
    if (!level || (!level.played && !level.bestStage)) return 'まだ遊んでいません';
    const stage = level.won ? `ぜんぶクリア ${level.won} 回` : `ステージ ${level.bestStage} まで`;
    return level.bestScore ? `最高 ${formatScore(level.bestScore)} 点・${stage}` : stage;
}
