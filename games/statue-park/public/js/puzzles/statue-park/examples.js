/**
 * 遊び方の図（ルールの例。形は puzzle-kit の registry.js の先頭のコメント）
 * 形が1つずつ・同じ形が2つ・接している・ななめの接触・白いマスが分かれる・完成を見せる
 */

import { EMPTY, PAINT, DOT, CLUE_BLACK, CLUE_WHITE } from './logic.js';

// 1行ずつの文字から、丸（B 黒丸・W 白丸・. なし）と状態（# 塗った・o 白い印・. 空き。丸のマスは . のまま）を作る
const cluesOf = (...rows) => rows.join('').split('').map(ch => ({ B: CLUE_BLACK, W: CLUE_WHITE })[ch] ?? 0);
const cellsOf = (...rows) => ({ cells: rows.join('').split('').map(ch => ({ '#': PAINT, o: DOT })[ch] ?? EMPTY) });

// 5×5 の問題：T と L を置く（黒丸 2・白丸 2）
const TL = {
    width: 5, height: 5, pieces: ['L', 'T'],
    clues: cluesOf('.B...', '.....', '..W.B', 'W....', '.....')
};
// 白丸が2つの問題：I と L
const IL = {
    width: 5, height: 5, pieces: ['I', 'L'],
    clues: cluesOf('W....', '.....', '.....', '.....', '....W')
};

const SIZE = [150, 168];

export default [
    {
        puzzle: TL, state: cellsOf('###..', '.#...', '.....', '.....', '.....'), rule: 0, verdict: 'ok', size: SIZE,
        caption: 'T の形を置いたところ。黒丸のマスは必ず塗ります（1つ目は T の中）。一覧の T は薄くなります。'
    },
    {
        puzzle: TL, state: cellsOf('###..', '.#...', '.....', '.###.', '..#..'), rule: 0, verdict: 'ng', size: SIZE,
        caption: 'T が2つできています。一覧の形は、ちょうど1つずつです。'
    },
    {
        puzzle: TL, state: cellsOf('###..', '.##..', '..#..', '..##.', '.....'), rule: 1, verdict: 'ng', size: SIZE,
        caption: 'T と L がたて・よこに接して、1つの大きなかたまりになっています。テトロミノどうしは接してはいけません。'
    },
    {
        puzzle: TL, state: cellsOf('###..', '.#.##', '.....', '....#', '.....'), rule: 1, verdict: 'ok', size: SIZE,
        caption: 'ななめに触れるのはかまいません。T と L は、角だけで向かい合っています（黒丸のマスは、はじめから塗られたものとして数えます）。'
    },
    {
        puzzle: IL, state: cellsOf('.###.', '#..#.', '#....', '#....', '#....'), rule: 1, verdict: 'ng', size: SIZE,
        caption: '左上の白丸が、塗ったマスに囲まれて、ほかの白いマスとつながらなくなっています。塗らないマスは、すべてつながらなければなりません。'
    },
    {
        puzzle: TL, state: cellsOf('###..', '.#...', '.....', '....#', '...##'), rule: 2, verdict: 'ok', solved: true, size: SIZE,
        caption: '一覧の形が1つずつできて、接しておらず、白いマスがつながり、丸のとおりなら完成です。'
    }
];
