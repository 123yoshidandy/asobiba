/**
 * 画面の案内に使う小さな関数（DOM に依存しない。公開の情報だけを使う）
 */

// 置く段階の今の中身。これが替わった直後は、同じ所に出るボタンの二度押しを受け付けない
export const placingKey = (view) => ((view.phase === 'place' || view.phase === 'final') && view.toPlace.length
    ? `${view.phase}:${view.toPlace.join()}` : '');

// 自分の前の手より後の相手の手（多くても max 行）。自分の名前が出る行は、ほかの行に押し出されないようにする
export function sinceMine(logs, me, max) {
    const mineAt = me ? logs.findLastIndex(text => ['が', 'は', '：'].some(mark => text.startsWith(me + mark))) : -1;
    return logs.slice(mineAt + 1)
        .map((text, i) => ({ text, i, about: !!me && text.includes(me) }))
        .sort((a, b) => b.about - a.about || b.i - a.i)
        .slice(0, Math.max(1, max))
        .sort((a, b) => a.i - b.i)
        .map(line => line.text);
}

// その回までの合計の点
export const totalThrough = (rounds, round) => rounds.slice(0, round + 1).reduce((sum, r) => sum + r.total, 0);
