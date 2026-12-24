/**
 * 魚の一覧と釣り場
 * size：大きさの幅（cm） / points：点の元 / power：引く強さ / pattern：引き方 / spots：よくいる場所（番号: 出やすさ）
 * look：絵（h 体の高さ / body・belly 色 / mark 模様 / long 細長い / whisker ひげ）
 */

export const SPOTS = [
    { name: '浅瀬', note: '小さい魚が多い', depth: 6 },
    { name: '水草', note: 'かくれる魚がいる', depth: 9 },
    { name: '岩かげ', note: '夜型の魚がいる', depth: 11 },
    { name: '流れ', note: '元気な川魚がいる', depth: 13 },
    { name: '深み', note: '大物がねらえる', depth: 16 }
];

export const PATTERNS = {
    calm: 'おだやかに引く',
    jerk: '小きざみに引く',
    wave: '大きくゆったり引く',
    burst: 'ときどき強く走る',
    random: '気まぐれに引く',
    dive: 'だんだん強くもぐる',
    heavy: 'ずっと重く引く',
    late: '急に暴れ出す'
};

const f = (id, name, size, points, power, pattern, spots, look) => ({ id, name, size, points, power, pattern, spots, look });

export const FISH = [
    f('medaka', 'メダカ', [2, 4], 80, 0.3, 'calm', { 0: 8, 1: 4 }, { h: 0.3, body: '#c9b25a', belly: '#f4ead0' }),
    f('tanago', 'タナゴ', [5, 9], 130, 0.35, 'jerk', { 1: 8, 0: 3 }, { h: 0.5, body: '#7fa6c9', belly: '#f2a7b8' }),
    f('dojou', 'ドジョウ', [8, 15], 130, 0.4, 'wave', { 1: 5, 0: 5 }, { h: 0.18, body: '#9a7a48', belly: '#e0c890', long: true, whisker: true, mark: 'spots' }),
    f('oikawa', 'オイカワ', [10, 16], 140, 0.4, 'jerk', { 3: 7, 0: 5 }, { h: 0.3, body: '#5fa8b8', belly: '#f3d6dc', mark: 'bars' }),
    f('wakasagi', 'ワカサギ', [8, 14], 140, 0.35, 'calm', { 4: 6, 3: 3 }, { h: 0.24, body: '#a9bfae', belly: '#f4f6f2' }),
    f('funa', 'フナ', [15, 30], 210, 0.55, 'calm', { 0: 5, 1: 7 }, { h: 0.45, body: '#8a8450', belly: '#ddd3a2' }),
    f('gill', 'ブルーギル', [10, 22], 160, 0.5, 'jerk', { 1: 5, 2: 5 }, { h: 0.58, body: '#4f6f6a', belly: '#e8a050', mark: 'bars' }),
    f('kajika', 'カジカ', [8, 16], 200, 0.4, 'calm', { 2: 6 }, { h: 0.3, body: '#7a6248', belly: '#c8b090', mark: 'spots' }),
    f('ayu', 'アユ', [15, 25], 310, 0.65, 'burst', { 3: 6 }, { h: 0.27, body: '#8a9a50', belly: '#f4efc8', mark: 'eye' }),
    f('yamame', 'ヤマメ', [18, 30], 360, 0.65, 'random', { 3: 5, 2: 3 }, { h: 0.3, body: '#7c8a68', belly: '#eadfce', mark: 'parr' }),
    f('iwana', 'イワナ', [20, 35], 390, 0.7, 'dive', { 2: 5 }, { h: 0.28, body: '#4f5a48', belly: '#e0b070', mark: 'spots' }),
    f('niji', 'ニジマス', [25, 50], 430, 0.75, 'burst', { 3: 4, 4: 3 }, { h: 0.3, body: '#5a8a78', belly: '#e8ecec', mark: 'line' }),
    f('bass', 'ブラックバス', [25, 55], 460, 0.8, 'burst', { 1: 3, 2: 3 }, { h: 0.38, body: '#56783a', belly: '#e4e6c4', mark: 'line' }),
    f('namazu', 'ナマズ', [30, 60], 490, 0.8, 'heavy', { 2: 3, 4: 3 }, { h: 0.27, body: '#4a4a44', belly: '#d8d2bc', whisker: true }),
    f('unagi', 'ウナギ', [40, 80], 620, 0.85, 'wave', { 2: 2 }, { h: 0.12, body: '#3a4038', belly: '#e6dca0', long: true }),
    f('koi', 'コイ', [40, 80], 660, 0.9, 'heavy', { 4: 4, 1: 1 }, { h: 0.38, body: '#7a6a3c', belly: '#e6cf88', whisker: true, mark: 'scales' }),
    f('raigyo', 'ライギョ', [45, 90], 720, 0.95, 'late', { 1: 1.5 }, { h: 0.22, body: '#5a5a38', belly: '#c8c49a', long: true, mark: 'bars' }),
    f('itou', 'イトウ', [60, 120], 1200, 1, 'late', { 4: 1, 3: 0.4 }, { h: 0.24, body: '#8a5a50', belly: '#eed8cc', mark: 'spots' }),
    f('kingoi', '金のコイ', [50, 90], 1600, 1, 'dive', { 4: 0.5 }, { h: 0.38, body: '#e8a800', belly: '#fff0a0', whisker: true, mark: 'scales' })
];

export const fishOf = (id) => FISH.find(fish => fish.id === id) ?? null;
