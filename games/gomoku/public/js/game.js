/**
 * 五目並べ（2人）の進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる
 *
 * ルール（自由ルール）
 * - 黒と白が交互に、線の交点に石を1つずつ置く。黒が先。置いた石は動かさず、取りもない
 * - 縦・横・斜めのどれかに、自分の石を5つ以上並べたら勝ち（長連も勝ち。禁じ手はない）
 * - 盤が埋まったら引き分け。投了もできる
 * - どちらの席が黒か（options.black）は、決めていなければシード（options.seed）で決める。シードはこれにしか使わない
 *
 * 遊び方（options.variant。ふつうは記録に入れない）
 * - standard：上のルール
 * - vanish（消える石）：盤に置ける自分の石は VANISH_LIMIT 個まで。それより多く置くと、自分のいちばん古い石が先に消えてから置かれる
 *   （消える石の点には置けない）。並びは置いたあとの盤で見る。盤は埋まらないので、VANISH_MAX_MOVES 手で引き分け
 *
 * - misere（逆）：5つ以上並べた人の負け（相手の勝ち）。盤が埋まったら引き分け。禁じ手はない
 *
 * 協力（options.coop。ふつうは記録に入れない）
 * - 席は3つ：0・1 が同じ色を持つ人（ふたり）、2 が相手の CPU。盤の上の色（側）は2つのまま
 * - ふたりの番は、石を置くたびに 0 → 1 → 0 と交代する。色の入れ替え（swap）は数えない
 * - 側（side）：0 がふたり、1 が相手。current・result.winner・持ち時間・消える石は側で数え、操作（applyCommand・commands）は席で数える
 *   （協力でなければ、側と席は同じ）
 *
 * - special（特別な手）：始まるときに1人1枚の札を配り（special.js）、1局に1度だけ使える。並びの勝ちはふつうと同じ
 *   3人・協力・スワップ・重力とは組み合わせない
 *
 * 3人（options.trio。ふつうは記録に入れない）
 * - 席は3つ。黒 → 白 → 赤 → 黒 … の順に置き、最初に5つ以上並べた人の勝ち。盤が埋まったら引き分け
 * - 次の人の勝ちを止められるのに止めなくても、何も起きない（反則ではない）
 * - 2人の決まりの協力・逆ルール・スワップ・持ち時間とは組み合わせない。投了もない
 *
 * スワップ（options.swap。ふつうは記録に入れない。どの遊び方とも組み合わせられる）
 * - 黒の最初の1手のあと、白の席の人は、そのまま打つか、swap（色を入れ替える）かを選べる
 * - 入れ替えると、盤の石はそのまま、2人の色が入れ替わる。黒になった人は最初の石を持ち、白になった（最初に打った）人が次に打つ
 *   （手数は進まない。時計は席の人のもの）
 *
 * 操作（applyCommand）
 * - move { sq }：手番の人が石を置く
 * - card { card, … }：特別な手を使う（項目は special.js の applyCard）。それで番が終わる
 * - swap：スワップが有効で、黒の最初の1手の直後の、白の席の人だけが送れる
 * - resign：投了（手番でなくてもよい）
 *
 * 持ち時間（options.clock。clock.js）
 * - 時計が進むのは手番の人だけ。操作のたびに、かかった時間（ミリ秒）を記録に残す
 * - 時間切れは記録の { type: 'timeout' }（端末からは送れない）。相手の勝ち
 * - 時刻は持たない。手番が始まった時刻（turnStartedAt）は、コントローラーとサーバーが外から入れる
 */

import { BLACK, WHITE, RED, EMPTY, HOLE, SIZES, COLOR_NAME, FIELDS, createBoard, winningLine, isFull, sqName, holeSquares, playableSquares, renjuFoul, FOUL_NAME } from './rules.js';
import { createRandom } from './random.js';
import { ORDER_SIZE, fivePossible } from './order.js';
import { applyCard, dealCards, CARD_FROM, CARDS } from './special.js';
import { normalizeClock, createClockSides, limitOf, spend } from './clock.js';

