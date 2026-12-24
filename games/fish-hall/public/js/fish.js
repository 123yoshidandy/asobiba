/**
 * 魚・水そう・流行の決まり（進行は game.js）。DOM に依存しない
 * 水そうは { size: 水の量, widened, fish: [魚の番号] }
 */

export const SPECIES = [
    { name: 'メダカ', water: 'fresh', size: 1, appeal: 1, cost: 2, copies: 7 },
    { name: 'テトラ', water: 'fresh', size: 1, appeal: 2, cost: 3, copies: 6 },
    { name: 'キンギョ', water: 'fresh', size: 2, appeal: 3, cost: 4, copies: 6 },
    { name: 'ニシキゴイ', water: 'fresh', size: 3, appeal: 5, cost: 6, copies: 4 },
    { name: 'ピラニア', water: 'fresh', size: 2, appeal: 5, cost: 5, copies: 4, predator: true },
    { name: 'ナマズ', water: 'fresh', size: 3, appeal: 6, cost: 6, copies: 3, predator: true },
    { name: 'クマノミ', water: 'salt', size: 1, appeal: 2, cost: 3, copies: 7 },
    { name: 'タツノコ', water: 'salt', size: 1, appeal: 3, cost: 5, copies: 4 },
    { name: 'ナンヨウハギ', water: 'salt', size: 2, appeal: 4, cost: 5, copies: 5 },
    { name: 'クラゲ', water: 'salt', size: 2, appeal: 4, cost: 4, copies: 5, jelly: true },
    { name: 'ウツボ', water: 'salt', size: 3, appeal: 7, cost: 7, copies: 3, predator: true },
    { name: 'サメ', water: 'salt', size: 5, appeal: 12, cost: 12, copies: 3, predator: true }
];
export const WATER_NAMES = { fresh: '川', salt: '海' };

export const THEMES = {
    small: { name: '小魚', note: '大きさ1が1匹ごとに+1', add: (s) => (s.size === 1 ? 1 : 0) },
    big: { name: '大物', note: '大きさ3以上が1匹ごとに+3', add: (s) => (s.size >= 3 ? 3 : 0) },
    fresh: { name: '川の魚', note: '川の魚が1匹ごとに+1', add: (s) => (s.water === 'fresh' ? 1 : 0) },
    salt: { name: '海の魚', note: '海の魚が1匹ごとに+1', add: (s) => (s.water === 'salt' ? 1 : 0) },
    predator: { name: '肉食', note: '肉食が1匹ごとに+3', add: (s) => (s.predator ? 3 : 0) },
    variety: { name: 'いろいろ', note: '種類ごとに+1', add: () => 0 }
};

export const foodOf = (id) => (SPECIES[id].size >= 3 ? 2 : 1);
export const waterUsed = (tank) => tank.fish.reduce((sum, id) => sum + SPECIES[id].size, 0);

// 入れられない理由（入れられるなら null）
export function refusal(tank, id) {
    const s = SPECIES[id];
    const others = tank.fish.map(i => SPECIES[i]);
    if (waterUsed(tank) + s.size > tank.size) return '水が足りません';
    if (others.some(o => o.water !== s.water)) return '川の魚と海の魚は一緒にできません';
    if (others.some(o => !!o.jelly !== !!s.jelly)) return 'クラゲはクラゲだけです';
    if (others.some(o => (o.predator && s.size === 1) || (s.predator && o.size === 1))) return '肉食は小魚と一緒にできません';
    return null;
}

// 1回の営業。food の分だけ、人気の高い魚から食べる。hungry は食べられなかった魚（「水そう:何匹目」）
export function showOf(tanks, food, theme) {
    const list = tanks.flatMap((tank, t) => tank.fish.map((id, i) => ({ id, t, i })));
    list.sort((a, b) => SPECIES[b.id].appeal - SPECIES[a.id].appeal || a.id - b.id);
    let left = food;
    const fed = [];
    const hungry = [];
    for (const f of list) {
        if (foodOf(f.id) <= left) {
            left -= foodOf(f.id);
            fed.push(f);
        } else hungry.push(`${f.t}:${f.i}`);
    }
    let appeal = 0;
    const schools = new Map();
    for (const f of fed) {
        appeal += SPECIES[f.id].appeal + THEMES[theme].add(SPECIES[f.id]);
        const key = `${f.t}:${f.id}`;
        schools.set(key, (schools.get(key) ?? 0) + 1);
    }
    const kinds = new Set(fed.map(f => f.id)).size;
    appeal += [...schools.values()].filter(n => n >= 3).length * 3 + (kinds >= 4 ? 3 : 0) + (theme === 'variety' ? kinds : 0);
    return { appeal, eaten: food - left, hungry };
}
