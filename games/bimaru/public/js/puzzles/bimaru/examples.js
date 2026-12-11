/**
 * 遊び方の図（ルールの例。形は puzzle-kit の registry.js の先頭のコメント）
 * 6×6 の海で、行・列の数・船の形・斜めに接する船・ヒントの丸と半円・完成を見せる
 * 船は、上の行に巡洋艦（左上から右へ3マス）と駆逐艦（縦）、左に駆逐艦（横）、潜水艦3つ
 */

const SIZE = [180, 180];
const N = 6;
const SHIPS = [[0, 0], [0, 1], [0, 2], [0, 4], [1, 4], [3, 0], [3, 1], [3, 3], [4, 5], [5, 0]];
const cell = (r, c) => r * N + c;

const rows = new Array(N).fill(0);
const cols = new Array(N).fill(0);
for (const [r, c] of SHIPS) { rows[r]++; cols[c]++; }

// 最初から開いているマス：左上の半円（左の端）・3行目の丸・水
const givens = new Array(N * N).fill(0);
givens[cell(0, 0)] = 5;
givens[cell(3, 3)] = 2;
givens[cell(4, 2)] = 1;
const puzzle = { size: N, rows, cols, fleet: [3, 2, 2, 1, 1, 1], givens };

// 船（2）・水（1）を、[行, 列] の並びで書いて、状態にする
function state({ ship = [], water = [] }) {
    const marks = new Array(N * N).fill(0);
    for (const [r, c] of water) marks[cell(r, c)] = 1;
    for (const [r, c] of ship) marks[cell(r, c)] = 2;
    return { marks };
}

export default [
    {
        puzzle, state: state({}), size: SIZE, rule: 0, verdict: 'ok',
        caption: 'この海には、巡洋艦（3マス）1・駆逐艦（2マス）2・潜水艦（1マス）3が隠れています。右と下の数字は、その行・列の船のマスの数です。いちばん上の行は 4 です。'
    },
    {
        puzzle, state: state({ ship: [[0, 1], [0, 2], [0, 4]], water: [[0, 3], [0, 5]] }), size: SIZE, rule: 0, verdict: 'ok', highlight: [cell(0, 3), cell(0, 5)],
        caption: '上の行は 4 です。船のマスが4つ見つかると、数の下に線が出て、残りは水だと分かります。水のマスには波を書いておきます。'
    },
    {
        puzzle, state: state({ ship: [[0, 1], [1, 2]] }), size: SIZE, rule: 1, verdict: 'ng',
        caption: '船どうしは、斜めでも接してはいけません。接している船には「！」が付きます。'
    },
    {
        puzzle, state: state({ ship: [[3, 0], [3, 1]] }), size: SIZE, rule: 1, verdict: 'ok', highlight: [cell(3, 0), cell(3, 1)],
        caption: '船は縦か横にまっすぐです。つながった船は、両はしが半円・途中が四角と、自動で描き分けられます。'
    },
    {
        puzzle, state: state({ water: [[2, 2], [2, 3], [2, 4], [3, 2], [3, 4], [4, 3], [4, 4]] }), size: SIZE, rule: 2, verdict: 'ok', highlight: [cell(3, 3)],
        caption: '丸は、1マスだけの船（潜水艦）です。まわりの8マスは、全部水になります。'
    },
    {
        puzzle, state: state({ ship: [[0, 1], [0, 2]], water: [[0, 3], [1, 0], [1, 1], [1, 2], [1, 3]] }), size: SIZE, rule: 2, verdict: 'ok', highlight: [cell(0, 0), cell(0, 1), cell(0, 2)],
        caption: '左上の半円は、まるいほうが船の左の端です。船は右へ続きます。ここは、3マスの船（巡洋艦）になります。'
    },
    {
        puzzle, state: state({ ship: SHIPS.map(([r, c]) => [r, c]).filter(([r, c]) => givens[cell(r, c)] === 0) }), size: SIZE, rule: 3, verdict: 'ok', solved: true,
        caption: '行と列の数が合い、船が接せず、船の種類と数もそろえば完成です。'
    }
];
