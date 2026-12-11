/**
 * 遊び方の図（ルールの例。形は puzzle-kit の registry.js の先頭のコメント）
 * 5×5 で、数字の読み方（1つ・2つ・0）・合わない例・黒がつながらない例・2×2・完成を見せる
 * 完成の例は、シード 4（やさしい）の問題と解
 */

const SIZE = [176, 176];

// 数字を cell → 数字の配列で書き、黒（1）・印（2）を cell → 値で書いて、問題と状態を作る
function board({ clues = {}, marks = {} }) {
    return {
        puzzle: { size: 5, clues: Array.from({ length: 25 }, (_, i) => clues[i] ?? 0) },
        state: { marks: Array.from({ length: 25 }, (_, i) => marks[i] ?? 0) }
    };
}

// まん中（12）のまわり8マス：上から時計まわりに 7・8・13・18・17・16・11・6
const white = (cells) => Object.fromEntries(cells.map(c => [c, 2]));
const black = (cells) => Object.fromEntries(cells.map(c => [c, 1]));

// 完成の例（シード 4・やさしい）
const SOLVED_CLUES = { 1: [3], 2: [1, 1], 3: [1], 4: [1], 9: [3], 10: [3], 16: [4], 18: [7], 20: [0], 23: [2, 2] };
const SOLVED_BLACK = [0, 5, 6, 8, 11, 12, 13, 14, 17, 19, 22, 24];

export default [
    {
        ...board({ clues: { 12: [3], 24: [1] }, marks: { ...black([7, 8, 13]), ...white([18, 17, 16, 11, 6]) } }),
        size: SIZE, rule: 1, verdict: 'ok', highlight: [12],
        caption: 'まん中の 3 のまわりの8マスを、ぐるりと1周します。黒が3マス続いているので、3 と合っています。'
    },
    {
        ...board({ clues: { 12: [1, 3], 24: [1] }, marks: { ...black([7, 13, 18, 17]), ...white([8, 16, 11, 6]) } }),
        size: SIZE, rule: 1, verdict: 'ok', highlight: [12],
        caption: '数字が 1 と 3 の2つなら、黒のまとまりも「1マス」と「3マス」の2つです。まとまりの間には白が入ります。順番は自由です。'
    },
    {
        ...board({ clues: { 12: [1, 3] }, marks: { ...black([7, 8, 13, 18]), ...white([17, 16, 11, 6]) } }),
        size: SIZE, rule: 1, verdict: 'ng',
        caption: '1 と 3 のはずが、黒が4マス続いて、1つのまとまりになっています。まとまりを分けるには、間に白が要ります。'
    },
    {
        ...board({ clues: { 12: [0], 24: [1] }, marks: white([7, 8, 13, 18, 17, 16, 11, 6]) }),
        size: SIZE, rule: 1, verdict: 'ok', highlight: [12],
        caption: '0 は、まわりの8マスに、黒が1つもないという意味です。'
    },
    {
        ...board({ marks: { ...black([0, 5, 4, 9]), ...white([2, 7, 12, 17, 22]) } }),
        size: SIZE, rule: 2, verdict: 'ng',
        caption: '黒が、左と右の2つに分かれています。黒は、全部が縦横につながって、1つのかたまりにならなければいけません。'
    },
    {
        ...board({ marks: black([6, 7, 11, 12]) }),
        size: SIZE, rule: 3, verdict: 'ng',
        caption: '黒が、縦横2×2の四角になってはいけません。四角になった黒には「！」が付きます。'
    },
    {
        ...board({ clues: SOLVED_CLUES, marks: black(SOLVED_BLACK) }),
        size: SIZE, rule: 4, verdict: 'ok', solved: true,
        caption: 'どの数字も、まわりの黒の並びが合い、黒が全部つながり、2×2もなければ完成です。'
    }
];
