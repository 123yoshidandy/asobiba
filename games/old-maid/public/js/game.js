/**
 * ババ抜き（とジジ抜き）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方はシードから決まる）
 *
 * カードは「ランク＋スート」の2文字（例：'AS'・'TD'・'QH'）。T は10。ジョーカーは 'JK'
 * 席は 0 から順に回る。手番の人は、1つ前の席（まだ札を持っている人）の手札から1枚を引く
 *
 * ルール
 * - 2〜5人。ババ抜きは52枚とジョーカー1枚、ジジ抜きは52枚から1枚を伏せて抜いた51枚を、配りきる
 * - 配ったら、同じ数字の2枚をすべて捨てる
 * - 手番の人は、前の人の手札（裏向き）から、場所を選んで1枚を引く。同じ数字がそろったら2枚を捨てる
 * - 手札は、いつでも並べ替えられる。1枚だけ上に飛び出させることもできる（相手から見える）
 * - 手札がなくなった人から、あがり。最後の1枚（ババ・ジジ）を持っている人の負け
 *
 * 設定：ババ抜きのジョーカーは1枚（既定）か2枚。2枚のときも、ジョーカー同士はそろわない。
 * 残りがジョーカーだけになったら終わりで、ジョーカーを持っている人（1人か2人）の負け
 *
 * 細かい所は、次のように決めた
 * - 最初に引く人は、シードから決める
 * - 引かれて手札がなくなった人と、引いてそろえて手札がなくなった人が同時に出たら、引かれた人を先のあがりとする
 * - 勝ち（winners）は、あがった全員。負けは、最後まで残った1人
 *
 * だれが何を知っているか（known・loose）も、ここで追う。CPU とヒントは、その席が見て知りえたことだけで決める
 * - known[見る人][持ち主][場所]：その場所の札を知っていれば札、知らなければ null
 *   （自分が引かれた札は、引いた人の手札の右端にある。並べ替えられるまで、場所ごと追える）
 * - loose[見る人][持ち主]：持っていることは知っているが、並べ替えられて場所が分からなくなった札
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 5;
export const JOKER = 'JK';
export const JOKER2 = 'JK2';   // ジョーカーが2枚のときの2枚目（札の名前を重ねないため）
export const JOKER_CHOICES = [1, 2];
// 選んだ枚数に直す（知らない値と、項目のない古い保存は1枚）
export const normalizeJokers = (value) => (Number(value) === 2 ? 2 : 1);
export const SUITS = ['S', 'H', 'D', 'C'];
export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K'];
export const DECK = SUITS.flatMap(s => RANKS.map(r => r + s));
export const MODES = { baba: 'ババ抜き', jiji: 'ジジ抜き' };
const MAX_LOGS = 300;
const MAX_EVENTS = 120;
// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { draw: ['index'], arrange: ['order', 'raised'] };

export const rankOf = (card) => card[0];
export const suitOf = (card) => card[1];
export const isJoker = (card) => card === JOKER || card === JOKER2;
export const normalizeMode = (mode) => (mode === 'jiji' ? 'jiji' : 'baba');
// 同じ数字の2枚か（ジョーカーは、どの札ともそろわない）
export const isPair = (a, b) => !isJoker(a) && !isJoker(b) && rankOf(a) === rankOf(b);

// 手札から、そろった2枚を左から順に抜く。残った手札（並びはそのまま）と、捨てた組を返す
export function removePairs(hand) {
    const rest = [];
    const pairs = [];
    hand.forEach(card => {
        const i = rest.findIndex(c => isPair(c, card));
        if (i >= 0) pairs.push([rest.splice(i, 1)[0], card]);
        else rest.push(card);
    });
    return { rest, pairs };
}

// 引く場所の3つの区分（左・真ん中・右）。引く場所の癖を数えるのに使う
export function bucketOf(index, count) {
    if (count < 3) return index === 0 ? 0 : index === count - 1 ? 2 : 1;
    return Math.min(2, Math.floor(index * 3 / count));
}

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, mode, jokers }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        const mode = normalizeMode(options.mode);
        this.options = { seed, mode, jokers: mode === 'baba' ? normalizeJokers(options.jokers) : 1 };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        this.mode = this.options.mode;
        this.random = createRandom(seed);
        const count = players.length;
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, hand: []
        }));
        this.phase = 'play';         // play：引く / end：終わり
        this.turn = null;            // 引く人
        this.raised = this.players.map(() => null);   // 上に飛び出させた札の場所
        this.dirty = this.players.map(() => true);    // 手札が変わってから、まだ並べ方を決めていない（CPU が並べ直す合図）
        this.finished = [];          // あがった順の席
        this.loser = null;           // 負けた人の1人目（いなければ null）
        this.losers = [];            // 負けた人の全員（ジョーカーが2枚のときは2人のこともある）
        this.winners = [];
        this.hidden = null;          // ジジ抜きで伏せて抜いた札（終わるまで、だれにも見せない）
        this.discards = [];          // 捨てた組 [[札, 札], …]
        // 引く場所の癖（だれからも見える）：区分ごとの回数と、飛び出した札があったとき・それを引いたときの回数
        this.habits = this.players.map(() => ({ buckets: [0, 0, 0], offered: 0, taken: 0 }));
        this.known = this.players.map(() => this.players.map(() => []));
        this.loose = this.players.map(() => this.players.map(() => []));
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;     // 上限で前から捨てた行の数
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
        this.deal(count);
    }

    isOver() {
        return this.phase === 'end';
    }

    // まだ札を持っている席
    active() {
        return this.players.filter(p => p.hand.length > 0).map(p => p.id);
    }

    // 手番の人が引く相手（1つ前の、まだ札を持っている席）
    target(turn = this.turn) {
        if (turn === null) return null;
        const count = this.players.length;
        for (let step = 1; step < count; step++) {
            const seat = (turn - step + count) % count;
            if (this.players[seat].hand.length > 0) return seat;
        }
        return null;
    }

    // seat の次に引く人（次の、まだ札を持っている席）
    nextActive(seat) {
        const count = this.players.length;
        for (let step = 1; step <= count; step++) {
            const next = (seat + step) % count;
            if (this.players[next].hand.length > 0 && next !== seat) return next;
        }
        return null;
    }

    // 今操作が必要な人（並べ替えはいつでもできるので、ここには入れない）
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
        const handler = { draw: this.draw, arrange: this.arrange }[command.type];
        if (!handler.call(this, playerId, command)) return false;
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = Array.isArray(command[key]) ? [...command[key]] : command[key] ?? null; });
        this.commands.push({ playerId, command: recorded });
        return true;
    }

    // { type: 'draw', index }：手番の人が、前の人の手札の index 番目を引く
    draw(seat, { index }) {
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        const from = this.target();
        const source = this.players[from].hand;
        if (!Number.isInteger(index) || index < 0 || index >= source.length) return this.fail('その札はありません');
        const me = this.players[seat];
        const card = source[index];
        const count = source.length;

        // 引く場所の癖を数える
        const habit = this.habits[seat];
        habit.buckets[bucketOf(index, count)]++;
        if (this.raised[from] !== null && count > 1) {
            habit.offered++;
            if (this.raised[from] === index) habit.taken++;
        }

        // 引いた人と引かれた人は札を知っている。ほかの人は、その場所の札を追えていたときだけ
        const knew = this.players.map((_, v) => v === seat || v === from || this.known[v][from][index] === card);
        this.removeAt(from, index);
        const partnerAt = me.hand.findIndex(c => isPair(c, card));
        let pair = null;
        if (partnerAt >= 0) {
            // そろった2枚は表にして捨てるので、全員が知る
            const partner = me.hand[partnerAt];
            this.removeAt(seat, partnerAt);
            pair = [partner, card];
            this.discards.push(pair);
            this.players.forEach((_, v) => {
                this.loose[v][from] = this.loose[v][from].filter(c => c !== card);
                this.loose[v][seat] = this.loose[v][seat].filter(c => c !== partner);
            });
        } else {
            me.hand.push(card);
            this.players.forEach((_, v) => {
                this.known[v][seat].push(knew[v] ? card : null);
                // 引かれた札が分からない人は、場所の分からない札のどれが動いたのかも分からなくなる
                this.loose[v][from] = knew[v] ? this.loose[v][from].filter(c => c !== card) : [];
            });
        }
        this.dirty[seat] = true;

        const out = [from, seat].filter(id => this.players[id].hand.length === 0);
        out.forEach(id => this.finished.push(id));
        const names = this.players.map(p => p.name);
        this.log(pair ? `${names[seat]}が${names[from]}から引いて、${rankText(card)}をそろえた` : `${names[seat]}が${names[from]}から1枚引いた`);
        out.forEach(id => this.log(`${names[id]}があがり（${this.finished.indexOf(id) + 1}位）`));

        const rest = this.active();
        const over = this.settled();
        this.turn = over ? null : this.nextActive(seat);
        this.emit({ type: 'draw', seat, from, index, card, pair, partnerAt: pair ? partnerAt : null, out });
        if (over) this.endGame(rest);
        return true;
    }

    // { type: 'arrange', order, raised }：自分の手札を並べ替える（order は今の場所の並び）。raised は飛び出させる札の、並べ替えたあとの場所（なければ null）
    arrange(seat, { order, raised = null }) {
        const hand = this.players[seat].hand;
        if (hand.length === 0) return this.fail('手札がありません');
        if (!Array.isArray(order) || order.length !== hand.length) return this.fail('並べ方が正しくありません');
        const seen = new Set(order);
        if (seen.size !== hand.length || order.some(i => !Number.isInteger(i) || i < 0 || i >= hand.length)) return this.fail('並べ方が正しくありません');
        if (raised !== null && (!Number.isInteger(raised) || raised < 0 || raised >= hand.length)) return this.fail('飛び出させる札が正しくありません');
        const moved = order.some((from, to) => from !== to);
        const lifted = this.raised[seat] !== raised;
        if (moved) {
            this.players[seat].hand = order.map(i => hand[i]);
            // ほかの人は、場所を追えなくなる（持っていることだけは覚えている）
            this.players.forEach((_, v) => {
                if (v === seat) return;
                const kept = this.known[v][seat].filter(c => c !== null);
                this.loose[v][seat] = [...new Set([...this.loose[v][seat], ...kept])];
                this.known[v][seat] = hand.map(() => null);
            });
        }
        this.raised[seat] = raised;
        this.dirty[seat] = false;
        if (moved || lifted) this.emit({ type: 'arrange', seat, moved });
        return true;
    }

    // ---- 進行 ----

    // 終わりか：札を持つ人が1人以下か、残りがジョーカーだけ
    settled() {
        const rest = this.active();
        return rest.length <= 1 || rest.every(id => this.players[id].hand.every(isJoker));
    }

    deal(count) {
        const deck = [...DECK];
        if (this.mode === 'baba') deck.push(...[JOKER, JOKER2].slice(0, this.options.jokers));
        shuffle(deck, this.random);
        if (this.mode === 'jiji') this.hidden = deck.pop();
        deck.forEach((card, i) => this.players[i % count].hand.push(card));
        this.emit({ type: 'deal' });
        const pairs = this.players.map(p => {
            const result = removePairs(p.hand);
            p.hand = result.rest;
            this.discards.push(...result.pairs);
            return result.pairs;
        });
        this.players.forEach(p => this.players.forEach((_, v) => { this.known[v][p.id] = p.hand.map(() => null); }));
        // 配られた札が全部そろった人は、そのままあがり
        this.players.filter(p => p.hand.length === 0).forEach(p => this.finished.push(p.id));
        const rest = this.active();
        const first = rest[Math.floor(this.random() * rest.length)] ?? null;
        const over = this.settled();
        this.turn = over ? null : first;
        this.log(`${MODES[this.mode]}を始めます`);
        this.emit({ type: 'discard', pairs });
        if (over) this.endGame(rest);
    }

    // losers：札が残った席
    endGame(losers) {
        this.phase = 'end';
        this.turn = null;
        this.losers = [...losers];
        this.loser = losers[0] ?? null;
        const loser = this.loser;
        this.winners = [...this.finished];
        const last = loser === null ? null : this.players[loser].hand[0] ?? null;
        this.emit({ type: 'end', loser, losers: [...losers], order: [...this.finished], last, hidden: this.hidden });
        if (loser !== null) this.log(`${losers.map(id => this.players[id].name).join('と')}に${this.mode === 'jiji' ? 'ジジ' : 'ババ'}が残りました`);
    }

    // ---- 道具 ----

    // seat の手札の index 番目を抜く（知っていることと、飛び出した札の場所も一緒に詰める）
    removeAt(seat, index) {
        this.players[seat].hand.splice(index, 1);
        this.players.forEach((_, v) => this.known[v][seat].splice(index, 1));
        const raised = this.raised[seat];
        if (raised === index) this.raised[seat] = null;
        else if (raised !== null && raised > index) this.raised[seat] = raised - 1;
    }

    // 全員に見せてよい状態（イベントに付けて、画面がその時点の様子を描けるようにする）
    publicState() {
        return {
            phase: this.phase,
            mode: this.mode,
            turn: this.turn,
            target: this.phase === 'play' ? this.target() : null,
            pairCount: this.discards.length,
            lastPair: this.discards.at(-1) ?? null,
            finished: [...this.finished],
            loser: this.loser,
            losers: [...this.losers],
            jokers: this.options.jokers,
            players: this.players.map(p => ({
                id: p.id, name: p.name, isCPU: p.isCPU, count: p.hand.length, raised: this.raised[p.id],
                place: this.finished.includes(p.id) ? this.finished.indexOf(p.id) + 1 : null,
                habit: { buckets: [...this.habits[p.id].buckets], offered: this.habits[p.id].offered, taken: this.habits[p.id].taken }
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
export function rankText(card) {
    if (isJoker(card)) return 'ジョーカー';
    return rankOf(card) === 'T' ? '10' : rankOf(card);
}
