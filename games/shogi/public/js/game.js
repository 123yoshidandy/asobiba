/**
 * 将棋（本将棋。平手と駒落ち）の進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（乱数は使わない）
 *
 * ルール（日本将棋連盟の対局規定に合わせる）
 * - 先手（▲）の席は options.senteSeat（0か1。既定は席0で、記録に入れない）。先手から交互に1手ずつ指す。オンラインの部屋は対局ごとに引き直す
 *   ゲームの中の席は参加者の順。先手後手の順（0：先手）に直すのはビュー（game-view.js）。駒落ちのときは senteSeat を使わない
 * - 駒落ち（options.handicap と options.upper）：upper の席が上手で、駒を落として先に指す。呼び名は上手・下手、棋譜の印は上手が △
 * - 初期配置のランダム（options.layout: 'random' と options.layoutSeed）：1段目の駒と角・飛の位置を seed で決め、両者を点対称に置く。駒落ちとは併用できない
 * - 成り（敵陣に入る・敵陣の中で動く・敵陣から出るとき。行き所のなくなる駒は必ず成る）、持ち駒を打つ
 * - 禁じ手：二歩、打ち歩詰め、行き所のない駒、王手の放置。指せない手は受け付けない（反則負けにはしない）
 * - 詰み：手番の側に指せる手がなければ負け
 * - 千日手：同じ局面（盤・持ち駒・手番）が4回現れたら終わり。連続王手の千日手は、王手をかけ続けた側の負け
 * - 投了：どちらの席からでもできる
 * - 5×5（options.variant: 'five'）：玉・金・銀・角・飛・歩が1枚ずつ。敵陣は一番奥の1段。ほかは本将棋と同じ（駒落ち・ランダム配置はない）
 * - 京都将棋（options.variant: 'kyoto'）：5×5。王のほかは指すたびに裏返る（歩⇔飛・香⇔と・桂⇔金・銀⇔角）。持ち駒はどちらの面でも打てる
 *   成り・二歩・打ち歩詰め・行き所のない駒の決まりはない（駒落ち・ランダム配置もない）
 * - 持ち駒なし（options.noHand）：取った駒は使えない。千日手のほか、盤に玉だけになるか、100手の間に駒の取り・歩の前進・成りがなければ引き分け
 *
 * ルールと違う点・画面の都合で決めた点（README にも書く）
 * - 千日手（連続王手でないもの）は、指し直しではなく引き分けで終わる
 * - 入玉宣言・持将棋は入れていない。手数の上限も設けない
 *
 * 持ち時間（options.clock。clock.js）
 * - 時計が進むのは手番の側。指すたびに、その手にかかった時間（ミリ秒）を記録に残す。秒読みは1手ごとに数え直す
 * - 時間切れは記録の { type: 'timeout' }（端末からは送れない）。時間切れの側の負け
 * - 時刻は持たない。手番が始まった時刻（turnStartedAt）は、コントローラーとサーバーが外から入れる
 */

import { Position, HANDICAPS, SENTE, makeMove, makeDrop, moveFrom, moveTo, isDrop, dropType, isPromote, typeOf, FU, OU, TO } from './rules.js';
import { moveText, sideNames, sideMarks, squareName, PIECE_NAME } from './notation.js';
import { MiniPosition, miniMoveText, MINI_REPETITION, CELLS } from './mini.js';
import { ToriPosition, toriMoveText, TORI_LIMIT } from './tori.js';
import { normalizeClock, createClockSides, limitOf, spend } from './clock.js';

export const PLAYERS = 2;
export const REPETITION = 4;
export const FOUL_LIMIT = 9;   // 衝立将棋：反則がこの回数になると負け
export const QUIET_LIMIT = 100;   // 持ち駒なし：駒の取り・歩の前進・成りのない手がこの数続くと引き分け
const MAX_EVENTS = 150;

export const COMMAND_FIELDS = { move: ['from', 'to', 'promote'], drop: ['piece', 'to'], resign: [] };

