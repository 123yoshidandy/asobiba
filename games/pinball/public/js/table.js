/**
 * 台の形（動かない部品の位置）。DOM にも描画にも触れない
 *
 * 座標は、台の左上を (0,0)、右を x、下を y とする（W×H）。単位は画面の点（ボールの半径が 8）
 *   - 上は半円のアーチ、左は壁、右は「打ち出しの通路」（x 360〜392）と仕切りで分ける
 *   - 下は左右の斜面からフリッパーへ。フリッパーの間に落ちると、ボールを1個失う
 * 台は3つ（TABLES）。外の壁・通路・レーン・スリングショット・フリッパーは共通で、バンパー・ターゲット・中の壁が違う
 */

export const W = 400;
export const H = 740;
export const BALL_R = 8;
export const DRAIN_Y = H + 30; // ボールの中心がここより下にあると、落ちたことにする

// 打ち出しの通路（スプリング）：ボールが待つ位置と、引いたときに下がる量
export const PLUNGER = { x: 376, restY: 692, travel: 22, floorY: 724 };
export const LANE_LEFT = 360; // 通路の左の仕切り

// ボーナス・倍率など、遊びの数字（help-pictures.js・README と食い違わないよう、ここだけに書く）
export const POINTS = {
    bumper: 100,
    sling: 10,
    target: 500,
    targetsAll: 3000,
    lane: 50,
    lanesAll: 500
};
export const MULT_MAX = 5;
export const BALLS = 3;

import { cos, sin } from './exact-math.js';

const arcPoints = (cx, cy, r, steps) => Array.from({ length: steps + 1 }, (_, i) => {
    const angle = Math.PI - (Math.PI * i) / steps;
    return [cx + r * cos(angle), cy - r * sin(angle)];
});
const polyline = (points, extra = {}) => points.slice(1).map((p, i) => ({ a: points[i], b: p, ...extra }));

// 壁（ボールの中心から BALL_R の距離で跳ね返る）
const LANES_X = [122, 162, 206, 246]; // レーンの仕切りの x（4本で3つのレーン）
export const WALLS = [
    ...polyline(arcPoints(200, 200, 192, 28)),            // 上のアーチ
    { a: [8, 200], b: [8, 585] },                          // 左の壁
    { a: [392, 200], b: [392, PLUNGER.floorY] },           // 右の壁
    { a: [LANE_LEFT, 232], b: [LANE_LEFT, PLUNGER.floorY] }, // 打ち出しの通路の仕切り
    // 一方通行の板：通路を上がるボールは通り抜け、上から落ちてきたボールは受けて左へ滑らせる（通路に戻らない）。side：ぶつかる側
    { a: [392, 206], b: [LANE_LEFT, 232], side: [-26 / 41.2, -32 / 41.2] },
    { a: [LANE_LEFT, PLUNGER.floorY], b: [392, PLUNGER.floorY] }, // 通路の底（打ち出しが弱くて戻ったボールが止まる）
    { a: [8, 583], b: [116.4, 645.6] },                    // 左の斜面（フリッパーの上の面につながる。軸の中心に着けると、軸の丸みとの間にボールが挟まる）
    { a: [LANE_LEFT, 583], b: [251.6, 645.6] },            // 右の斜面
    ...LANES_X.map(x => ({ a: [x, 38], b: [x, 80] }))      // レーンの仕切り（上は、打ち出したボールがアーチに沿って通れるよう、天井まで伸ばさない）
];

// バンパー：当たると点が入り、強く弾く
export const BUMPERS = [
    { x: 120, y: 245, r: 19, points: POINTS.bumper },
    { x: 224, y: 245, r: 19, points: POINTS.bumper },
    { x: 172, y: 330, r: 19, points: POINTS.bumper }
];

// スリングショット：フリッパーの上の三角。内側を向いた辺（kick）が、当たると強く弾く
export const SLINGS = [
    {
        side: 'left',
        points: [[48, 480], [48, 570], [96, 580]],
        kickEdge: 2 // points[2]→points[0] の辺（斜めの辺。0 番目は points[0]→points[1]）
    },
    {
        side: 'right',
        points: [[320, 480], [320, 570], [272, 580]],
        kickEdge: 2
    }
];

// ターゲット：横に並んだ5つの倒れる板。全部倒すとボーナス
export const TARGETS = [100, 142, 184, 226, 268].map(x => ({ a: [x - 14, 170], b: [x + 14, 170] }));

// レーン：上の3つの通路。通ると点がつき、全部通ると倍率が上がる（センサーの四角）
export const LANES = [140, 184, 228].map((x, i) => ({ id: i, x, y0: 46, y1: 72, half: 17 }));

// フリッパー：軸の位置・長さ・休みの角度と上げた角度（ラジアン。y が下向きなので、小さいほど上を向く）
export const FLIPPERS = [
    { side: 'left', px: 114, py: 650, len: 62, rest: 0.5, up: -0.3 },
    { side: 'right', px: 254, py: 650, len: 62, rest: Math.PI - 0.5, up: Math.PI + 0.3 }
];

// 打ち出し直後のボール
export const BALL_START = { x: PLUNGER.x, y: PLUNGER.restY };

// ---- 選べる台 ----
// classic：基本。side：ターゲットが左右の壁ぎわに縦に並ぶ。roof：まん中に山形の屋根と両わきの棚があり、ターゲットは山形に並ぶ
const classic = { id: 'classic', name: '基本', walls: WALLS, bumpers: BUMPERS, targets: TARGETS, lanes: LANES };

const bumper = (x, y) => ({ x, y, r: 19, points: POINTS.bumper });
const segment = (ax, ay, bx, by) => ({ a: [ax, ay], b: [bx, by] });

const side = {
    ...classic,
    id: 'side',
    name: '両わき',
    bumpers: [bumper(184, 170), bumper(118, 262), bumper(250, 262), bumper(184, 354)],
    targets: [
        segment(13, 282, 13, 310), segment(13, 326, 13, 354), segment(13, 370, 13, 398),
        segment(355, 304, 355, 332), segment(355, 348, 355, 376)
    ]
};

const roof = {
    ...classic,
    id: 'roof',
    name: '山がた',
    // 中の壁は、どれも下り坂（ボールが乗っても転がり落ちる）
    walls: [...WALLS, segment(144, 322, 184, 292), segment(184, 292, 224, 322), segment(8, 318, 52, 350), segment(360, 318, 316, 350)],
    bumpers: [bumper(104, 262), bumper(264, 262), bumper(184, 408)],
    targets: [
        segment(78, 206, 104, 190), segment(114, 184, 140, 168),
        segment(228, 168, 254, 184), segment(264, 190, 290, 206)
    ]
};

export const TABLES = { classic, side, roof };
export const TABLE_IDS = Object.keys(TABLES);
export const normalizeTable = (id) => (TABLE_IDS.includes(id) ? id : 'classic');
