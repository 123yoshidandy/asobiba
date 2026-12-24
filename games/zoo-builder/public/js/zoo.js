/**
 * 園の盤（5×5）の決まりと点の数え方（進行は game.js）
 * マスは null（更地）・{ area, animal }（囲いの中。animal は動物の番号か null）・{ facility }（施設）
 */

export const SIZE = 5;
export const CELLS = SIZE * SIZE;
export const ANIMALS = [
    { name: '象', mark: '象' }, { name: '虎', mark: '虎' }, { name: '猿', mark: '猿' }, { name: '鶴', mark: '鶴' }, { name: '熊', mark: '熊' }
];
export const FACILITIES = { shop: { name: '売店', mark: '店' }, tree: { name: '木かげ', mark: '木' } };
// 囲いの形（横×縦）
export const SHAPES = {
    h2: { name: '横2', w: 2, h: 1 }, v2: { name: '縦2', w: 1, h: 2 },
    h3: { name: '横3', w: 3, h: 1 }, v3: { name: '縦3', w: 1, h: 3 },
    sq: { name: '四角4', w: 2, h: 2 }
};

export const posName = (cell) => `${Math.floor(cell / SIZE) + 1}段${(cell % SIZE) + 1}列`;

export function neighbors(cell) {
    const x = cell % SIZE;
    const y = Math.floor(cell / SIZE);
    const list = [];
    if (x > 0) list.push(cell - 1);
    if (x < SIZE - 1) list.push(cell + 1);
    if (y > 0) list.push(cell - SIZE);
    if (y < SIZE - 1) list.push(cell + SIZE);
    return list;
}

// 左上を cell にした形のマス。はみ出すか、更地でなければ null
export function shapeCells(grid, shape, cell) {
    const s = Object.hasOwn(SHAPES, shape) ? SHAPES[shape] : null;
    if (!s || !Number.isInteger(cell) || cell < 0 || cell >= CELLS) return null;
    const x = cell % SIZE;
    const y = Math.floor(cell / SIZE);
    if (x + s.w > SIZE || y + s.h > SIZE) return null;
    const cells = [];
    for (let dy = 0; dy < s.h; dy++) for (let dx = 0; dx < s.w; dx++) cells.push(cell + dx + dy * SIZE);
    return cells.every(c => !grid[c]) ? cells : null;
}

// 要る柵の本数。園の外周と、となりの囲いと共有する辺は、要らない
export function fenceCost(grid, cells) {
    let cost = 0;
    for (const c of cells) {
        for (const n of neighbors(c)) if (!cells.includes(n) && !(grid[n] && grid[n].area !== undefined)) cost++;
    }
    return cost;
}

export function areasOf(grid) {
    const areas = new Map();
    grid.forEach((v, c) => {
        if (v?.area === undefined) return;
        if (!areas.has(v.area)) areas.set(v.area, []);
        areas.get(v.area).push(c);
    });
    return [...areas.entries()].map(([id, cells]) => {
        const filled = cells.filter(c => grid[c].animal !== null);
        return { id, cells, count: filled.length, animal: filled.length ? grid[filled[0]].animal : null, full: filled.length === cells.length };
    });
}

// タイル（{ kind: 'animal', id } か { kind: 'shop' | 'tree' }）を置けるマス
export function tileCells(grid, tile) {
    const all = Array.from({ length: CELLS }, (_, i) => i);
    if (tile.kind !== 'animal') return all.filter(c => !grid[c]);
    const open = new Set(areasOf(grid).filter(a => !a.full && (a.animal === null || a.animal === tile.id)).flatMap(a => a.cells));
    return all.filter(c => open.has(c) && grid[c].animal === null);
}

// タイルを置く（grid を書き換える）。同じ囲いで2匹になると、1回だけ子が生まれる。生まれたら true
export function putTile(grid, tile, cell) {
    if (tile.kind !== 'animal') {
        grid[cell] = { facility: tile.kind };
        return false;
    }
    grid[cell] = { ...grid[cell], animal: tile.id };
    const area = areasOf(grid).find(a => a.id === grid[cell].area);
    if (area.count !== 2 || area.full) return false;
    const room = area.cells.find(c => grid[c].animal === null);
    grid[room] = { ...grid[room], animal: tile.id };
    return true;
}

// 点の内訳
export function scoreOf(grid) {
    const areas = areasOf(grid);
    // 満員の囲いは1マス2点（4マスは+2点）。空きがあれば、動物1匹1点
    const pens = areas.reduce((sum, a) => sum + (a.full ? a.cells.length * 2 + (a.cells.length === 4 ? 2 : 0) : a.count), 0);
    const kinds = new Set(areas.filter(a => a.count).map(a => a.animal)).size;
    const variety = kinds * 2 + (kinds === ANIMALS.length ? 3 : 0);
    let shop = 0;
    let tree = 0;
    grid.forEach((v, c) => {
        if (v?.facility === 'shop') shop += 2 * new Set(neighbors(c).map(n => grid[n]?.area).filter(id => id !== undefined && areas.find(a => a.id === id).full)).size;
        if (v?.facility === 'tree') tree += neighbors(c).filter(n => grid[n]?.animal !== null && grid[n]?.animal !== undefined).length;
    });
    return { pens, variety, shop, tree, total: pens + variety + shop + tree };
}
