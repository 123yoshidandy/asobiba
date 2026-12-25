/**
 * ブロックの形・名前・色（DOM に触れない）
 *
 * 7種はどれも、4つの正方形でできている。回転は、形の正方形の枠を時計回りに回して作る（I は 4×4、O は 2×2、ほかは 3×3）
 * 種類は 'I' 'O' 'T' 'S' 'Z' 'J' 'L'。盤の中は 1〜7（PIECES の順）の数で表し、空きは 0
 *
 * 「5マスのブロック」の遊び方は、5 つの正方形の 18 種（裏返しはできないので、鏡の形は別の種類。PENTAS）。盤の中は 8 から
 */

export const PIECES = ['I', 'O', 'T', 'S', 'Z', 'J', 'L'];

// 回転 0 の形（1 が正方形）。出口（盤の上の見えない2行）に収まるように、上の端に寄せてある
const SHAPES = {
    I: [[0, 0, 0, 0], [1, 1, 1, 1], [0, 0, 0, 0], [0, 0, 0, 0]],
    O: [[1, 1], [1, 1]],
    T: [[0, 1, 0], [1, 1, 1], [0, 0, 0]],
    S: [[0, 1, 1], [1, 1, 0], [0, 0, 0]],
    Z: [[1, 1, 0], [0, 1, 1], [0, 0, 0]],
    J: [[1, 0, 0], [1, 1, 1], [0, 0, 0]],
    L: [[0, 0, 1], [1, 1, 1], [0, 0, 0]]
};

// 自前の呼び名（遊び方の文と図で使う）と色。色は、形ごとに違う印（render.js の MARKS）も付けて、色だけで区別しない
export const INFO = {
    I: { name: 'ぼう', color: '#ff7a7a', dark: '#b8383f' },
    O: { name: 'はこ', color: '#7183ff', dark: '#3342b8' },
    T: { name: 'やま', color: '#7ce08c', dark: '#2f9a47' },
    S: { name: 'みぎなみ', color: '#ffb64d', dark: '#bb7a1a' },
    Z: { name: 'ひだりなみ', color: '#4fc9ff', dark: '#1a86b8' },
    J: { name: 'ひだりかぎ', color: '#ff82d0', dark: '#b8408f' },
    L: { name: 'みぎかぎ', color: '#b690ff', dark: '#6f45c4' }
};

// 5 マスの 18 種。文字の並びが回転 0 の形（枠は、いちばん長い辺の正方形）。出てくるときは、できるだけ横に寝かせる
const PENTA_SHAPES = {
    I5: ['.....', '.....', '#####', '.....', '.....'],
    F: ['.##', '##.', '.#.'],
    Fm: ['##.', '.##', '.#.'],
    L5: ['...#', '####', '....', '....'],
    J5: ['#...', '####', '....', '....'],
    N: ['##..', '.###', '....', '....'],
    Nm: ['..##', '###.', '....', '....'],
    P: ['##.', '###', '...'],
    Q: ['.##', '###', '...'],
    T5: ['###', '.#.', '.#.'],
    U: ['#.#', '###', '...'],
    V: ['#..', '#..', '###'],
    W: ['#..', '##.', '.##'],
    X: ['.#.', '###', '.#.'],
    Y: ['..#.', '####', '....', '....'],
    Ym: ['.#..', '####', '....', '....'],
    Z5: ['##.', '.#.', '.##'],
    S5: ['.##', '.#.', '##.']
};
export const PENTAS = Object.keys(PENTA_SHAPES);

// 5 マスは、色と印を 4 マスの 7 つから借りる（鏡の形どうしは違う色にする）。形そのものは盤の外の欄で分かる
const PENTA_STYLE = { I5: 'I', F: 'T', Fm: 'S', L5: 'L', J5: 'J', N: 'Z', Nm: 'S', P: 'O', Q: 'J', T5: 'T', U: 'O', V: 'Z', W: 'L', X: 'I', Y: 'T', Ym: 'S', Z5: 'Z', S5: 'J' };
for (const type of PENTAS) INFO[type] = { ...INFO[PENTA_STYLE[type]], name: `5マスの ${type.replace(/[5m]/g, '')}`, mark: PENTA_STYLE[type] };
for (const type of PENTAS) SHAPES[type] = PENTA_SHAPES[type].map(row => [...row].map(ch => (ch === '#' ? 1 : 0)));

// 時計回りに 90 度（n×n の枠）
function rotateMatrix(matrix) {
    const n = matrix.length;
    return matrix.map((row, r) => row.map((_, c) => matrix[n - 1 - c][r]));
}

// CELLS[種類][回転 0〜3] = [[x, y], …]（枠の左上からの位置）
export const CELLS = {};
for (const type of [...PIECES, ...PENTAS]) {
    CELLS[type] = [];
    let matrix = SHAPES[type];
    for (let rot = 0; rot < 4; rot++) {
        const cells = [];
        matrix.forEach((row, y) => row.forEach((value, x) => { if (value) cells.push([x, y]); }));
        CELLS[type].push(cells);
        matrix = rotateMatrix(matrix);
    }
}

const ALL = [...PIECES, ...PENTAS];
export const SIZE = Object.fromEntries(ALL.map(type => [type, SHAPES[type].length]));

// 出てくるときの、枠の左端の列（盤の幅 10 の真ん中あたり）
export const SPAWN_X = { I: 3, O: 4, T: 3, S: 3, Z: 3, J: 3, L: 3 };

// 壁・床・ほかのブロックにぶつかったときに、回したあとにずらして試す位置（左右 1〜2 マスと、1 マス上）。前にあるものから試す
export const KICKS = [[0, 0], [-1, 0], [1, 0], [-2, 0], [2, 0], [0, -1]];

// 対戦で下からせり上がる、おじゃまの列のマス（ブロックの種類ではない）
export const GARBAGE = 99;
INFO.G = { name: 'おじゃま', color: '#8d88a8', dark: '#4f4a6b' };

// 種類の数（盤の中の値）
export const cellValue = (type) => ALL.indexOf(type) + 1;
export const typeOf = (value) => (value === GARBAGE ? 'G' : ALL[value - 1] ?? null);
