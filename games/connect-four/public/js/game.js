/**
 * 四目並べ（2人・3人）の進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（乱数は使わない）
 *
 * ルール（縦に落とす4つ並べの標準）
 * - 横7列・縦6段の盤（options.size で 5列×4段・8列×7段も選べる。並べる数は4のまま）。2人が交互に、好きな列にコマを1つ落とす。コマはその列の一番下の空きに止まる。赤が先手
 * - 縦・横・斜めのどれかに、自分のコマを4つ並べたら勝ち
 * - 盤が全部埋まって、だれも4つ並べていなければ引き分け
 *
 * ミゼール（逆）ルール（options.misere）
 * - 落とし方は同じで、勝ち負けだけを反転する。縦・横・斜めのどれかに、自分のコマを4つ並べてしまった方が負け
 * - 盤が全部埋まって、だれも4つ並べていなければ引き分け。4つ並ぶ列しか落とせないときも、落とさなければならない（並べて負ける）
 *
 * 下から抜ける（options.pop。ミゼールとは同時に使わない）
 * - 自分の番に、上からコマを落とす（drop）か、一番下の自分のコマを抜いてその列を1段落とす（pop）
 * - 抜いたあと、両方の色が同時に4つ並んだら、抜いた人の勝ち
 * - 同じ局面（盤と手番）が3回出たら引き分け。盤がいっぱいで、手番の人に抜けるコマもないときも引き分け
 *
 * オプション（options。既定のままなら記録に入れない）：size（'5x4'・'7x6'・'8x7'。既定 '7x6'）・misere（true で逆ルール）・pop（true で下から抜ける）・firstSeat・startedAt
 *
 * 協力（options.coop。ふつうは記録に入れない）
 * - 席は3つ：0・1 が同じ色を持つ人（ふたり）、2 が相手の CPU。盤の上の色（側）は2つのまま
 * - ふたりの番は、コマを落とすたびに 0 → 1 → 0 と交代する
 * - 側（side）：0 がふたり、1 が相手。current・winner・lastMove.seat・出来事の seat は側、操作（applyCommand・commands）は席で数える
 *   （協力でなければ、側と席は同じ。options.firstSeat は側）
 *
 * 3人（options.three。盤の大きさ・ミゼール・下から抜ける・四方から・協力とは同時に使わない）
 * - 9列×7段の盤に、赤・黄・緑の順で1つずつ落とす。最初に4つ並べた人の勝ち。盤がいっぱいなら引き分け。持ち時間は使わない
 * - 赤の席は options.firstSeat（0・1・2）
 *
 * ルールにない点・画面の都合で決めた点（README にも書く）
 * - 5つ以上並んでも勝ち（4つ並べた時点で終わるので、5つ以上になるのは、1手で2つの線がつながるときだけ）
 */

import { RED, YELLOW, BOARD_SIZES, DEFAULT_SIZE, legalColumns, applyDrop, winLineAt, isFull, countDiscs, emptyBoard, canPop, popColumn, lineOf, CELLS, entrySquare, legalPushes, colorFor, THREE_BOARD } from './rules.js';
import { withClock } from './clock-kit.js';

export const PLAYERS = 2;
export const COOP_PLAYERS = 3;      // 協力の席の数（人2人と相手の CPU）
const COOP_CPU_SEAT = 2;
const MAX_LOGS = 500;
const MAX_EVENTS = 1000;   // 終局のあとの見返しは、全部の手の出来事を使う（下から抜けると手数が伸びる）

export const COMMAND_FIELDS = { drop: ['col'], pop: ['col'], push: ['side', 'line'] };
const REPEAT_LIMIT = 3;     // 下から抜ける：同じ局面がこの回数出たら引き分け

// 遊び方（タイトル画面とロビー）。desc はタイトルの1行の説明
export const RULES = {
    normal: { label: 'ふつう', desc: '4つ並べたら勝ち' },
    misere: { label: 'ミゼール（逆）', desc: '4つ並べたら負け' },
    pop: { label: '下から抜ける', desc: '一番下の自分のコマを抜ける' },
    sides: { label: '四方から', desc: '上下左右の端から差し込む' },
    three: { label: '3人', desc: '赤・黄・緑の3人で4つ並べる' }
};

