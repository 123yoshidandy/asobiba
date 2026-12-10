/**
 * ミニゴルフのコース（9ホール。シードによらず固定）
 * 座標は 160×100 の平面（x は右、y は下）。長い辺は横で、縦持ちの画面では回して描く
 *   outline：コースの外枠（SVG のパス。M・L・H・V・Z だけ）。壁になる
 *   islands：枠の中の島（壁になる）
 *   sand：砂（強く減速）、water：水たまり（入ると1打加えて元の位置から）
 *   slopes：斜面（path の中で、ax・ay の加速）、boosters：ブースター（dx・dy の向きへ加速）
 *   mills：風車（中心 cx・cy、羽根の数 arms、長さ length、角速度 omega（ラジアン/秒、正は時計まわり）、初めの向き phase）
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

export const HOLE_COUNT = HOLES.length;
export const TOTAL_PAR = HOLES.reduce((sum, h) => sum + h.par, 0);
