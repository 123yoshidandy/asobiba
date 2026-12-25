/**
 * 駒の名前と棋譜の表記（日本将棋連盟の棋譜の書き方に合わせる）
 * - 「▲7六歩」「△同　歩」「▲2二角成」「▲3三桂不成」「▲5五角打」
 * - 同じ駒が2枚以上その升へ行けるときは、動きの「上・引・寄」、位置の「右・左」、まっすぐ上がる「直」で区別する
 */

import {
    SENTE, FU, KY, KE, GI, KI, KA, HI, OU, TO, NY, NK, NG, UM, RY,
    typeOf, rowOf, colOf, fileOf, rankOf, moveFrom, moveTo, isDrop, dropType, isPromote, canPromoteType, inZone,
    Position, HANDICAPS
} from './rules.js';

// 盤に描く1文字（後手の玉は「王」）
export const PIECE_CHAR = {
    [FU]: '歩', [KY]: '香', [KE]: '桂', [GI]: '銀', [KI]: '金', [KA]: '角', [HI]: '飛', [OU]: '玉',
    [TO]: 'と', [NY]: '杏', [NK]: '圭', [NG]: '全', [UM]: '馬', [RY]: '龍'
};
export const pieceChar = (side, type) => (type === OU && side !== SENTE ? '王' : PIECE_CHAR[type]);

// 棋譜での名前
export const PIECE_NAME = {
    [FU]: '歩', [KY]: '香', [KE]: '桂', [GI]: '銀', [KI]: '金', [KA]: '角', [HI]: '飛', [OU]: '玉',
    [TO]: 'と', [NY]: '成香', [NK]: '成桂', [NG]: '成銀', [UM]: '馬', [RY]: '龍'
};

// 禽将棋（tori.js）の駒。種類の番号は本将棋のものを使い回す。鶉の左右は、盤の駒では隅の小さな字で分ける（art.js）
const TORI_CHAR = { 1: '燕', 2: '雉', 3: '鶉', 4: '鶉', 5: '鶴', 6: '鷹', 8: '鵬', 9: '鳫', 14: '鵰' };
const TORI_NAMES = { ...TORI_CHAR, 3: '左鶉', 4: '右鶉' };
export const pieceName = (type, variant) => (variant === 'tori' ? TORI_NAMES : PIECE_NAME)[type];
export const toriChar = (type) => TORI_CHAR[type];

export const ZEN = ['', '１', '２', '３', '４', '５', '６', '７', '８', '９'];
export const KAN = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
export const SIDE_MARK = ['▲', '△'];
export const SIDE_NAME = ['先手', '後手'];

// 席ごとの呼び名と印。upper は駒落ちの上手の席（平手は null）。上手は先に指すが、慣例どおり △ で書く
export const sideNames = (upper = null) => (upper === null ? SIDE_NAME : [0, 1].map(side => (side === upper ? '上手' : '下手')));
export const sideMarks = (upper = null) => (upper === null ? SIDE_MARK : [0, 1].map(side => (side === upper ? '△' : '▲')));

export const squareName = (sq) => `${ZEN[fileOf(sq)]}${KAN[rankOf(sq)]}`;

// 局面 pos（指す前）で手 m を棋譜の文字にする。prevTo は直前の手の行き先（「同」に使う）
export function moveText(pos, m, prevTo = null, marks = SIDE_MARK) {
    const us = pos.side;
    const to = moveTo(m);
    const place = to === prevTo ? '同' : squareName(to);
    const legal = pos.legalMoves();
    if (isDrop(m)) {
        const type = dropType(m);
        // 盤の同じ駒もその升へ行けるときだけ「打」を付ける
        const alsoMove = legal.some(x => !isDrop(x) && moveTo(x) === to && pos.board[moveFrom(x)] === us * 16 + type);
        return `${marks[us]}${join(place, PIECE_NAME[type])}${alsoMove ? '打' : ''}`;
    }
    const from = moveFrom(m);
    const p = pos.board[from];
    const type = typeOf(p);
    const others = [...new Set(legal.filter(x => !isDrop(x) && moveTo(x) === to && moveFrom(x) !== from && pos.board[moveFrom(x)] === p).map(moveFrom))];
    const rel = others.length ? relative(us, type, from, to, others) : '';
    const promo = pos.kyoto ? '' : isPromote(m) ? '成' : canPromoteType(type) && (inZone(us, from, pos.size) || inZone(us, to, pos.size)) ? '不成' : '';
    return `${marks[us]}${join(place, PIECE_NAME[type])}${rel}${promo}`;
}

const join = (place, name) => (place === '同' && name.length === 1 ? `同　${name}` : `${place}${name}`);

