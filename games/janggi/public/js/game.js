/**
 * チャンギ（韓国の将棋。2人）の進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（乱数は使わない）
 *
 * 流れ
 * - 並べ方（phase 'setup'）：まず漢（後手）が、続いて楚（先手）が、馬と象の並びを選ぶ（{ type: 'setup', formation }）
 * - 対局（phase 'play'）：楚から。駒を動かす（move）か、手番を休む（pass）
 *
 * 終わり（駒の動きは rules.js）
 * - 相手の王が詰み（王手で、逃れる手がない）になれば勝ち
 * - 王どうしが向かい合った直後の手番は、向かい合いを解くか、休んで受ける。受けると点の多い側の勝ち
 * - 同じ局面（手番も同じ）が3回出たら点で決める。片方だけが王手をかけ続けた繰り返しは、かけ続けた側の負け
 * - 駒を取らない手が100手（双方50手ずつ）続いたら点で決める
 * - 点は 車13・砲7・馬5・象3・士3・卒2 の合計で、漢に 1.5 点を足すので、点の勝負に引き分けはない（引き分けは、提案して合意したときだけ。投了・提案は draw-offer.js）
 */

import { CHO, HAN, startBoard, placeFormation, legalMoves, legalMovesFrom, pseudoMovesFrom, inCheck, facing, canPass, kingSquare, pointsOf, positionKey, pieceChar, formationText, FORMATIONS, SIDE_NAME, CELLS, rowOf, colOf } from './rules.js';
import { withClock } from './clock-kit.js';
import { withDrawOffer, OFFER_FIELDS } from './draw-offer.js';

export const PLAYERS = 2;
export const NO_CAPTURE_LIMIT = 100;
const MAX_LOGS = 500;
const MAX_EVENTS = 150;

export const COMMAND_FIELDS = { move: ['from', 'to'], pass: [], setup: ['formation'], ...OFFER_FIELDS };
const DRAW_WARNING_MOVES = 10;

export const coordName = (sq) => `${'abcdefghi'[colOf(sq)]}${10 - rowOf(sq)}`;
export const pointsText = (points) => `楚 ${points[CHO]}点・漢 ${points[HAN]}点`;

// 指せない手の理由（指せるなら null）
export function moveError(board, from, to) {
    if (legalMovesFrom(board, from).some(m => m.to === to)) return null;
    if (!pseudoMovesFrom(board, from, []).includes(to)) return 'その駒はそこへ動けません';
    if (inCheck(board, board[from] >> 3)) return '王手を外せません';
    return facing(board) ? '王の向かい合いを解く手にするか、休んで受けます' : '王を取られるので動かせません';
}

export function pieceError(board, from) {
    if (legalMovesFrom(board, from).length) return null;
    if (!pseudoMovesFrom(board, from, []).length) return 'その駒は、いまは動けるマスがありません';
    if (inCheck(board, board[from] >> 3)) return 'その駒では王手を外せません';
    return facing(board) ? 'その駒では、王の向かい合いを解けません' : '王を取られるので、その駒は動かせません';
}

