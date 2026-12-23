/**
 * 画面の案内に使う小さな関数（DOM に依存しない。公開の情報だけを使う）
 */

// 置く段階の今の中身。これが替わった直後は、同じ所に出るボタンの二度押しを受け付けない
export const placingKey = (view) => ((view.phase === 'place' || view.phase === 'final') && view.toPlace.length
    ? `${view.phase}:${view.toPlace.join()}` : '');

// 直前の、ほかの人の出来事（記録の最後の行が自分のものなら、出さない）
export function lastMove(logs, myName) {
    const line = logs.at(-1) ?? '';
    return line.startsWith(`${myName}が`) ? '' : line;
}

// その回までの合計の点
export const totalThrough = (rounds, round) => rounds.slice(0, round + 1).reduce((sum, r) => sum + r.total, 0);
