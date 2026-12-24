/**
 * 5ますをつなげた12種の形と、回し方・裏返し方
 */

const BASE = {
    F: ['.##', '##.', '.#.'], I: ['#####'], L: ['#.', '#.', '#.', '##'], N: ['.#', '##', '#.', '#.'],
    P: ['##', '##', '#.'], T: ['###', '.#.', '.#.'], U: ['#.#', '###'], V: ['#..', '#..', '###'],
    W: ['#..', '##.', '.##'], X: ['.#.', '###', '.#.'], Y: ['.#', '##', '.#', '.#'], Z: ['##.', '.#.', '.##']
};
export const NAMES = Object.keys(BASE);
export const COLORS = {
    F: '#e8615a', I: '#4fb3e8', L: '#f29b45', N: '#9b7be0', P: '#5cc27b', T: '#e8c547',
    U: '#d96fb0', V: '#3fbfb0', W: '#b5854f', X: '#8fa3c8', Y: '#a9c94a', Z: '#6f86e8'
};

// 左上に詰めて、上の行から順に並べる
function normalize(cells) {
    const minX = Math.min(...cells.map((c) => c[0]));
    const minY = Math.min(...cells.map((c) => c[1]));
    return cells.map(([x, y]) => [x - minX, y - minY]).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
}
const keyOf = (cells) => cells.join(';');
const turn = (cells) => normalize(cells.map(([x, y]) => [-y, x]));
const mirror = (cells) => normalize(cells.map(([x, y]) => [-x, y]));

function orientationsOf(rows) {
    const base = normalize(rows.flatMap((row, y) => [...row].flatMap((ch, x) => (ch === '#' ? [[x, y]] : []))));
    const found = new Map();
    for (let cells of [base, mirror(base)]) {
        for (let i = 0; i < 4; i++) {
            found.set(keyOf(cells), cells);
            cells = turn(cells);
        }
    }
    return [...found.values()];
}

export const ORIENTATIONS = Object.fromEntries(NAMES.map((name) => [name, orientationsOf(BASE[name])]));

const indexOf = (name, cells) => ORIENTATIONS[name].findIndex((o) => keyOf(o) === keyOf(cells));
export const rotated = (name, o) => indexOf(name, turn(ORIENTATIONS[name][o]));
export const flipped = (name, o) => indexOf(name, mirror(ORIENTATIONS[name][o]));
