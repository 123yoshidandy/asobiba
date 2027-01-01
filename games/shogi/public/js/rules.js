/**
 * 将棋（本将棋）の盤と駒の動き（DOM に依存しない）
 * ゲームの進行（game.js）と CPU の読み（engine.js）が、同じ Position を使う
 *
 * 盤：sq = 段 × 9 + 列。段 0 が一段目（上、後手の陣）、列 0 が9筋（左）。筋 = 9 − 列、段 = 段 + 1
 * 駒：0 は空き。先手の駒は種類の番号そのまま、後手の駒は 16 + 種類（side = 駒 >> 4、種類 = 駒 & 15）
 * 手：整数。from | to << 7 | 成る << 14。打つ手の from は 80 + 種類（81〜87）
 *
 * 合法手 = 駒の動きどおりの手 − 王手を放置する手 − 打ち歩詰め
 * 安南将棋（annan）：真後ろに味方がいる駒は、その味方の駒の動きになる（連鎖はしない。後ろの駒の元の種類の動き）
 * 二歩・行き所のない駒（打つ手と、成らずに動く手）は、手を作るときに除く
 */

import { createRandom, shuffle } from './random.js';

export const SIZE = 9;
export const SENTE = 0;
export const GOTE = 1;
export const FU = 1, KY = 2, KE = 3, GI = 4, KI = 5, KA = 6, HI = 7, OU = 8;
export const TO = 9, NY = 10, NK = 11, NG = 12, UM = 14, RY = 15;
export const PROMOTE = 8;
export const HAND_TYPES = [HI, KA, KI, GI, KE, KY, FU];   // 持ち駒を並べる順
export const PROMOTE_FLAG = 1 << 14;
export const DROP_BASE = 80;

export const pieceOf = (side, type) => side * 16 + type;
export const sideOf = (p) => p >> 4;
export const typeOf = (p) => p & 15;
export const unpromote = (t) => (t > PROMOTE ? t - PROMOTE : t);
export const canPromoteType = (t) => t <= HI && t !== KI;
// 京都将棋の表と裏（指すたびに裏返る。王は裏返らない）：歩⇔飛、香⇔と、桂⇔金、銀⇔角
export const KYOTO_FLIP = [0, HI, TO, KI, KA, KE, GI, FU, OU, KY];
// 持ち駒にするときの種類（組のうち、番号の小さい方）。打つときは、どちらの面でも打てる
export const KYOTO_BASE = [0, FU, KY, KE, GI, KE, GI, FU, OU, KY];

export const rowOf = (sq) => Math.floor(sq / SIZE);
export const colOf = (sq) => sq % SIZE;
export const fileOf = (sq) => SIZE - colOf(sq);
export const rankOf = (sq) => rowOf(sq) + 1;
export const sqOf = (file, rank) => (rank - 1) * SIZE + (SIZE - file);

// 手の整数との変換
export const makeMove = (from, to, promote = false) => from | (to << 7) | (promote ? PROMOTE_FLAG : 0);
export const makeDrop = (type, to) => (DROP_BASE + type) | (to << 7);
export const moveFrom = (m) => m & 127;
export const moveTo = (m) => (m >> 7) & 127;
export const isPromote = (m) => (m & PROMOTE_FLAG) !== 0;
export const isDrop = (m) => (m & 127) > DROP_BASE;
export const dropType = (m) => (m & 127) - DROP_BASE;

// 5×5 の将棋は、9×9 の盤の右上（1〜5筋、一〜五段）を使う。升の番号と棋譜の表記は本将棋と同じ
export const FIVE = 5;
export const FIVE_INSIDE = Array.from({ length: 81 }, (_, sq) => rowOf(sq) < FIVE && colOf(sq) >= SIZE - FIVE);

// 敵陣（成れる段）と、行き所のない段。size は盤の1辺（9 か 5。5×5 の敵陣は一番奥の1段）
export const inZone = (side, sq, size = SIZE) => (side === SENTE ? rowOf(sq) : size - 1 - rowOf(sq)) < (size === FIVE ? 1 : 3);
export function deadEnd(side, type, sq, size = SIZE) {
    const r = side === SENTE ? rowOf(sq) : size - 1 - rowOf(sq);   // 自分から見て一番奥が 0
    if (type === FU || type === KY) return r === 0;
    if (type === KE) return r <= 1;
    return false;
}

// ---- 駒の動き（先手から見た向き。上が -1。後手は上下左右を反転する） ----

