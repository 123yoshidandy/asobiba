/**
 * リバーシ（2人）の進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（乱数は使わない）
 *
 * ルール（世界オセロ連盟の公式ルール。最初の配置は標準の向き）
 * - 8×8 の盤（options.size で 6・10 も選べる）。中央に黒白2つずつ、黒が右上と左下。黒が先手
 * - 相手の石を、縦・横・斜めの8方向で、自分の石ではさめるマスにだけ置ける。はさんだ石はすべて返す
 * - 置けるマスがあれば必ず置く。置けるマスがないときだけパスになり、相手の番になる（何回でもよい）
 * - 両者とも置けなくなったら終わり（ふつうは盤が埋まったとき）。石の多い方の勝ち。同じ数なら引き分け
 *
 * ミゼール（逆）ルール（options.misere）
 * - 置き方・パス・終わり方は同じで、勝ち負けだけを反転する。終わったとき、石の少ない方が勝ち（同じ数なら引き分け）
 *
 * オプション（options。既定のままなら記録に入れない）：size（6・8・10。既定 8）・misere（true で逆ルール）・blackSeat・startedAt
 *
 * 協力（options.coop。ふつうは記録に入れない）
 * - 席は3つ：0・1 が同じ色を持つ人（ふたり）、2 が相手の CPU。盤の上の色（側）は2つのまま
 * - ふたりの番は、石を置くたびに 0 → 1 → 0 と交代する
 * - 側（side）：0 がふたり、1 が相手。current・winner・lastMove.seat・出来事の seat は側、操作（applyCommand・commands）は席で数える
 *   （協力でなければ、側と席は同じ。options.blackSeat は側）
 *
 * 盤の形（ふつうは記録に入れない）
 * - 重力（options.gravity）：石は列の一番下の空きにだけ置ける。最初の4つは、下の段の真ん中に積む
 * - 六角（options.hex）：一辺5の六角の盤（rules.js）。はさむ向きは6方向。盤の大きさは選べない
 * - どちらも、配置ランダム・穴あき・四隅なし・3人・特別な手・番号の石とは組み合わせない（shapeConflict）
 *
 * 四隅なし（options.noCorners）：四隅を穴にする
 * 3人で打つ（options.three。three.js）：席は3つで、黒の席から順に黒・白・赤。協力・ミゼール・特別な手・配置ランダムとは組み合わせない
 *
 * 特別な手（options.cards。ふつうは記録に入れない。special.js）
 * - 1人1枚の札をシードから配り、1局に1度だけ、置く手に添えて使う（{ type: 'move', sq, card }）。協力・ミゼールとは組み合わせない
 * - 返されない石は、盤の値を 色+4 にして持つ（ビューには色と shields に分けて入れる）
 * - 打てる手がないときは、札があってもパスになる
 *
 * ルールにない点・画面の都合で決めた点（README にも書く）
 * - パスは操作にしない。置けない人の番は自動で飛ばし、出来事（pass）として知らせる
 * - 盤に空きを残して終わったとき、空きはどちらにも数えない（公式のルールに決まりがなく、数えても勝ち負けは変わらない）
 */

import { BLACK, WHITE, SIZES, SIZE, colorOf, legalMoves, applyMove, countStones, initialBoard, randomInitialBoard, withHoles, sqName, HOLE, hexBoard, gravityBoard, HEX_SIZE } from './rules.js';
import { withClock } from './clock-kit.js';
import { createRandom } from './random.js';
import { threeBoard, threeColor, threeMoves, threeApply, threeCount, THREE_PLAYERS } from './three.js';
import { numberSequence, START_NUMBER } from './numbers.js';
import { dealCards, anywhereSquares, cornersOf, CARDS, CARD_FROM, SHIELD, SKIP_EMPTIES } from './special.js';

export const PLAYERS = 2;
export const COOP_PLAYERS = 3;      // 協力の席の数（人2人と相手の CPU）
const COOP_CPU_SEAT = 2;
const MAX_LOGS = 500;
const MAX_EVENTS = 150;

export const COMMAND_FIELDS = { move: ['sq', 'card'] };

// 遊び方（タイトル画面とロビー）。desc はタイトルの1行の説明
export const RULES = {
    normal: { label: 'ふつう', desc: '石の多い方が勝ち' },
    misere: { label: '逆（少ない方が勝ち）', desc: '終わったとき、石の少ない方が勝ち' }
};

