/**
 * チェスのルールの中心（DOM に依存しない。ゲームの進行と CPU の読みの両方が使う）
 *
 * 盤は 0x88 の形（128 マス。sq = 段 × 16 + 列。段 0 が1段目＝白の側、列 0 が a 列）
 * 駒は「色 × 8 + 種類」の数（白 1〜6、黒 9〜14、空き 0）
 * 指し手は1つの整数：移動元 | 移動先 << 7 | 成る駒 << 14 | 種類 << 17（種類：ふつう・2マス進む・アンパッサン・キャスリング）
 *
 * - 指し手の生成は「駒の動きとしては正しい手」を作り、指したあとに自分のキングが取られる手を除いて合法手にする
 * - キャスリングは、権利・間の空き・キングがチェックされていない・通るマスと行き先が攻撃されていない、のすべてを見る
 * - アンパッサンのマス（ep）は、取れる相手のポーンが隣にいるときだけ立てる（同じ局面の判定と読みの表をそろえるため）
 * - 局面の指紋（Zobrist の 64 ビットを 32 ビット 2つで持つ）を、指すたびに差分で更新する
 * - アトミック（goal 'atomic'）：取ると、取った駒・取られた駒と、まわり8マスのポーン以外が消える。相手の王を消せば勝ち。
 *   自分の王が消える手は指せない（王は駒を取れない）。王どうしが隣り合っている間は、王手にならない
 * - 王の競走（racing）：王手になる手（かける手・受けたままの手）は指せない。王が先に8段目に着けば勝ち（黒は、白の直後の番に着けば引き分け）
 * - 取った駒を打てる遊び方では、持ち駒（pocket）と、成った駒の印（promoted。取るとポーンに戻る）を持つ。打つ手は to と打つ駒の種類だけの整数（DROP の印）
 */

import { nextRandom } from './random.js';

export const WHITE = 0;
export const BLACK = 1;
export const PAWN = 1;
export const KNIGHT = 2;
export const BISHOP = 3;
export const ROOK = 4;
export const QUEEN = 5;
export const KING = 6;

export const FLAG_NORMAL = 0;
export const FLAG_DOUBLE = 1;
export const FLAG_EP = 2;
export const FLAG_CASTLE = 3;

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

// チェス960（フィッシャー・ランダム）の開始の並び。番号 n（0〜959。518 がふつうの並び）から、白の1段目の駒の並び（'RNBQKBNR' など）を作る
// 決め方（Scharnagl の番号）：明るいマスのビショップ（b・d・f・h）→ 暗いマスのビショップ（a・c・e・g）→ クイーン（残りの6マスのどれか）
// → ナイト2つ（残りの5マスから2つ。10通り）→ 残りの3マスに左からルーク・キング・ルーク（キングは必ず2つのルークの間）
const KNIGHT_PAIRS = [[0, 1], [0, 2], [0, 3], [0, 4], [1, 2], [1, 3], [1, 4], [2, 3], [2, 4], [3, 4]];
export const CHESS960_COUNT = 960;
export const CHESS960_STANDARD = 518;
export function chess960Rank(n) {
    if (!Number.isInteger(n) || n < 0 || n >= CHESS960_COUNT) throw new Error('チェス960の番号が正しくありません');
    const rank = new Array(8).fill(null);
    rank[2 * (n % 4) + 1] = 'B';
    n = Math.floor(n / 4);
    rank[2 * (n % 4)] = 'B';
    n = Math.floor(n / 4);
    const free = () => rank.map((p, i) => (p ? -1 : i)).filter(i => i >= 0);
    rank[free()[n % 6]] = 'Q';
    n = Math.floor(n / 6);
    const empty = free();
    KNIGHT_PAIRS[n].forEach(i => { rank[empty[i]] = 'N'; });
    free().forEach((i, k) => { rank[i] = 'RKR'[k]; });
    return rank.join('');
}
export const chess960Fen = (n) => {
    const rank = chess960Rank(n);
    return `${rank.toLowerCase()}/pppppppp/8/8/8/8/PPPPPPPP/${rank} w KQkq - 0 1`;
};

// ---- 小さい盤 ----

// 盤の左下（a1）に寄せて置く。どちらもキャスリングと、ポーンの2マス進み（とアンパッサン）はない
// gardner：5×5（ガードナーの小さいチェス）。losalamos：6×6（ロスアラモス。ビショップがなく、ビショップにも成れない）
export const SMALL_BOARDS = {
    gardner: { size: 5, fen: 'rnbqk/ppppp/5/PPPPP/RNBQK w - - 0 1' },
    losalamos: { size: 6, fen: 'rnqknr/pppppp/6/6/PPPPPP/RNQKNR w - - 0 1' }
};

// 大きさごとの、盤の中にある升（0x88 の添え字）
const INSIDE = Object.fromEntries([5, 6, 8].map(size => [size, Uint8Array.from({ length: 128 }, (_, sq) => ((sq & 7) < size && (sq >> 4) < size && !(sq & 0x88) ? 1 : 0))]));

// ---- 駒落ち ----

// 落とす側の1段目から外す駒（いちばん a 列に近いもの。ふつうの並びでは b のナイト、a のルーク、d のクイーン）。並びは手合の軽い順
// ポーンの大軍：白はキングとポーン32個（2〜5段目）、黒はふつうの軍。白はキャスリングできない
// 枚数は、CPU（ふつう）どうしで五分になる数（README）
// 王の競走（Racing Kings）：ポーンはなく、両軍とも下の2段に並ぶ。白は右側、黒は左側
export const RACING_FEN = '8/8/8/8/8/8/krbnNBRK/qrbnNBRQ w - - 0 1';

export const HORDE_FEN = 'rnbqkbnr/pppppppp/8/PPPPPPPP/PPPPPPPP/PPPPPPPP/PPPPPPPP/4K3 w kq - 0 1';

export const HANDICAPS = {
    knight: { label: 'ナイト落ち', piece: 'N' },
    rook: { label: 'ルーク落ち', piece: 'R' },
    queen: { label: 'クイーン落ち', piece: 'Q' }
};

// 最初の局面の FEN から、color（0：白、1：黒）の駒を1つ外す。ルークを外したら、その側にはキャスリングできない
export function handicapFen(fen, id, color) {
    const [placement, side, castling, ...rest] = fen.split(' ');
    const rows = placement.split('/');
    const r = color === 0 ? rows.length - 1 : 0;
    const squares = [...rows[r].replace(/\d/g, n => '1'.repeat(Number(n)))];
    const file = squares.findIndex(ch => ch.toUpperCase() === HANDICAPS[id].piece);
    squares[file] = '1';
    rows[r] = squares.join('').replace(/1+/g, run => String(run.length));
    // a 列側のルークの権利は Q（X-FEN）か、列の文字（Shredder-FEN）
    const lost = id === 'rook' ? ['Q', 'ABCDEFGH'[file]].map(ch => (color === 0 ? ch : ch.toLowerCase())) : [];
    const rights = [...castling].filter(ch => !lost.includes(ch)).join('') || '-';
    return [rows.join('/'), side, rights, ...rest].join(' ');
}