const ALL8 = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
const GOLD = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, 0]];
const DIAG = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const ORTH = [[-1, 0], [1, 0], [0, -1], [0, 1]];
const STEP_DIRS = {
    [FU]: [[-1, 0]],
    [KE]: [[-2, -1], [-2, 1]],
    [GI]: [[-1, -1], [-1, 0], [-1, 1], [1, -1], [1, 1]],
    [KI]: GOLD, [TO]: GOLD, [NY]: GOLD, [NK]: GOLD, [NG]: GOLD,
    [OU]: ALL8,
    [UM]: ORTH,
    [RY]: DIAG
};
const SLIDE_DIRS = { [KY]: [[-1, 0]], [KA]: DIAG, [HI]: ORTH, [UM]: DIAG, [RY]: ORTH };

// STEPS[side][type][sq]：1歩で行ける升。RAYS[side][type][sq]：走る向きごとの升の列
export const STEPS = [[], []];
export const RAYS = [[], []];
for (const side of [SENTE, GOTE]) {
    const sign = side === SENTE ? 1 : -1;
    for (let type = 0; type < 16; type++) {
        STEPS[side][type] = [];
        RAYS[side][type] = [];
        for (let sq = 0; sq < 81; sq++) {
            const r = rowOf(sq);
            const c = colOf(sq);
            const inside = (rr, cc) => rr >= 0 && rr < SIZE && cc >= 0 && cc < SIZE;
            STEPS[side][type][sq] = (STEP_DIRS[type] ?? [])
                .map(([dr, dc]) => [r + dr * sign, c + dc * sign])
                .filter(([rr, cc]) => inside(rr, cc))
                .map(([rr, cc]) => rr * SIZE + cc);
            RAYS[side][type][sq] = (SLIDE_DIRS[type] ?? []).map(([dr, dc]) => {
                const ray = [];
                for (let rr = r + dr * sign, cc = c + dc * sign; inside(rr, cc); rr += dr * sign, cc += dc * sign) ray.push(rr * SIZE + cc);
                return ray;
            }).filter(ray => ray.length);
        }
    }
}

// 5×5 の盤の外を除いた動き（盤は四角なので、走る駒の升の列は途中で切れるだけ）
const onlyInside = (list) => list.filter(sq => FIVE_INSIDE[sq]);
const FIVE_STEPS = STEPS.map(types => types.map(squares => squares.map(onlyInside)));
const FIVE_RAYS = RAYS.map(types => types.map(squares => squares.map(rays => rays.map(onlyInside).filter(ray => ray.length))));

// 利きの判定は CPU の読みがいちばん多く呼ぶので、升から8方向へ延びる線ごとに「どの種類の駒が利くか」を先に表にする
// adjacent：線の1升目にいる駒が利く種類のビット、slide：線の上で最初に当たった駒が利く種類のビット
const bit = (...types) => types.reduce((m, t) => m | 1 << t, 0);
const GOLD_BITS = bit(KI, TO, NY, NK, NG);
const attackTables = new Map();   // 盤の大きさ（動きの表）ごと
function attackTableOf(steps, rays) {
    let table = attackTables.get(steps);
    if (table) return table;
    const cells = [];
    const lines = [];     // 升*2+by ごとの線の範囲
    const lineFrom = new Int16Array(81 * 2 + 1);
    const cellFrom = [0];
    const adjacent = [];
    const slide = [];
    const jumps = [];
    for (let sq = 0; sq < 81; sq++) {
        for (const by of [SENTE, GOTE]) {
            const opp = by ^ 1;
            // 8方向の線は、飛車と角の線
            for (const ray of [...rays[opp][HI][sq], ...rays[opp][KA][sq]]) {
                const first = ray[0];
                let near = 0;
                let far = 0;
                if (steps[opp][FU][sq].includes(first)) near |= bit(FU);
                if (steps[opp][GI][sq].includes(first)) near |= bit(GI);
                if (steps[opp][KI][sq].includes(first)) near |= GOLD_BITS;
                if (steps[opp][OU][sq].includes(first)) near |= bit(OU, UM, RY);
                if (rays[opp][KY][sq].some(r => r[0] === first)) far |= bit(KY);
                if (rays[opp][KA][sq].some(r => r[0] === first)) far |= bit(KA, UM);
                if (rays[opp][HI][sq].some(r => r[0] === first)) far |= bit(HI, RY);
                cells.push(...ray);
                cellFrom.push(cells.length);
                adjacent.push(near);
                slide.push(far);
            }
            lineFrom[sq * 2 + by + 1] = adjacent.length;
            const knights = steps[opp][KE][sq];
            jumps.push([knights[0] ?? -1, knights[1] ?? -1]);
        }
    }
    table = {
        lineFrom,
        cellFrom: Int16Array.from(cellFrom),
        cells: Uint8Array.from(cells),
        adjacent: Int32Array.from(adjacent),
        slide: Int32Array.from(slide),
        jumps: Int8Array.from(jumps.flat())
    };
    attackTables.set(steps, table);
    return table;
}