// 持ち時間の選び方（タイトル画面とロビー）。切れ負けと、持ち時間を使い切ったあとの秒読み
// 書いた順に画面に並べる。名前は数字だけにしない（数字だけの名前は、オブジェクトの中で先に並んでしまう）
export const CLOCK_PRESETS = {
    none: { label: 'なし', clock: null },
    '3m': { label: '3分', clock: { main: 180000 } },
    '5m': { label: '5分', clock: { main: 300000 } },
    '10m': { label: '10分', clock: { main: 600000 } },
    '3m+10s': { label: '3分+10秒', clock: { main: 180000, byoyomi: 10000, periods: 1 } },
    '10m+30s': { label: '10分+30秒', clock: { main: 600000, byoyomi: 30000, periods: 1 } }
};
export const clockOption = (key) => (Object.hasOwn(CLOCK_PRESETS, key) ? CLOCK_PRESETS[key].clock : null);

const sideToMove = (sfen) => (sfen.split(' ')[1] === 'w' ? 1 : 0);

// 千日手の勝ち負け（勝った席。引き分けは null）
// history：最初と各手のあとの局面（SFEN）、checks：各手が王手だったか、key：4回目に現れた局面
// 最初に同じ局面が現れてから今までの手で、片方が王手をかけ続けていたら、その側の負け
export function repetitionWinner(history, checks, key) {
    const first = history.indexOf(key);
    const continuous = (side) => {
        let any = false;
        for (let i = first; i < checks.length; i++) {
            // i 手目（0 から数える）を指したのは、その前の局面の手番の側
            if (sideToMove(history[i]) !== side) continue;
            if (!checks[i]) return false;
            any = true;
        }
        return any;
    };
    if (continuous(SENTE)) return 1;
    if (continuous(1)) return 0;
    return null;
}

const isSquare = (sq, size = 81) => Number.isInteger(sq) && sq >= 0 && sq < size;