export const pieceOf = (color, type) => (color << 3) | type;
export const colorOf = (p) => p >> 3;
export const typeOf = (p) => p & 7;

// 持ち駒を打つ手（移動元はない）
const DROP = 1 << 19;
export const isDrop = (m) => (m & DROP) !== 0;
export const dropType = (m) => (m >> 14) & 7;
export const encodeDrop = (to, type) => (to << 7) | (type << 14) | DROP;
export const DROP_TYPES = [PAWN, KNIGHT, BISHOP, ROOK, QUEEN];

export const moveFrom = (m) => m & 127;
export const moveTo = (m) => (m >> 7) & 127;
export const movePromo = (m) => (m >> 14) & 7;
export const moveFlag = (m) => (m >> 17) & 3;
export const encodeMove = (from, to, promo = 0, flag = 0) => from | (to << 7) | (promo << 14) | (flag << 17);

export const onBoard = (sq) => (sq & 0x88) === 0;
export const sqName = (sq) => 'abcdefgh'[sq & 7] + ((sq >> 4) + 1);
export const sqOf = (name) => (name.charCodeAt(1) - 49) * 16 + (name.charCodeAt(0) - 97);
export const isSquareName = (name) => typeof name === 'string' && /^[a-h][1-8]$/.test(name);

// クイーンのほかの成り先（作り直さないように、先に並べておく）
const UNDER = {
    normal: [ROOK, BISHOP, KNIGHT],
    small: [ROOK, KNIGHT],               // 6×6（ビショップがない）
    anti: [ROOK, BISHOP, KNIGHT, KING],
    antiSmall: [ROOK, KNIGHT, KING]
};

const KNIGHT_D = [33, 31, 18, 14, -33, -31, -18, -14];
const KING_D = [1, -1, 16, -16, 17, 15, -17, -15];
const BISHOP_D = [17, 15, -17, -15];
const ROOK_D = [1, -1, 16, -16];

export const LETTER = { [PAWN]: 'p', [KNIGHT]: 'n', [BISHOP]: 'b', [ROOK]: 'r', [QUEEN]: 'q', [KING]: 'k' };
const TYPE_OF_LETTER = { p: PAWN, n: KNIGHT, b: BISHOP, r: ROOK, q: QUEEN, k: KING };
// k は「負けたほうが勝ち」だけで成れる
export const promoOfLetter = (letter) => ({ n: KNIGHT, b: BISHOP, r: ROOK, q: QUEEN, k: KING })[letter] ?? 0;

// 動かしたり取られたりしたマスで消えるキャスリングの権利（1 白の短い側・2 白の長い側・4 黒の短い側・8 黒の長い側）
// どのマスで消えるかは、キングとルークの最初のマスで決まる（局面ごとに setFen で作る。ふつうの並びでは e1・a1・h1・e8・a8・h8）
// チェス960（キングかルークが、ふつうの e・a・h の列にない）では、キャスリングを「キングで自分のルークを取る」形の手（to がルークのマス）で表す
// 指したあと、キングは g 列（短い側）か c 列（長い側）、ルークは f 列か d 列に来る。ふつうの並びでは、これまでどおり to がキングの行き先（e1→g1）

// Zobrist の乱数（固定のシードから作るので、どの端末でも同じ）
function zobristTable(count) {
    let state = 0x2545F491;
    const next = () => {
        const step = nextRandom(state);
        state = step.state;
        return (step.value * 4294967296) | 0; // 値のもとの32ビットの整数に戻す
    };
    const lo = new Int32Array(count);
    const hi = new Int32Array(count);
    for (let i = 0; i < count; i++) {
        lo[i] = next();
        hi[i] = next();
    }
    return { lo, hi };
}
// 駒（16）× マス（128）、手番、キャスリングの権利（16）、アンパッサンの列（8）
// 持ち駒の数（色 × 種類 × 0〜16）と、成った駒の印（マス）は、打てる遊び方だけで使う
const Z = zobristTable(16 * 128 + 1 + 16 + 8 + 8 + 2 * 8 * 17 + 128);
const Z_SIDE = 16 * 128;
const Z_CASTLE = Z_SIDE + 1;
const Z_EP = Z_CASTLE + 16;
const Z_CHECKS = Z_EP + 8;    // 王手の回数（色 × 回数 0〜3）

const Z_POCKET = Z_CHECKS + 8;
const Z_PROMOTED = Z_POCKET + 2 * 8 * 17;
const pocketKey = (color, type, count) => Z_POCKET + (color * 8 + type) * 17 + count;

const STACK = 11; // 1手ごとに戻すための値の数

// 2手指し（マルセイユ）の、手番の中の状態を指紋に足す値
const turnKey = (second, epFiles, nextFiles) => Math.imul(second | (epFiles << 1) | (nextFiles << 9), 0x27d4eb2d) | 0;

// 中央の4マス（d4・e4・d5・e5）。王が着いたら勝ちの遊び方で使う
export const isHillSquare = (sq) => ((sq & 7) === 3 || (sq & 7) === 4) && ((sq >> 4) === 3 || (sq >> 4) === 4);

export class Position {
    // goal：'threecheck'（王手を3回かけたら勝ち）・'hill'（王が中央に着いたら勝ち）。ふつうは null
    // fog：霧の遊び方。王手を考えず、駒の動きとして正しい手がすべて指せる
    // goal：'anti'（負けたほうが勝ち。取れる手は必ず取る。王はふつうの駒で、王手・詰み・キャスリングはなく、ポーンは王にも成れる）
    // drops：取った駒を持ち駒にして打てる
    // double：2手指し（マルセイユ）。最初の手番だけ1手で、あとは2手ずつ。1手目で王手をかけたら、そこで交代
    // progressive：プログレッシブ（1手・2手・3手…と増える。王手をかけたら、そこで交代）。手番の扱いは double と同じ所を使う
    constructor(fen = START_FEN, { goal = null, fog = false, drops = false, double = false, ducks = false, racing = false, progressive = false } = {}) {
        this.racing = racing;
        // ダックチェス：アヒルのいる升は塞がり、王手はなく王を取って勝つ（王手の扱いは霧と同じ）
        this.ducks = ducks;
        this.duck = -1;          // アヒルの升（まだ置いていなければ -1）。指し手には含めず、指した側が別に置く
        this.progressive = progressive;
        this.double = double || progressive;
        this.second = progressive ? 0 : 1;   // 手番の2回目より後（2手指しの最初の手番は1手だけなので 1 から）
        this.series = 1;        // プログレッシブ：何回目の手番か（指す手の数）
        this.left = 1;          // プログレッシブ：この手番に残っている手の数
        this.seriesUndo = [];
        this.epFiles = 0;       // 手番の1手目でアンパッサンできる、相手のポーンの列（ビット）
        this.nextFiles = 0;     // この手番で2マス進んだポーンの列
        this.goal = goal;
        this.fog = fog || ducks;
        this.drops = drops;
        this.pocket = [new Int8Array(7), new Int8Array(7)];
        this.promoted = new Uint8Array(128);
        this.checks = [0, 0];       // 色ごとの、王手をかけた回数
        this.board = new Int8Array(128);
        this.turn = WHITE;
        this.castling = 0;
        this.ep = -1;
        this.halfmove = 0;
        this.fullmove = 1;
        this.kings = [-1, -1];
        this.castleRooks = [-1, -1, -1, -1];   // 権利ごとのルークの最初のマス（1・2・4・8 の順）
        this.castleKings = [-1, -1];            // 色ごとのキングの最初のマス（権利があるときだけ）
        this.castleMask = new Int8Array(128).fill(15);
        this.chess960 = false;
        this.hashLo = 0;
        this.hashHi = 0;
        this.undo = new Int32Array(STACK * 1024);
        this.sp = 0;
        this.blasts = [];       // アトミック：爆発で消えた [マス, 駒, …]（戻すための記録。添え字は sp / STACK）
        this.setFen(fen);
    }