// 真後ろ（指す側から見て1段手前）の升。盤の外は -1
export const behindOf = (side, sq) => {
    const back = side === SENTE ? sq + SIZE : sq - SIZE;
    return back >= 0 && back < 81 ? back : -1;
};

// 安南将棋で、sq に side の種類 own の駒があるときの動きの種類。ignore の升は空きとみなす（そこから動いてくる駒）
export function effectiveType(board, sq, side = sideOf(board[sq]), own = typeOf(board[sq]), ignore = -1) {
    const back = behindOf(side, sq);
    const p = back >= 0 && back !== ignore ? board[back] : 0;
    return p && sideOf(p) === side ? typeOf(p) : own;
}

// ---- 駒落ち ----

// 上手（駒を落とす側）から外す駒の升。上手が後手（上）のときの升で書く（先手が上手なら 180 度回した升）
// 香落ちは上手の左の香（1一）。並びは手合の軽い順
export const HANDICAPS = {
    lance: { label: '香落ち', squares: [sqOf(1, 1)] },
    bishop: { label: '角落ち', squares: [sqOf(2, 2)] },
    rook: { label: '飛車落ち', squares: [sqOf(8, 2)] },
    two: { label: '二枚落ち', squares: [sqOf(8, 2), sqOf(2, 2)] },
    four: { label: '四枚落ち', squares: [sqOf(8, 2), sqOf(2, 2), sqOf(1, 1), sqOf(9, 1)] },
    six: { label: '六枚落ち', squares: [sqOf(8, 2), sqOf(2, 2), sqOf(1, 1), sqOf(9, 1), sqOf(2, 1), sqOf(8, 1)] }
};

// ---- 初期配置のランダム ----
// 先手の1段目の駒の並びを seed で入れ替え、角と飛の位置も半分の確率で入れ替える。後手は点対称。歩は動かさない（二歩はできない）
// 次の2つを満たす並びを選ぶ
// - 玉は3〜7筋（端に寄せない）
// - 角と飛の升を、1段目の駒が守っている（歩を突いた直後の角交換などで、ただで取られないように）
const BACK_RANK = [KY, KY, KE, KE, GI, GI, KI, KI, OU];
const rankText = { [KY]: 'l', [KE]: 'n', [GI]: 's', [KI]: 'g', [OU]: 'k', [KA]: 'b', [HI]: 'r' };

// 1段目の駒（列 0〜8）が、2段目の列 col の味方を守っているか
const guards = (back, col) => [col - 1, col, col + 1].some(c => {
    const t = back[c];
    if (c === col) return t === KY || t === KI || t === OU;
    return t === GI || t === KI || t === OU;
});

// seed から { back: 1段目の駒の種類（先手から見て左の列から）, swapped: 角と飛を入れ替えたか }
export function randomSetup(seed) {
    const random = createRandom(seed);
    const swapped = random() < 0.5;
    for (;;) {
        const back = shuffle([...BACK_RANK], random);
        const king = back.indexOf(OU);
        // 角と飛の列は 1（8筋）と 7（2筋）
        if (king >= 2 && king <= 6 && guards(back, 1) && guards(back, 7)) return { back, swapped };
    }
}

// ランダムな配置の SFEN
export function randomSfen(seed) {
    const { back, swapped } = randomSetup(seed);
    const own = back.map(t => rankText[t].toUpperCase()).join('');
    const enemy = [...back].reverse().map(t => rankText[t]).join('');
    const second = swapped ? '1R5B1' : '1B5R1';
    const enemySecond = swapped ? '1b5r1' : '1r5b1';
    return `${enemy}/${enemySecond}/ppppppppp/9/9/9/PPPPPPPPP/${second}/${own} b -`;
}