// 盤の形（重力・六角）と一緒に使えない決まり（使えなければ理由、使えれば null）
export const SHAPES = { normal: 'ふつうの盤', gravity: '重力（下に落ちる）', hex: '六角の盤' };
export function shapeConflict({ gravity, hex, size, holes, opening, cards, noCorners, three, numbers } = {}) {
    if (!gravity && !hex) return null;
    if (gravity && hex) return '重力と六角の盤は、一緒に使えません';
    const name = hex ? '六角の盤' : '重力';
    const used = [holes && '穴あき', noCorners && '四隅なし', opening === 'random' && '配置ランダム', three && '3人で打つ', cards && '特別な手', numbers && '番号の石'].filter(Boolean);
    if (used.length) return `${name}では、${used.join('・')}は使えません`;
    return hex && size !== undefined ? '六角の盤は、大きさを選べません' : null;
}

// 特別な手と一緒に使えない決まり（使えなければ理由、使えれば null）
export function specialConflict({ coop, misere, numbers } = {}) {
    if (numbers) return '番号の石では、特別な手は使えません';
    if (coop) return 'ふたりで協力では、特別な手は使えません（札は1人1枚のため）';
    if (misere) return 'ミゼール（逆）では、特別な手は使えません（札の得と損が入れ替わるため）';
    return null;
}

// 3人で打つと一緒に使えない決まり（使えなければ理由、使えれば null）
export function threeConflict({ coop, misere, cards, opening, numbers } = {}) {
    if (numbers) return '3人で打つときは、番号の石は使えません';
    if (coop) return '3人で打つときは、協力は使えません';
    if (misere) return '3人で打つときは、ミゼール（逆）は使えません';
    if (cards) return '3人で打つときは、特別な手は使えません';
    if (opening === 'random') return '3人で打つときは、配置ランダムは使えません';
    return null;
}

// 番号の石と一緒に使えない決まり（使えなければ理由、使えれば null。特別な手と3人は上の2つが断る）
export function numbersConflict({ misere } = {}) {
    return misere ? 'ミゼール（逆）では、番号の石は使えません' : null;
}

// オプションを確かめる（変な値は断る）。既定の値（size 8・misere なし）は入れない
export function normalizeOptions(options = {}) {
    const { size, misere, holes, opening, seed, coop, cards, noCorners, three, numbers, gravity, hex, ...rest } = options;
    if ((gravity !== undefined && typeof gravity !== 'boolean') || (hex !== undefined && typeof hex !== 'boolean')) throw new Error('盤の形の設定が正しくありません');
    const shaped = shapeConflict({ gravity, hex, size, holes, opening, cards, noCorners, three, numbers });
    if (shaped) throw new Error(shaped);
    if (numbers !== undefined && typeof numbers !== 'boolean') throw new Error('番号の石の設定が正しくありません');
    if (numbers && misere) throw new Error(numbersConflict({ misere }));
    if (noCorners !== undefined && typeof noCorners !== 'boolean') throw new Error('四隅の設定が正しくありません');
    if (three !== undefined && typeof three !== 'boolean') throw new Error('人数の設定が正しくありません');
    const unusable = three ? threeConflict({ coop, misere, cards, opening, numbers }) : null;
    if (unusable) throw new Error(unusable);
    if (size !== undefined && !SIZES.includes(size)) throw new Error('盤の大きさが正しくありません');
    if (misere !== undefined && typeof misere !== 'boolean') throw new Error('遊び方が正しくありません');
    if (holes !== undefined && typeof holes !== 'boolean') throw new Error('穴の設定が正しくありません');
    if (opening !== undefined && !['standard', 'random'].includes(opening)) throw new Error('最初の配置が正しくありません');
    if (cards !== undefined && typeof cards !== 'boolean') throw new Error('特別な手の設定が正しくありません');
    const conflict = cards ? specialConflict({ coop, misere, numbers }) : null;
    if (conflict) throw new Error(conflict);
    // シードは、穴・最初の配置・札・石の番号を決めるのにだけ使う（どれもなければ記録に入れない）
    const seeded = Boolean(holes) || opening === 'random' || Boolean(cards) || Boolean(numbers);
    if (seeded && seed !== undefined && !(Number.isInteger(seed) && seed >= 0 && seed < 2 ** 32)) throw new Error('シードが正しくありません');
    return { ...rest, ...(size !== undefined && size !== SIZE ? { size } : {}), ...(misere ? { misere: true } : {}), ...(holes ? { holes: true } : {}), ...(opening === 'random' ? { opening } : {}), ...(seeded ? { seed: seed ?? 0 } : {}), ...(coop ? { coop: true } : {}), ...(cards ? { cards: true } : {}), ...(noCorners ? { noCorners: true } : {}), ...(three ? { three: true } : {}), ...(numbers ? { numbers: true } : {}), ...(gravity ? { gravity: true } : {}), ...(hex ? { hex: true } : {}) };
}