    get anti() {
        return this.goal === 'anti';
    }

    get atomic() {
        return this.goal === 'atomic';
    }

    // ---- FEN ----

    setFen(fen) {
        const parts = String(fen).trim().split(/\s+/);
        if (parts.length < 4) throw new Error('FEN が正しくありません');
        const [placement, side, castling, ep, half = '0', full = '1'] = parts;
        this.board.fill(0);
        this.kings = [-1, -1];
        const rows = placement.split('/');
        // 段の数が盤の大きさ（5・6 は小さい盤）
        const size = rows.length;
        if (!Object.hasOwn(INSIDE, size)) throw new Error('FEN の段の数が正しくありません');
        this.size = size;
        this.inside = INSIDE[size];
        rows.forEach((row, i) => {
            const rank = size - 1 - i;
            let file = 0;
            for (const ch of row) {
                if (/\d/.test(ch)) {
                    file += Number(ch);
                    continue;
                }
                const type = TYPE_OF_LETTER[ch.toLowerCase()];
                if (!type || file >= size) throw new Error('FEN の駒が正しくありません');
                const color = ch === ch.toUpperCase() ? WHITE : BLACK;
                const sq = rank * 16 + file;
                this.board[sq] = pieceOf(color, type);
                if (type === KING) this.kings[color] = sq;
                file++;
            }
            if (file !== size) throw new Error('FEN の段の長さが正しくありません');
        });
        if (!this.anti && (this.kings[WHITE] < 0 || this.kings[BLACK] < 0)) throw new Error('キングがいません');
        this.turn = side === 'b' ? BLACK : WHITE;
        this.setCastling(this.anti || size !== 8 ? '-' : castling);
        this.ep = -1;
        if (ep !== '-' && isSquareName(ep)) {
            const sq = sqOf(ep);
            if (this.epCapturable(sq + (this.turn === WHITE ? -16 : 16), this.turn)) this.ep = sq;
        }
        this.halfmove = Number(half) || 0;
        this.fullmove = Number(full) || 1;
        this.series = (this.fullmove - 1) * 2 + this.turn + 1;
        this.left = this.series;
        this.sp = 0;
        this.checks = [0, 0];
        this.pocket.forEach(counts => counts.fill(0));
        this.promoted.fill(0);
        this.computeHash();
        return this;
    }

    // キャスリングの権利を読む。KQkq（その側のいちばん外のルーク。X-FEN）と、ルークの列の文字（A〜H・a〜h。Shredder-FEN）を読める
    // キングが1段目（黒は8段目）にいて、その側にルークがあるときだけ権利にする
    setCastling(field) {
        this.castling = 0;
        this.castleRooks = [-1, -1, -1, -1];
        this.castleKings = [-1, -1];
        this.castleMask.fill(15);
        for (const ch of field === '-' ? '' : field) {
            const color = ch === ch.toUpperCase() ? WHITE : BLACK;
            const base = color === WHITE ? 0 : 112;
            const k = this.kings[color];
            if ((k & 0x70) !== base) continue;
            const rook = pieceOf(color, ROOK);
            const lower = ch.toLowerCase();
            let rookSq = -1;
            if (lower === 'k') {
                for (let file = 7; file > (k & 7); file--) if (this.board[base + file] === rook) { rookSq = base + file; break; }
            } else if (lower === 'q') {
                for (let file = 0; file < (k & 7); file++) if (this.board[base + file] === rook) { rookSq = base + file; break; }
            } else if (lower >= 'a' && lower <= 'h' && this.board[base + lower.charCodeAt(0) - 97] === rook) {
                rookSq = base + lower.charCodeAt(0) - 97;
            }
            if (rookSq < 0 || rookSq === k) continue;
            const bit = (rookSq > k ? 1 : 2) << (color * 2);
            this.castling |= bit;
            this.castleRooks[Math.log2(bit)] = rookSq;
            this.castleKings[color] = k;
            this.castleMask[k] &= ~(3 << (color * 2));
            this.castleMask[rookSq] &= ~bit;
        }
        this.chess960 = this.castleRooks.some((sq, i) => sq >= 0 && (sq & 7) !== ((i & 1) ? 0 : 7)) || this.castleKings.some(k => k >= 0 && (k & 7) !== 4);
    }

    // キャスリングの手の、キングとルークの動き（m は FLAG_CASTLE の手）
    castleSquares(m) {
        const from = m & 127;
        const to = (m >> 7) & 127;
        const base = from & 0x70;
        const rookFrom = this.chess960 ? to : (to > from ? from + 3 : from - 4);
        const short = rookFrom > from;
        return { kingFrom: from, kingTo: base + (short ? 6 : 2), rookFrom, rookTo: base + (short ? 5 : 3) };
    }

    fen() {
        const rows = [];
        for (let rank = this.size - 1; rank >= 0; rank--) {
            let row = '';
            let empty = 0;
            for (let file = 0; file < this.size; file++) {
                const p = this.board[rank * 16 + file];
                if (!p) {
                    empty++;
                    continue;
                }
                if (empty) row += empty;
                empty = 0;
                const letter = LETTER[typeOf(p)];
                row += colorOf(p) === WHITE ? letter.toUpperCase() : letter;
            }
            rows.push(row + (empty || ''));
        }
        // チェス960では、ルークの列の文字（Shredder-FEN）で書く
        const castling = ['K', 'Q', 'k', 'q'].map((ch, i) => {
            if (!(this.castling & (1 << i))) return '';
            if (!this.chess960) return ch;
            const file = 'abcdefgh'[this.castleRooks[i] & 7];
            return i < 2 ? file.toUpperCase() : file;
        }).join('') || '-';
        return `${rows.join('/')} ${this.turn === WHITE ? 'w' : 'b'} ${castling} ${this.ep < 0 ? '-' : sqName(this.ep)} ${this.halfmove} ${this.fullmove}`;
    }

