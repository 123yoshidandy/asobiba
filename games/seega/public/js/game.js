/**
 * セーガ（Seega。エジプトの古い2人用ゲーム）の進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（乱数は使わない）
 *
 * ルール
 * - 盤は 5列×5行の25マス。各自12個の駒を持つ。先手は白。盤は最初は空
 * - 置く：手持ちの駒がある間は、交互に、中央（c3）をのぞく空いているマスへ1つずつ置く（先手から。24手。置き終わると、中央だけが空く）
 * - 動かす：最後に置いた側の相手（先手）から、交互に自分の駒を1つ、縦か横の隣の空きマスへ1マス動かす
 * - 取る：動かした駒で、相手の駒を縦か横の直線で自分の駒2つではさむと、その駒を取る（複数を同時に取れる。動かした駒が、はさまれる側に入っても取られない）
 * - 続けて動かす：取ったら、同じ駒でさらに取れるあいだは、同じ駒で続けて動かす（取れる手があるときは続ける。選べるのは、取れる手の中から）
 * - 動けない：自分の番で動かせる駒が1つもないときは、相手の駒を1つ取り除く（自分の駒の隣にある駒から選ぶ）。そのあと、同じ人が動かす
 * - 勝ち：相手の駒を全部取ったら勝ち
 *
 * ルールにない点・画面の都合で決めた点（README にも書く）
 * - 動けなくしても勝ちにはならず、動けない側が相手の駒を1つ取り除く（元のルールの簡単な形。置き終わりに先手が動けない場合も同じ）
 * - 続けて動かすのは、取れる手があるときだけで、やめることはできない（動かして取るのを続けるだけにして、操作を簡単にした）
 * - 引き分け：動かす段階で同じ局面（手番・続けて動かす駒も同じ）が3回出たとき、または動かす番が MAX_MOVE_TURNS 番続いたときは引き分け（終わらない試合を防ぐ）
 */

import { WHITE, BLACK, PIECES, CELLS, CENTER, colorOf, ptName, NEIGHBORS, countOn, placeOptions, moveList, removeOptions, capturedBy, positionHash } from './rules.js';
import { withClock } from './clock-kit.js';

export const PLAYERS = 2;
export const MAX_MOVE_TURNS = 150;
const MAX_LOGS = 500;
const MAX_EVENTS = 150;

export const COMMAND_FIELDS = { place: ['pt'], move: ['from', 'to'], remove: ['pt'] };

const isPt = (v) => Number.isInteger(v) && v >= 0 && v < CELLS;

