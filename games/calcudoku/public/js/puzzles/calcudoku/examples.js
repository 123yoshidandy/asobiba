/**
 * 遊び方の図（ルールの例。形は puzzle-kit の registry.js の先頭のコメント）
 * 4×4 の盤で、行・列の重なり・合計のまちがい・引き算と割り算・1マスの枠・完成を見せる
 * 答え（1行ずつ）：1234 / 3412 / 2143 / 4321
 */

const SIZE = [176, 176];
const ANSWER = [
    1, 2, 3, 4,
    3, 4, 1, 2,
    2, 1, 4, 3,
    4, 3, 2, 1
];
// 枠（同じ文字が同じ枠）と、その演算
const LAYOUT = [
    'AABC',
    'DEBC',
    'DEFF',
    'GGHI'
].join('');
const OP = { A: '+', B: '−', C: '÷', D: '+', E: '×', F: '−', G: '+', H: '=', I: '=' };
const GROUPS = {};
[...LAYOUT].forEach((ch, cell) => { (GROUPS[ch] ??= []).push(cell); });
const CAGES = Object.entries(GROUPS).map(([ch, cells]) => {
    const values = cells.map(c => ANSWER[c]);
    const hi = Math.max(...values);
    const lo = Math.min(...values);
    const op = OP[ch];
    const target = op === '=' ? values[0] : op === '+' ? values.reduce((s, v) => s + v, 0) : op === '×' ? values.reduce((s, v) => s * v, 1) : op === '−' ? hi - lo : hi / lo;
    return { cells, op, target };
});

// 数字（cell: 数字）から、問題と状態を作る
function board(values = {}) {
    const fill = Array.from({ length: 16 }, (_, i) => values[i] ?? 0);
    return {
        puzzle: { size: 4, cages: CAGES.map(c => ({ cells: c.cells.slice(), op: c.op, target: c.target })) },
        state: { values: fill, notes: new Array(16).fill(0) }
    };
}

export default [
    {
        ...board({ 0: 2, 3: 2 }), size: SIZE, rule: 0, verdict: 'ng', highlight: [],
        caption: '同じ行にも、同じ列にも、同じ数字は入れられません。上の行に 2 が2つあるので、だめです（赤くなります）。'
    },
    {
        ...board({ 0: 1, 1: 2 }), size: SIZE, rule: 1, verdict: 'ok', highlight: [0, 1],
        caption: '太い線で囲んだ範囲が枠で、左上の角が目標と計算です。左上の「3+」は足して 3 なので、1 と 2 を入れると合っています。'
    },
    {
        ...board({ 4: 1, 8: 2 }), size: SIZE, rule: 1, verdict: 'ng', highlight: [],
        caption: '計算が目標にならないと、だめです。「5+」の枠に 1 と 2 を入れると、合計が 3 にしかなりません（赤くなります）。'
    },
    {
        ...board({ 2: 3 }), size: SIZE, rule: 1, highlight: [6],
        caption: '「2−」は、大きいほうから小さいほうを引いて 2 です。片方が 3 なら、もう片方は 1 です（5 は盤にありません）。'
    },
    {
        ...board({ 3: 4 }), size: SIZE, rule: 1, highlight: [7],
        caption: '「2÷」は、大きいほうを小さいほうで割って 2 です。片方が 4 なら、もう片方は 2 です（4 ÷ 2 ＝ 2）。'
    },
    {
        ...board({}), size: SIZE, rule: 1, highlight: [14],
        caption: '数字だけの枠は1マスです。目標の 2 が、そのまま入ります。ここから書きはじめると、ほかのマスが決まっていきます。'
    },
    {
        ...board(Object.fromEntries(ANSWER.map((d, i) => [i, d]))), size: SIZE, rule: 2, verdict: 'ok', solved: true,
        caption: 'すべてのマスが埋まり、行・列の重なりも、枠の計算のまちがいもなければ完成です。'
    }
];
