/** 遊び方の図：3×3 の小さな例。光は左の上の段から右へ入る */

const SIZE = [130, 130];

function board(gems, placed, { walls = [], mirrors = 1, splitters = 0 } = {}) {
    const cells = Array(9).fill(0);
    placed.forEach(([i, v]) => { cells[i] = v; });
    return { puzzle: { size: 3, source: { cell: 0, dir: 0 }, gems, walls, mirrors, splitters }, state: { cells } };
}

export default [
    { ...board([7], [[1, 2]]), size: SIZE, rule: 0, verdict: 'ok', solved: true, caption: '＼の鏡で下に曲げて、宝石に光を通しました。' },
    { ...board([2], [], { walls: [1], mirrors: 0 }), size: SIZE, rule: 0, verdict: 'ng', caption: '光は壁で止まります。' },
    { ...board([7], [[1, 2], [6, 1]], { mirrors: 2 }), size: SIZE, rule: 1, verdict: 'ng', caption: '光が当たらない鏡（薄い鏡）があると、完成になりません。' },
    { ...board([2, 7], [[1, 4]], { mirrors: 0, splitters: 1 }), size: SIZE, rule: 2, verdict: 'ok', solved: true, caption: '分かれる鏡で、まっすぐと下の2本になります。' }
];
