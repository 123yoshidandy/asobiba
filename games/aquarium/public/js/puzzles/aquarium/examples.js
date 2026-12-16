/**
 * 遊び方の図（ルールの例。形は puzzle-kit の registry.js の先頭のコメント）
 * 4×4・水槽4つ。水は下からたまる・水面は同じ行で同じ・行の数・まちがい（超えた）・足りない・完成を見せる
 * 水槽（番号は左上から）：0 左上（上から1〜2行目）・1 右（4行分の縦長）・2 中央（2〜3行目）・3 左下（3〜4行目）
 * 答え（水の量）：[1, 2, 2, 1]
 */

const SIZE = [176, 176];
const PUZZLE = {
    size: 4,
    regions: [0, 0, 1, 1, 0, 2, 2, 1, 3, 2, 2, 1, 3, 3, 3, 1],
    rows: [0, 3, 3, 4],
    cols: [2, 3, 3, 2]
};

const board = (levels) => ({ puzzle: PUZZLE, state: { levels } });

export default [
    {
        ...board([0, 0, 0, 1]), size: SIZE, rule: 0, verdict: 'ok', highlight: [12, 13, 14],
        caption: '水は下からたまります。左下の水槽には、いちばん下の行だけ水が入っています（太い線が水槽の境目です）。'
    },
    {
        ...board([0, 0, 1, 0]), size: SIZE, rule: 1, verdict: 'ok', highlight: [9, 10],
        caption: '中央の水槽の水面は、3行目です。同じ行のマスは、2つとも水が入ります。水面より上のマスには水が入りません。'
    },
    {
        ...board([1, 0, 2, 0]), size: SIZE, rule: 2, verdict: 'ok', highlight: [4, 5, 6],
        caption: '2行目の数字は 3。左上の水槽の水（1マス）と、中央の水槽の水（2マス）を合わせて、水が入るマスが3つで、ちょうどです。数字の下に線が出ます。'
    },
    {
        ...board([2, 0, 0, 0]), size: SIZE, rule: 2, verdict: 'ng',
        caption: '1行目の数字は 0 なのに、左上の水槽に水を2段入れると、1行目にも水が入ってしまいます。超えた行や列の水のマスには「！」が付きます。'
    },
    {
        ...board([1, 2, 2, 0]), size: SIZE, rule: 3, verdict: 'ng',
        caption: '水槽の水が決まっても、4行目の数字は 4 なのに、水が入っているのは 1 マスだけです。足りないので、まだ完成ではありません。'
    },
    {
        ...board([1, 2, 2, 1]), size: SIZE, rule: 3, verdict: 'ok', solved: true,
        caption: 'どの行も、どの列も、数字に合えば完成です。'
    }
];