// 指す側から見た向き：上がる（前）が負、右が大きい
function relative(us, type, from, to, others) {
    const sign = us === SENTE ? 1 : -1;
    const dy = (f) => Math.sign((rowOf(to) - rowOf(f)) * sign);
    const x = (f) => colOf(f) * sign;
    const vertical = (f) => (dy(f) < 0 ? '上' : dy(f) > 0 ? '引' : '寄');
    // まっすぐ上がる手は「直」（龍・馬には使わない）
    if (type !== RY && type !== UM && dy(from) < 0 && colOf(from) === colOf(to)) return '直';
    if (others.every(f => vertical(f) !== vertical(from))) return vertical(from);
    const side = (group) => {
        if (group.every(f => x(f) < x(from))) return '右';
        if (group.every(f => x(f) > x(from))) return '左';
        return '';
    };
    const alone = side(others);
    if (alone) return alone;
    // 左右だけでは分からないときは、同じ動きの駒の中の左右と、動きを合わせる
    const same = others.filter(f => vertical(f) === vertical(from));
    return `${side(same)}${vertical(from)}`;
}

// ---- 終局のあとにコピーする棋譜（KIF 形式。http://kakinoki.o.oo7.jp/kif_format.html） ----

const KIF_LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// KIF で正しく書ける対局か：本将棋の平手と駒落ち。衝立・持ち駒なし・安南・王手勝ち・配置ランダム・小さい盤などは出さない
export const canExport = (view) => Boolean(view?.over && view.variant === 'standard' && view.goal === 'standard'
    && !view.fog && !view.noHand && !view.annan && view.layoutSeed === null
    && view.logs.length && view.logs.length === view.logCount);   // オンラインで手順が途中からしかなければ出さない

// ビューの棋譜の文字（logs）を、はじめの局面から1手ずつ指し手に戻して、KIF の行にする（戻せなければ null）
function kifMoves(view) {
    const pos = view.handicap ? Position.handicap(view.handicap, view.upper) : Position.initial();
    const marks = sideMarks(view.upper);
    // 駒落ちの上手は、盤の向こう側（後手の側）に書く。席0が上手なら、盤を半回転する
    const at = (sq) => (view.upper === 0 ? 80 - sq : sq);
    let prevTo = null;
    const lines = [];
    for (const [i, text] of view.logs.entries()) {
        const m = pos.legalMoves().find(x => moveText(pos, x, prevTo, marks) === text);
        if (m === undefined) return null;
        const to = moveTo(m);
        const place = to === prevTo ? '同　' : squareName(at(to));
        let line;
        if (isDrop(m)) {
            line = `${place}${PIECE_NAME[dropType(m)]}打`;
        } else {
            const from = at(moveFrom(m));
            line = `${place}${PIECE_NAME[typeOf(pos.board[moveFrom(m)])]}${isPromote(m) ? '成' : ''}(${fileOf(from)}${rankOf(from)})`;
        }
        pos.make(m);
        prevTo = to;
        lines.push(`${String(i + 1).padStart(4)} ${line}`);
    }
    return lines;
}

// view は先手後手の順（0：先手）。level は CPU の強さの id（分からなければ省く）。出せない対局は null
export function kifText(view, { level = null } = {}) {
    const moves = canExport(view) ? kifMoves(view) : null;
    if (!moves) return null;
    const names = sideNames(view.upper);
    const player = (p) => (p.isCPU ? `CPU${KIF_LEVELS[level] ? `（${KIF_LEVELS[level]}）` : ''}` : 'プレイヤー');
    // 駒落ちは下手を先に書く
    const order = view.upper === null ? [0, 1] : [1 - view.upper, view.upper];
    const lines = [
        `手合割：${view.handicap ? HANDICAPS[view.handicap].label : '平手'}`,
        ...order.map(side => `${names[side]}：${player(view.players[side])}`),
        '手数----指手---------消費時間--',
        ...moves
    ];
    const count = view.logs.length;
    const { winner, reason } = view;
    // 最後の行の語は、手番の側から見たもの。手番でない側の投了は書けないので、まとめの行だけにする
    const toMove = (count + (view.upper ?? 0)) % 2;
    const end = {
        checkmate: '詰み',
        resign: winner === toMove ? null : '投了',
        timeout: '切れ負け',
        repetition: '千日手',
        'perpetual-check': winner === toMove ? '反則勝ち' : '反則負け'
    }[reason];
    if (end) lines.push(`${String(count + 1).padStart(4)} ${end}`);
    lines.push(winner === null ? `まで${count}手で千日手` : `まで${count}手で${reason === 'timeout' ? '時間切れにより' : ''}${names[winner]}の勝ち`);
    return `${lines.join('\n')}\n`;
}