// ---- 局面の同一性（CPU の読みで使うハッシュ。2つの 32bit を合わせて 53bit の数にする） ----

const zobrist = (() => {
    const random = createRandom(0x5106);
    const next = () => Math.floor(random() * 2 ** 32) | 0;
    const board = Array.from({ length: 32 }, () => Array.from({ length: 81 }, () => [next(), next()]));
    const hand = Array.from({ length: 2 }, () => Array.from({ length: 8 }, () => Array.from({ length: 19 }, () => [next(), next()])));
    return { board, hand, side: [next(), next()] };
})();

// ---- 局面 ----

export class Position {
    constructor() {
        this.board = new Array(81).fill(0);
        this.hands = [new Array(8).fill(0), new Array(8).fill(0)];
        this.side = SENTE;
        this.kings = [-1, -1];
        this.h1 = 0;
        this.h2 = 0;
        this.caps = [];     // 取った駒（unmake で戻す）
        this.checkWins = false;   // 「王手で勝ち」の遊び方（王手が勝ちなので、打ち歩詰めの禁じ手はない）
        this.noHand = false;      // 「持ち駒なし」の遊び方（取った駒は使えない）
        this.annan = false;       // 安南将棋（真後ろの味方の動きになる）
        this.kyoto = false;       // 京都将棋（指すたびに裏返る。成り・二歩・打ち歩詰め・行き所の決まりはない）
        this.useSize(SIZE);
    }

    // 盤の1辺（9 か 5）と、その大きさの動きの表
    useSize(size) {
        this.size = size;
        this.steps = size === FIVE ? FIVE_STEPS : STEPS;
        this.rays = size === FIVE ? FIVE_RAYS : RAYS;
        // 表は列挙されない持ち方にする（局面の比較や複製に混ざらないように）
        Object.defineProperty(this, 'attacks', { value: attackTableOf(this.steps, this.rays), writable: true, configurable: true });
    }

    // 5×5 の最初の局面（玉・金・銀・角・飛と歩が1枚ずつ）
    static five() {
        return Position.fromSfen('rbsgk/4p/5/P4/KGSBR b -');
    }

    static initial() {
        return Position.fromSfen('lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b -');
    }

    // 京都将棋の最初の局面（5×5。先手は左から と・銀・玉・金・歩。後手は点対称）
    static kyoto() {
        const pos = Position.fromSfen('pgks+p/5/5/5/+PSKGP b -');
        pos.kyoto = true;
        return pos;
    }

    // 安南将棋の最初の局面。2筋と8筋の歩が1つ前に出る（通常の配置だと、初手から飛車の動きの歩が走れるため）
    static annan() {
        const pos = Position.fromSfen('lnsgkgsnl/1r5b1/p1ppppp1p/1p5p1/9/1P5P1/P1PPPPP1P/1B5R1/LNSGKGSNL b -');
        pos.annan = true;
        return pos;
    }

    // 初期配置がランダムな局面（randomSfen）
    static random(seed) {
        return Position.fromSfen(randomSfen(seed));
    }

    // 駒落ちの最初の局面。upper は上手の側（SENTE・GOTE）で、上手から先に指す
    static handicap(id, upper) {
        const pos = Position.initial();
        for (const sq of HANDICAPS[id].squares) pos.board[upper === GOTE ? sq : 80 - sq] = 0;
        pos.side = upper;
        pos.refresh();
        return pos;
    }

    // SFEN（盤・手番・持ち駒。手数は読まない）
    static fromSfen(sfen) {
        const pos = new Position();
        const [boardText, sideText = 'b', handText = '-'] = sfen.trim().split(/\s+/);
        const rows = boardText.split('/');
        if (rows.length !== SIZE && rows.length !== FIVE) throw new Error('SFEN の段の数が正しくありません');
        pos.useSize(rows.length);
        const left = SIZE - pos.size;   // 5×5 は右の5列
        rows.forEach((row, r) => {
            let c = 0;
            for (let i = 0; i < row.length; i++) {
                const ch = row[i];
                if (/\d/.test(ch)) {
                    c += Number(ch);
                    continue;
                }
                let promoted = false;
                let letter = ch;
                if (ch === '+') {
                    promoted = true;
                    letter = row[++i];
                }
                const type = SFEN_TYPES[letter.toUpperCase()];
                if (!type) throw new Error(`SFEN の駒が正しくありません: ${letter}`);
                const side = letter === letter.toUpperCase() ? SENTE : GOTE;
                pos.board[r * SIZE + left + c] = pieceOf(side, promoted ? type + PROMOTE : type);
                c++;
            }
            if (c !== pos.size) throw new Error('SFEN の列の数が正しくありません');
        });
        pos.side = sideText === 'w' ? GOTE : SENTE;
        if (handText !== '-') {
            for (const [, count, letter] of handText.matchAll(/(\d*)([A-Za-z])/g)) {
                const side = letter === letter.toUpperCase() ? SENTE : GOTE;
                pos.hands[side][SFEN_TYPES[letter.toUpperCase()]] += count ? Number(count) : 1;
            }
        }
        pos.refresh();
        return pos;
    }

