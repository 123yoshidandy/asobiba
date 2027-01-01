/**
 * 置ける場所がなくて自分の番が飛んだことの知らせ（画面だけ。記録の形は変えず、ビューの記録を読む）
 */

const SKIP_END = 'は置ける場所がなかった'; // game.js の advance が残す記録の文の終わり

export const isMySkip = (line, you) => you !== null && line.seat === you && line.text.endsWith(SKIP_END);

// 記録の通し番号が from 以降の、自分が飛ばされた回数。オンラインでつなぎ直すと logs が途中からになるので、logCount から数える
export function countNewSkips(view, from) {
    const offset = view.logCount - view.logs.length;
    return view.logs.filter((line, i) => offset + i >= from && isMySkip(line, view.you)).length;
}

export const skipText = (count) => `置ける場所がないので、あなたの番を飛ばしました${count > 1 ? `（${count}回）` : ''}`;