    computeHash() {
        let lo = 0;
        let hi = 0;
        for (let sq = 0; sq < 128; sq++) {
            const p = this.board[sq];
            if (onBoard(sq) && p) {
                lo ^= Z.lo[p * 128 + sq];
                hi ^= Z.hi[p * 128 + sq];
            }
        }
        if (this.turn === BLACK) {
            lo ^= Z.lo[Z_SIDE];
            hi ^= Z.hi[Z_SIDE];
        }
        lo ^= Z.lo[Z_CASTLE + this.castling];
        hi ^= Z.hi[Z_CASTLE + this.castling];
        if (this.ep >= 0) {
            lo ^= Z.lo[Z_EP + (this.ep & 7)];
            hi ^= Z.hi[Z_EP + (this.ep & 7)];
        }
        if (this.goal === 'threecheck') {
            for (let color = 0; color < 2; color++) {
                lo ^= Z.lo[Z_CHECKS + color * 4 + this.checks[color]];
                hi ^= Z.hi[Z_CHECKS + color * 4 + this.checks[color]];
            }
        }
        if (this.drops) {
            for (let color = 0; color < 2; color++) {
                for (const type of DROP_TYPES) {
                    lo ^= Z.lo[pocketKey(color, type, this.pocket[color][type])];
                    hi ^= Z.hi[pocketKey(color, type, this.pocket[color][type])];
                }
            }
            for (let sq = 0; sq < 128; sq++) {
                if (!this.promoted[sq]) continue;
                lo ^= Z.lo[Z_PROMOTED + sq];
                hi ^= Z.hi[Z_PROMOTED + sq];
            }
        }
        if (this.double) {
            const key = this.turnHash(this.second, this.epFiles, this.nextFiles);
            lo ^= key;
            hi ^= key >>> 7;
        }
        this.hashLo = lo;
        this.hashHi = hi;
    }

    // pawnSq に2マス進んだ（相手の）ポーンを、color の側のポーンが隣から取れるか
    epCapturable(pawnSq, color) {
        const mine = pieceOf(color, PAWN);
        return (onBoard(pawnSq + 1) && this.board[pawnSq + 1] === mine) || (onBoard(pawnSq - 1) && this.board[pawnSq - 1] === mine);
    }

    // 2手指し：to が、アンパッサンで取れる相手のポーンの後ろの升か
    epFileTarget(to) {
        const white = this.turn === WHITE;
        if ((to >> 4) !== (white ? 5 : 2) || !(this.epFiles & (1 << (to & 7))) || this.board[to]) return false;
        return this.board[to + (white ? -16 : 16)] === pieceOf(this.turn ^ 1, PAWN);
    }

    // ---- 攻撃 ----

    // sq が by の側の駒に攻撃されているか
    attacked(sq, by) {
        const b = this.board;
        // アトミック：by の王の隣は、そこで取ると by の王も吹き飛ぶので、攻撃されていないのと同じ
        if (this.goal === 'atomic') {
            const k = this.kings[by];
            if (k >= 0 && Math.abs((sq & 7) - (k & 7)) <= 1 && Math.abs((sq >> 4) - (k >> 4)) <= 1) return false;
        }
        if (by === WHITE) {
            const wp = pieceOf(WHITE, PAWN);
            if ((onBoard(sq - 15) && b[sq - 15] === wp) || (onBoard(sq - 17) && b[sq - 17] === wp)) return true;
        } else {
            const bp = pieceOf(BLACK, PAWN);
            if ((onBoard(sq + 15) && b[sq + 15] === bp) || (onBoard(sq + 17) && b[sq + 17] === bp)) return true;
        }
        const knight = pieceOf(by, KNIGHT);
        for (let i = 0; i < 8; i++) {
            const s = sq + KNIGHT_D[i];
            if (onBoard(s) && b[s] === knight) return true;
        }
        const king = pieceOf(by, KING);
        for (let i = 0; i < 8; i++) {
            const s = sq + KING_D[i];
            if (onBoard(s) && b[s] === king) return true;
        }
        const rook = pieceOf(by, ROOK);
        const bishop = pieceOf(by, BISHOP);
        const queen = pieceOf(by, QUEEN);
        for (let i = 0; i < 4; i++) {
            const d = ROOK_D[i];
            for (let s = sq + d; onBoard(s); s += d) {
                const p = b[s];
                if (!p) continue;
                if (p === rook || p === queen) return true;
                break;
            }
        }
        for (let i = 0; i < 4; i++) {
            const d = BISHOP_D[i];
            for (let s = sq + d; onBoard(s); s += d) {
                const p = b[s];
                if (!p) continue;
                if (p === bishop || p === queen) return true;
                break;
            }
        }
        return false;
    }

    inCheck(color = this.turn) {
        if (this.anti) return false;
        if (this.atomic && (this.kings[color] < 0 || this.kings[color ^ 1] < 0)) return false;
        return this.attacked(this.kings[color], color ^ 1);
    }

    // ---- 指し手の生成 ----

    // 駒の動きとしては正しい手（自分のキングが取られる手を含む）を out に足す。capturesOnly なら、取る手とクイーンへの昇格だけ
    generate(out = [], capturesOnly = false) {
        const b = this.board;
        const us = this.turn;
        const them = us ^ 1;
        const inside = this.inside;
        const duck = this.duck;
        const forward = us === WHITE ? 16 : -16;
        // 小さい盤には、ポーンの2マス進みがない
        const startRank = this.size !== 8 ? -1 : us === WHITE ? 1 : 6;
        const lastRank = us === WHITE ? this.size - 1 : 0;
        // クイーンのほかの成り先（負けたほうが勝ちでは、王にも成れる）
        // 6×6 はビショップがないので、ビショップにも成れない
        const others = this.anti ? (this.size === 6 ? UNDER.antiSmall : UNDER.anti) : (this.size === 6 ? UNDER.small : UNDER.normal);
        for (let from = 0; from < 128; from++) {
            if (!onBoard(from)) {
                from += 7;
                continue;
            }
            const p = b[from];
            if (!p || colorOf(p) !== us) continue;
            const type = typeOf(p);
            if (type === PAWN) {
                const one = from + forward;
                const promotes = (one >> 4) === lastRank;
                if (inside[one] && !b[one] && one !== duck) {
                    if (promotes) {
                        out.push(encodeMove(from, one, QUEEN));
                        if (!capturesOnly) for (let i = 0; i < others.length; i++) out.push(encodeMove(from, one, others[i]));
                    } else if (!capturesOnly) {
                        out.push(encodeMove(from, one));
                        const two = one + forward;
                        if ((from >> 4) === startRank && !b[two] && two !== duck) out.push(encodeMove(from, two, 0, FLAG_DOUBLE));
                    }
                }
                for (let side = -1; side <= 1; side += 2) {
                    const to = one + side;
                    if (!inside[to] || to === duck) continue;
                    const target = b[to];
                    if (target && colorOf(target) === them) {
                        if (promotes) {
                            out.push(encodeMove(from, to, QUEEN));
                            if (!capturesOnly) for (let i = 0; i < others.length; i++) out.push(encodeMove(from, to, others[i]));
                        } else {
                            out.push(encodeMove(from, to));
                        }
                    } else if (to === this.ep || (this.epFiles && !this.second && this.epFileTarget(to))) {
                        out.push(encodeMove(from, to, 0, FLAG_EP));
                    }
                }
                continue;
            }
            if (type === KNIGHT || type === KING) {
                const dirs = type === KNIGHT ? KNIGHT_D : KING_D;
                for (let i = 0; i < 8; i++) {
                    const to = from + dirs[i];
                    if (!inside[to] || to === duck) continue;
                    const target = b[to];
                    if (target ? colorOf(target) === them : !capturesOnly) out.push(encodeMove(from, to));
                }
                continue;
            }
            const dirs = type === BISHOP ? BISHOP_D : type === ROOK ? ROOK_D : KING_D;
            for (let i = 0; i < dirs.length; i++) {
                const d = dirs[i];
                for (let to = from + d; inside[to] && to !== duck; to += d) {
                    const target = b[to];
                    if (!target) {
                        if (!capturesOnly) out.push(encodeMove(from, to));
                        continue;
                    }
                    if (colorOf(target) === them) out.push(encodeMove(from, to));
                    break;
                }
            }
        }
        if (!capturesOnly) {
            this.generateCastling(out);
            if (this.drops) this.generateDrops(out);
        }
        return out;
    }