export default class Game {
    // players: [{ name, isCPU, cpuLevel }]（席0：先手、席1：後手）
    // options.clock：持ち時間の設定（clock.js。なければ時計なし）
    constructor(players, options = {}) {
        if (players.length !== PLAYERS) throw new Error('2人で遊びます');
        const { clock, handicap, upper, layout, layoutSeed, senteSeat, goal, variant, fog, noHand, annan, ...rest } = options;
        // 衝立将棋（相手の駒が見えない。反則の手は指さずに数える）
        this.fog = fog === true;
        if (this.fog && variant === 'mini') throw new Error('3×4の将棋では選べない設定です');
        if (this.fog) rest.fog = true;
        this.fouls = [0, 0];        // 席ごとの反則の回数
        this.tried = [];            // この手番で反則になった手
        this.moveSides = [];        // 各手を指した側（衝立将棋の伏せた棋譜に使う）
        this.ownLogs = [];          // 衝立将棋：指した本人に見せる棋譜（盤の相手の駒に左右されない書き方）
        // 盤（なければ本将棋の 9×9。'mini' は 3×4。mini.js。'five' は 5×5。'kyoto' は京都将棋で、盤は 5×5）
        if (variant !== undefined && !['standard', 'mini', 'five', 'kyoto', 'tori'].includes(variant)) throw new Error('遊び方が正しくありません');
        this.variant = variant ?? 'standard';
        if (this.variant === 'five' || this.variant === 'kyoto') {
            if ((handicap && handicap !== 'none') || layout === 'random' || this.fog) throw new Error(`${this.variant === 'five' ? '5×5の将棋' : '京都将棋'}では選べない設定です`);
            rest.variant = this.variant;
        }
        if (this.variant === 'tori') {
            if ((handicap && handicap !== 'none') || layout === 'random' || this.fog || goal === 'check') throw new Error('禽将棋では選べない設定です');
            rest.variant = 'tori';
        }
        // 持ち駒なし（本将棋の盤だけ）
        this.noHand = noHand === true;
        if (this.noHand) {
            if (this.variant !== 'standard' || this.fog) throw new Error('持ち駒なしでは選べない設定です');
            rest.noHand = true;
        }
        this.quiet = 0;             // 持ち駒なし：引き分けまでを数える手の数
        if (this.variant === 'mini') {
            if ((handicap && handicap !== 'none') || layout === 'random' || goal === 'check') throw new Error('3×4の将棋では選べない設定です');
            rest.variant = 'mini';
        }
        // 勝ち方（なければ、ふつうに詰ませる）
        if (goal !== undefined && goal !== 'standard' && goal !== 'check') throw new Error('勝ち方が正しくありません');
        this.goal = goal === 'check' ? 'check' : 'standard';
        if (this.goal === 'check') rest.goal = 'check';
        // 安南将棋（本将棋の盤の平手だけ。最初の配置が決まっている）
        this.annan = annan === true;
        if (this.annan) {
            if (this.variant !== 'standard' || this.fog || (handicap && handicap !== 'none') || layout === 'random') throw new Error('安南将棋では選べない設定です');
            rest.annan = true;
        }
        // 駒落ち（なければ平手。古い保存にはこの項目がない）
        this.handicap = handicap && handicap !== 'none' ? handicap : null;
        if (this.handicap && (!Object.hasOwn(HANDICAPS, this.handicap) || (upper !== 0 && upper !== 1))) throw new Error('駒落ちの指定が正しくありません');
        this.upper = this.handicap ? upper : null;
        if (this.handicap) Object.assign(rest, { handicap: this.handicap, upper });
        // 初期配置のランダム（なければ通常の配置。古い保存にはこの項目がない）
        this.layoutSeed = layout === 'random' ? layoutSeed : null;
        if (layout === 'random' && (this.handicap || !Number.isInteger(layoutSeed) || layoutSeed < 0)) throw new Error('初期配置の指定が正しくありません');
        if (this.layoutSeed !== null) Object.assign(rest, { layout, layoutSeed });
        this.senteSeat = !this.handicap && senteSeat === 1 ? 1 : 0;
        if (this.senteSeat) rest.senteSeat = 1;
        const names = sideNames(this.upper);
        this.clockConfig = normalizeClock(clock);
        this.options = this.clockConfig ? { ...rest, clock: { ...this.clockConfig } } : rest;
        this.clock = this.clockConfig ? createClockSides(this.clockConfig) : null;
        this.turnStartedAt = null;  // 手番が始まった時刻（コントローラーとサーバーが入れる。記録には入れない）
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? names[this.sideOfSeat(id)]), isCPU: !!p.isCPU, cpuLevel: p.cpuLevel ?? null }));
        this.pos = this.variant === 'mini' ? new MiniPosition()
            : this.variant === 'five' ? Position.five()
            : this.variant === 'kyoto' ? Position.kyoto()
            : this.variant === 'tori' ? ToriPosition.initial()
            : this.annan ? Position.annan()
            : this.handicap ? Position.handicap(this.handicap, this.upper)
                : this.layoutSeed !== null ? Position.random(this.layoutSeed) : Position.initial();
        this.pos.checkWins = this.goal === 'check';
        if (this.noHand) this.pos.noHand = true;
        this.ply = 0;
        this.phase = 'play';
        this.winner = null;         // 勝った席（引き分けは null）
        this.reason = null;         // 終わった理由：checkmate・resign・repetition・perpetual-check・timeout
        this.lastMove = null;       // { seat, from, to, drop, promote }
        this.history = [this.pos.toSfen()];   // 各手のあとの局面（千日手の判定に使う）
        this.checks = [];           // 各手が王手だったか
        this.played = [];           // 各手の手の整数（禽将棋の「手を変える」決まりに使う）
        this.commands = [];
        this.logs = [];             // 棋譜（「▲7六歩」など）
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
    }

    // 盤の升の数
    get cells() {
        return this.variant === 'mini' ? CELLS : 81;
    }

    // 席の側（0：先手）と、側の席。入れ替えは2通りなので、同じ式になる
    sideOfSeat(seat) {
        return seat ^ this.senteSeat;
    }

    seatOfSide(side) {
        return side ^ this.senteSeat;
    }

    // 手番の席
    get current() {
        return this.seatOfSide(this.pos.side);
    }

    isOver() {
        return this.phase === 'end';
    }

    actors() {
        return this.isOver() ? [] : [this.current];
    }

    legalMoves() {
        return this.isOver() ? [] : this.pos.legalMoves();
    }

    inCheck() {
        return this.pos.inCheck();
    }

    // 衝立将棋：手番の側が、自分の駒だけを見て指そうとできる手（この手番で反則になった手は除く）
    candidates() {
        if (this.isOver()) return [];
        const own = this.pos.clone();
        own.board = own.board.map(p => (p && p >> 4 === own.side ? p : 0));
        return own.pseudoMoves().filter(m => !this.tried.includes(m));
    }

    // 反則の手：局面は変えずに数える。決めた回数で負け
    foul(seat, m) {
        this.tried.push(m);
        this.fouls[seat]++;
        this.pushEvent({ type: 'foul', seat, count: this.fouls[seat] });
        if (this.fouls[seat] >= FOUL_LIMIT) this.finish(1 - seat, 'foul', seat);
    }

    // ---- 持ち時間 ----

    // 時計が進んでいる席（時計なし・終わったあとは null）
    clockSeat() {
        if (!this.clock || this.isOver()) return null;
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

    // 時間切れで終える。seat は時計が進んでいる席
    timeout(seat, elapsed) {
        this.lastError = null;
        if (seat !== this.clockSeat()) return this.fail('時間切れにできません');
        const ms = Math.max(0, Math.round(elapsed) || 0);
        if (ms < this.clockLimit()) return this.fail('まだ時間があります');
        this.clock[seat] = { main: 0, periods: 0 };
        this.commands.push({ playerId: seat, command: { type: 'timeout' }, ms });
        this.finish(1 - seat, 'timeout', seat);
        return true;
    }

    // 操作を受け付ける。elapsed：手番の側が、この手番にかけた時間（ミリ秒。時計なしなら見ない）
    // 時間を使い切っていたら断る（呼ぶ側が先に timeout で終える）
    applyCommand(playerId, command, elapsed = 0) {
        const seat = this.clockSeat();
        const ms = Math.max(0, Math.round(elapsed) || 0);
        if (seat !== null && ms >= this.clockLimit()) return this.fail('時間切れです');
        const count = this.commands.length;
        const ok = this.applyAction(playerId, command);
        if (ok && this.clock && this.commands.length > count) {
            this.commands.at(-1).ms = ms;
            if (seat !== null) this.clock[seat] = spend(this.clockConfig, this.clock[seat], ms).side;
        }
        return ok;
    }

    applyAction(playerId, command) {
        this.lastError = null;
        if (this.isOver()) return this.fail('対局は終わっています');
        if (playerId !== 0 && playerId !== 1) return this.fail('席が正しくありません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        if (command.type === 'resign') {
            this.commands.push({ playerId, command: { type: 'resign' } });
            this.finish(1 - playerId, 'resign', playerId);
            return true;
        }
        if (playerId !== this.current) return this.fail('今はあなたの番ではありません');
        let m;
        if (command.type === 'move') {
            const { from, to } = command;
            if (!isSquare(from, this.cells) || !isSquare(to, this.cells)) return this.fail('升が正しくありません');
            m = makeMove(from, to, command.promote === true);
        } else if (command.type === 'drop') {
            const { piece, to } = command;
            if (!Number.isInteger(piece) || piece < 1 || piece > (this.variant === 'kyoto' ? TO : 7) || !isSquare(to, this.cells)) return this.fail('駒が正しくありません');
            m = makeDrop(piece, to);
        } else {
            return this.fail('操作が正しくありません');
        }
        const legal = this.pos.legalMoves().includes(m);
        if (this.fog ? !this.candidates().includes(m) : !legal) return this.fail('その手は指せません');
        if (legal) this.play(m);
        else this.foul(playerId, m);
        const recorded = command.type === 'move'
            ? { type: 'move', from: command.from, to: command.to, promote: command.promote === true }
            : { type: 'drop', piece: command.piece, to: command.to };
        this.commands.push({ playerId, command: recorded });
        return true;
    }

    // 合法と分かっている手を指す
    play(m) {
        const seat = this.current;
        const mini = this.variant === 'mini';
        const tori = this.variant === 'tori';
        const text = (mini ? miniMoveText : tori ? toriMoveText : moveText)(this.pos, m, this.lastMove?.to ?? null, sideMarks(this.upper));
        const captured = isDrop(m) ? 0 : this.pos.board[moveTo(m)];
        this.moveSides.push(this.pos.side);
        const progress = !!captured || (!isDrop(m) && (isPromote(m) || typeOf(this.pos.board[moveFrom(m)]) === FU));
        this.quiet = progress ? 0 : this.quiet + 1;
        if (this.fog) {
            const type = isDrop(m) ? dropType(m) : typeOf(this.pos.board[moveFrom(m)]);
            this.ownLogs.push(`${sideMarks(this.upper)[this.pos.side]}${squareName(moveTo(m))}${PIECE_NAME[type]}${isDrop(m) ? '打' : isPromote(m) ? '成' : ''}`);
        }
        this.tried = [];
        this.pos.make(m);
        const result = mini ? this.pos.result() : null;   // 取った駒の記録を消す前に見る
        this.pos.caps.length = 0;   // 戻さないので、取った駒の記録は要らない
        this.ply++;
        const check = this.pos.inCheck();
        this.checks.push(check);
        this.lastMove = isDrop(m)
            ? { seat, from: null, to: moveTo(m), drop: dropType(m), promote: false, captured: 0 }
            : { seat, from: moveFrom(m), to: moveTo(m), drop: null, promote: isPromote(m), captured: captured ? typeOf(captured) : 0 };
        this.logs.push(text);
        this.pushEvent({ type: 'move', seat, ...this.lastMove, check, text, ply: this.ply });
        const key = this.pos.toSfen();
        this.history.push(key);
        this.played.push(m);
        // 禽将棋：同じ局面が3回目になったら、手番の側（王手されていなければ）は、ここで指した手を指せない
        const seen = tori ? this.history.filter(k => k === key).length : 0;
        if (tori) this.pos.banned = seen >= 3 && !check ? { key, moves: new Set(this.played.filter((_, i) => this.history[i] === key)) } : null;
        if (result) {
            this.finish(this.seatOfSide(result.side), result.reason);
            return;
        }
        if (this.history.filter(k => k === key).length >= (mini ? MINI_REPETITION : tori ? TORI_LIMIT : REPETITION)) {
            if (mini || tori) this.finish(null, 'repetition');
            else this.repetition(key);
            return;
        }
        if (check && this.goal === 'check') {
            this.finish(seat, 'check');
            return;
        }
        if (!this.pos.hasLegalMove()) {
            this.finish(seat, 'checkmate');
            return;
        }
        if (!this.noHand) return;
        if (this.pos.board.every(p => !p || typeOf(p) === OU)) this.finish(null, 'bare-kings');
        else if (this.quiet >= QUIET_LIMIT) this.finish(null, 'no-progress');
    }

    // 千日手。連続王手なら王手をかけ続けた側の負け、そうでなければ引き分け
    repetition(key) {
        const winner = repetitionWinner(this.history, this.checks, key);
        this.finish(winner === null ? null : this.seatOfSide(winner), winner === null ? 'repetition' : 'perpetual-check');
    }

    // loser：投了・時間切れの側
    finish(winner, reason, loser = null) {
        this.phase = 'end';
        this.winner = winner;
        this.reason = reason;
        const sides = sideNames(this.upper);
        const names = [0, 1].map(seat => sides[this.sideOfSeat(seat)]);
        const text = {
            checkmate: `まで${this.ply}手で${names[winner]}の勝ち`,
            check: `王手。まで${this.ply}手で${names[winner]}の勝ち`,
            king: `王を取って、まで${this.ply}手で${names[winner]}の勝ち`,
            try: `王が一番奥に着いて、まで${this.ply}手で${names[winner]}の勝ち`,
            resign: `${names[loser]}の投了。まで${this.ply}手で${names[winner]}の勝ち`,
            timeout: `まで${this.ply}手で${names[loser]}の時間切れ。${names[winner]}の勝ち`,
            repetition: `まで${this.ply}手で千日手`,
            'bare-kings': `まで${this.ply}手で引き分け（盤に玉だけ）`,
            'no-progress': `まで${this.ply}手で引き分け（${QUIET_LIMIT}手の間、駒の取り・歩の前進・成りがない）`,
            'perpetual-check': `連続王手の千日手。まで${this.ply}手で${names[winner]}の勝ち`,
            foul: `${names[loser]}の反則負け。まで${this.ply}手で${names[winner]}の勝ち`
        }[reason];
        this.pushEvent({ type: 'end', winner, reason, text });
    }

    // ---- 記録 ----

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

    // 記録から再現する。ms（かかった時間）のない古い記録は 0 として読む
    static replay(players, options, commands) {
        const game = new Game(players, options);
        commands.forEach(({ playerId, command, ms = 0 }, index) => {
            const ok = command?.type === 'timeout' ? game.timeout(playerId, ms) : game.applyCommand(playerId, command, ms);
            if (!ok) throw new Error(`操作 ${index} を再現できませんでした: ${game.lastError}`);
        });
        return game;
    }
}
