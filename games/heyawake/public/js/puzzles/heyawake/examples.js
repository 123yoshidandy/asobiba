/**
 * 遊び方の図（ルールの例。形は puzzle-kit の registry.js の先頭のコメント）
 * 5×5 の盤で、部屋の数字・黒の隣りあい・白のつながり・白い直線が部屋をつらぬくこと・完成を見せる
 * 盤は5つの部屋（左上 1・右上 2・左下 2・中ほどの1行 1・右下は数字なし）。答えは例の最後の図
 */

const SIZE = [176, 176];
const PUZZLE = {
    size: 5,
    rooms: [
        { r: 0, c: 0, h: 2, w: 2, n: 1 },
        { r: 0, c: 2, h: 2, w: 3, n: 2 },
        { r: 2, c: 0, h: 3, w: 2, n: 2 },
        { r: 2, c: 2, h: 1, w: 3, n: 1 },
        { r: 3, c: 2, h: 2, w: 3, n: null }
    ]
};

// 黒にするマスの番号の配列から状態を作る
const board = (blacks) => ({ puzzle: PUZZLE, state: { marks: Array.from({ length: 25 }, (_, i) => (blacks.includes(i) ? 1 : 0)) } });

export default [
    {
        ...board([0, 6]), size: SIZE, rule: 1, verdict: 'ng', highlight: [0, 6],
        caption: '左上の部屋の数字は 1 ですが、黒が2つあります。数字の数だけ塗ります（多くても少なくてもいけません）。'
    },
    {
        ...board([0, 7, 9]), size: SIZE, rule: 1, verdict: 'ok',
        caption: '1 と 2 の部屋に、数字の数だけ黒を塗りました。数字のない部屋（右下）は、何個塗ってもかまいません（0個でも）。'
    },
    {
        ...board([7, 8]), size: SIZE, rule: 2, verdict: 'ng',
        caption: '黒を縦か横にくっつけてはいけません。となりあった黒には「！」が付きます（斜めなら大丈夫です）。'
    },
    {
        ...board([0, 7, 9, 13, 15, 21, 23]), size: SIZE, rule: 3, verdict: 'ng', highlight: [20],
        caption: '左下すみの白は、黒に囲まれて、ほかの白とつながっていません。白は全部つながっていなければいけません。'
    },
    {
        ...board([0, 2, 9, 10, 13, 16]), size: SIZE, rule: 4, verdict: 'ng', highlight: [7, 12, 17, 22],
        caption: '光っている白の列は、上の部屋・まん中の部屋・下の部屋の3つをつらぬいています。白い直線は、2つの部屋までです。'
    },
    {
        ...board([0, 7, 9, 10, 13, 16, 23]), size: SIZE, rule: 5, verdict: 'ok', solved: true,
        caption: '4つの決まりが全部守れて、完成です。'
    }
];
