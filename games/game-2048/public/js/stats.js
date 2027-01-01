/**
 * 遊んだ記録（端末に保存する。DOM に触れない）
 *
 * stats：{ <難しさ>: { played（終わりまで遊んだ数）, won（目標を作った数）, bestScore（最高の得点）, bestTile（最大のタイル） } }
 * ほかの遊び方の記録は、'three-<難しさ>' のように、遊び方の名前を付けて分ける
 * ベストは、ヒントも「1手戻す」も使わずに遊んだゲームだけで比べる
 * 得点とタイルは、動かすたびに更新する（途中でやめても、そこまでの記録は残る）。回数は、終わったときに数える
 * 詰んだ負けは「1手戻す」で続けられる間は数えず、端末に控えて、戻せなくなったときに数える（createRecorder）
 */

import { LEVEL_IDS, VARIANTS, normalizeLevel, normalizeVariant } from './game.js';

// 記録を分ける名前（2048 は難しさの名前のまま）
export const statsKey = (level, variant) => (normalizeVariant(variant) === 'classic' ? normalizeLevel(level) : `${variant}-${normalizeLevel(level)}`);
// その難しさ・遊び方の記録（「3の倍数」の欄は、遊んだときに作る）
export const statsRow = (stats, level, variant) => (stats[statsKey(level, variant)] ??= emptyRow());

const emptyRow = () => ({ played: 0, won: 0, bestScore: 0, bestTile: 0 });
export const emptyStats = () => Object.fromEntries(LEVEL_IDS.map(level => [level, emptyRow()]));

const count = (value) => (Number.isInteger(value) && value >= 0 ? value : 0);

// 保存から読んだ値を、決まった形にそろえる（壊れた値でも投げない）
export function normalizeStats(raw) {
    const stats = emptyStats();
    if (!raw || typeof raw !== 'object') return stats;
    for (const level of Object.keys(VARIANTS).flatMap(variant => LEVEL_IDS.map(id => statsKey(id, variant)))) {
        const row = raw[level];
        if (!row || typeof row !== 'object') continue;
        stats[level] = { played: count(row.played), won: count(row.won), bestScore: count(row.bestScore), bestTile: count(row.bestTile) };
    }
    return stats;
}

/**
 * 動かしたあとの得点・最大のタイルを、ベストと比べる
 * assisted：ヒントか「1手戻す」を使った。返り値：{ score, tile }（それぞれ更新したか）
 */
export function recordProgress(stats, level, { score, tile, assisted = false, variant }) {
    const row = statsRow(stats, level, variant);
    const updated = { score: false, tile: false };
    if (assisted) return updated;
    if (score > row.bestScore) { row.bestScore = score; updated.score = true; }
    if (tile > row.bestTile) { row.bestTile = tile; updated.tile = true; }
    return updated;
}

// 1ゲームが終わった（won：目標を作ったか）
export function recordGame(stats, level, { won, variant }) {
    const row = statsRow(stats, level, variant);
    row.played++;
    if (won) row.won++;
}

/**
 * 1ゲームの勝ち負けを数える。load・save は端末の保存、report({ seed, level, variant, won }) は成績の送り先
 * 控え（'pending'）は端末に残すので、閉じても抜けない。数える前に消すので、二重にもならない
 */
// fresh・keep：ほかのタブの分を消さないように、足す直前に読み直して書く（渡さなければ stats に足して書く）
export function createRecorder({ stats, load, save, report, fresh = () => stats, keep = () => save('stats', stats) }) {
    // 2048 の控えは、今までの形（variant を持たない）
    const kind = (variant) => (normalizeVariant(variant) === 'classic' ? {} : { variant });
    const record = ({ seed, level, variant }, won) => {
        recordGame(fresh(), level, { won, variant });
        keep();
        report({ seed, level, ...kind(variant), won });
    };
    return {
        win(game) { save('pending', null); record(game, true); },
        // 詰んだ：まだ数えない
        hold({ seed, level, variant }) { save('pending', { seed, level, ...kind(variant) }); },
        // 「1手戻す」で続きに戻った
        cancel() { save('pending', null); },
        // もう戻せない（新しいゲーム・タイトルへ戻る・開き直し）：控えがあれば負けに数える
        settle() {
            const pending = load('pending');
            if (!pending) return;
            save('pending', null);
            if (Number.isInteger(pending.seed)) record(pending, false);
        }
    };
}

// 得点の表示（3桁ごとに区切る）
export const formatScore = (n) => Number(n).toLocaleString('en-US');