    // 持ち駒を空いたマスへ打つ手。ポーンは1段目と8段目に打てない
    generateDrops(out) {
        const counts = this.pocket[this.turn];
        for (const type of DROP_TYPES) {
            if (!counts[type]) continue;
            // ポーンは、いちばん下と上の段に打てない
            const from = type === PAWN ? 16 : 0;
            const end = type === PAWN ? (this.size - 1) * 16 : 128;
            for (let sq = from; sq < end; sq++) if (this.inside[sq] && !this.board[sq]) out.push(encodeDrop(sq, type));
        }
    }

    // キャスリング：キングとルークの間、キングとルークの行き先までのマスが（その2つ以外）空いていて、
    // キングが今チェックされておらず、通るマス（行き先を含む）が攻撃されていないこと（チェス960 も同じ決まり）
    generateCastling(out) {
        const b = this.board;
        const us = this.turn;
        const them = us ^ 1;
        const k = this.castleKings[us];
        const rights = this.castling & (3 << (us * 2));
        if (!rights || k < 0 || b[k] !== pieceOf(us, KING)) return;
        const safe = (sq) => this.fog || !this.attacked(sq, them);
        if (!safe(k)) return;
        const rook = pieceOf(us, ROOK);
        const base = k & 0x70;
        for (const short of [true, false]) {
            const bit = (short ? 1 : 2) << (us * 2);
            if (!(rights & bit)) continue;
            const rookFrom = this.castleRooks[Math.log2(bit)];
            if (b[rookFrom] !== rook) continue;
            const kingTo = base + (short ? 6 : 2);
            const rookTo = base + (short ? 5 : 3);
            const lo = Math.min(k, rookFrom, kingTo, rookTo);
            const hi = Math.max(k, rookFrom, kingTo, rookTo);
            let ok = true;
            for (let sq = lo; sq <= hi && ok; sq++) if (sq !== k && sq !== rookFrom && (b[sq] || sq === this.duck)) ok = false;
            const step = kingTo > k ? 1 : -1;
            for (let sq = k + step; ok && sq !== kingTo + step && kingTo !== k; sq += step) if (!safe(sq)) ok = false;
            if (!ok) continue;
            out.push(this.chess960 ? encodeMove(k, rookFrom, 0, FLAG_CASTLE) : encodeMove(k, kingTo, 0, FLAG_CASTLE));
        }
    }

    // 合法手（指したあとに自分のキングが攻撃されない手）
    legalMoves() {
        const moves = this.generate([]);
        if (this.anti) {
            // 取れる手があるときは、必ず取る
            const captures = moves.filter(m => this.isCapture(m));
            return captures.length ? captures : moves;
        }
        if (this.fog) return moves;
        const legal = [];
        for (const m of moves) {
            if (this.make(m)) {
                legal.push(m);
                this.unmake();
            }
        }
        return legal;
    }

    isCapture(m) {
        return !isDrop(m) && moveFlag(m) !== FLAG_CASTLE && (moveFlag(m) === FLAG_EP || !!this.board[moveTo(m)]);
    }

    // ---- 指す・戻す ----

    // 指す。自分のキングが取られる形になったら戻して false を返す（そのときは何も変わらない）
    make(m) {
        const mover = this.turn;
        this.makeUnchecked(m);
        if (this.atomic) {
            // 自分の王が消える手は指せない。相手の王が消えれば、王手のままでもよい
            const us = this.turn ^ 1;
            if (this.kings[us] < 0 || this.inCheck(us)) {
                this.unmake();
                return false;
            }
            return true;
        }
        if (!this.anti && this.attacked(this.kings[mover], mover ^ 1)) {
            this.unmake();
            return false;
        }
        // 王の競走：相手に王手をかける手も指せない
        if (this.racing && this.attacked(this.kings[mover ^ 1], mover)) {
            this.unmake();
            return false;
        }
        return true;
    }

