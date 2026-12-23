/**
 * ゴーフィッシュのゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（札の並びはシードから決まる）
 *
 * カードは「ランク＋スート」の2文字（例：'AS'・'TD'・'QH'）。T は10。ジョーカーは使わない
 * 席は 0 から順に回る
 *
 * ルール（広く遊ばれる形）
 * - 2〜4人。52枚（ジョーカーなし）をよく切り、2人なら7枚ずつ、3〜4人なら5枚ずつ配る。残りは山札（池）にして伏せて置く
 * - 同じ数字の4枚がそろったら、「ブック」として自分の前に出す（配られた手札にそろっていれば、最初に出す）
 * - 自分の番には、相手を1人と、自分の手札にある数字を1つ選んで「その数字をください」とたずねる
 *   - 相手がその数字を持っていたら、全部をもらい、もう一度たずねる
 *   - 持っていなければ「ゴーフィッシュ！」。山札から1枚引く。引いたのがたずねた数字なら（引き当て）、もう一度たずねる。そうでなければ次の人へ
 * - 13個のブックがすべて出たら終わり。ブックがいちばん多い人の勝ち（同じ数なら、みんな勝ち）
 *
 * 細かい所は、次のように決めた
 * - 最初にたずねる人は、席0（人間）。オンラインは対局ごとにくじで決める（options.firstSeat）。席の順に回る
 * - 手札がない人の番になったら、山札から1枚引いてから始める（山札もなければ、飛ばす）
 * - 手札のない人には、たずねられない。聞ける相手が1人もいない番は、自動で山札から1枚引いて、次の人へ回す
 * - 山札がないときに持っていないと言われたら、引かずに次の人へ回す
 * - たずねた数字と、答え（もらった枚数・ゴーフィッシュ・引き当て）は、全員が見る。山札から引いた札は、引き当てのとき以外は、引いた人にしか見せない
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const SUITS = ['S', 'H', 'D', 'C'];
export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K'];
export const DECK = SUITS.flatMap(s => RANKS.map(r => r + s));
export const BOOK_SIZE = 4;
export const BOOK_COUNT = RANKS.length;
const MAX_LOGS = 300;
const MAX_EVENTS = 120;
// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { ask: ['target', 'rank'] };

export const rankOf = (card) => card[0];
export const suitOf = (card) => card[1];
// 配る枚数（2人なら7枚、3〜4人なら5枚）
export const handSize = (count) => (count === 2 ? 7 : 5);

// 手札の並び（数字順、同じ数字ならスート順）
const ORDER = Object.fromEntries(DECK.map(card => [card, RANKS.indexOf(card[0]) * 4 + SUITS.indexOf(card[1])]));
const byOrder = (a, b) => ORDER[a] - ORDER[b];

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, cpuLevel }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, hand: [], books: []
        }));
        this.phase = 'play';         // play：たずねる / end：終わり
        // 最初に動く席（options.firstSeat。既定は席0で、記録に入れない）。オンラインの部屋は対局ごとに引き直す
        this.firstSeat = Number.isInteger(options.firstSeat) && options.firstSeat > 0 && options.firstSeat < players.length ? options.firstSeat : 0;
        if (this.firstSeat) this.options.firstSeat = this.firstSeat;
        this.turn = this.firstSeat;
        this.pond = shuffle([...DECK], this.random);   // 山札（池）。末尾から引く
        this.winners = [];
        this.asks = [];              // たずねた記録（全員に見える）：{ seat, target, rank, given, fished, lucky }
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;     // 上限で前から捨てた行の数
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
        this.deal();
    }

    isOver() {
        return this.phase === 'end';
    }

    bookTotal() {
        return this.players.reduce((n, p) => n + p.books.length, 0);
    }

    // seat がたずねられる相手（手札のある、自分以外の席）
    targets(seat = this.turn) {
        return this.players.filter(p => p.id !== seat && p.hand.length > 0).map(p => p.id);
    }

    // 今操作が必要な人
    actors() {
        return this.phase === 'play' ? [this.turn] : [];
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        if (!Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (playerId !== this.turn) return this.fail('あなたの番ではありません');
        if (!this.ask(playerId, command)) return false;
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = command[key] ?? null; });
        this.commands.push({ playerId, command: recorded });
        return true;
    }

    // { type: 'ask', target, rank }：target の席に、手札にある数字 rank をたずねる
    ask(seat, { target, rank }) {
        const me = this.players[seat];
        const other = Number.isInteger(target) ? this.players[target] : null;
        if (!other || target === seat) return this.fail('相手を選んでください');
        if (other.hand.length === 0) return this.fail('その人は札を持っていません');
        if (typeof rank !== 'string' || !me.hand.some(card => rankOf(card) === rank)) return this.fail('持っていない数字はたずねられません');

        const given = other.hand.filter(card => rankOf(card) === rank);
        let drawn = null;
        let lucky = false;
        if (given.length > 0) {
            other.hand = other.hand.filter(card => rankOf(card) !== rank);
            me.hand = [...me.hand, ...given].sort(byOrder);
        } else if (this.pond.length > 0) {
            drawn = this.pond.pop();
            me.hand = [...me.hand, drawn].sort(byOrder);
            lucky = rankOf(drawn) === rank;
        }
        const books = this.layBooks(seat);
        const fished = given.length === 0;
        this.asks.push({ seat, target, rank, given: given.length, fished, lucky });

        const text = rankText(rank);
        const head = `${me.name}が${other.name}に「${text}」をたずねた`;
        if (!fished) this.log(`${head}。${given.length}枚もらった`);
        else if (drawn === null) this.log(`${head}。ゴーフィッシュ！でも山札がない`);
        else if (lucky) this.log(`${head}。ゴーフィッシュ！「${text}」を引き当てた`);
        else this.log(`${head}。ゴーフィッシュ！山札から1枚引いた`);
        this.logBooks(seat, books);

        // もらえたか引き当てたら、もう一度たずねる。そうでなければ次の人へ
        if (given.length === 0 && !lucky) this.turn = this.nextSeat(seat);
        this.emit({ type: 'ask', seat, target, rank, given, fished, drew: drawn !== null, drawn, lucky, books });
        this.settle();
        return true;
    }

    // ---- 進行 ----

    deal() {
        const size = handSize(this.players.length);
        this.players.forEach(p => { for (let i = 0; i < size; i++) p.hand.push(this.pond.pop()); p.hand.sort(byOrder); });
        this.log(`ゴーフィッシュを始めます。${size}枚ずつ配りました`);
        this.emit({ type: 'deal' });
        // 配られた手札にそろっているブックは、最初に出す
        const books = this.players.map(p => this.layBooks(p.id));
        books.forEach((list, seat) => this.logBooks(seat, list));
        if (books.some(list => list.length > 0)) this.emit({ type: 'books', books: books.flatMap((list, seat) => list.map(rank => ({ seat, rank }))) });
        this.settle();
    }

    // seat の手札に4枚そろった数字を、ブックとして出す。出した数字の一覧を返す
    layBooks(seat) {
        const me = this.players[seat];
        const out = [];
        RANKS.forEach(rank => {
            if (me.hand.filter(card => rankOf(card) === rank).length === BOOK_SIZE) out.push(rank);
        });
        if (out.length > 0) {
            me.hand = me.hand.filter(card => !out.includes(rankOf(card)));
            me.books.push(...out);
        }
        return out.map(rank => ({ seat, rank }));
    }

    logBooks(seat, books) {
        books.forEach(({ rank }) => this.log(`${this.players[seat].name}が「${rankText(rank)}」のブックを出した`));
    }

    // seat の次の席
    nextSeat(seat) {
        return (seat + 1) % this.players.length;
    }

    // 手番の人が、操作できる状態になるまで進める：終わりの判定、手札のない人の引き直し、聞ける相手のいない番
    settle() {
        for (let guard = 0; guard < 4 * this.players.length + 8; guard++) {
            if (this.bookTotal() >= BOOK_COUNT) return this.endGame();
            const seat = this.turn;
            const me = this.players[seat];
            if (me.hand.length === 0) {
                if (this.pond.length > 0) {
                    this.drawFor(seat, 'refill');
                    continue;
                }
                this.turn = this.nextSeat(seat);
                continue;
            }
            if (this.targets(seat).length === 0) {
                if (this.pond.length > 0) this.drawFor(seat, 'auto');
                this.turn = this.nextSeat(seat);
                continue;
            }
            return;
        }
        this.endGame();
    }

    // 山札から1枚引く（refill：手札がないとき、auto：聞ける相手がいないとき）
    drawFor(seat, type) {
        const me = this.players[seat];
        const card = this.pond.pop();
        me.hand = [...me.hand, card].sort(byOrder);
        const books = this.layBooks(seat);
        this.log(type === 'refill' ? `${me.name}は手札がないので、山札から1枚引いた` : `${me.name}は聞ける相手がいないので、山札から1枚引いた`);
        this.logBooks(seat, books);
        this.emit({ type, seat, card, books });
    }

    endGame() {
        this.phase = 'end';
        this.turn = null;
        const most = Math.max(...this.players.map(p => p.books.length));
        this.winners = this.players.filter(p => p.books.length === most).map(p => p.id);
        this.log(`終わり。${this.winners.map(id => this.players[id].name).join('・')}の勝ち（ブック${most}個）`);
        this.emit({ type: 'end', winners: [...this.winners] });
    }

    // ---- 道具 ----

    // 全員に見せてよい状態（イベントに付けて、画面がその時点の様子を描けるようにする）。手札は枚数だけ
    publicState() {
        return {
            phase: this.phase,
            turn: this.turn,
            pondCount: this.pond.length,
            bookTotal: this.bookTotal(),
            winners: [...this.winners],
            players: this.players.map(p => ({
                id: p.id, name: p.name, isCPU: p.isCPU, count: p.hand.length, books: [...p.books]
            }))
        };
    }

    // イベントには全員の手札を付けておき、ビューを作るときに本人の分だけを残す（game-view.js）
    emit(event) {
        this.events.push({ seq: ++this.eventSeq, ...event, hands: this.players.map(p => [...p.hand]), state: this.publicState() });
        if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS);
    }

    // これまでに記録した行の数（前を捨てても減らない。オンラインで新しい行だけを送る番号）
    get logTotal() {
        return this.logDropped + this.logs.length;
    }

    log(text) {
        this.logs.push(text);
        if (this.logs.length > MAX_LOGS) this.logDropped += this.logs.splice(0, this.logs.length - MAX_LOGS).length;
    }

    fail(message) {
        this.lastError = message;
        return false;
    }

    // 保存する形（参加者・設定・操作の記録）。オンライン対戦のサーバーもこの形で保存する
    persist() {
        return {
            players: this.players.map(p => ({ name: p.name, isCPU: p.isCPU })),
            options: { ...this.options },
            commands: structuredClone(this.commands)
        };
    }

    // 操作の記録から同じゲームを作り直す
    static replay(players, options, commands) {
        const game = new Game(players, options);
        commands.forEach(({ playerId, command }, index) => {
            if (!game.applyCommand(playerId, command)) {
                throw new Error(`操作 ${index} を再現できませんでした: ${game.lastError}`);
            }
        });
        return game;
    }
}

// ログに出す数字（10 は T と書かない）
export function rankText(rank) {
    return rank === 'T' ? '10' : rank;
}