class Game {
    // players: [{ name, isCPU, cpuLevel }]。楚（先手）の席は options.firstSeat（既定は席0）
    constructor(players, options = {}) {
        if (players.length !== PLAYERS) throw new Error('2人で遊びます');
        this.options = { ...options };
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, cpuLevel: p.cpuLevel ?? null }));
        this.board = startBoard();
        this.formations = [null, null];   // [楚, 漢] の並び
        this.choSeat = options.firstSeat === 1 ? 1 : 0;
        this.current = 1 - this.choSeat;  // 並べ方は漢から
        this.ply = 0;
        this.sinceCapture = 0;
        this.phase = 'setup';
        this.winner = null;
        this.endReason = null;            // 'mate'・'bikjang'・'repeat'・'perpetual'・'norun'・'timeout'
        this.lastMove = null;
        this.keys = [];
        this.gaveCheck = [];
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
    }

    isOver() {
        return this.phase === 'end';
    }

    actors() {
        return this.isOver() ? [] : [this.current];
    }

    seatSide(seat) {
        return seat === this.choSeat ? CHO : HAN;
    }

    seatOf(side) {
        return side === CHO ? this.choSeat : 1 - this.choSeat;
    }

    // 今の手番の、指せるすべての手（並べ方のあいだは空）
    moves() {
        return this.phase === 'play' ? legalMoves(this.board, this.seatSide(this.current)) : [];
    }

    // 今の手番が、休めるか
    canPass() {
        return this.phase === 'play' && canPass(this.board, this.seatSide(this.current));
    }

    // 王が向かい合っていて、今の手番が受けるか解くかを選ぶか
    isBikjang() {
        return this.phase === 'play' && facing(this.board);
    }

    inCheck() {
        return this.phase === 'play' && inCheck(this.board, this.seatSide(this.current));
    }

    checkSquare() {
        return this.inCheck() ? kingSquare(this.board, this.seatSide(this.current)) : -1;
    }

    points() {
        return pointsOf(this.board);
    }

    countOf(board, side) {
        const key = positionKey(board, side);
        return this.keys.filter(k => k === key).length;
    }

    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.isOver()) return this.fail('ゲームは終わっています');
        if (!this.actors().includes(playerId)) return this.fail('今はあなたの番ではありません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        if (command.type === 'setup') return this.applySetup(playerId, command.formation);
        if (this.phase !== 'play') return this.fail('先に馬と象の並びを選びます');
        if (command.type === 'pass') return this.applyPass(playerId);
        if (command.type !== 'move') return this.fail('操作が正しくありません');
        const { from, to } = command;
        if (![from, to].every(v => Number.isInteger(v) && v >= 0 && v < CELLS)) return this.fail('マスが正しくありません');
        const side = this.seatSide(playerId);
        const p = this.board[from];
        if (!p || (p >> 3) !== side) return this.fail('そこにあなたの駒はありません');
        const move = legalMovesFrom(this.board, from).find(m => m.to === to);
        if (!move) return this.fail(moveError(this.board, from, to));
        this.commands.push({ playerId, command: { type: 'move', from, to } });
        this.move(playerId, move);
        return true;
    }

    applySetup(seat, formation) {
        if (this.phase !== 'setup') return this.fail('並びは、もう決まっています');
        if (!Number.isInteger(formation) || formation < 0 || formation >= FORMATIONS.length) return this.fail('並びが正しくありません');
        const side = this.seatSide(seat);
        this.commands.push({ playerId: seat, command: { type: 'setup', formation } });
        this.formations[side] = formation;
        placeFormation(this.board, side, formation);
        this.log(`${this.players[seat].name}（${SIDE_NAME[side]}）：並びは ${formationText(formation)}`);
        this.pushEvent({ type: 'setup', seat, formation });
        this.current = 1 - seat;
        if (this.formations.every(f => f !== null)) {
            this.phase = 'play';
            this.current = this.choSeat;
            this.keys = [positionKey(this.board, CHO)];
        }
        return true;
    }

    applyPass(seat) {
        const side = this.seatSide(seat);
        if (!this.canPass()) return this.fail('王手のあいだは休めません');
        const bikjang = facing(this.board);
        this.commands.push({ playerId: seat, command: { type: 'pass' } });
        this.ply++;
        this.sinceCapture++;
        this.gaveCheck.push(false);
        this.lastMove = { seat, pass: true };
        this.log(`${this.players[seat].name}（${SIDE_NAME[side]}）：${bikjang ? '向かい合いを受ける' : '手番を休む'}`);
        this.pushEvent({ type: 'pass', seat, bikjang });
        this.current = 1 - seat;
        this.keys.push(positionKey(this.board, 1 - side));
        if (bikjang) this.finishByPoints('bikjang');
        else this.checkLimits();
        return true;
    }

    move(seat, { from, to, capture }) {
        const side = this.seatSide(seat);
        const p = this.board[from];
        this.board[to] = p;
        this.board[from] = 0;
        this.ply++;
        this.sinceCapture = capture ? 0 : this.sinceCapture + 1;
        const check = inCheck(this.board, 1 - side);
        const bikjang = facing(this.board);
        this.gaveCheck.push(check);
        this.lastMove = { seat, from, to, piece: p, capture, check, ...(bikjang ? { bikjang: true } : {}) };
        this.log(`${this.players[seat].name}（${SIDE_NAME[side]}）：${pieceChar(p)} ${coordName(from)}→${coordName(to)}${capture ? `（${pieceChar(capture)}を取る）` : ''}${check ? '（王手）' : ''}${bikjang ? '（王の向かい合い）' : ''}`);
        this.pushEvent({ type: 'move', seat, from, to, piece: p, capture, check, bikjang });
        this.current = 1 - seat;
        this.keys.push(positionKey(this.board, 1 - side));
        // 詰み：王手で、向かい合いを受ける手もなく、指せる手がない
        if (check && !bikjang && !legalMoves(this.board, 1 - side).length) return this.finish(seat, 'mate');
        this.checkLimits();
    }

    // 同じ局面の繰り返し・駒を取らない手の上限
    checkLimits() {
        const repeated = this.repetition();
        if (repeated) {
            if (repeated.loser === null) this.finishByPoints('repeat');
            else this.finish(this.seatOf(1 - repeated.loser), 'perpetual');
        } else if (this.sinceCapture >= NO_CAPTURE_LIMIT) this.finishByPoints('norun');
    }

    // 今の局面が3回目なら { loser（王手をかけ続けた側か null）}
    repetition() {
        const key = this.keys.at(-1);
        const at = [];
        this.keys.forEach((k, i) => { if (k === key) at.push(i); });
        if (at.length < 3) return null;
        const checks = this.checksSince(at.at(-2));
        if (checks[CHO] !== checks[HAN]) return { loser: checks[CHO] ? CHO : HAN };
        return { loser: null };
    }

    // from 手目から今までに、それぞれの側が王手をかけ続けたか（偶数手目が楚）
    checksSince(from) {
        const checks = [true, true];
        for (let i = from; i < this.gaveCheck.length; i++) if (!this.gaveCheck[i]) checks[i % 2] = false;
        return checks;
    }

    warning() {
        if (this.phase !== 'play') return null;
        const lines = [];
        if (this.keys.filter(k => k === this.keys.at(-1)).length === 2) lines.push('同じ局面が2回目（3回目で点の勝負）');
        const left = NO_CAPTURE_LIMIT - this.sinceCapture;
        if (left <= DRAW_WARNING_MOVES) lines.push(`駒を取らなければ、あと${left}手で点の勝負`);
        return lines.length ? lines.join('\n') : null;
    }

    finishByPoints(reason) {
        const points = this.points();
        this.finish(this.seatOf(points[CHO] > points[HAN] ? CHO : HAN), reason);
    }

    finish(winner, reason) {
        this.phase = 'end';
        this.winner = winner;
        this.endReason = reason;
        const why = {
            mate: '詰み',
            bikjang: '王の向かい合いを受けた',
            repeat: '同じ局面が3回',
            perpetual: '王手をかけ続けた反則',
            norun: '駒を取らずに長く続いた',
            resign: '投了',
            agreement: '合意'
        }[reason];
        const byPoints = ['bikjang', 'repeat', 'norun'].includes(reason);
        if (winner === null) this.log(`終わり：引き分け（${why}）`);
        else this.log(`終わり：${this.players[winner].name}（${SIDE_NAME[this.seatSide(winner)]}）の勝ち（${why}${byPoints ? `。${pointsText(this.points())}` : ''}）`);
        this.pushEvent({ type: 'end', winner, reason });
    }

    // ---- 記録 ----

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

export { CHO, HAN };

// 持ち時間（options.clock。clock-kit.js）。並べ方を選ぶあいだは時計を動かさない
export default withDrawOffer(withClock(Game, { setup: (game) => game.phase === 'setup' }));