class Game {
    // players: [{ name, isCPU, cpuLevel }]（黒が先手。黒の席は options.blackSeat、既定は席0）
    constructor(players, options = {}) {
        this.options = normalizeOptions(options);
        this.coop = this.options.coop === true;
        this.three = this.options.three === true;
        const seats = this.coop ? COOP_PLAYERS : this.three ? THREE_PLAYERS : PLAYERS;
        if (players.length !== seats) throw new Error(this.coop ? '協力は人2人と CPU で遊びます' : `${seats}人で遊びます`);
        this.teamMoves = 0;         // 協力で、ふたりが石を置いた数（次の人を決める）
        this.size = this.options.hex ? HEX_SIZE : this.options.size ?? SIZE;
        this.misere = this.options.misere === true;
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, cpuLevel: p.cpuLevel ?? null }));
        const random = createRandom(this.options.seed ?? 0);
        this.board = this.three ? threeBoard(this.size)
            : this.options.hex ? hexBoard() : this.options.gravity ? gravityBoard(this.size)
            : this.options.opening === 'random' ? randomInitialBoard(this.size, random) : initialBoard(this.size);
        // 四隅を先に穴にする（穴あきと合わせても、穴の数は変わらない）
        if (this.options.noCorners) cornersOf(this.size).forEach(sq => { this.board[sq] = HOLE; });
        if (this.options.holes) this.board = withHoles(this.board, random);
        // 番号の石：マスごとの番号、側ごとの置いた数と点
        if (this.options.numbers) {
            this.sequence = numberSequence(this.options.seed, this.board.length);
            this.nums = this.board.map(v => (v && v !== HOLE ? START_NUMBER : 0));
            this.placed = [0, 0];
            this.scores = [0, 0];
        }
        // 特別な手：席ごとの札と、使ったか
        this.cards = this.options.cards ? dealCards(this.options.seed) : null;
        this.cardUsed = [false, false];
        this.noCorner = false;      // 1回休みで続けて打つ手（角に置けない）
        this.blackSeat = options.blackSeat === 1 || (this.three && options.blackSeat === 2) ? options.blackSeat : 0;
        this.current = this.blackSeat;
        this.ply = 0;
        this.phase = 'play';
        this.winner = null;      // 勝った席（引き分けは null）
        this.lastMove = null;
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;     // 上限で前から捨てた行の数
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
    }

    isOver() {
        return this.phase === 'end';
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

    actors() {
        return this.isOver() ? [] : [this.turnSeat()];
    }

    // その席の石の色（黒の席だけ黒）
    seatColor(seat) {
        return this.three ? threeColor(seat, this.blackSeat) : colorOf(seat, this.blackSeat);
    }

    moves(seat = this.current) {
        if (this.three) return threeMoves(this.board, this.seatColor(seat));
        const list = legalMoves(this.board, this.seatColor(seat), this.options.gravity);
        if (!this.noCorner) return list;
        const corners = cornersOf(this.size);
        return list.filter(sq => !corners.includes(sq));
    }

    // その側が、いま札を使えるか（手番・手数の条件）
    canUseCard(side = this.current) {
        return Boolean(this.cards) && !this.isOver() && side === this.current && !this.cardUsed[side] && this.ply >= CARD_FROM
            && (this.cards[side] !== 'skip' || this.board.filter(v => v === 0).length > SKIP_EMPTIES);
    }

    counts() {
        return this.three ? threeCount(this.board) : countStones(this.board);
    }

    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.isOver()) return this.fail('ゲームは終わっています');
        if (!this.actors().includes(playerId)) return this.fail('今はあなたの番ではありません');
        if (!command || typeof command !== 'object' || command.type !== 'move') return this.fail('操作が正しくありません');
        const { sq } = command;
        if (!Number.isInteger(sq) || sq < 0 || sq >= this.size * this.size) return this.fail('マスが正しくありません');
        const side = this.sideOf(playerId);
        const card = command.card ?? null;
        if (card !== null && (!this.canUseCard(side) || this.cards[side] !== card)) return this.fail('その特別な手は使えません');
        const squares = card === 'anywhere' ? anywhereSquares(this.board, this.size)
            : card === 'skip' ? this.moves(side).filter(s => !cornersOf(this.size).includes(s))
                : this.moves(side);
        if (!squares.includes(sq)) return this.fail('そこには置けません');
        this.play(side, sq, this.players[playerId].name, card);
        if (this.coop && side === 0) this.teamMoves++;
        this.commands.push({ playerId, command: { type: 'move', sq, ...(card ? { card } : {}) } });
        return true;
    }

    // seat は側。name は打った人の名前
    play(seat, sq, name, card = null) {
        const color = this.seatColor(seat);
        if (this.three) return this.playThree(seat, sq, name, color);
        const { board, flips } = applyMove(this.board, sq, color);
        board[sq] = card === 'shield' ? color | SHIELD : color;
        this.board = board;
        let numbered = null;
        if (this.nums) {
            const num = this.sequence[this.placed[seat]++];
            const gain = flips.reduce((sum, f) => sum + this.nums[f], 0);
            this.nums[sq] = num;
            this.scores[seat] += gain;
            numbered = { num, gain };
        }
        this.ply++;
        this.noCorner = false;
        if (card) this.cardUsed[seat] = true;
        this.lastMove = { seat, sq, flips };
        this.log(`${name}：${sqName(sq, this.size)}（${flips.length}個返す${numbered ? `・番号${numbered.num}・＋${numbered.gain}点` : ''}）${card ? `［特別な手：${CARDS[card].name}］` : ''}`);
        this.pushEvent({ type: 'move', seat, sq, flips, ...numbered, ...(card ? { card } : {}) });
        const next = 1 - seat;
        if (card === 'skip') this.noCorner = true;
        if (this.noCorner && this.moves(seat).length) {
            // 相手は休み。同じ人がもう一度置く
            this.current = seat;
            this.log(`${this.sideName(next)}は1回休み`);
            this.pushEvent({ type: 'skip', seat: next });
            return;
        }
        this.noCorner = false;
        if (this.moves(next).length) {
            this.current = next;
        } else if (this.moves(seat).length) {
            // 相手は置けないのでパス。同じ人がもう一度置く
            this.current = seat;
            this.log(`${this.sideName(next)}はパス`);
            this.pushEvent({ type: 'pass', seat: next });
        } else {
            this.finish();
        }
    }

    playThree(seat, sq, name, color) {
        const { board, flips } = threeApply(this.board, sq, color);
        const from = flips.map(f => this.board[f]);     // 返る前の色（動きと見直しに使う）
        this.board = board;
        this.ply++;
        this.lastMove = { seat, sq, flips };
        this.log(`${name}：${sqName(sq, this.size)}（${flips.length}個返す）`);
        this.pushEvent({ type: 'move', seat, sq, flips, from });
        const next = (seat + 1) % THREE_PLAYERS;
        // 次の人に置くマスがないのは、石のとなりの空きがないとき（だれも置けない）
        if (this.moves(next).length) this.current = next;
        else this.finish();
    }

    finishThree() {
        const counts = this.counts();
        const bySeat = this.players.map((p, seat) => counts[{ 1: 'black', 2: 'white', 4: 'red' }[this.seatColor(seat)]]);
        const best = Math.max(...bySeat);
        const winners = bySeat.map((n, seat) => (n === best ? seat : -1)).filter(seat => seat >= 0);
        this.phase = 'end';
        this.winner = winners.length === 1 ? winners[0] : null;     // いちばん多い人が2人以上なら引き分け
        const { black, white, red, empty } = counts;
        this.log(`終わり：黒${black}・白${white}・赤${red}${empty ? `（空き${empty}）` : ''}。${this.winner === null ? '引き分け' : `${this.sideName(this.winner)}の勝ち`}`);
        this.pushEvent({ type: 'end', winner: this.winner, ...counts });
    }

    finish() {
        if (this.three) return this.finishThree();
        const { black, white, empty } = this.counts();
        this.phase = 'end';
        // 番号の石は、取った番号の合計が多い側の勝ち
        if (this.nums) {
            const [a, b] = this.scores;
            this.winner = a > b ? 0 : b > a ? 1 : null;
            const bs = this.blackSeat;
            this.log(`終わり：黒${this.scores[bs]}点・白${this.scores[1 - bs]}点。${this.winner === null ? '引き分け' : `${this.sideName(this.winner)}の勝ち`}`);
            this.pushEvent({ type: 'end', winner: this.winner, black, white, empty });
            return;
        }
        // ミゼールは石の少ない方が勝ち
        const more = black > white ? this.blackSeat : white > black ? 1 - this.blackSeat : null;
        this.winner = more === null ? null : this.misere ? 1 - more : more;
        this.log(`終わり：黒${black}・白${white}${empty ? `（空き${empty}）` : ''}。${this.winner === null ? '引き分け' : `${this.sideName(this.winner)}の勝ち${this.misere ? '（少ない方が勝ち）' : ''}`}`);
        this.pushEvent({ type: 'end', winner: this.winner, black, white, empty });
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

    static replay(players, options, commands) {
        const game = new Game(players, options);
        commands.forEach(({ playerId, command }, index) => {
            if (!game.applyCommand(playerId, command)) throw new Error(`操作 ${index} を再現できませんでした: ${game.lastError}`);
        });
        return game;
    }
}

export { BLACK, WHITE };

// 持ち時間（options.clock。clock-kit.js）。時間切れは、手番の側の負け
// 協力は席が3つ（時計は2人分）なので、持ち時間を使わない
const TimedGame = withClock(Game);

export default class ClockedGame extends TimedGame {
    setClock(value) {
        if (!this.coop && !this.three) super.setClock(value);
    }
}