    makeUnchecked(m) {
        if (m & DROP) return this.makeDrop(m);
        const b = this.board;
        const from = m & 127;
        const to = (m >> 7) & 127;
        const promo = (m >> 14) & 7;
        const flag = (m >> 17) & 3;
        const us = this.turn;
        const p = b[from];
        let capSq = to;
        if (flag === FLAG_EP) capSq = to + (us === WHITE ? -16 : 16);
        const captured = flag === FLAG_CASTLE ? 0 : b[capSq];

        const u = this.undo;
        const s = this.sp;
        u[s] = m;
        u[s + 1] = captured;
        u[s + 2] = this.castling;
        u[s + 3] = this.ep;
        u[s + 4] = this.halfmove;
        u[s + 5] = this.hashLo;
        u[s + 6] = this.hashHi;
        u[s + 7] = this.fullmove;
        u[s + 8] = this.checks[0] | (this.checks[1] << 8);
        u[s + 9] = this.drops ? this.promoted[from] | (this.promoted[capSq] << 1) : 0;
        if (this.double) u[s + 10] = this.second | (this.epFiles << 1) | (this.nextFiles << 9) | (us << 17);
        if (this.progressive) this.seriesUndo[s / STACK] = this.left;
        this.sp = s + STACK;

        let lo = this.hashLo;
        let hi = this.hashHi;
        if (this.ep >= 0) {
            lo ^= Z.lo[Z_EP + (this.ep & 7)];
            hi ^= Z.hi[Z_EP + (this.ep & 7)];
        }
        lo ^= Z.lo[Z_CASTLE + this.castling];
        hi ^= Z.hi[Z_CASTLE + this.castling];
        if (captured) {
            b[capSq] = 0;
            lo ^= Z.lo[captured * 128 + capSq];
            hi ^= Z.hi[captured * 128 + capSq];
        }
        if (this.drops) {
            if (captured) {
                // 成った駒は、取るとポーンに戻る
                const type = this.promoted[capSq] ? PAWN : captured & 7;
                const count = this.pocket[us][type]++;
                lo ^= Z.lo[pocketKey(us, type, count)] ^ Z.lo[pocketKey(us, type, count + 1)];
                hi ^= Z.hi[pocketKey(us, type, count)] ^ Z.hi[pocketKey(us, type, count + 1)];
                if (this.promoted[capSq]) {
                    this.promoted[capSq] = 0;
                    lo ^= Z.lo[Z_PROMOTED + capSq];
                    hi ^= Z.hi[Z_PROMOTED + capSq];
                }
            }
            if (flag !== FLAG_CASTLE && (promo || this.promoted[from])) {
                if (this.promoted[from]) {
                    this.promoted[from] = 0;
                    lo ^= Z.lo[Z_PROMOTED + from];
                    hi ^= Z.hi[Z_PROMOTED + from];
                }
                this.promoted[to] = 1;
                lo ^= Z.lo[Z_PROMOTED + to];
                hi ^= Z.hi[Z_PROMOTED + to];
            }
        }
        if (flag === FLAG_CASTLE) {
            // キングとルークを両方どけてから置く（チェス960 では行き先が、もう一方の最初のマスと重なることがある）
            const { kingTo, rookFrom, rookTo } = this.castleSquares(m);
            const rook = b[rookFrom];
            b[from] = 0;
            b[rookFrom] = 0;
            b[kingTo] = p;
            b[rookTo] = rook;
            lo ^= Z.lo[p * 128 + from] ^ Z.lo[p * 128 + kingTo] ^ Z.lo[rook * 128 + rookFrom] ^ Z.lo[rook * 128 + rookTo];
            hi ^= Z.hi[p * 128 + from] ^ Z.hi[p * 128 + kingTo] ^ Z.hi[rook * 128 + rookFrom] ^ Z.hi[rook * 128 + rookTo];
            this.kings[us] = kingTo;
        } else {
            b[from] = 0;
            lo ^= Z.lo[p * 128 + from];
            hi ^= Z.hi[p * 128 + from];
            const placed = promo ? pieceOf(us, promo) : p;
            b[to] = placed;
            lo ^= Z.lo[placed * 128 + to];
            hi ^= Z.hi[placed * 128 + to];
            if ((p & 7) === KING) this.kings[us] = to;
        }
        if (captured && this.atomic) {
            const gone = [];
            for (const d of [0, ...KING_D]) {
                const sq = to + d;
                if (!onBoard(sq) || !b[sq] || (d && typeOf(b[sq]) === PAWN)) continue;
                const piece = b[sq];
                gone.push(sq, piece);
                lo ^= Z.lo[piece * 128 + sq];
                hi ^= Z.hi[piece * 128 + sq];
                b[sq] = 0;
                if (typeOf(piece) === KING) this.kings[colorOf(piece)] = -1;
                this.castling &= this.castleMask[sq];
            }
            this.blasts[s / STACK] = gone;
            u[s + 9] = 1;
        }
        this.castling &= this.castleMask[from] & this.castleMask[to];
        lo ^= Z.lo[Z_CASTLE + this.castling];
        hi ^= Z.hi[Z_CASTLE + this.castling];
        this.ep = -1;
        if (this.double) {
            // 2マス進んだ列を覚える。そのポーンがさらに進んだら忘れる
            if ((p & 7) === PAWN && (from >> 4) === (us === WHITE ? 3 : 4)) this.nextFiles &= ~(1 << (from & 7));
            if (flag === FLAG_DOUBLE) this.nextFiles |= 1 << (to & 7);
        } else if (flag === FLAG_DOUBLE && this.epCapturable(to, us ^ 1)) {
            this.ep = (from + to) >> 1;
            lo ^= Z.lo[Z_EP + (this.ep & 7)];
            hi ^= Z.hi[Z_EP + (this.ep & 7)];
        }
        this.halfmove = ((p & 7) === PAWN || captured) ? 0 : this.halfmove + 1;
        if (this.double) return this.endDouble(us, u[s + 10], lo, hi);
        this.endTurn(us, lo, hi);
    }

    makeDrop(m) {
        const to = (m >> 7) & 127;
        const type = (m >> 14) & 7;
        const us = this.turn;
        const u = this.undo;
        const s = this.sp;
        u[s] = m;
        u[s + 2] = this.castling;
        u[s + 3] = this.ep;
        u[s + 4] = this.halfmove;
        u[s + 5] = this.hashLo;
        u[s + 6] = this.hashHi;
        u[s + 7] = this.fullmove;
        u[s + 8] = this.checks[0] | (this.checks[1] << 8);
        this.sp = s + STACK;

        const piece = pieceOf(us, type);
        const count = this.pocket[us][type]--;
        let lo = this.hashLo ^ Z.lo[piece * 128 + to] ^ Z.lo[pocketKey(us, type, count)] ^ Z.lo[pocketKey(us, type, count - 1)];
        let hi = this.hashHi ^ Z.hi[piece * 128 + to] ^ Z.hi[pocketKey(us, type, count)] ^ Z.hi[pocketKey(us, type, count - 1)];
        if (this.ep >= 0) {
            lo ^= Z.lo[Z_EP + (this.ep & 7)];
            hi ^= Z.hi[Z_EP + (this.ep & 7)];
        }
        this.ep = -1;
        this.board[to] = piece;
        this.halfmove = type === PAWN ? 0 : this.halfmove + 1;
        this.endTurn(us, lo, hi);
    }

    // 2手指し：1手目で王手でなければ、同じ人がもう1手指す。before は指す前の状態
    endDouble(us, before, lo, hi) {
        const oldKey = this.turnHash(before & 1, (before >> 1) & 255, (before >> 9) & 255);
        const again = (this.progressive ? this.left > 1 : !this.second) && !this.attacked(this.kings[us ^ 1], us);
        if (again) {
            this.second = 1;
            if (this.progressive) this.left--;
            this.epFiles = 0;
        } else {
            if (us === BLACK) this.fullmove++;
            this.turn = us ^ 1;
            lo ^= Z.lo[Z_SIDE];
            hi ^= Z.hi[Z_SIDE];
            // 相手の隣にポーンがある列だけを残す（同じ局面の比べのため）
            const rank = us === WHITE ? 3 : 4;
            let files = 0;
            for (let file = 0; file < 8; file++) {
                if (this.nextFiles & (1 << file) && this.board[rank * 16 + file] === pieceOf(us, PAWN)
                    && this.epCapturable(rank * 16 + file, us ^ 1)) files |= 1 << file;
            }
            this.epFiles = files;
            this.nextFiles = 0;
            this.second = 0;
            if (this.progressive) this.left = ++this.series;
        }
        const newKey = this.turnHash(this.second, this.epFiles, this.nextFiles);
        this.hashLo = lo ^ oldKey ^ newKey;
        this.hashHi = hi ^ (oldKey >>> 7) ^ (newKey >>> 7);
    }

    // 手番の中の状態を指紋に足す値（2手指し・プログレッシブ）
    turnHash(second, epFiles, nextFiles) {
        const key = turnKey(second, epFiles, nextFiles);
        return this.progressive ? key ^ Math.imul(this.left | (this.series << 16), 0x165667B1) : key;
    }