export const PLAYERS = 2;
export const TRIO_PLAYERS = 3;
export const COOP_PLAYERS = 3;      // 協力の席の数（人2人と相手の CPU）
const COOP_CPU_SEAT = 2;
const MAX_LOGS = 400;
const MAX_EVENTS = 150;

export const COMMAND_FIELDS = { move: ['sq', 'stone'], card: ['card', 'sq', 'sq2', 'from', 'to'], swap: [], resign: [] };

export const DEFAULT_OPTIONS = { size: 15 };

// 遊び方（タイトル画面とロビー）。name は結果などに出す名前、desc はタイトルの1行の説明
export const VARIANTS = {
    standard: { label: 'ふつう', name: 'ふつう', desc: '石は置いたまま。5つ並べたら勝ち' },
    vanish: { label: '消える石', name: '消える石', desc: '自分の石は7つまで。8つ目で一番古い石が消える' },
    misere: { label: '逆ルール', name: '逆ルール', desc: '5つ並べたら負け。盤が埋まったら引き分け（禁じ手はなし）' },
    special: { label: '特別な手', name: '特別な手', desc: '1人1枚の札を配る。1局に1度だけ使える' },
    renju: { label: '連珠', name: '連珠', desc: '黒は三々・四々・長連が禁じ手（15路のふつうの盤だけ）' },
    caro: { label: 'カロ', name: 'カロ', desc: '相手の石で両端を止められた五は勝ちにならない（6つ以上は勝ち）' },
    order: { label: '秩序と混沌', name: '秩序と混沌', desc: '6×6で黒も白も置ける。秩序（先手）は5つ並べ、混沌は防ぐ' }
};
// 秩序と混沌の役（席の色が黒なら秩序）
export const ROLE_NAME = { [BLACK]: '秩序', [WHITE]: '混沌' };
export const VANISH_LIMIT = 7;
export const VANISH_MAX_MOVES = 200;
export const variantOf = (options) => (Object.hasOwn(VARIANTS, options?.variant) ? options.variant : 'standard');

// 持ち時間の選び方（タイトル画面とロビー。この順に並べる。名前を '3' のような数字だけにすると、オブジェクトの中で 'none' より前に並んでしまう）
// 切れ負けと、フィッシャー（1手ごとに秒を足す）
export const CLOCK_PRESETS = {
    none: { label: 'なし', clock: null },
    '3m': { label: '3分', clock: { main: 180000 } },
    '5m': { label: '5分', clock: { main: 300000 } },
    '10m': { label: '10分', clock: { main: 600000 } },
    '3m+2s': { label: '3分+2秒', clock: { main: 180000, increment: 2000 } },
    '5m+5s': { label: '5分+5秒', clock: { main: 300000, increment: 5000 } }
};
export const clockOption = (key) => (Object.hasOwn(CLOCK_PRESETS, key) ? CLOCK_PRESETS[key].clock : null);

// シードから、黒の席を決める（同じシードなら同じ席）
export const blackSeatOf = (seed, seats = PLAYERS) => Math.floor(createRandom(seed)() * seats);

// 3人では使えない決まり（使えなければ理由、使えれば null）
export function trioConflict({ coop, swap, variant, clock } = {}) {
    if (coop) return '3人では、ふたりで協力は使えません';
    if (variant === 'misere') return '3人では、逆ルールは使えません（勝った人が決まらないため）';
    if (variant === 'order') return '3人では、秩序と混沌は使えません（役が2つの決まりのため）';
    if (variant === 'caro') return '3人では、カロは使えません（両端を止める相手が2人になり、決まりが定まらないため）';
    if (swap) return '3人では、スワップは使えません（2色を入れ替える決まりのため）';
    if (clock) return '3人では、持ち時間は使えません（2人の時計のため）';
    return null;
}

