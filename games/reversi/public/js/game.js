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
 * ルールにない点・画面の都合で決めた点（README にも書く）
 * - パスは操作にしない。置けない人の番は自動で飛ばし、出来事（pass）として知らせる
 * - 盤に空きを残して終わったとき、空きはどちらにも数えない（公式のルールに決まりがなく、数えても勝ち負けは変わらない）
 */

import { BLACK, WHITE, SIZES, SIZE, colorOf, legalMoves, applyMove, countStones, initialBoard, randomInitialBoard, withHoles, sqName } from './rules.js';
import { withClock } from './clock-kit.js';
import { createRandom } from './random.js';

export const PLAYERS = 2;
export const COOP_PLAYERS = 3;      // 協力の席の数（人2人と相手の CPU）
const COOP_CPU_SEAT = 2;
const MAX_LOGS = 500;
const MAX_EVENTS = 150;

export const COMMAND_FIELDS = { move: ['sq'] };

// 遊び方（タイトル画面とロビー）。desc はタイトルの1行の説明
export const RULES = {
    normal: { label: 'ふつう', desc: '石の多い方が勝ち' },
    misere: { label: '逆（少ない方が勝ち）', desc: '終わったとき、石の少ない方が勝ち' }
};

// オプションを確かめる（変な値は断る）。既定の値（size 8・misere なし）は入れない
export function normalizeOptions(options = {}) {
    const { size, misere, holes, opening, seed, coop, ...rest } = options;
    if (size !== undefined && !SIZES.includes(size)) throw new Error('盤の大きさが正しくありません');
    if (misere !== undefined && typeof misere !== 'boolean') throw new Error('遊び方が正しくありません');
    if (holes !== undefined && typeof holes !== 'boolean') throw new Error('穴の設定が正しくありません');
    if (opening !== undefined && !['standard', 'random'].includes(opening)) throw new Error('最初の配置が正しくありません');
    // シードは、穴と最初の配置を決めるのにだけ使う（どちらもなければ記録に入れない）
    const seeded = Boolean(holes) || opening === 'random';
    if (seeded && seed !== undefined && !(Number.isInteger(seed) && seed >= 0 && seed < 2 ** 32)) throw new Error('シードが正しくありません');
    return { ...rest, ...(size !== undefined && size !== SIZE ? { size } : {}), ...(misere ? { misere: true } : {}), ...(holes ? { holes: true } : {}), ...(opening === 'random' ? { opening } : {}), ...(seeded ? { seed: seed ?? 0 } : {}), ...(coop ? { coop: true } : {}) };
}

class Game {
    // players: [{ name, isCPU, cpuLevel }]（黒が先手。黒の席は options.blackSeat、既定は席0）
    constructor(players, options = {}) {
        this.options = normalizeOptions(options);
        this.coop = this.options.coop === true;
        if (players.length !== (this.coop ? COOP_PLAYERS : PLAYERS)) throw new Error(this.coop ? '協力は人2人と CPU で遊びます' : '2人で遊びます');
        this.teamMoves = 0;         // 協力で、ふたりが石を置いた数（次の人を決める）
        this.size = this.options.size ?? SIZE;
        this.misere = this.options.misere === true;
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, cpuLevel: p.cpuLevel ?? null }));
        const random = createRandom(this.options.seed ?? 0);
        this.board = this.options.opening === 'random' ? randomInitialBoard(this.size, random) : initialBoard(this.size);
        if (this.options.holes) this.board = withHoles(this.board, random);
        this.blackSeat = options.blackSeat === 1 ? 1 : 0;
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
        return colorOf(seat, this.blackSeat);
    }

    moves(seat = this.current) {
        return legalMoves(this.board, this.seatColor(seat));
    }

    counts() {
        return countStones(this.board);
    }

    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.isOver()) return this.fail('ゲームは終わっています');
        if (!this.actors().includes(playerId)) return this.fail('今はあなたの番ではありません');
        if (!command || typeof command !== 'object' || command.type !== 'move') return this.fail('操作が正しくありません');
        const { sq } = command;
        if (!Number.isInteger(sq) || sq < 0 || sq >= this.size * this.size) return this.fail('マスが正しくありません');
        const side = this.sideOf(playerId);
        if (!this.moves(side).includes(sq)) return this.fail('そこには置けません');
        this.play(side, sq, this.players[playerId].name);
        if (this.coop && side === 0) this.teamMoves++;
        this.commands.push({ playerId, command: { type: 'move', sq } });
        return true;
    }

    // seat は側。name は打った人の名前
    play(seat, sq, name) {
        const { board, flips } = applyMove(this.board, sq, this.seatColor(seat));
        this.board = board;
        this.ply++;
        this.lastMove = { seat, sq, flips };
        this.log(`${name}：${sqName(sq, this.size)}（${flips.length}個返す）`);
        this.pushEvent({ type: 'move', seat, sq, flips });
        const next = 1 - seat;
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

    finish() {
        const { black, white, empty } = this.counts();
        this.phase = 'end';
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
        if (!this.coop) super.setClock(value);
    }
}
