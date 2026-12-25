/**
 * ナインメンズモリス（ミル。2人）の進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（乱数は使わない）
 *
 * ルール
 * - 盤は入れ子の3つの正方形の上の24点。各自9個の駒を持つ。先手は白
 * - 置く：手持ちの駒がある間は、交互に空いている点へ1つずつ置く
 * - 動かす：全部置いたら、交互に自分の駒を1つ、線でつながった隣の空き点へ動かす
 * - ミル：自分の駒3つが線の上に一列に並んだら「ミル」。作った人は、相手の駒を1つ取る
 *   ミルの中の駒は取れない（相手の駒がすべてミルの中なら、どれでも取れる）
 * - 飛ぶ：盤の上の駒が3つになった人は、動かすときに、線に関係なくどの空き点へも飛べる
 * - 負け：駒（盤の上と手持ちの合計）が2つ以下になる、または自分の番で動かせる駒がなくなる
 *
 * 駒の数（options.men：6・10・12。ないときは 9。rules.js の morrisOf）。12 は、置き終えて盤が全部埋まったら引き分け
 * 10（ラスカー・モリス）は、手持ちがある番でも、置くか、盤の駒を隣へ動かすかを選べる（飛ぶのは置き終えてから）。
 * 引き分けの数え方は、置き終える前から始める（置いた番は数え直し。同じ局面は、手持ちの数も同じ場合）
 *
 * ルールにない点・画面の都合で決めた点（README にも書く）
 * - 引き分け：同じ局面が3回出たとき、または駒を取らないまま MAX_QUIET 手（両者の合計）続いたときは引き分け（終わらない試合を防ぐ）
 * - 置いている間（手持ちがある間）は、置けない点がないので、動けなくなる負けは動かす段階だけ
 * - 取れる駒が盤に1つもないとき（手持ちだけが残っているとき）は、ミルを作っても取らない
 */

import { WHITE, BLACK, colorOf, other, COLOR_NAME, ptName, morrisOf, inMill, closesMill, countOn, isFlying, emptyPoints, moveList, removableFor, formedMills } from './rules.js';
import { withClock } from './clock-kit.js';

export const PLAYERS = 2;
export const MAX_QUIET = 60;
const MAX_LOGS = 500;
const MAX_EVENTS = 150;

export const COMMAND_FIELDS = { place: ['pt'], move: ['from', 'to'], remove: ['pt'] };

const isPt = (v) => Number.isInteger(v) && v >= 0 && v < 24;

