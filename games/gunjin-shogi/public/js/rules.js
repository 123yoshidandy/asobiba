/**
 * 駒・盤・動き方・審判の判定（DOM に依存しない。ゲーム・CPU・画面で共通に使う）
 *
 * 盤は 横7 × 縦8（マスの番号は r*7+c。r は上から、c は左から）
 * 席0は下の3段（r=5〜7）、席1は上の3段（r=0〜2）に、21枚の駒を隙間なく並べる。間の2段（r=3・4）は空き
 * 駒は縦横に動く（斜めには動かない）。席0の前は上、席1の前は下
 */

import { createNormalizeLevel } from './cpu-levels.js';

// CPU の強さ。旧い名前（hard など）は読み込むときに今の名前へ読み替える
export const CPU_LEVELS = ['easy', 'normal', 'strong'];
const OLD_LEVELS = { hard: 'strong', expert: 'strong', master: 'strong', practice: 'easy', novice: 'easy' };
export const normalizeLevel = createNormalizeLevel({ aliases: OLD_LEVELS });

export const COLS = 7;
export const ROWS = 8;
export const CELLS = COLS * ROWS;
export const ZONE_ROWS = 3;
export const ZONE_SIZE = COLS * ZONE_ROWS; // 21
export const FLY_RANGE = 4;                  // 飛行機が1回で動けるマス数

/**
 * 駒の種類
 * power：強さ（大きいほど強い。同じなら相打ち）。move：動き方
 *   step   縦横に1マス
 *   rider  縦横どちらにも2マスまで（途中の駒は飛び越せない）
 *   tank   前へ2マスまで（途中の駒は飛び越せない）、横と後ろへは1マス
 *   flyer  縦横に4マスまで、途中の駒を飛び越える（奥の段まで一気に届かないよう、4マスに限る）
 *   none   動かない
 */
export const TYPES = {
    taisho: { name: '大将', power: 11, move: 'step', count: 1 },
    chujo: { name: '中将', power: 10, move: 'step', count: 1 },
    shojo: { name: '少将', power: 9, move: 'step', count: 1 },
    taisa: { name: '大佐', power: 8, move: 'step', count: 1 },
    chusa: { name: '中佐', power: 7, move: 'step', count: 1 },
    shosa: { name: '少佐', power: 6, move: 'step', count: 1 },
    taii: { name: '大尉', power: 5, move: 'step', count: 1 },
    chui: { name: '中尉', power: 4, move: 'step', count: 1 },
    shoi: { name: '少尉', power: 2, move: 'step', count: 1 },
    kihei: { name: '騎兵', power: 3, move: 'rider', count: 2 },
    sensha: { name: '戦車', power: 6, move: 'tank', count: 2 },
    hikoki: { name: '飛行機', power: 7, move: 'flyer', count: 2 },
    kohei: { name: '工兵', power: 1, move: 'step', count: 2 },
    jirai: { name: '地雷', power: 0, move: 'none', count: 2 },
    spy: { name: 'スパイ', power: 0, move: 'step', count: 1 },
    gunki: { name: '軍旗', power: 0, move: 'none', count: 1 }
};
export const TYPE_IDS = Object.keys(TYPES);
// 21枚の内訳（種類を、強い順に1枚ずつ数えた配列）
export const ARMY = TYPE_IDS.flatMap(id => Array(TYPES[id].count).fill(id));
export const isMovable = (type) => TYPES[type]?.move !== 'none';

export const rowOf = (sq) => Math.floor(sq / COLS);
export const colOf = (sq) => sq % COLS;
export const squareOf = (r, c) => r * COLS + c;

// 席の初期の陣のマス（昇順）。配置の配列の i 番目が、このマスの駒
export function zoneCells(seat) {
    const first = seat === 0 ? ROWS - ZONE_ROWS : 0;
    return Array.from({ length: ZONE_SIZE }, (_, i) => first * COLS + i);
}

