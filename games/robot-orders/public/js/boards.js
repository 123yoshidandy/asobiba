/**
 * 盤（10×10）。自作の3面
 * 記号：. 床／O 穴／^ > v < コンベア／1 2 3 旗／A B C D 始めの位置（席の順）
 * 壁は [x, y, 向き]（そのマスの、向きの側の辺）。向きは 0 上・1 右・2 下・3 左
 */

export const SIZE = 10;

const LAYOUTS = {
    works: {
        label: 'はじめの工場',
        rows: [
            '..........',
            '..1.......',
            '.......O..',
            '..>>>>....',
            '...O......',
            '..........',
            '....O..3..',
            '.2...<<<..',
            '..........',
            '.A.C..D.B.'
        ],
        walls: [[4, 5, 0], [5, 5, 0], [1, 2, 1], [8, 4, 3], [3, 8, 1], [6, 8, 0]]
    },
    belts: {
        label: 'コンベアの回廊',
        rows: [
            '...<<<<<..',
            '2v......^1',
            '.v......^.',
            '.v.>>>>.^.',
            '.v......^.',
            '.v..O...^.',
            '.v......^.',
            '..<<<<<<..',
            '....3.....',
            'A..C..D..B'
        ],
        walls: [[4, 1, 2], [3, 4, 1], [6, 4, 3], [4, 8, 0], [5, 8, 0], [2, 6, 3]]
    },
    holes: {
        label: '穴だらけ',
        rows: [
            '..........',
            '.O..1O....',
            '...O......',
            '.....>>O..',
            '.O.O......',
            '......O.O.',
            '..O<<.....',
            '.3....O..2',
            '....O.....',
            'A..C..D..B'
        ],
        walls: [[2, 1, 2], [7, 1, 3], [4, 4, 0], [5, 4, 0], [2, 8, 1], [7, 8, 3]]
    }
};

const ARROWS = '^>v<';

function build(id, layout) {
    const cells = layout.rows.join('');
    const pits = [];
    const belts = {};
    const flags = [];
    const starts = [];
    [...cells].forEach((ch, i) => {
        if (ch === 'O') pits.push(i);
        else if (ARROWS.includes(ch)) belts[i] = ARROWS.indexOf(ch);
        else if (ch >= '1' && ch <= '9') flags[Number(ch) - 1] = i;
        else if (ch >= 'A' && ch <= 'D') starts['ABCD'.indexOf(ch)] = i;
    });
    // 壁は、両側のマスのどちらから見ても当たる
    const walls = new Set();
    const STEP = [-SIZE, 1, SIZE, -1];
    for (const [x, y, side] of layout.walls) {
        const cell = y * SIZE + x;
        walls.add(cell * 4 + side);
        walls.add((cell + STEP[side]) * 4 + ((side + 2) % 4));
    }
    return { id, label: layout.label, pits: new Set(pits), belts, flags, starts, walls, wallList: layout.walls };
}

export const BOARDS = Object.fromEntries(Object.entries(LAYOUTS).map(([id, layout]) => [id, build(id, layout)]));
export const BOARD_IDS = Object.keys(BOARDS);
export const normalizeBoard = (value) => (Object.hasOwn(BOARDS, value) ? value : BOARD_IDS[0]);