// 特別な手と一緒に使えない決まり（使えなければ理由、使えれば null）
export function specialConflict({ coop, swap, field, trio } = {}) {
    if (trio) return '3人では、特別な手は使えません（札は2人の決まりのため）';
    if (coop) return 'ふたりで協力では、特別な手は使えません（札は1人1枚のため）';
    if (swap) return '特別な手とスワップは一緒に選べません（色を入れ替えると、札の有利がかたよるため）';
    if (field === 'gravity') return '重力の盤では、特別な手は使えません（石を取る・動かすと、石が宙に浮くため）';
    return null;
}

// 秩序と混沌と一緒に使えない決まり（盤は 6×6 に決まる）
export function orderConflict({ coop, swap, field, trio } = {}) {
    if (trio) return '3人では、秩序と混沌は使えません（役が2つの決まりのため）';
    if (coop) return 'ふたりで協力では、秩序と混沌は使えません';
    if (swap) return '秩序と混沌では、スワップは使えません（役が決まっているため）';
    if (field && field !== 'plain') return '秩序と混沌は、ふつうの盤だけです';
    return null;
}

// 連珠と一緒に使えない決まり（使えなければ理由、使えれば null）
export function renjuConflict({ size, field, trio } = {}) {
    if (trio) return '3人では、連珠は使えません（禁じ手は黒と白の決まりのため）';
    if (size !== undefined && Number(size) !== 15) return '連珠は15路だけです';
    if (field && field !== 'plain') return '連珠は、ふつうの盤だけです';
    return null;
}

// オプションを確かめてそろえる（変な値は断る）。持ち時間（clock）は、あるときだけ入れる
export function normalizeOptions(options = {}) {
    // 秩序と混沌の盤は、指定にかかわらず 6×6
    const order = options.variant === 'order';
    const size = order ? ORDER_SIZE : options.size ?? DEFAULT_OPTIONS.size;
    if (!order && !SIZES.includes(size)) throw new Error('盤の大きさが正しくありません');
    const seed = options.seed ?? 0;
    if (!Number.isInteger(seed) || seed < 0 || seed >= 2 ** 32) throw new Error('シードが正しくありません');
    const seats = options.trio ? TRIO_PLAYERS : PLAYERS;
    const black = options.black ?? blackSeatOf(seed, seats);
    if (!Number.isInteger(black) || black < 0 || black >= seats) throw new Error('黒の席が正しくありません');
    const variant = options.variant ?? 'standard';
    if (!Object.hasOwn(VARIANTS, variant)) throw new Error('遊び方が正しくありません');
    const clock = normalizeClock(options.clock);
    if (options.swap !== undefined && typeof options.swap !== 'boolean') throw new Error('スワップの設定が正しくありません');
    const field = options.field ?? 'plain';
    if (!Object.hasOwn(FIELDS, field)) throw new Error('盤の形が正しくありません');
    if (field === 'gravity' && variant === 'vanish') throw new Error('重力と消える石は組み合わせられません');
    const conflict = (variant === 'special' ? specialConflict({ coop: options.coop, swap: options.swap, field, trio: options.trio }) : null)
        ?? (variant === 'renju' ? renjuConflict({ size, field, trio: options.trio }) : null)
        ?? (variant === 'order' ? orderConflict({ coop: options.coop, swap: options.swap, field, trio: options.trio }) : null)
        ?? (options.trio ? trioConflict({ coop: options.coop, swap: options.swap, variant, clock }) : null);
    if (conflict) throw new Error(conflict);
    return { size, seed, black, ...(field !== 'plain' ? { field } : {}), ...(clock ? { clock } : {}), ...(variant !== 'standard' ? { variant } : {}), ...(options.swap ? { swap: true } : {}), ...(options.coop ? { coop: true } : {}), ...(options.trio ? { trio: true } : {}) };
}