// 席から見た「前」の行の向き（席0は上へ、席1は下へ）
export const forwardOf = (seat) => (seat === 0 ? -1 : 1);

// 配置が正しいか（ARMY と同じ内訳の並びか）
export function isValidLayout(layout) {
    if (!Array.isArray(layout) || layout.length !== ZONE_SIZE) return false;
    const left = {};
    ARMY.forEach(id => { left[id] = (left[id] ?? 0) + 1; });
    for (const id of layout) {
        if (typeof id !== 'string' || !Object.hasOwn(left, id) || left[id] <= 0) return false;
        left[id]--;
    }
    return true;
}

const DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1]]; // 上・下・左・右（[行, 列]）

/**
 * cells[sq] が null か { seat, type?, ... }（相手の駒の type は要らない）のとき、
 * マス from にいる、席 seat の種類 type の駒が動ける先のマス（攻め込む先を含む）を返す
 */
export function reachFrom(cells, from, seat, type) {
    const kind = TYPES[type]?.move ?? 'none';
    if (kind === 'none') return [];
    const out = [];
    const r0 = rowOf(from);
    const c0 = colOf(from);
    const fwd = forwardOf(seat);
    for (const [dr, dc] of DIRS) {
        const limit = kind === 'flyer' ? FLY_RANGE : kind === 'rider' ? 2 : (kind === 'tank' && dr === fwd ? 2 : 1);
        for (let k = 1; k <= limit; k++) {
            const r = r0 + dr * k;
            const c = c0 + dc * k;
            if (r < 0 || r >= ROWS || c < 0 || c >= COLS) break;
            const to = squareOf(r, c);
            const cell = cells[to];
            if (!cell) {
                out.push(to);
                continue;
            }
            if (cell.seat !== seat) out.push(to); // 攻め込む
            if (kind !== 'flyer') break;          // 飛行機以外は、駒を飛び越せない
        }
    }
    return out;
}

// 席 seat が動ける手をすべて挙げる（from の昇順）。cells は自分の駒の type が入っていること
export function legalMoves(cells, seat) {
    const list = [];
    for (let from = 0; from < CELLS; from++) {
        const cell = cells[from];
        if (!cell || cell.seat !== seat) continue;
        for (const to of reachFrom(cells, from, seat, cell.type)) list.push({ from, to });
    }
    return list;
}

/**
 * 審判の判定：攻め手の種類 attacker が、守り手の種類 defender にぶつかったときの結果
 * 戻り値：'attacker'（攻め手が残る）・'defender'（守り手が残る）・'tie'（相打ち）
 * - 軍旗は、ぶつかられたら負ける（取られたら、その人の負け）
 * - 地雷は、工兵以外のぶつかってきた駒を負かす（地雷は残る）。工兵が当たると地雷が取り除かれる
 * - スパイは、大将に攻め込んだときだけ、大将に勝つ。ほかの相手には負ける（同じスパイどうしは相打ち）
 * - それ以外は、強さを比べる。同じ強さなら相打ち
 */
export function resolveClash(attacker, defender) {
    if (defender === 'gunki') return 'attacker';
    if (defender === 'jirai') return attacker === 'kohei' ? 'attacker' : 'defender';
    if (attacker === 'spy' && defender === 'taisho') return 'attacker';
    const a = TYPES[attacker].power;
    const d = TYPES[defender].power;
    if (a === d) return 'tie';
    return a > d ? 'attacker' : 'defender';
}

// ぶつかった結果を、攻め手から見て 'win' / 'lose' / 'tie' で返す
export function outcomeOf(attacker, defender) {
    const r = resolveClash(attacker, defender);
    return r === 'attacker' ? 'win' : r === 'defender' ? 'lose' : 'tie';
}

// 配置を決める：1段目から順に、与えられた並べ方で組む（makeLayout は cpu-player.js）
export const typeName = (type) => TYPES[type]?.name ?? '？';