    // 手番を渡して、王手の回数と指紋を仕上げる
    endTurn(us, lo, hi) {
        if (us === BLACK) this.fullmove++;
        this.turn = us ^ 1;
        lo ^= Z.lo[Z_SIDE];
        hi ^= Z.hi[Z_SIDE];
        if (this.goal === 'threecheck' && this.checks[us] < 3 && this.attacked(this.kings[us ^ 1], us)) {
            const i = Z_CHECKS + us * 4 + this.checks[us];
            lo ^= Z.lo[i] ^ Z.lo[i + 1];
            hi ^= Z.hi[i] ^ Z.hi[i + 1];
            this.checks[us]++;
        }
        this.hashLo = lo;
        this.hashHi = hi;
    }

    unmake() {
        const u = this.undo;
        const s = this.sp - STACK;
        this.sp = s;
        const m = u[s];
        const b = this.board;
        const from = m & 127;
        const to = (m >> 7) & 127;
        const promo = (m >> 14) & 7;
        const flag = (m >> 17) & 3;
        let us = this.turn ^ 1;
        if (this.double) {
            const before = u[s + 10];
            us = before >>> 17;
            if (this.progressive) {
                if (this.turn !== us) this.series--;
                this.left = this.seriesUndo[s / STACK];
            }
            this.second = before & 1;
            this.epFiles = (before >> 1) & 255;
            this.nextFiles = (before >> 9) & 255;
        }
        this.turn = us;
        // 爆発で消えた駒を先に戻してから、ふつうに戻す
        if (this.atomic && u[s + 1] && !(m & DROP)) {
            const gone = this.blasts[s / STACK];
            for (let i = 0; i < gone.length; i += 2) {
                b[gone[i]] = gone[i + 1];
                if (typeOf(gone[i + 1]) === KING) this.kings[colorOf(gone[i + 1])] = gone[i];
            }
        }
        if (m & DROP) {
            b[to] = 0;
            this.pocket[us][(m >> 14) & 7]++;
        } else if (flag === FLAG_CASTLE) {
            const { kingTo, rookFrom, rookTo } = this.castleSquares(m);
            b[kingTo] = 0;
            b[rookTo] = 0;
            b[from] = pieceOf(us, KING);
            b[rookFrom] = pieceOf(us, ROOK);
            this.kings[us] = from;
        } else {
            const moved = promo ? pieceOf(us, PAWN) : b[to];
            b[from] = moved;
            b[to] = 0;
            const captured = u[s + 1];
            if (flag === FLAG_EP) b[to + (us === WHITE ? -16 : 16)] = captured;
            else b[to] = captured;
            if ((moved & 7) === KING) this.kings[us] = from;
            if (this.drops) {
                const marks = u[s + 9];
                const capSq = flag === FLAG_EP ? to + (us === WHITE ? -16 : 16) : to;
                this.promoted[to] = 0;
                this.promoted[from] = marks & 1;
                if (captured) {
                    this.promoted[capSq] = marks >> 1;
                    this.pocket[us][marks >> 1 ? PAWN : captured & 7]--;
                }
            }
        }
        this.castling = u[s + 2];
        this.ep = u[s + 3];
        this.halfmove = u[s + 4];
        this.hashLo = u[s + 5];
        this.hashHi = u[s + 6];
        this.fullmove = u[s + 7];
        this.checks[0] = u[s + 8] & 255;
        this.checks[1] = u[s + 8] >> 8;
    }

    // 手番だけを渡す（CPU の読みのヌルムーブ）
    makeNull() {
        const u = this.undo;
        const s = this.sp;
        u[s] = -1;
        u[s + 3] = this.ep;
        u[s + 4] = this.halfmove;
        u[s + 5] = this.hashLo;
        u[s + 6] = this.hashHi;
        this.sp = s + STACK;
        if (this.ep >= 0) {
            this.hashLo ^= Z.lo[Z_EP + (this.ep & 7)];
            this.hashHi ^= Z.hi[Z_EP + (this.ep & 7)];
        }
        this.ep = -1;
        this.halfmove++;
        this.turn ^= 1;
        this.hashLo ^= Z.lo[Z_SIDE];
        this.hashHi ^= Z.hi[Z_SIDE];
    }

    unmakeNull() {
        const u = this.undo;
        const s = this.sp - STACK;
        this.sp = s;
        this.turn ^= 1;
        this.ep = u[s + 3];
        this.halfmove = u[s + 4];
        this.hashLo = u[s + 5];
        this.hashHi = u[s + 6];
    }

    // 直前に指した手の爆発で消えた駒（取られた駒は除く）：[{ sq, color, type }]
    lastBlast() {
        const s = this.sp - STACK;
        if (!this.atomic || s < 0 || !this.undo[s + 1]) return [];
        const gone = this.blasts[s / STACK];
        return Array.from({ length: gone.length / 2 }, (_, i) => ({ sq: gone[i * 2], color: colorOf(gone[i * 2 + 1]), type: typeOf(gone[i * 2 + 1]) }));
    }

    // ---- 局面の性質 ----

    // 王の競走の決着：勝った色（0：白、1：黒）・'draw'（両方の王が着いた）・null（まだ続く）
    raceResult() {
        const white = (this.kings[WHITE] >> 4) === 7;
        const black = (this.kings[BLACK] >> 4) === 7;
        if (white && black) return 'draw';
        if (black) return BLACK;
        if (!white) return null;
        // 白が着いた直後は、黒がこの1手で着けるなら続く
        return this.turn === BLACK && this.canReachGoal() ? null : WHITE;
    }

    // 手番の王が、次の1手で8段目に着けるか
    canReachGoal() {
        const king = this.kings[this.turn];
        if ((king >> 4) !== 6) return false;
        for (const d of [15, 16, 17]) {
            const to = king + d;
            if (to & 0x88) continue;
            const p = this.board[to];
            if (p && colorOf(p) === this.turn) continue;
            if (this.make(encodeMove(king, to))) {
                this.unmake();
                return true;
            }
        }
        return false;
    }

    // 勝ち方の条件を満たした色（なければ null）
    goalWinner() {
        for (let color = 0; color < 2; color++) {
            if (this.goal === 'atomic' && this.kings[color ^ 1] < 0) return color;
            if (this.goal === 'hill' && isHillSquare(this.kings[color])) return color;
            if (this.goal === 'threecheck' && this.checks[color] >= 3) return color;
        }
        return null;
    }

    // color の駒が残っているか
    hasPieces(color) {
        for (let sq = 0; sq < 128; sq++) {
            if (onBoard(sq) && this.board[sq] && colorOf(this.board[sq]) === color) return true;
        }
        return false;
    }

    // 残りが、別の色の升のビショップどうし（負けたほうが勝ちでは、互いに取れないので終わらない）
    deadBishops() {
        const shades = [new Set(), new Set()];
        for (let sq = 0; sq < 128; sq++) {
            const p = onBoard(sq) ? this.board[sq] : 0;
            if (!p) continue;
            if (typeOf(p) !== BISHOP) return false;
            shades[colorOf(p)].add(((sq >> 4) + (sq & 7)) & 1);
        }
        const [white, black] = shades;
        return white.size === 1 && black.size === 1 && [...white][0] !== [...black][0];
    }

    // キングしか残っていないか（color を省くと両方）
    bareKing(color = null) {
        for (let sq = 0; sq < 128; sq++) {
            if (!onBoard(sq)) continue;
            const p = this.board[sq];
            if (p && typeOf(p) !== KING && (color === null || colorOf(p) === color)) return false;
        }
        return true;
    }