    toSfen() {
        const rows = [];
        for (let r = 0; r < this.size; r++) {
            let text = '';
            let empty = 0;
            for (let c = SIZE - this.size; c < SIZE; c++) {
                const p = this.board[r * SIZE + c];
                if (!p) {
                    empty++;
                    continue;
                }
                if (empty) text += empty;
                empty = 0;
                const type = typeOf(p);
                const letter = SFEN_LETTERS[unpromote(type)];
                text += (type > PROMOTE ? '+' : '') + (sideOf(p) === SENTE ? letter : letter.toLowerCase());
            }
            if (empty) text += empty;
            rows.push(text);
        }
        let hand = '';
        for (const side of [SENTE, GOTE]) {
            for (const type of HAND_TYPES) {
                const n = this.hands[side][type];
                if (!n) continue;
                const letter = side === SENTE ? SFEN_LETTERS[type] : SFEN_LETTERS[type].toLowerCase();
                hand += (n > 1 ? n : '') + letter;
            }
        }
        return `${rows.join('/')} ${this.side === SENTE ? 'b' : 'w'} ${hand || '-'}`;
    }

    // 玉の位置とハッシュを、盤と持ち駒から作り直す
    refresh() {
        this.kings = [-1, -1];
        this.h1 = 0;
        this.h2 = 0;
        this.board.forEach((p, sq) => {
            if (!p) return;
            if (typeOf(p) === OU) this.kings[sideOf(p)] = sq;
            this.h1 ^= zobrist.board[p][sq][0];
            this.h2 ^= zobrist.board[p][sq][1];
        });
        for (const side of [SENTE, GOTE]) {
            for (let t = 1; t < 8; t++) {
                this.h1 ^= zobrist.hand[side][t][this.hands[side][t]][0];
                this.h2 ^= zobrist.hand[side][t][this.hands[side][t]][1];
            }
        }
        if (this.side === GOTE) {
            this.h1 ^= zobrist.side[0];
            this.h2 ^= zobrist.side[1];
        }
    }

    get key() {
        return (this.h1 >>> 0) * 2097152 + (this.h2 >>> 11);
    }

    clone() {
        const pos = new Position();
        pos.board = [...this.board];
        pos.hands = [[...this.hands[0]], [...this.hands[1]]];
        pos.side = this.side;
        pos.kings = [...this.kings];
        pos.h1 = this.h1;
        pos.h2 = this.h2;
        pos.checkWins = this.checkWins;
        pos.noHand = this.noHand;
        pos.annan = this.annan;
        pos.kyoto = this.kyoto;
        pos.useSize(this.size);
        return pos;
    }

    // ---- 手を指す・戻す ----

    setPiece(sq, p) {
        const old = this.board[sq];
        if (old) {
            this.h1 ^= zobrist.board[old][sq][0];
            this.h2 ^= zobrist.board[old][sq][1];
        }
        this.board[sq] = p;
        if (p) {
            this.h1 ^= zobrist.board[p][sq][0];
            this.h2 ^= zobrist.board[p][sq][1];
            if (typeOf(p) === OU) this.kings[sideOf(p)] = sq;
        }
    }

    addHand(side, type, delta) {
        const z = zobrist.hand[side][type];
        const n = this.hands[side][type];
        this.h1 ^= z[n][0] ^ z[n + delta][0];
        this.h2 ^= z[n][1] ^ z[n + delta][1];
        this.hands[side][type] = n + delta;
    }

    flipSide() {
        this.side ^= 1;
        this.h1 ^= zobrist.side[0];
        this.h2 ^= zobrist.side[1];
    }

