/**
 * ミニゴルフのコース（9ホール。シードによらず固定）
 * 座標は 160×100 の平面（x は右、y は下）。長い辺は横で、縦持ちの画面では回して描く
 *   outline：コースの外枠（SVG のパス。M・L・H・V・Z だけ）。壁になる
 *   islands：枠の中の島（壁になる）
 *   sand：砂（強く減速）、water：水たまり（入ると1打加えて元の位置から）
 *   slopes：斜面（path の中で、ax・ay の加速）、boosters：ブースター（dx・dy の向きへ加速）
 *   mills：風車（中心 cx・cy、羽根の数 arms、長さ length、角速度 omega（ラジアン/秒、正は時計まわり）、初めの向き phase）
 *   wind：ホール全体に吹く風（ax・ay の加速。at は風の札を置く場所）
 *   route：スタートからカップまでの目安の道すじ（CPU とヒントが、進み具合を測るのに使う）
 */

export const HOLES = [
    {
        name: 'まっすぐ', par: 2,
        tee: [24, 50], cup: [134, 50],
        outline: 'M10 32 H150 V68 H10 Z',
        route: [[24, 50], [134, 50]]
    },
    {
        name: 'ドッグレッグ', par: 3,
        tee: [24, 29], cup: [129, 74],
        outline: 'M10 14 H150 V90 H108 V44 H10 Z',
        route: [[24, 29], [129, 29], [129, 74]]
    },
    {
        name: 'ひしがた', par: 3,
        tee: [22, 50], cup: [138, 50],
        outline: 'M10 18 H150 V82 H10 Z',
        islands: ['M80 34 L98 50 L80 66 L62 50 Z'],
        route: [[22, 50], [50, 26], [110, 26], [138, 50]]
    },
    {
        name: '砂場', par: 3,
        tee: [22, 50], cup: [138, 50],
        outline: 'M10 20 H150 V80 H10 Z',
        sand: ['M58 20 H92 V64 H58 Z', 'M112 38 H126 V62 H112 Z'],
        route: [[22, 50], [48, 72], [105, 72], [138, 50]]
    },
    {
        name: '風車', par: 3,
        tee: [22, 50], cup: [136, 50],
        outline: 'M10 26 H150 V74 H10 Z',
        mills: [{ cx: 82, cy: 50, arms: 2, length: 17, omega: 1.3, phase: 0.6 }],
        route: [[22, 50], [136, 50]]
    },
    {
        name: '池越え', par: 3,
        tee: [22, 50], cup: [132, 34],
        outline: 'M10 16 H150 V84 H10 Z',
        water: ['M56 16 H100 V60 H56 Z'],
        route: [[22, 50], [78, 72], [118, 60], [132, 34]]
    },
    {
        name: 'Uターン', par: 4,
        tee: [22, 23], cup: [22, 77],
        outline: 'M10 10 H150 V90 H10 V64 H128 V36 H10 Z',
        route: [[22, 23], [139, 23], [139, 77], [22, 77]]
    },
    {
        name: '坂とブースター', par: 3,
        tee: [16, 50], cup: [138, 30],
        outline: 'M10 14 H150 V86 H10 Z',
        slopes: [{ path: 'M52 14 H112 V86 H52 Z', ax: 0, ay: 40 }],
        boosters: [{ path: 'M26 40 H40 V60 H26 Z', dx: 1, dy: 0 }],
        route: [[16, 50], [138, 30]]
    },
    {
        name: 'フィナーレ', par: 4,
        tee: [20, 70], cup: [136, 46],
        outline: 'M10 12 H150 V88 H10 Z',
        islands: ['M60 70 H72 V88 H60 Z', 'M84 12 H108 V22 H84 Z', 'M84 58 H108 V88 H84 Z'],
        sand: ['M112 56 H150 V88 H112 Z'],
        water: ['M116 12 H150 V34 H116 Z'],
        boosters: [{ path: 'M30 62 H44 V78 H30 Z', dx: 1, dy: 0 }],
        mills: [{ cx: 96, cy: 40, arms: 2, length: 15, omega: -1.6, phase: 0 }],
        route: [[20, 70], [50, 50], [96, 40], [136, 46]]
    }
];

