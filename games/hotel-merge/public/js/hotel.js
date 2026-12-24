/**
 * 盤とホテルの決まり（進行は game.js）。DOM に依存しない
 * 盤は 横9×縦7。grid の値は null（空き地）・LONE（土地だけ）・0〜5（ホテルの番号）
 */

export const COLS = 9;
export const ROWS = 7;
export const CELLS = COLS * ROWS;
export const LONE = -1;
export const SAFE_SIZE = 9;
export const END_SIZE = 25;
export const STOCKS = 20;

export const HOTELS = [
    { name: 'ひなた', mark: 'ひ', tier: 0 },
    { name: 'しおさい', mark: 'し', tier: 0 },
    { name: 'こもれび', mark: 'こ', tier: 1 },
    { name: 'やまびこ', mark: 'や', tier: 1 },
    { name: 'つきかげ', mark: 'つ', tier: 2 },
    { name: 'ほしぞら', mark: 'ほ', tier: 2 }
];
export const TIER_NAMES = ['安', '中', '高'];

export const posName = (cell) => `${'ABCDEFGHI'[cell % COLS]}${Math.floor(cell / COLS) + 1}`;

export function neighbors(cell) {
    const x = cell % COLS;
    const list = [];
    if (x > 0) list.push(cell - 1);
    if (x < COLS - 1) list.push(cell + 1);
    if (cell >= COLS) list.push(cell - COLS);
    if (cell + COLS < CELLS) list.push(cell + COLS);
    return list;
}

export function sizesOf(grid) {
    const sizes = HOTELS.map(() => 0);
    for (const v of grid) if (v !== null && v !== LONE) sizes[v]++;
    return sizes;
}

// 大きさの段（2・3・4・5・6〜8・9〜13・14〜18・19〜）
export function sizeStep(size) {
    if (size <= 5) return Math.max(0, size - 2);
    if (size <= 8) return 4;
    if (size <= 13) return 5;
    if (size <= 18) return 6;
    return 7;
}

export const priceOf = (hotel, size) => (size < 2 ? 0 : (sizeStep(size) + 2 + HOTELS[hotel].tier) * 100);

// 土地を置くと何が起きるか。type: lone・found・grow・merge・dead（ずっと置けない）・blocked（今は置けない）
export function analyze(grid, cell) {
    if (grid[cell] !== null) return { type: 'blocked' };
    const sizes = sizesOf(grid);
    const around = neighbors(cell);
    const hotels = [...new Set(around.map(c => grid[c]).filter(v => v !== null && v !== LONE))];
    const lone = around.filter(c => grid[c] === LONE);
    if (hotels.length >= 2) {
        if (hotels.filter(h => sizes[h] >= SAFE_SIZE).length >= 2) return { type: 'dead' };
        return { type: 'merge', hotels: hotels.sort((a, b) => sizes[b] - sizes[a] || a - b), lone };
    }
    if (hotels.length === 1) return { type: 'grow', hotel: hotels[0], lone };
    if (lone.length === 0) return { type: 'lone', lone };
    return sizes.some(s => s === 0) ? { type: 'found', lone } : { type: 'blocked' };
}

export const playable = (grid, cell) => !['dead', 'blocked'].includes(analyze(grid, cell).type);

// 配当。holdings は席ごとの株数。戻り値は席ごとの金額
export function bonusesFor(hotel, size, holdings) {
    const pay = holdings.map(() => 0);
    const price = priceOf(hotel, size);
    const first = price * 10;
    const second = price * 5;
    const top = Math.max(...holdings);
    if (top <= 0) return pay;
    const leaders = holdings.map((n, i) => i).filter(i => holdings[i] === top);
    const share = (amount, seats) => seats.forEach(i => { pay[i] += Math.ceil(amount / seats.length / 100) * 100; });
    if (leaders.length > 1) {
        share(first + second, leaders);
        return pay;
    }
    const next = Math.max(0, ...holdings.filter((_, i) => i !== leaders[0]));
    if (next === 0) share(first + second, leaders);
    else {
        share(first, leaders);
        share(second, holdings.map((n, i) => i).filter(i => holdings[i] === next));
    }
    return pay;
}