    make(m) {
        const us = this.side;
        const from = m & 127;
        const to = (m >> 7) & 127;
        if (from > DROP_BASE) {
            const type = from - DROP_BASE;
            this.addHand(us, this.kyoto ? KYOTO_BASE[type] : type, -1);
            this.setPiece(to, pieceOf(us, type));
            this.caps.push(0);
        } else {
            const p = this.board[from];
            const cap = this.board[to];
            if (cap && !this.noHand) this.addHand(us, this.handType(cap), 1);
            this.setPiece(from, 0);
            this.setPiece(to, this.kyoto ? this.flipped(p) : m & PROMOTE_FLAG ? p + PROMOTE : p);
            this.caps.push(cap);
        }
        this.flipSide();
    }

    unmake(m) {
        this.flipSide();
        const us = this.side;
        const from = m & 127;
        const to = (m >> 7) & 127;
        const cap = this.caps.pop();
        if (from > DROP_BASE) {
            this.setPiece(to, 0);
            this.addHand(us, this.kyoto ? KYOTO_BASE[from - DROP_BASE] : from - DROP_BASE, 1);
        } else {
            const p = this.board[to];
            this.setPiece(to, cap);
            this.setPiece(from, this.kyoto ? this.flipped(p) : m & PROMOTE_FLAG ? p - PROMOTE : p);
            if (cap && !this.noHand) this.addHand(us, this.handType(cap), -1);
        }
    }

    // 京都将棋の裏返し（2回で元に戻る）
    flipped(p) {
        return pieceOf(sideOf(p), KYOTO_FLIP[typeOf(p)]);
    }

    // 取った駒 p が、持ち駒になるときの種類
    handType(p) {
        return this.kyoto ? KYOTO_BASE[typeOf(p)] : unpromote(typeOf(p));
    }

    // ---- 利き ----

    // 升 sq に、by の駒が利いているか
    attacked(sq, by) {
        if (sq < 0) return false;
        if (this.annan) return this.attackedAnnan(sq, by);
        const b = this.board;
        const { lineFrom, cellFrom, cells, adjacent, slide, jumps } = this.attacks;
        const knight = by * 16 + KE;
        const at = sq * 2 + by;
        const first = jumps[at * 2];
        const second = jumps[at * 2 + 1];
        if (first >= 0 && b[first] === knight) return true;
        if (second >= 0 && b[second] === knight) return true;
        for (let line = lineFrom[at], last = lineFrom[at + 1]; line < last; line++) {
            const start = cellFrom[line];
            for (let i = start, end = cellFrom[line + 1]; i < end; i++) {
                const p = b[cells[i]];
                if (!p) continue;
                if (p >> 4 === by && ((slide[line] | (i === start ? adjacent[line] : 0)) >> (p & 15) & 1)) return true;
                break;
            }
        }
        return false;
    }

    // from の駒（動きの種類 type）が to に利いているか
    reaches(from, type, to) {
        const side = sideOf(this.board[from]);
        if (this.steps[side][type][from].includes(to)) return true;
        for (const ray of this.rays[side][type][from]) {
            for (const x of ray) {
                if (x === to) return true;
                if (this.board[x]) break;
            }
        }
        return false;
    }

    attackedAnnan(sq, by) {
        const b = this.board;
        for (let from = 0; from < 81; from++) {
            const p = b[from];
            if (p && sideOf(p) === by && this.reaches(from, effectiveType(b, from), sq)) return true;
        }
        return false;
    }

    // 行き所のない駒か。安南将棋では、その升での動き（後ろの味方の動き）でも動けないときだけ
    // from：動かす駒の元の升（打つ手は -1）
    stuck(side, type, from, to) {
        if (this.kyoto || !deadEnd(side, type, to, this.size)) return false;
        return !this.annan || deadEnd(side, effectiveType(this.board, to, side, type, from), to, this.size);
    }

    inCheck(side = this.side) {
        return this.attacked(this.kings[side], side ^ 1);
    }

    // ---- 手の生成 ----