// オプションを確かめる（変な値は断る）。既定の値（size '7x6'・misere なし）は入れない
export function normalizeOptions(options = {}) {
    const { size, misere, coop, pop, sides, three, ...rest } = options;
    if ((three !== undefined && typeof three !== 'boolean') || (three && (misere || pop || sides || coop))) throw new Error('遊び方が正しくありません');
    if ((sides !== undefined && typeof sides !== 'boolean') || (sides && (misere || pop))) throw new Error('遊び方が正しくありません');
    if (size !== undefined && !Object.hasOwn(BOARD_SIZES, size)) throw new Error('盤の大きさが正しくありません');
    if (misere !== undefined && typeof misere !== 'boolean') throw new Error('遊び方が正しくありません');
    if ((pop !== undefined && typeof pop !== 'boolean') || (pop && misere)) throw new Error('遊び方が正しくありません');
    // 3人の盤は1つだけなので、大きさは残さない
    if (three) return { ...rest, three: true };
    return { ...rest, ...(size !== undefined && size !== DEFAULT_SIZE ? { size } : {}), ...(misere ? { misere: true } : {}), ...(pop ? { pop: true } : {}), ...(sides ? { sides: true } : {}), ...(coop ? { coop: true } : {}) };
}

class Game {
    // players: [{ name, isCPU, cpuLevel }]（赤が先手。赤の席は options.firstSeat、既定は席0）
    constructor(players, options = {}) {
        this.options = normalizeOptions(options);
        this.coop = this.options.coop === true;
        this.three = this.options.three === true;
        const seats = this.coop ? COOP_PLAYERS : this.three ? 3 : PLAYERS;
        if (players.length !== seats) throw new Error(this.coop ? '協力は人2人と CPU で遊びます' : `${seats}人で遊びます`);
        this.teamMoves = 0;         // 協力で、ふたりがコマを落とした数（次の人を決める）
        this.size = this.three ? `${THREE_BOARD.cols}x${THREE_BOARD.rows}` : this.options.size ?? DEFAULT_SIZE;
        const { cols, rows } = this.three ? THREE_BOARD : BOARD_SIZES[this.size];
        this.cols = cols;
        this.rows = rows;
        this.misere = this.options.misere === true;
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, cpuLevel: p.cpuLevel ?? null }));
        this.board = this.three ? Array(cols * rows).fill(0) : emptyBoard(this.size);
        this.pop = this.options.pop === true;
        this.sides = this.options.sides === true;
        this.seen = {};             // 下から抜ける：局面ごとの出た回数
        this.drawReason = null;     // 引き分けのわけ（'full'・'repeat'・'stuck'）
        this.redSeat = options.firstSeat === 1 || (this.three && options.firstSeat === 2) ? options.firstSeat : 0;
        this.current = this.redSeat;
        this.ply = 0;
        this.phase = 'play';
        this.winner = null;      // 勝った席（引き分けは null）
        this.winLine = null;     // 並んだマス（ミゼールでは、並べてしまった方の線）
        this.lastMove = null;
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;     // 上限で前から捨てた行の数
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
        if (this.pop) this.remember();
    }

    // 今の局面（盤と手番の側）を数えて、出た回数を返す
    remember() {
        const key = `${this.board.join('')}:${this.current}`;
        this.seen[key] = (this.seen[key] ?? 0) + 1;
        return this.seen[key];
    }

    // 下から抜けられる列（side の側の番として）
    pops(side = this.current) {
        if (!this.pop) return [];
        return Array.from({ length: this.cols }, (_, col) => col).filter(col => canPop(this.board, col, this.seatColor(side)));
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

    // その席のコマの色（赤の席だけ赤）
    seatColor(seat) {
        return colorFor(seat, this.redSeat, this.three);
    }

    // 落とせる列（どの席から見ても同じ）
    moves() {
        return this.sides ? [] : legalColumns(this.board);
    }

    // 四方から：差し込める所
    pushes() {
        return this.sides ? legalPushes(this.board) : [];
    }

    counts() {
        return countDiscs(this.board);
    }

    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.isOver()) return this.fail('ゲームは終わっています');
        if (!this.actors().includes(playerId)) return this.fail('今はあなたの番ではありません');
        const type = command && typeof command === 'object' ? command.type : null;
        if (this.sides) return this.applyPush(playerId, command);
        if (type !== 'drop' && !(type === 'pop' && this.pop)) return this.fail('操作が正しくありません');
        const { col } = command;
        if (!Number.isInteger(col) || col < 0 || col >= this.cols) return this.fail('列が正しくありません');
        const side = this.sideOf(playerId);
        if (type === 'drop' && !this.moves().includes(col)) return this.fail('その列はいっぱいです');
        if (type === 'pop' && !this.pops(side).includes(col)) return this.fail('その列の一番下は、自分のコマではありません');
        if (type === 'drop') this.play(side, col, this.players[playerId].name);
        else this.takeOut(side, col, this.players[playerId].name);
        if (this.coop && side === 0) this.teamMoves++;
        this.commands.push({ playerId, command: { type, col } });
        return true;
    }

    applyPush(playerId, command) {
        if (command?.type !== 'push') return this.fail('操作が正しくありません');
        const { side: from, line } = command;
        const sq = entrySquare(this.board, from, line);
        if (sq < 0) return this.fail('そこからは差し込めません');
        const side = this.sideOf(playerId);
        this.push(side, from, line, sq, this.players[playerId].name);
        if (this.coop && side === 0) this.teamMoves++;
        this.commands.push({ playerId, command: { type: 'push', side: from, line } });
        return true;
    }

    // 四方から：端から差し込んで、sq で止める
    push(seat, from, line, sq, name) {
        const board = [...this.board];
        board[sq] = this.seatColor(seat);
        this.board = board;
        this.ply++;
        const col = sq % this.cols;
        const row = Math.floor(sq / this.cols);
        this.lastMove = { seat, col, row, sq, side: from, line };
        this.log(`${name}：${{ top: '上', bottom: '下', left: '左', right: '右' }[from]}から${line + 1}${from === 'top' || from === 'bottom' ? '列目' : '段目'}`);
        this.pushEvent({ type: 'drop', seat, col, row, sq, side: from, line });
        const won = winLineAt(this.board, sq);
        if (won) this.finish(seat, won);
        else if (!legalPushes(this.board).length) {
            this.drawReason = 'stuck';
            this.finish(null, null);
        } else this.current = 1 - seat;
    }

    // seat は側。name は打った人の名前
    play(seat, col, name) {
        const { board, sq, row } = applyDrop(this.board, col, this.seatColor(seat));
        this.board = board;
        this.ply++;
        this.lastMove = { seat, col, row, sq };
        this.log(`${name}：${col + 1}列目`);
        this.pushEvent({ type: 'drop', seat, col, row, sq });
        const line = winLineAt(this.board, sq);
        // ミゼールは、4つ並べた方が負け
        if (line) this.finish(this.misere ? 1 - seat : seat, line);
        else if (this.pop) this.passTurn(seat);
        else if (isFull(this.board)) this.finish(null, null);
        else this.current = this.three ? (seat + 1) % 3 : 1 - seat;
    }

    // 一番下の自分のコマを抜く。両方がそろったら、抜いた側の勝ち
    takeOut(seat, col, name) {
        this.board = popColumn(this.board, col);
        this.ply++;
        this.lastMove = { seat, col, row: null, sq: null, pop: true };
        this.log(`${name}：${col + 1}列目を下から抜く`);
        this.pushEvent({ type: 'pop', seat, col });
        for (const side of [seat, 1 - seat]) {
            const line = lineOf(this.board, this.seatColor(side));
            if (line) return this.finish(side, line);
        }
        this.passTurn(seat);
    }

    // 下から抜ける：番を渡して、引き分けになるかを調べる
    passTurn(seat) {
        this.current = 1 - seat;
        const stuck = isFull(this.board) && !this.pops().length;
        if (!stuck && this.remember() < REPEAT_LIMIT) return;
        this.drawReason = stuck ? 'full' : 'repeat';
        this.finish(null, null);
    }

    finish(winner, line) {
        this.phase = 'end';
        this.winner = winner;
        this.winLine = line;
        this.log(winner === null ? (this.drawReason === 'repeat' ? '終わり：同じ局面が3回出て引き分け' : this.drawReason === 'stuck' ? '終わり：差し込める所がなくなって引き分け' : '終わり：盤がいっぱいで引き分け')
            : this.misere ? `終わり：${this.sideName(1 - winner)}が${line.length}つ並べてしまい、${this.sideName(winner)}の勝ち`
                : `終わり：${this.sideName(winner)}の勝ち（${line.length}つ並び）`);
        this.pushEvent({ type: 'end', winner, line });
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

export { RED, YELLOW, CELLS };

// 持ち時間（options.clock。clock-kit.js）。時間切れは、手番の側の負け
// 協力と3人は席が3つ（時計は2人分）なので、持ち時間を使わない
const TimedGame = withClock(Game, { endEvent: () => ({ line: null }) });

export default class ClockedGame extends TimedGame {
    setClock(value) {
        if (!this.coop && !this.three) super.setClock(value);
    }
}
