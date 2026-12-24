/** しまじまの地図（自作）。位置は 340×404 の絵の中の座標 */

export const ISLANDS = [
    { name: '霜の島', bonus: 2, color: '#cfe4ee' },
    { name: '風の島', bonus: 2, color: '#d9efd0' },
    { name: '森の島', bonus: 5, color: '#9fcb8c' },
    { name: '砂の島', bonus: 2, color: '#ecdcae' },
    { name: '火の島', bonus: 2, color: '#e8bba6' }
];

const T = (name, island, x, y) => ({ name, island, x, y });
export const TERRITORIES = [
    T('霜浜', 0, 38, 32), T('雪原', 0, 100, 28), T('氷湖', 0, 36, 90), T('樺林', 0, 100, 86),
    T('風丘', 1, 236, 28), T('旗岬', 1, 302, 36), T('羽浜', 1, 236, 86), T('鐘台', 1, 302, 98),
    T('苔森', 2, 108, 154), T('泉里', 2, 170, 146), T('鹿谷', 2, 232, 156), T('杉坂', 2, 108, 214), T('花野', 2, 170, 208), T('橋町', 2, 232, 218),
    T('砂丘', 3, 36, 292), T('塩田', 3, 100, 282), T('井戸', 3, 38, 356), T('岩門', 3, 102, 348),
    T('火口', 4, 236, 290), T('灰原', 4, 302, 282), T('湯里', 4, 240, 356), T('黒磯', 4, 304, 348)
];
export const COUNT = TERRITORIES.length;

// 島の中の道
const ROADS = [
    [0, 1], [0, 2], [1, 3], [2, 3],
    [4, 5], [4, 6], [5, 7], [6, 7],
    [8, 9], [9, 10], [8, 11], [9, 12], [10, 13], [11, 12], [12, 13],
    [14, 15], [14, 16], [15, 17], [16, 17],
    [18, 19], [18, 20], [19, 21], [20, 21]
];
// 船の道
export const SEA = [[1, 4], [3, 8], [6, 10], [2, 14], [7, 19], [11, 15], [13, 18], [17, 20]];
export const LINKS = [...ROADS, ...SEA];

export const NEIGHBORS = TERRITORIES.map((_, i) => LINKS.flatMap(([a, b]) => (a === i ? [b] : b === i ? [a] : [])));
export const members = (island) => TERRITORIES.map((t, i) => (t.island === island ? i : -1)).filter(i => i >= 0);
export const MEMBERS = ISLANDS.map((_, i) => members(i));