    // 駒の動きどおりの手（王手の放置と打ち歩詰めは、まだ除かない）。captures：取る手と成る手だけ
    pseudoMoves(list = [], { captures = false } = {}) {
        const us = this.side;
        const b = this.board;
        for (let sq = 0; sq < 81; sq++) {
            const p = b[sq];
            if (!p || sideOf(p) !== us) continue;
            const own = typeOf(p);
            const type = this.annan ? effectiveType(b, sq) : own;   // 動き方の種類（成りは自分の駒で決まる）
            for (const to of this.steps[us][type][sq]) {
                const target = b[to];
                if (target && sideOf(target) === us) continue;
                this.pushMove(list, sq, to, own, captures && !target);
            }
            for (const ray of this.rays[us][type][sq]) {
                for (const to of ray) {
                    const target = b[to];
                    if (target && sideOf(target) === us) break;
                    this.pushMove(list, sq, to, own, captures && !target);
                    if (target) break;
                }
            }
        }
        if (captures) return list;
        const hand = this.hands[us];
        let pawnFiles = 0;
        if (hand[FU]) {
            for (let sq = 0; sq < 81; sq++) if (b[sq] === us * 16 + FU) pawnFiles |= 1 << colOf(sq);
        }
        for (let type = 1; type < 8; type++) {
            if (!hand[type]) continue;
            for (let to = 0; to < 81; to++) {
                if (b[to] || (this.size === FIVE && !FIVE_INSIDE[to]) || this.stuck(us, type, -1, to)) continue;
                if (type === FU && !this.kyoto && pawnFiles & (1 << colOf(to))) continue;   // 二歩
                list.push((DROP_BASE + type) | (to << 7));
                if (this.kyoto) list.push((DROP_BASE + KYOTO_FLIP[type]) | (to << 7));
            }
        }
        return list;
    }

    // quietOnly：成れる手のうち、成る手だけを入れる（取らない手は入れない）
    pushMove(list, from, to, type, quietOnly) {
        const us = this.side;
        const m = from | (to << 7);
        // 京都将棋は、指せば必ず裏返るので、成るかどうかの手はない
        if (this.kyoto) {
            if (!quietOnly) list.push(m);
            return;
        }
        if (canPromoteType(type) && (inZone(us, from, this.size) || inZone(us, to, this.size))) {
            list.push(m | PROMOTE_FLAG);
            if (!quietOnly && !this.stuck(us, type, from, to)) list.push(m);
            return;
        }
        // 安南将棋では、歩・香・桂でなくても後ろの動きで奥まで行けるので、成れない駒は関係ない
        if (!quietOnly && !(this.annan && this.stuck(us, type, from, to))) list.push(m);
    }

    // 指した後の局面（make 済み）で、指した側の玉が取られないか・打ち歩詰めでないか
    // m は直前に make した手。手番は相手に移っている
    legalAfter(m) {
        const us = this.side ^ 1;
        if (this.attacked(this.kings[us], this.side)) return false;
        if (!this.checkWins && !this.kyoto && (m & 127) === DROP_BASE + FU) {
            const to = (m >> 7) & 127;
            const ahead = us === SENTE ? to - SIZE : to + SIZE;
            // 安南将棋は、打った歩のその場の動きが王手になっているとき
            const checks = this.annan ? this.reaches(to, effectiveType(this.board, to), this.kings[this.side]) : this.kings[this.side] === ahead;
            if (checks && !this.hasLegalMove()) return false;   // 打ち歩詰め
        }
        return true;
    }

    isLegal(m) {
        this.make(m);
        const ok = this.legalAfter(m);
        this.unmake(m);
        return ok;
    }

    legalMoves() {
        return this.pseudoMoves().filter(m => this.isLegal(m));
    }

    hasLegalMove() {
        const list = this.pseudoMoves();
        for (const m of list) if (this.isLegal(m)) return true;
        return false;
    }

    // 手番の側に、王手をかけられる手があるか
    canCheck() {
        for (const m of this.pseudoMoves()) {
            this.make(m);
            const ok = this.inCheck() && this.legalAfter(m);
            this.unmake(m);
            if (ok) return true;
        }
        return false;
    }

    // 手を指すと王手になるか
    givesCheck(m) {
        this.make(m);
        const check = this.inCheck();
        this.unmake(m);
        return check;
    }
}

const SFEN_TYPES = { P: FU, L: KY, N: KE, S: GI, G: KI, B: KA, R: HI, K: OU };
const SFEN_LETTERS = Object.fromEntries(Object.entries(SFEN_TYPES).map(([k, v]) => [v, k]));

// 手数 depth の局面の数（テスト用）
export function perft(pos, depth) {
    if (depth === 0) return 1;
    const moves = pos.legalMoves();
    if (depth === 1) return moves.length;
    let n = 0;
    for (const m of moves) {
        pos.make(m);
        n += perft(pos, depth - 1);
        pos.unmake(m);
    }
    return n;
}