class Game {
    // players: [{ name, isCPU, cpuLevel }]（白が先手。白の席は options.firstSeat、既定は席0）
    constructor(players, options = {}) {
        if (players.length !== PLAYERS) throw new Error('2人で遊びます');
        this.options = { ...options };
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, cpuLevel: p.cpuLevel ?? null }));
        this.board = Array(24).fill(0);
        this.firstSeat = options.firstSeat === 1 ? 1 : 0;
        this.men = morrisOf(options.men).men;
        this.hand = [this.men, this.men];   // 席ごとの手持ち
        this.current = this.firstSeat;
        this.mustRemove = false;        // ミルができて、相手の駒を取る途中
        this.ply = 0;                   // 受け付けた操作の数
        this.turns = 0;                 // 終えた番の数
        this.quiet = 0;                 // 動かす段階で、駒を取らずに続いた番の数
        this.seen = new Map();          // 動かす段階の局面の出た回数
        this.phase = 'place';           // place（まだ置く駒がある）・move・end
        this.winner = null;             // 勝った席（引き分けは null）
        this.reason = null;             // 終わった理由：pieces・blocked・repeat・limit・full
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

    get morris() {
        return morrisOf(this.men);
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

    flying(seat) {
        return !this.isOver() && isFlying(this.board, this.hand[seat], this.seatColor(seat), this.morris);
    }

    // 今の手番の、次にできること。step：place・move・remove
    step() {
        if (this.isOver()) return null;
        if (this.mustRemove) return 'remove';
        return this.hand[this.current] > 0 ? 'place' : 'move';
    }

    // 手番の人の合法手。place：[{ pt, mill }]、move：[{ from, to, mill }]、remove：[pt]
    legal(seat = this.current) {
        const step = this.step();
        const color = this.seatColor(seat);
        const result = { step, place: [], moves: [], remove: [] };
        if (this.isOver() || seat !== this.current) return result;
        if (step === 'remove') {
            result.remove = removableFor(this.board, other(color), this.morris);
        } else if (step === 'place') {
            result.place = emptyPoints(this.board, this.morris).map(pt => ({ pt, mill: closesMill(this.board, pt, color, null, this.morris) }));
            if (this.morris.early) result.moves = this.slides(color);
        } else {
            result.moves = moveList(this.board, color, this.flying(seat), this.morris).map(m => ({ ...m, mill: closesMill(this.board, m.to, color, m.from, this.morris) }));
        }
        return result;
    }

    // 手持ちがある番に動かせる手（10 の駒だけ。飛べない）
    slides(color) {
        return moveList(this.board, color, false, this.morris).map(m => ({ ...m, mill: closesMill(this.board, m.to, color, m.from, this.morris) }));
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
            if (step !== 'place') return this.fail(step === 'remove' ? '先に、取る駒を選んでください' : 'もう置く駒はありません。駒を動かしてください');
            if (!isPt(command.pt) || !this.morris.points.includes(command.pt)) return this.fail('点が正しくありません');
            if (this.board[command.pt]) return this.fail('そこには置けません');
            record = { type: 'place', pt: command.pt };
            this.place(seat, color, command.pt);
        } else if (command.type === 'move') {
            if (step !== 'move' && !(step === 'place' && this.morris.early)) return this.fail(step === 'remove' ? '先に、取る駒を選んでください' : 'まだ置く駒が残っています。駒を置いてください');
            const { from, to } = command;
            if (!isPt(from) || !isPt(to) || !this.morris.points.includes(to)) return this.fail('点が正しくありません');
            if (this.board[from] !== color) return this.fail('動かせるのは自分の駒だけです');
            if (this.board[to]) return this.fail('そこには動かせません');
            if (!this.flying(seat) && !this.morris.neighbors[from].includes(to)) return this.fail('線でつながった隣の点にだけ動かせます');
            record = { type: 'move', from, to };
            this.move(seat, color, from, to);
        } else if (command.type === 'remove') {
            if (step !== 'remove') return this.fail('今は駒を取れません');
            if (!isPt(command.pt) || this.board[command.pt] !== other(color)) return this.fail('相手の駒を選んでください');
            if (!removableFor(this.board, other(color), this.morris).includes(command.pt)) return this.fail('ミルの中の駒は取れません');
            record = { type: 'remove', pt: command.pt };
            this.remove(seat, color, command.pt);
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
        const mill = closesMill(this.board, pt, color, null, this.morris);
        this.lastMove = { seat, type: 'place', pt };
        this.log(`${this.players[seat].name}：${ptName(pt)}に置く${mill ? '（ミル）' : ''}`);
        this.pushEvent({ type: 'place', seat, pt, mill });
        this.afterAction(seat, color, mill);
    }

    move(seat, color, from, to) {
        const fly = !this.morris.neighbors[from].includes(to);
        this.board[from] = 0;
        this.board[to] = color;
        const mill = closesMill(this.board, to, color, null, this.morris);
        this.lastMove = { seat, type: 'move', from, to };
        this.log(`${this.players[seat].name}：${ptName(from)}→${ptName(to)}${fly ? '（飛ぶ）' : ''}${mill ? '（ミル）' : ''}`);
        this.pushEvent({ type: 'move', seat, from, to, fly, mill });
        this.afterAction(seat, color, mill);
    }

    // 置く・動かすの後：ミルができて取れる駒があれば、取る段階へ。なければ番を終える
    afterAction(seat, color, mill) {
        if (mill && removableFor(this.board, other(color), this.morris).length) {
            this.mustRemove = true;
            return;
        }
        this.endTurn(seat, false);
    }

    remove(seat, color, pt) {
        this.board[pt] = 0;
        this.mustRemove = false;
        this.lastMove = { ...this.lastMove, removed: pt };
        this.log(`${this.players[seat].name}：${ptName(pt)}の${COLOR_NAME[other(color)]}を取る`);
        this.pushEvent({ type: 'remove', seat, pt });
        this.endTurn(seat, true);
    }

    // 同じ局面を数えるときの値（盤と手番の席）
    positionKey(seat = this.current) {
        return `${this.board.join('')}|${seat}${this.morris.early ? `|${this.hand.join(',')}` : ''}`;
    }

    // 番を終える：勝ち負け・引き分けを調べて、相手の番にする
    endTurn(seat, captured) {
        const foe = 1 - seat;
        this.turns++;
        if (captured) {
            this.quiet = 0;
            this.seen.clear();
        }
        if (this.countsOf(foe).total <= 2) return this.finish(seat, 'pieces');
        this.current = foe;
        if (this.hand[0] === 0 && this.hand[1] === 0) this.phase = 'move';
        // 10 の駒は、置き終える前から動かせるので、引き分けを初めから数える
        if (this.phase === 'move' || this.morris.early) {
            if (this.lastMove.type === 'place') this.quiet = 0;
            else if (!captured) this.quiet++;
            // 12 の駒は盤が埋まることがある。どちらも動けないので引き分け
            if (!emptyPoints(this.board, this.morris).length) return this.finish(null, 'full');
            const moves = moveList(this.board, this.seatColor(foe), this.flying(foe), this.morris);
            if (!moves.length && this.hand[foe] === 0) return this.finish(seat, 'blocked');
            const key = this.positionKey(foe);
            const count = (this.seen.get(key) ?? 0) + 1;
            this.seen.set(key, count);
            if (count >= 3) return this.finish(null, 'repeat');
            if (this.quiet >= MAX_QUIET) return this.finish(null, 'limit');
        } else {
            this.quiet = 0;
        }
    }

    finish(winner, reason) {
        this.phase = 'end';
        this.mustRemove = false;
        this.winner = winner;
        this.reason = reason;
        const text = {
            pieces: '駒が2つになった',
            blocked: '動かせる駒がなくなった',
            repeat: '同じ局面が3回出た',
            limit: `駒を取らないまま${MAX_QUIET}手続いた`,
            full: '盤が全部埋まった'
        }[reason];
        this.log(winner === null ? `引き分け（${text}）` : `終わり：${this.players[winner].name}の勝ち（${text}）`);
        this.pushEvent({ type: 'end', winner, reason });
    }

    // そろっているミル（画面で線を出す）
    mills() {
        return formedMills(this.board, this.morris);
    }

    inMill(pt) {
        return inMill(this.board, pt, this.morris);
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