    // 霧で color の側に見えるマス（toArray の添え字の集まり）：自分の駒のマスと、動ける・取れるマス（アンパッサンで取れるポーンも）
    visibleSquares(color) {
        const turn = this.turn;
        const ep = this.ep;
        this.turn = color;
        if (color !== turn) this.ep = -1;
        const moves = this.generate([]);
        const epSq = this.ep;
        this.turn = turn;
        this.ep = ep;
        const index = (sq) => (7 - (sq >> 4)) * 8 + (sq & 7);
        const out = new Set();
        for (let sq = 0; sq < 128; sq++) if (onBoard(sq) && this.board[sq] && colorOf(this.board[sq]) === color) out.add(index(sq));
        for (const m of moves) {
            out.add(index(moveTo(m)));
            if (moveFlag(m) === FLAG_EP) out.add(index(epSq + (color === WHITE ? -16 : 16)));
            if (moveFlag(m) === FLAG_CASTLE) out.add(index(this.castleSquares(m).kingTo));
        }
        return out;
    }

    // 駒が足りず、どちらもチェックメイトできない（キングだけ、キングとビショップかナイト1つ、ビショップが全部同じ色のマス）
    insufficientMaterial() {
        let minors = 0;
        let knights = 0;
        const bishopColors = new Set();
        for (let sq = 0; sq < 128; sq++) {
            if (!onBoard(sq)) {
                sq += 7;
                continue;
            }
            const p = this.board[sq];
            if (!p) continue;
            const type = typeOf(p);
            if (type === PAWN || type === ROOK || type === QUEEN) return false;
            if (type === KNIGHT) {
                knights++;
                minors++;
            } else if (type === BISHOP) {
                minors++;
                bishopColors.add(((sq >> 4) + (sq & 7)) & 1);
            }
        }
        if (minors <= 1) return true;
        return knights === 0 && bishopColors.size === 1;
    }

    // 同じ局面かどうかの比べ（FIDE 9.2：同じ手番・同じ駒の配置・同じ指せる手。キャスリングとアンパッサンの権利を含む）
    // アンパッサンは、実際に合法に取れるときだけ数える
    repetitionKey(legal = null) {
        let ep = '-';
        if (this.ep >= 0) {
            const moves = legal ?? this.legalMoves();
            if (moves.some(m => moveFlag(m) === FLAG_EP)) ep = sqName(this.ep);
        }
        // 2手指し：手番の何手目かと、取れるアンパッサンの列も比べる
        if (this.double) ep = `${this.second}.${this.epFiles}.${this.nextFiles}`;
        if (this.progressive) ep += `.${this.series}.${this.left}`;
        const checks = this.goal === 'threecheck' ? ` ${this.checks.join('+')}` : '';
        const hand = this.drops ? ` ${this.pocket.map(counts => counts.join('')).join('/')} ${this.promoted.reduce((list, on, sq) => (on ? [...list, sq] : list), []).join(',')}` : '';
        const duck = this.ducks ? ` @${this.duck}` : '';
        return this.fen().split(' ').slice(0, 3).join(' ') + ' ' + ep + checks + hand + duck;
    }

    // 64 マスの配列（0 が a8、63 が h1。画面の上から下へ）。白は大文字、黒は小文字、空きは ''
    toArray() {
        const out = [];
        for (let rank = 7; rank >= 0; rank--) {
            for (let file = 0; file < 8; file++) {
                const p = this.board[rank * 16 + file];
                out.push(p ? (colorOf(p) === WHITE ? LETTER[typeOf(p)].toUpperCase() : LETTER[typeOf(p)]) : '');
            }
        }
        return out;
    }
}

// ---- 表記 ----

export const moveToUci = (m) => (isDrop(m)
    ? `${LETTER[dropType(m)].toUpperCase()}@${sqName(moveTo(m))}`
    : sqName(moveFrom(m)) + sqName(moveTo(m)) + (movePromo(m) ? LETTER[movePromo(m)] : ''));

// 合法手の中から、UCI の文字（e2e4・e7e8q。打つ手は from が 'N@'）に合う手を探す
export function findMove(legal, from, to, promo = '') {
    const t = sqOf(to);
    if (from[1] === '@') {
        const type = TYPE_OF_LETTER[from[0].toLowerCase()];
        return legal.find(m => isDrop(m) && dropType(m) === type && moveTo(m) === t) ?? null;
    }
    const f = sqOf(from);
    const pr = promo ? promoOfLetter(promo) : 0;
    return legal.find(m => !isDrop(m) && moveFrom(m) === f && moveTo(m) === t && movePromo(m) === pr) ?? null;
}

// 代数式表記（SAN）。指す前の局面と、その局面の合法手を渡す
export function toSan(pos, m, legal = pos.legalMoves()) {
    const from = moveFrom(m);
    const to = moveTo(m);
    const flag = moveFlag(m);
    const p = pos.board[from];
    const type = typeOf(p);
    let san;
    if (isDrop(m)) {
        san = `${LETTER[dropType(m)].toUpperCase()}@${sqName(to)}`;
    } else if (flag === FLAG_CASTLE) {
        san = to > from ? 'O-O' : 'O-O-O';
    } else {
        const capture = !!pos.board[to] || flag === FLAG_EP;
        if (type === PAWN) {
            san = (capture ? `${'abcdefgh'[from & 7]}x` : '') + sqName(to);
            if (movePromo(m)) san += `=${LETTER[movePromo(m)].toUpperCase()}`;
        } else {
            // 同じ種類の駒が同じマスへ行けるときは、列か段か両方を足して区別する
            const rivals = legal.filter(o => o !== m && !isDrop(o) && moveTo(o) === to && pos.board[moveFrom(o)] === p).map(moveFrom);
            let dis = '';
            if (rivals.length) {
                const sameFile = rivals.some(s => (s & 7) === (from & 7));
                const sameRank = rivals.some(s => (s >> 4) === (from >> 4));
                if (!sameFile) dis = 'abcdefgh'[from & 7];
                else if (!sameRank) dis = String((from >> 4) + 1);
                else dis = sqName(from);
            }
            san = LETTER[type].toUpperCase() + dis + (capture ? 'x' : '') + sqName(to);
        }
    }
    if (pos.fog || pos.anti) return san;   // 霧では王手も詰みも知らせず、負けたほうが勝ちには王手がない
    pos.makeUnchecked(m);
    if (pos.atomic && pos.kings[pos.turn] < 0) san += '#';
    else if (pos.inCheck()) san += pos.legalMoves().length ? '+' : '#';
    pos.unmake();
    return san;
}

// 枝の数を数える（指し手の生成の正しさを、知られた値と比べて確かめる）
export function perft(pos, depth) {
    if (depth === 0) return 1;
    const moves = pos.generate([]);
    let count = 0;
    for (const m of moves) {
        if (!pos.make(m)) continue;
        count += depth === 1 ? 1 : perft(pos, depth - 1);
        pos.unmake();
    }
    return count;
}