// 18ホールのコースで足す、後半の9ホール（風のある面を含む）
const BACK_NINE = [
    {
        name: '追い風', par: 2,
        tee: [20, 50], cup: [140, 50],
        outline: 'M10 34 H150 V66 H10 Z',
        wind: { ax: 16, ay: 0, at: [80, 26] },
        route: [[20, 50], [140, 50]]
    },
    {
        name: '横風', par: 3,
        tee: [22, 46], cup: [136, 46],
        outline: 'M10 18 H150 V82 H10 Z',
        water: ['M64 62 H104 V82 H64 Z'],
        wind: { ax: 0, ay: 20, at: [84, 10] },
        route: [[22, 46], [136, 46]]
    },
    {
        name: 'ジグザグ', par: 4,
        tee: [24, 30], cup: [134, 70],
        outline: 'M10 14 H150 V86 H10 Z',
        islands: ['M52 14 H60 V62 H52 Z', 'M98 38 H106 V86 H98 Z'],
        route: [[24, 30], [56, 74], [102, 26], [134, 70]]
    },
    {
        name: '向かい風', par: 3,
        tee: [22, 50], cup: [136, 50],
        outline: 'M10 26 H150 V74 H10 Z',
        sand: ['M70 26 H90 V42 H70 Z', 'M70 58 H90 V74 H70 Z'],
        wind: { ax: -18, ay: 0, at: [80, 18] },
        route: [[22, 50], [136, 50]]
    },
    {
        name: '二つの風車', par: 3,
        tee: [22, 50], cup: [140, 50],
        outline: 'M10 22 H150 V78 H10 Z',
        mills: [{ cx: 60, cy: 50, arms: 2, length: 15, omega: 1.2, phase: 0 }, { cx: 108, cy: 50, arms: 2, length: 15, omega: -1.5, phase: 1.2 }],
        route: [[22, 50], [140, 50]]
    },
    {
        name: '風の曲がり角', par: 3,
        tee: [24, 75], cup: [123, 26],
        outline: 'M10 60 H96 V10 H150 V90 H10 Z',
        wind: { ax: 0, ay: -14, at: [60, 40] },
        route: [[24, 75], [123, 75], [123, 26]]
    },
    {
        name: '中の島', par: 3,
        tee: [22, 50], cup: [138, 50],
        outline: 'M10 10 H150 V90 H10 Z',
        islands: ['M66 36 H94 V64 H66 Z'],
        water: ['M66 10 H94 V22 H66 Z', 'M66 78 H94 V90 H66 Z'],
        wind: { ax: 0, ay: -15, at: [80, 50] },
        route: [[22, 50], [60, 30], [100, 30], [138, 50]]
    },
    {
        name: '風の坂道', par: 3,
        tee: [18, 50], cup: [140, 50],
        outline: 'M10 20 H150 V80 H10 Z',
        slopes: [{ path: 'M70 20 H108 V80 H70 Z', ax: -30, ay: 0 }],
        boosters: [{ path: 'M48 42 H62 V58 H48 Z', dx: 1, dy: 0 }],
        wind: { ax: 0, ay: 16, at: [80, 12] },
        route: [[18, 50], [140, 50]]
    },
    {
        name: '大詰め', par: 4,
        tee: [22, 74], cup: [136, 28],
        outline: 'M10 10 H150 V90 H10 Z',
        islands: ['M10 50 H82 V56 H10 Z', 'M106 46 H150 V52 H106 Z'],
        water: ['M62 10 H86 V24 H62 Z'],
        mills: [{ cx: 110, cy: 73, arms: 2, length: 12, omega: 1.4, phase: 0.3 }],
        wind: { ax: 12, ay: 0, at: [48, 30] },
        route: [[22, 74], [94, 72], [94, 36], [136, 28]]
    }
];

export const HOLES_18 = [...HOLES, ...BACK_NINE];
// コースのホール数（指定がない・知らない値は、9ホール）
export const normalizeHoles = (n) => (Number(n) === 18 ? 18 : 9);
export const holesOf = (n) => (normalizeHoles(n) === 18 ? HOLES_18 : HOLES);

// 風の強さの数字と、向きの矢印（rotate は、コースを90度回して描いているとき）
export const windPower = (wind) => Math.round(Math.hypot(wind.ax, wind.ay) / 5);
export function windArrow(wind, rotate = false) {
    const x = rotate ? -wind.ay : wind.ax;
    const y = rotate ? wind.ax : wind.ay;
    if (Math.abs(x) >= Math.abs(y)) return x > 0 ? '→' : '←';
    return y > 0 ? '↓' : '↑';
}

export const HOLE_COUNT = HOLES.length;
export const TOTAL_PAR = HOLES.reduce((sum, h) => sum + h.par, 0);