export default class Game {
    // players: [{ name, isCPU, cpuLevel }]。options: { size, seed, black（黒の側。なければシードで決める）, clock（なければ時計なし）, coop }
    constructor(players, options = {}) {
        this.options = normalizeOptions(options);
        this.coop = Boolean(this.options.coop);
        this.trio = Boolean(this.options.trio);
        const seats = this.coop ? COOP_PLAYERS : this.trio ? TRIO_PLAYERS : PLAYERS;
        if (players.length !== seats) throw new Error(this.coop ? '協力は人2人と CPU で遊びます' : `${seats}人で遊びます`);
        this.teamMoves = 0;         // 協力で、ふたりが石を置いた数（次に置く人を決める）
        this.clockConfig = this.options.clock ? { ...this.options.clock } : null;
        this.clock = this.clockConfig ? createClockSides(this.clockConfig) : null;
        this.turnStartedAt = null;  // 手番が始まった時刻（コントローラーとサーバーが入れる。記録には入れない）
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, cpuLevel: p.cpuLevel ?? null }));
        this.size = this.options.size;
        this.blackSeat = this.options.black;
        this.board = createBoard(this.size);
        this.variant = variantOf(this.options);
        this.field = this.options.field ?? 'plain';         // 盤の形（FIELDS）
        if (this.field === 'holes') for (const sq of holeSquares(this.size, this.options.seed)) this.board[sq] = HOLE;
        // 特別な手：席ごとの札と、使ったか
        this.cards = this.variant === 'special' ? dealCards(this.options.seed) : null;
        this.cardUsed = [false, false];
        this.swapped = false;                               // スワップで色を入れ替えたか
        this.swapAt = null;                                 // 入れ替えたときの手数（棋譜に出す）
        this.stones = Array.from({ length: this.trio ? TRIO_PLAYERS : PLAYERS }, () => []); // 席ごとに、盤にある石を置いた順に（消える石で使う）
        this.current = this.blackSeat;
        this.moveNumber = 0;
        this.phase = 'play';                                // play → end
        this.lastMove = null;                               // { seat, sq }
        this.result = null;                                 // { winner（席。引き分けは null）, color（勝った色）, reason: 'five' | 'misere'（逆ルールで五連を作った）| 'resign' | 'timeout' | 'draw', line（五連の石） }
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;     // 上限で前から捨てた行の数
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
    }

    // 席の側（協力でなければ同じ）
    sideOf(seat) {
        if (!this.coop) return seat;
        return seat === COOP_CPU_SEAT ? 1 : 0;
    }

    // 手番の側で、次に打つ席
    turnSeat() {
        if (!this.coop) return this.current;
        return this.current === 0 ? this.teamMoves % 2 : COOP_CPU_SEAT;
    }

    // 側の名前（記録の文に使う）
    sideName(side) {
        if (!this.coop) return this.players[side].name;
        return side === 0 ? 'ふたり' : this.players[COOP_CPU_SEAT].name;
    }

    colorOf(seat) {
        if (this.trio) return [BLACK, WHITE, RED][(seat - this.blackSeat + TRIO_PLAYERS) % TRIO_PLAYERS];
        return seat === this.blackSeat ? BLACK : WHITE;
    }

    seatOf(color) {
        if (this.trio) return (this.blackSeat + [BLACK, WHITE, RED].indexOf(color)) % TRIO_PLAYERS;
        return color === BLACK ? this.blackSeat : 1 - this.blackSeat;
    }

    isOver() {
        return this.phase === 'end';
    }

    get winner() {
        return this.result ? this.result.winner : null;
    }

    // いま色を入れ替えられるか（スワップが有効で、黒の最初の1手の直後。入れ替えられるのは手番の白の席）
    canSwap() {
        return Boolean(this.options.swap) && this.phase === 'play' && this.moveNumber === 1 && !this.swapped;
    }

    // その側が、いま札を使えるか（手番・手数の条件）
    canUseCard(side = this.current) {
        return Boolean(this.cards) && this.phase === 'play' && side === this.current && !this.cardUsed[side] && this.moveNumber >= CARD_FROM;
    }

    actors() {
        return this.phase === 'play' ? [this.turnSeat()] : [];
    }

    moves() {
        if (this.isOver()) return [];
        const list = playableSquares(this.board, this.size, this.field);
        return this.foulApplies() ? list.filter(sq => !renjuFoul(this.board, this.size, sq)) : list;
    }

    // 連珠で、手番が黒（禁じ手がある）か
    foulApplies() {
        return this.variant === 'renju' && this.colorOf(this.current) === BLACK;
    }

    // ---- 持ち時間 ----

    // 時計が進んでいる席（時計なし・終わったあとは null）
    clockSeat() {
        if (!this.clock || this.phase !== 'play') return null;
        return this.current;
    }

    // 手番を始めてから、時間切れになるまでの時間（時計が進んでいなければ null）
    clockLimit() {
        const seat = this.clockSeat();
        return seat === null ? null : limitOf(this.clockConfig, this.clock[seat]);
    }

    // 手番を始めて elapsed ミリ秒たったら、時間切れか
    isFlagged(elapsed) {
        const limit = this.clockLimit();
        return limit !== null && elapsed >= limit;
    }

    // 時間切れで終える（相手の勝ち）。seat は時計が進んでいる側（協力でなければ席と同じ）
    timeout(seat, elapsed) {
        this.lastError = null;
        if (seat !== this.clockSeat()) return this.fail('時間切れにできません');
        const ms = Math.max(0, Math.round(elapsed) || 0);
        if (ms < this.clockLimit()) return this.fail('まだ時間があります');
        const winner = 1 - seat;
        this.clock[seat] = { main: 0, periods: 0 };
        this.commands.push({ playerId: seat, command: { type: 'timeout' }, ms });
        this.end({ winner, reason: 'timeout', line: null });
        this.log(`${this.sideName(seat)}：時間切れ。${resultText(this)}`);
        return true;
    }

    // 操作を受け付ける。elapsed：時計が進んでいる席が、この手番にかけた時間（ミリ秒。時計なしなら見ない）
    // 時間を使い切っていたら断る（呼ぶ側が先に timeout で終える）
    applyCommand(playerId, command, elapsed = 0) {
        const seat = this.clockSeat();
        const ms = Math.max(0, Math.round(elapsed) || 0);
        if (seat !== null && ms >= this.clockLimit()) return this.fail('時間切れです');
        const count = this.commands.length;
        const ok = this.applyAction(playerId, command);
        if (ok && this.clock && this.commands.length > count) {
            // フィッシャーの加算は、番を進めたときだけ
            this.commands.at(-1).ms = ms;
            if (seat !== null) this.clock[seat] = spend(this.clockConfig, this.clock[seat], ms, { increment: command.type === 'move' || command.type === 'card' }).side;
        }
        return ok;
    }

    applyAction(playerId, command) {
        this.lastError = null;
        if (this.isOver()) return this.fail('対局は終わっています');
        if (!Number.isInteger(playerId) || !this.players[playerId]) return this.fail('席が正しくありません');
        const side = this.sideOf(playerId);
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('操作が正しくありません');
        if (command.type === 'resign') {
            if (this.trio) return this.fail('3人では投了できません');
            this.commands.push({ playerId, command: { type: 'resign' } });
            this.end({ winner: 1 - side, reason: 'resign', line: null });
            this.log(`${this.players[playerId].name}：投了。${resultText(this)}`);
            return true;
        }
        if (playerId !== this.turnSeat()) return this.fail('今はあなたの番ではありません');
        if (command.type === 'swap') {
            if (!this.canSwap()) return this.fail('色の入れ替えはできません');
            this.swap(side);
            this.commands.push({ playerId, command: { type: 'swap' } });
            return true;
        }
        if (command.type === 'card') return this.useCard(playerId, command);
        const { sq, stone } = command;
        const order = this.variant === 'order';
        if (order && stone !== BLACK && stone !== WHITE) return this.fail('置く石の色を選んでください');
        if (!Number.isInteger(sq) || sq < 0 || sq >= this.size * this.size) return this.fail('点が正しくありません');
        if (this.board[sq] === HOLE) return this.fail('そこは穴です');
        if (this.board[sq] !== EMPTY) return this.fail(sq === this.vanishNext(side) ? '次に消える石の点には置けません' : 'そこには石があります');
        if (this.field === 'gravity' && !this.moves().includes(sq)) return this.fail('石は下から積みます');
        const foul = this.foulApplies() ? renjuFoul(this.board, this.size, sq) : null;
        if (foul) return this.fail(`そこは禁じ手です（${FOUL_NAME[foul]}）`);
        this.play(side, sq, order ? stone : this.colorOf(side));
        if (this.coop && side === 0) this.teamMoves++;
        this.commands.push({ playerId, command: order ? { type: 'move', sq, stone } : { type: 'move', sq } });
        return true;
    }

    useCard(playerId, command) {
        const side = this.sideOf(playerId);
        if (!this.cards) return this.fail('この対局では、特別な手は使えません');
        if (!this.canUseCard(side)) return this.fail(this.cardUsed[side] ? '特別な手は、もう使いました' : `特別な手は、${CARD_FROM + 1}手目から使えます`);
        const card = this.cards[side];
        if (command.card !== card) return this.fail('その札は持っていません');
        const color = this.colorOf(side);
        const done = applyCard(this.board, this.size, color, card, command, { wrap: this.field === 'torus' });
        if (done.error) return this.fail(done.error);
        this.board = done.board;
        this.cardUsed[side] = true;
        this.moveNumber++;
        const sq = done.placed.at(-1);
        this.lastMove = { seat: side, sq, card, placed: done.placed, removed: done.removed };
        this.current = 1 - side;
        this.log(`${this.moveNumber}. ${COLOR_NAME[color]}：${cardText(card, done.command, this.size)}`);
        this.pushEvent({ type: 'move', seat: side, sq, card });
        this.commands.push({ playerId, command: { type: 'card', card, ...done.command } });
        // 四や五を作れるのは、最後に置いた石だけ
        this.judge(side, sq);
        return true;
    }

    // 色を入れ替える。盤の石はそのまま、席と色の組が入れ替わり、最初に打った人が次に（白で）打つ
    swap(seat) {
        this.blackSeat = 1 - this.blackSeat;
        this.stones.reverse();
        this.swapped = true;
        this.swapAt = this.moveNumber;
        this.current = 1 - seat;
        this.log('色を入れ替えました（石はそのまま。最初の黒の石を持つ人が、黒になります）');
        this.pushEvent({ type: 'swap', seat });
    }

    // 消える石で、次にその側が置くと消える石（なければ null）
    vanishNext(seat) {
        if (this.variant !== 'vanish' || this.stones[seat].length < VANISH_LIMIT) return null;
        return this.stones[seat][0];
    }

    // color：置く石の色（秩序と混沌では、役と関係なく選べる）
    play(seat, sq, color = this.colorOf(seat)) {
        const gone = this.vanishNext(seat);
        if (gone !== null) {
            this.stones[seat].shift();
            this.board[gone] = EMPTY;
            this.pushEvent({ type: 'vanish', seat, sq: gone });
        }
        this.stones[seat].push(sq);
        this.board[sq] = color;
        this.moveNumber++;
        this.lastMove = { seat, sq };
        this.current = this.trio ? (seat + 1) % TRIO_PLAYERS : 1 - seat;
        const who = this.variant === 'order' ? `${ROLE_NAME[this.colorOf(seat)]}：${COLOR_NAME[color]}を` : `${COLOR_NAME[color]}：`;
        this.log(`${this.moveNumber}. ${who}${sqName(sq, this.size)}${gone !== null ? `（${sqName(gone, this.size)} が消える）` : ''}`);
        this.pushEvent({ type: 'move', seat, sq });
        this.judge(seat, sq);
    }

    // 置いたあとの盤で、勝ち・引き分けを決める（sq：最後に置いた点）
    judge(seat, sq) {
        if (this.variant === 'order') return this.judgeOrder(sq);
        const exact = this.variant === 'renju' && this.board[sq] === BLACK;
        const line = winningLine(this.board, this.size, sq, { wrap: this.field === 'torus', exact, caro: this.variant === 'caro' });
        if (line && this.variant === 'misere') {
            this.end({ winner: 1 - seat, reason: 'misere', line });
            this.log(`五つ並べてしまいました。${resultText(this)}`);
        } else if (line) {
            this.end({ winner: seat, reason: 'five', line });
            this.log(`五つ並びました。${resultText(this)}`);
        } else if (this.variant === 'vanish' && this.moveNumber >= VANISH_MAX_MOVES) {
            this.end({ winner: null, reason: 'draw', line: null });
            this.log(`${VANISH_MAX_MOVES}手に達しました。引き分け`);
        } else if (isFull(this.board)) {
            this.end({ winner: null, reason: 'draw', line: null });
            this.log('盤が埋まりました。引き分け');
        } else if (this.foulApplies() && !this.moves().length) {
            this.end({ winner: null, reason: 'draw', line: null });
            this.log('黒が打てる点がありません。引き分け');
        }
    }

    // 秩序と混沌：どちらが置いても、五が並べば秩序の勝ち。五ができなくなれば混沌の勝ち
    judgeOrder(sq) {
        const line = winningLine(this.board, this.size, sq);
        const order = this.seatOf(BLACK);
        if (line) {
            this.end({ winner: order, reason: 'five', line });
            this.log(`五つ並びました。${resultText(this)}`);
        } else if (isFull(this.board) || !fivePossible(this.board)) {
            this.end({ winner: 1 - order, reason: 'chaos', line: null });
            this.log(`もう五つは並びません。${resultText(this)}`);
        }
    }

    end(result) {
        this.phase = 'end';
        this.result = { ...result, color: result.winner === null ? null : this.colorOf(result.winner) };
        if (this.variant === 'order' && result.winner !== null) this.result.role = ROLE_NAME[this.result.color];
        this.pushEvent({ type: 'end', winner: result.winner, reason: result.reason });
    }

    // ---- 記録 ----

    // これまでに記録した行の数（前を捨てても減らない。オンラインで新しい行だけを送る番号）
    get logTotal() {
        return this.logDropped + this.logs.length;
    }

    log(text) {
        this.logs.push(text);
        if (this.logs.length > MAX_LOGS) this.logDropped += this.logs.splice(0, this.logs.length - MAX_LOGS).length;
    }

    pushEvent(event) {
        this.events.push({ ...event, seq: ++this.eventSeq });
        if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS);
    }

    fail(message) {
        this.lastError = message;
        return false;
    }

    persist() {
        return {
            players: this.players.map(p => ({ name: p.name, isCPU: p.isCPU, cpuLevel: p.cpuLevel })),
            options: { ...this.options },
            commands: structuredClone(this.commands)
        };
    }

    // 記録から再現する。ms（かかった時間）のない記録は 0 として読む
    static replay(players, options, commands) {
        const game = new Game(players, options);
        commands.forEach(({ playerId, command, ms = 0 }, index) => {
            const ok = command?.type === 'timeout' ? game.timeout(playerId, ms) : game.applyCommand(playerId, command, ms);
            if (!ok) throw new Error(`操作 ${index} を再現できませんでした: ${game.lastError}`);
        });
        return game;
    }
}

// 「黒の勝ち（五連）」「白の投了勝ち」「黒の時間切れ勝ち」「引き分け」
export function resultText(game) {
    const r = game.result;
    if (!r) return '';
    if (r.winner === null) return '引き分け';
    const color = r.role ?? COLOR_NAME[r.color];
    if (r.reason === 'chaos') return `${color}の勝ち（五ができない）`;
    if (r.reason === 'resign') return `${color}の勝ち（投了）`;
    if (r.reason === 'timeout') return `${color}の勝ち（時間切れ）`;
    if (r.reason === 'misere') return `${color}の勝ち（相手が五連）`;
    return `${color}の勝ち（五連）`;
}

// 棋譜に出す、札の使い方（command：項目だけ）
export function cardText(card, command, size) {
    const at = (sq) => sqName(sq, size);
    const body = card === 'double' ? `${at(command.sq)}・${at(command.sq2)}`
        : card === 'shift' ? `${at(command.from)}→${at(command.to)}、${at(command.sq)}`
            : `${at(command.from)}を取って${at(command.sq)}`;
    return `${CARDS[card].name} ${body}`;
}

export { BLACK, WHITE };