class Game {
    // players: [{ name, isCPU, cpuLevel }]（白が先手。白の席は options.firstSeat、既定は席0）
    constructor(players, options = {}) {
        if (players.length !== PLAYERS) throw new Error('2人で遊びます');
        this.options = { ...options };
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, cpuLevel: p.cpuLevel ?? null }));
        this.board = Array(CELLS).fill(0);
        this.firstSeat = options.firstSeat === 1 ? 1 : 0;
        this.hand = [PIECES, PIECES];   // 席ごとの手持ち
        this.current = this.firstSeat;
        this.ply = 0;                   // 受け付けた操作の数
        this.turns = 0;                 // 終えた番の数
        this.moveTurns = 0;             // 動かす段階で終えた番の数
        this.seen = new Map();          // 動かす段階の局面の出た回数
        this.seenHashes = new Set();    // 動かす段階で出た局面の印（ビューに入れて、CPU が同じ局面に戻るのを避ける）
        this.phase = 'place';           // place（まだ置く駒がある）・move・end
        this.chain = null;              // 続けて動かす駒のマス（続けないときは null）
        this.captures = [0, 0];         // 席ごとの、取った駒の数（取り除いた駒を含む）
        this.winner = null;             // 勝った席（引き分けは null）
        this.reason = null;             // 終わった理由：captured・repeat・limit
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

    actors() {
        return this.isOver() ? [] : [this.current];
    }

    // その席の駒の色（先手だけ白）
    seatColor(seat) {
        return colorOf(seat, this.firstSeat);
    }

    // その席の駒の数：盤の上・手持ち・合計
    countsOf(seat) {
        const on = countOn(this.board, this.seatColor(seat));
        return { on, hand: this.hand[seat], total: on + this.hand[seat] };
    }

    // 今の手番の、次にできること。step：place・move・remove（動かせる駒がないので、相手の駒を取り除く）
    step() {
        if (this.isOver()) return null;
        if (this.hand[this.current] > 0) return 'place';
        if (this.chain === null && !moveList(this.board, this.seatColor(this.current)).length) return 'remove';
        return 'move';
    }

    // 手番の人の合法手。place：[{ pt }]、moves：[{ from, to }]（続けて動かすときは、その駒の取れる手だけ）、remove：[{ pt }]（取り除ける相手の駒）
    legal(seat = this.current) {
        const step = this.step();
        const color = this.seatColor(seat);
        const result = { step, place: [], moves: [], remove: [] };
        if (this.isOver() || seat !== this.current) return result;
        if (step === 'place') result.place = placeOptions(this.board);
        else if (step === 'remove') result.remove = removeOptions(this.board, color);
        else if (this.chain !== null) result.moves = moveList(this.board, color, { only: this.chain, capturing: true });
        else result.moves = moveList(this.board, color);
        return result;
    }

    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.isOver()) return this.fail('ゲームは終わっています');
        if (!this.actors().includes(playerId)) return this.fail('今はあなたの番ではありません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        const seat = playerId;
        const color = this.seatColor(seat);
        const step = this.step();
        let record;
        if (command.type === 'place') {
            if (step !== 'place') return this.fail('もう置く駒はありません。駒を動かしてください');
            if (!isPt(command.pt)) return this.fail('マスが正しくありません');
            if (command.pt === CENTER) return this.fail('中央のマスには置けません');
            if (this.board[command.pt]) return this.fail('そこには置けません');
            record = { type: 'place', pt: command.pt };
            this.place(seat, color, command.pt);
        } else if (command.type === 'remove') {
            if (step !== 'remove') return this.fail('今は相手の駒を取り除けません');
            if (!isPt(command.pt) || !removeOptions(this.board, color).some(m => m.pt === command.pt)) return this.fail('そのマスの駒は取り除けません（自分の駒の隣の、相手の駒だけ）');
            record = { type: 'remove', pt: command.pt };
            this.remove(seat, command.pt);
        } else if (command.type === 'move') {
            if (step !== 'move') return this.fail('まだ置く駒が残っています。駒を置いてください');
            const { from, to } = command;
            if (!isPt(from) || !isPt(to)) return this.fail('マスが正しくありません');
            if (this.board[from] !== color) return this.fail('動かせるのは自分の駒だけです');
            if (this.board[to]) return this.fail('そこには動かせません');
            if (!NEIGHBORS[from].includes(to)) return this.fail('縦か横の隣の1マスだけ動かせます');
            if (this.chain !== null && !this.legal(seat).moves.some(m => m.from === from && m.to === to)) {
                return this.fail('続けて動かせるのは、同じ駒で相手の駒を取れる手だけです');
            }
            record = { type: 'move', from, to };
            this.move(seat, color, from, to);
        } else {
            return this.fail('操作が正しくありません');
        }
        this.ply++;
        this.commands.push({ playerId, command: record });
        return true;
    }

    place(seat, color, pt) {
        this.board[pt] = color;
        this.hand[seat]--;
        this.lastMove = { seat, type: 'place', pt };
        this.log(`${this.players[seat].name}：${ptName(pt)}に置く`);
        this.pushEvent({ type: 'place', seat, pt });
        this.turns++;
        this.current = 1 - seat;
        if (this.hand[0] === 0 && this.hand[1] === 0) this.beginMovePhase();
    }

    // 全部置いた：最後に置いた側の相手（先手）から動かす
    beginMovePhase() {
        this.phase = 'move';
        this.recordPosition();
    }

    // 動かせる駒がない人が、相手の駒を1つ取り除く（そのあとも、同じ人の番）
    remove(seat, pt) {
        this.board[pt] = 0;
        this.captures[seat]++;
        this.lastMove = { seat, type: 'remove', pt };
        this.log(`${this.players[seat].name}：動かせないので、${ptName(pt)}の駒を取り除く`);
        this.pushEvent({ type: 'remove', seat, pt });
        if (!countOn(this.board, this.seatColor(1 - seat))) this.finish(seat, 'captured');
    }

    move(seat, color, from, to) {
        this.board[from] = 0;
        this.board[to] = color;
        const captured = capturedBy(this.board, color, to);
        captured.forEach(pt => { this.board[pt] = 0; });
        this.captures[seat] += captured.length;
        this.lastMove = { seat, type: 'move', from, to, captured: [...captured] };
        this.log(`${this.players[seat].name}：${ptName(from)}→${ptName(to)}${captured.length ? `（${captured.map(ptName).join('・')}を取る）` : ''}`);
        this.pushEvent({ type: 'move', seat, from, to, captured: [...captured] });
        this.afterMove(seat, color, to, captured.length > 0);
    }

    // 動かしたあと：全部取ったら勝ち。取って、同じ駒でさらに取れるなら続ける。そうでなければ相手の番にする
    afterMove(seat, color, to, didCapture) {
        const foe = 1 - seat;
        if (!countOn(this.board, this.seatColor(foe))) return this.finish(seat, 'captured');
        if (didCapture && moveList(this.board, color, { only: to, capturing: true }).length) {
            this.chain = to;
            return this.recordPosition();
        }
        this.chain = null;
        this.turns++;
        this.moveTurns++;
        this.current = foe;
        return this.recordPosition();
    }

    // 同じ局面を数えるときの値（盤・手番・続けて動かす駒）
    positionKey() {
        return `${this.board.join('')}|${this.current}|${this.chain}`;
    }

    // 動かす段階の局面を数える：同じ局面が3回、または番が長く続いたら引き分け
    recordPosition() {
        const key = this.positionKey();
        this.seenHashes.add(positionHash(this.board, this.current, this.chain));
        const count = (this.seen.get(key) ?? 0) + 1;
        this.seen.set(key, count);
        if (count >= 3) return this.finish(null, 'repeat');
        if (this.moveTurns >= MAX_MOVE_TURNS) return this.finish(null, 'limit');
        return undefined;
    }

    finish(winner, reason) {
        this.phase = 'end';
        this.chain = null;
        this.winner = winner;
        this.reason = reason;
        const text = {
            captured: '相手の駒を全部取った',
            repeat: '同じ局面が3回出た',
            limit: `動かす番が${MAX_MOVE_TURNS}番続いた`
        }[reason];
        this.log(winner === null ? `引き分け（${text}）` : `終わり：${this.players[winner].name}の勝ち（${text}）`);
        this.pushEvent({ type: 'end', winner, reason });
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

export { WHITE, BLACK };

// 持ち時間（options.clock。clock-kit.js）。時間切れは、手番の側の負け
export default withClock(Game);
