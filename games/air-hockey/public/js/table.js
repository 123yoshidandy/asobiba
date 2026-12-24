/**
 * 台の大きさと物理の定数
 * 長さの単位は「ユニット」（台は幅600×高さ1000）。ゲームの中では 1ユニット = FP（1024）の固定小数点の整数で持つ
 * 席0は台の下（y が大きい側）、席1は台の上。ゴールは台の上の端と下の端の真ん中にある
 */

export const FP = 1024;
export const FPS = 60;
export const FRAME_MS = 1000 / FPS;

export const W = 600;
export const H = 1000;
export const R_PUCK = 30;
export const R_MALLET = 52;
export const POST_R = 8;
export const GOAL_L = 150;           // ゴールの口（x の範囲）
export const GOAL_R = 450;
export const MID_MARGIN = 30;        // マレットの中心は、中央線からこれだけ自分の側に置く

export const TW = W * FP;
export const TH = H * FP;

export const MALLET_SPEED = 34 * FP;  // マレットが1フレームに動ける最大の距離
export const MAX_PUCK = 46 * FP;      // パックの最高速（1フレーム）
export const SUBSTEPS = 4;            // 1フレームを分けて当たりを調べる（すり抜けない）
export const MALLET_E = 85;           // マレットに当たったときの反発（%）
export const WALL_E = 92;             // 壁（%）
export const FRICTION_DIV = 400;      // 摩擦：1フレームに速さの 1/400 と 1 ずつ減る

export const SERVE_FRAMES = 90;       // 試合の始まりと、得点のあとのサーブまでの待ち
export const GOAL_FRAMES = 70;        // 得点の演出の長さ
export const STALL_FRAMES = 600;      // パックが同じ側に10秒とどまったら、その人の反則で相手のサーブ

export const POINTS = [5, 7, 11];
export const DEFAULT_POINTS = 7;
export const normalizePoints = (n) => (POINTS.includes(Number(n)) ? Number(n) : DEFAULT_POINTS);

// 「ゴールが動く」：ゴールの口の x のずれ（ユニット）。end 0 は上の端、1 は下の端。点対称に動くので、どちらの席にも同じ条件
export const GOAL_SWING = 100;          // 左右に動く幅
export const GOAL_PERIOD = 480;         // 1往復のフレーム数
export function goalShift(frame, end, moving) {
    if (!moving) return 0;
    const quarter = GOAL_PERIOD / 4;
    const t = frame % GOAL_PERIOD;
    const v = t < quarter ? t : t < quarter * 3 ? quarter * 2 - t : t - GOAL_PERIOD;
    const shift = Math.round(v * GOAL_SWING / quarter);
    return end === 0 ? shift : -shift;
}

export const normalizePucks = (n) => (Number(n) === 2 ? 2 : 1);

// マレットの動ける範囲（席ごと。中心の座標・FP）
export function malletRange(seat) {
    const minX = R_MALLET * FP;
    const maxX = (W - R_MALLET) * FP;
    return seat === 0
        ? { minX, maxX, minY: (H / 2 + MID_MARGIN) * FP, maxY: (H - R_MALLET) * FP }
        : { minX, maxX, minY: R_MALLET * FP, maxY: (H / 2 - MID_MARGIN) * FP };
}

// サーブされるパックの置き場所（席がサーブされる側）
export const serveSpot = (seat) => ({ x: TW / 2, y: seat === 0 ? Math.round(TH * 0.72) : Math.round(TH * 0.28) });
export const homeSpot = (seat) => ({ x: TW / 2, y: seat === 0 ? TH - 150 * FP : 150 * FP });
