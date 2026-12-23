/**
 * ゴーストップ（花闘。2人用）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方はシードから決まる）
 *
 * ルール
 * - 2人。48枚から、手札10枚ずつ・場8枚を配り、残り20枚が山
 * - 手番：手札を1枚出す。場に同じ月の札があれば合わせて取り、なければ場に置く。続けて山から1枚めくり、同じようにする
 *   - 同じ月の札が場に2枚あるときは、取る1枚を選ぶ。3枚あるときは、4枚まとめて取る
 * - 取った札の役の点が「上がり点」以上になったら（ゴーのあとは、その点より増えたら）、「ゴー」で続けるか、「ストップ」で上がるかを選ぶ
 *   - 手札がもうなければ、そのまま上がる
 * - 上がった人の点：役の合計 + ゴーの加点（1回 +1、2回 +2）。ゴー3回目からは倍々（3回 ×2、4回 ×4…）
 *   さらに、光バク・ピバク・ゴーバクが成り立てば、それぞれ2倍
 * - どちらも上がらずに手札がなくなったら、ゴーをした人がいればその人の上がり（2人ともゴーなら点の高いほう）。いなければ流れ
 * - 特別な出来事：ポク・タジャク・ッサル（下の「決めたこと」）
 * - 1局ごとに勝ち負けを数え、先に過半数の局を取った人の勝ち（1局・3局・5局）。流れた局は数えず、やり直す
 *
 * 決めたこと
 * - 最初の親はシードで決める。次の親は上がった人。流れなら親はそのまま
 * - 場に同じ月が4枚並んだら、配り直す
 * - ポク：手札を出して場の1枚と合うのに、山からめくった札も同じ月。3枚が場に残り、その手番は何も取れない
 *   あとでその4枚を取った人は、相手のカス1枚をもらう（ポクを出した本人が取ったら2枚）
 * - タジャク：場に同じ月が2枚あるとき、出した札と山の札の両方がその月で、4枚とも取る。相手のカス1枚をもらう
 * - ッサル：手番の終わりに場の札が1枚もなくなったら、相手のカス1枚をもらう
 * - もらうカスは、相手が取った札の中の一番安いカス（なければもらえない）
 * - ゴーバクは、ゴーをした人が、相手に先に上がられたとき。光バクは、上がった人が光の役で、相手に光が0枚のとき。
 *   ピバクは、上がった人にカスの役があり、相手のカスが1〜5枚のとき
 */

import { createRandom, createSeed, shuffle } from './random.js';
import { DECK, isCard, monthOf, cardName, sortCards, CARDS } from './cards.js';
import { analyze, settle, THRESHOLDS, DEFAULT_THRESHOLD, BAK_NAMES } from './yaku.js';

export const PLAYERS = 2;
export const HAND_SIZE = 10;
export const FIELD_SIZE = 8;
export const ROUND_CHOICES = [1, 3, 5];
export const EXTRA_HANDS = 4; // 流れが続いても、局数に足してこの数までで打ち切る
const MAX_LOGS = 200;
const MAX_EVENTS = 80;
// 操作の種類ごとに、記録する項目。go は ゴー（call: true）かストップ（call: false）
export const COMMAND_FIELDS = { play: ['card', 'target'], pick: ['target'], go: ['call'] };

export const SPECIAL_NAMES = { ppeok: 'ポク', ppeokTake: 'ポクを取った', ttadak: 'タジャク', ssul: 'ッサル' };

// 設定を、決まった形に直す（知らない値は既定に）
export function normalizeOptions(options = {}) {
    const rounds = ROUND_CHOICES.includes(Number(options.rounds)) ? Number(options.rounds) : 3;
    const threshold = THRESHOLDS.includes(Number(options.threshold)) ? Number(options.threshold) : DEFAULT_THRESHOLD;
    return { seed: (options.seed ?? createSeed()) >>> 0, rounds, threshold };
}

export const winsNeeded = (rounds) => Math.floor(rounds / 2) + 1;
export const matchesOn = (field, card) => field.filter(other => monthOf(other) === monthOf(card));

export default class Game {
    // players: [{ name, isCPU }]。options: { seed, rounds, threshold }
    constructor(players, options = {}) {
        if (players.length !== PLAYERS) throw new Error('2人で遊びます');
        this.options = normalizeOptions(options);
        this.random = createRandom(this.options.seed);
        this.players = players.map((p, id) => ({ id, name: p.name, isCPU: Boolean(p.isCPU), hand: [], captured: [], score: 0, wins: 0, go: 0 }));
        this.round = 0;
        this.dealer = this.random() < 0.5 ? 0 : 1;
        this.turn = this.dealer;
        this.phase = 'play';
        this.field = [];
        this.stock = [];
        this.pending = null;     // めくった札で、取る札を選ぶのを待っている：{ card, targets }
        this.baseline = [0, 0];  // 最後に「ゴー」を選んだときの役の点
        this.stacks = {};        // ポクで3枚そろった月 → ポクを出した席
        this.ctx = null;         // この手番の出来事：{ seat, card, pair, ppeok }
        this.bonuses = [];
        this.winners = [];
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;     // 上限で前から捨てた行の数
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
        this.startRound();
    }

    isOver() {
        return this.phase === 'end';
    }

    // 今操作する人
    actors() {
        return this.isOver() ? [] : [this.turn];
    }

    // seat が今できる操作の一覧
    legalFor(seat) {
        if (this.isOver() || seat !== this.turn) return [];
        if (this.phase === 'play') {
            return this.players[seat].hand.flatMap(card => {
                const matches = matchesOn(this.field, card);
                return matches.length === 2 ? matches.map(target => ({ type: 'play', card, target })) : [{ type: 'play', card, target: null }];
            });
        }
        if (this.phase === 'pick') return this.pending.targets.map(target => ({ type: 'pick', target }));
        if (this.phase === 'go') return [{ type: 'go', call: true }, { type: 'go', call: false }];
        return [];
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.isOver()) return this.fail('ゲームは終わっています');
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (playerId !== this.turn) return this.fail('相手の番です');
        if (command.type !== this.phase) return this.fail('今はその操作はできません');
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = command[key] ?? null; });
        const reason = this.check(playerId, recorded);
        if (reason) return this.fail(reason);
        this.commands.push({ seat: playerId, command: recorded });
        this[recorded.type](playerId, recorded);
        return true;
    }

    // 通らない操作なら理由を返す（状態は変えない）
    check(seat, command) {
        if (command.type === 'play') {
            if (!isCard(command.card) || !this.players[seat].hand.includes(command.card)) return 'その札は手札にありません';
            const matches = matchesOn(this.field, command.card);
            if (matches.length === 2 && !matches.includes(command.target)) return '取る札を選んでください';
            if (matches.length !== 2) command.target = null;
            return null;
        }
        if (command.type === 'pick') return this.pending.targets.includes(command.target) ? null : '取る札を選んでください';
        return typeof command.call === 'boolean' ? null : '今はその操作はできません';
    }

    // ---- 操作 ----

    play(seat, { card, target }) {
        const player = this.players[seat];
        player.hand = player.hand.filter(c => c !== card);
        const matches = matchesOn(this.field, card);
        const top = this.stock.at(-1);
        this.ctx = { seat, card, pair: matches.length === 2, ppeok: false };
        this.bonuses = [];
        let took = [];
        if (matches.length === 1 && top !== undefined && monthOf(top) === monthOf(card)) {
            // ポク：合う札があるのに、山の札も同じ月。3枚が場に残る
            this.field.push(card);
            this.ctx.ppeok = true;
        } else {
            took = this.capture(seat, card, target);
        }
        this.emit({ type: 'play', seat, card, took });
        this.log(`${player.name}：${cardName(card)}を出し、${took.length ? `${took.map(cardName).join('・')}を取った` : '場に置いた'}`);
        this.flushBonuses(seat);
        this.flip(seat);
    }

    // 山から1枚めくる。同じ月が場に2枚あれば、選ぶのを待つ
    flip(seat) {
        if (this.stock.length === 0) return this.finishTurn(seat);
        const card = this.stock.pop();
        const matches = matchesOn(this.field, card);
        if (this.ctx.ppeok && monthOf(card) === monthOf(this.ctx.card)) {
            this.field.push(card);
            this.stacks[monthOf(card)] = seat;
            this.emit({ type: 'draw', seat, card, took: [], waiting: false });
            this.logDraw(seat, card, []);
            this.bonuses.push({ kind: 'ppeok', n: 0 });
            return this.finishTurn(seat);
        }
        if (matches.length === 2) {
            this.pending = { card, targets: matches };
            this.phase = 'pick';
            this.emit({ type: 'draw', seat, card, took: [], waiting: true });
            return;
        }
        const took = this.capture(seat, card, null);
        if (this.ctx.pair && matches.length === 1 && monthOf(card) === monthOf(this.ctx.card)) this.bonuses.push({ kind: 'ttadak', n: 1 });
        this.emit({ type: 'draw', seat, card, took, waiting: false });
        this.logDraw(seat, card, took);
        this.finishTurn(seat);
    }

    pick(seat, { target }) {
        const { card } = this.pending;
        this.pending = null;
        const took = this.capture(seat, card, target);
        this.emit({ type: 'take', seat, card, took });
        this.logDraw(seat, card, took);
        this.finishTurn(seat);
    }

    go(seat, { call }) {
        const player = this.players[seat];
        if (!call) return this.finishRound({ winner: seat, reason: 'stop' });
        player.go++;
        this.baseline[seat] = this.baseOf(seat);
        this.emit({ type: 'go', seat, count: player.go });
        this.log(`${player.name}：${player.go}ゴー`);
        this.nextTurn(seat);
    }

    // ---- 進行 ----

    // 札を場に合わせる。取った場の札を返す（取れなければ場に置いて、空の配列）
    capture(seat, card, target) {
        const matches = matchesOn(this.field, card);
        if (matches.length === 0) {
            this.field.push(card);
            return [];
        }
        const took = matches.length === 2 ? [target] : matches;
        this.field = this.field.filter(c => !took.includes(c));
        this.players[seat].captured.push(card, ...took);
        const month = monthOf(card);
        if (matches.length === 3 && Object.hasOwn(this.stacks, month)) {
            this.bonuses.push({ kind: 'ppeokTake', n: this.stacks[month] === seat ? 2 : 1 });
            delete this.stacks[month];
        }
        return took;
    }

    // 相手のカスを1枚もらう（一番安いカスから）。もらった札を返す
    steal(seat) {
        const from = this.players[1 - seat];
        const candidates = from.captured.filter(id => CARDS[id].kind === 'kasu').sort((a, b) => CARDS[a].pi - CARDS[b].pi || a - b);
        if (candidates.length === 0) return null;
        const [card] = candidates;
        from.captured = from.captured.filter(id => id !== card);
        this.players[seat].captured.push(card);
        return card;
    }

    // この手番で起きた特別な出来事を、順に知らせる
    flushBonuses(seat) {
        const list = this.bonuses;
        this.bonuses = [];
        for (const { kind, n } of list) {
            const stolen = [];
            for (let i = 0; i < n; i++) {
                const card = this.steal(seat);
                if (card !== null) stolen.push(card);
            }
            this.emit({ type: 'special', seat, kind, stolen });
            this.log(`${this.players[seat].name}：${SPECIAL_NAMES[kind]}${stolen.length ? `（相手のカス${stolen.length}枚をもらった）` : ''}`);
        }
    }

    // めくった札まで終わったあと：ッサルを確かめ、役ができたかを見る
    finishTurn(seat) {
        if (this.field.length === 0) this.bonuses.push({ kind: 'ssul', n: 1 });
        this.flushBonuses(seat);
        this.afterTurn(seat);
    }

    baseOf(seat) {
        return analyze(this.players[seat].captured).base;
    }

    // 手番の終わり：上がり点に届き、前のゴーより点が増えていたら、ゴーかストップかを選ぶ
    afterTurn(seat) {
        const player = this.players[seat];
        const base = this.baseOf(seat);
        if (base >= this.options.threshold && base > this.baseline[seat]) {
            const { yaku } = analyze(player.captured);
            this.emit({ type: 'yaku', seat, yaku, base });
            this.log(`${player.name}に役：${yaku.map(y => `${y.name}（${y.points}点）`).join('・')}`);
            if (player.hand.length === 0) return this.finishRound({ winner: seat, reason: 'stop' });
            this.phase = 'go';
            return;
        }
        this.nextTurn(seat);
    }

    nextTurn(seat) {
        const other = 1 - seat;
        if (this.players[other].hand.length === 0) return this.finishExhausted();
        this.turn = other;
        this.phase = 'play';
    }

    // 手札がなくなった：ゴーをした人の上がり。2人ともなら点の高いほう。いなければ流れ
    finishExhausted() {
        const goers = this.players.filter(p => p.go > 0);
        if (goers.length === 1) return this.finishRound({ winner: goers[0].id, reason: 'exhaust' });
        if (goers.length === 2) {
            const [a, b] = [this.baseOf(0), this.baseOf(1)];
            if (a !== b) return this.finishRound({ winner: a > b ? 0 : 1, reason: 'exhaust' });
        }
        this.finishRound({ winner: null, reason: 'nagari' });
    }

    startRound() {
        this.round++;
        let deck;
        do {
            deck = shuffle([...DECK], this.random);
        } while ([...new Set(deck.slice(0, FIELD_SIZE).map(monthOf))].some(month => deck.slice(0, FIELD_SIZE).filter(c => monthOf(c) === month).length === 4));
        this.field = deck.slice(0, FIELD_SIZE);
        this.players.forEach((p, i) => {
            p.hand = sortCards(deck.slice(FIELD_SIZE + i * HAND_SIZE, FIELD_SIZE + (i + 1) * HAND_SIZE));
            p.captured = [];
            p.go = 0;
        });
        this.stock = deck.slice(FIELD_SIZE + PLAYERS * HAND_SIZE);
        this.baseline = [0, 0];
        this.stacks = {};
        this.pending = null;
        this.ctx = null;
        this.bonuses = [];
        this.turn = this.dealer;
        this.phase = 'play';
        this.emit({ type: 'deal', round: this.round, dealer: this.dealer });
        this.log(`第${this.round}局。親は${this.players[this.dealer].name}`);
    }

    finishRound({ winner, reason }) {
        const added = [0, 0];
        let detail = { yaku: [], base: 0, goBonus: 0, goMult: 1, baks: [], mult: 1, points: 0, go: 0 };
        if (winner !== null) {
            const loser = 1 - winner;
            detail = { ...settle(this.players[winner].captured, this.players[loser].captured, this.players[winner].go, this.players[loser].go), go: this.players[winner].go };
            added[winner] = detail.points;
            this.players[winner].score += detail.points;
            this.players[winner].wins++;
            this.dealer = winner;
        }
        const names = this.players.map(p => p.name);
        if (winner === null) this.log('流れ（どちらも上がらなかった）。この局は数えず、やり直す');
        else this.log(`${names[winner]}の${reason === 'stop' ? 'ストップ' : '上がり'}：${detail.points}点${detail.baks.length ? `（${detail.baks.map(b => BAK_NAMES[b]).join('・')}）` : ''}`);
        this.phase = 'roundEnd';
        this.emit({ type: 'roundEnd', round: this.round, winner, reason, ...detail, added, scores: this.players.map(p => p.score), wins: this.players.map(p => p.wins) });
        if (winner === null) this.round--; // 流れた局は数えない（打ち切りは、やり直しの回数で見る）
        this.redeals = (this.redeals ?? 0) + (winner === null ? 1 : 0);
        const done = this.players.some(p => p.wins >= winsNeeded(this.options.rounds)) || this.redeals >= EXTRA_HANDS;
        if (done) return this.endGame();
        this.startRound();
    }

    endGame() {
        this.phase = 'end';
        const key = (p) => [p.wins, p.score];
        const [a, b] = this.players.map(key);
        const cmp = a[0] - b[0] || a[1] - b[1];
        this.winners = cmp === 0 ? this.players.map(p => p.id) : [cmp > 0 ? 0 : 1];
        this.log(this.winners.length > 1 ? '引き分け' : `${this.players[this.winners[0]].name}の勝ち`);
        this.emit({ type: 'end', scores: this.players.map(p => p.score), wins: this.players.map(p => p.wins), winners: [...this.winners] });
    }

    // ---- 見せる状態・記録 ----

    // 全員に見せてよい状態（手札と山の中身は入れない）
    publicState() {
        return {
            round: this.round,
            rounds: this.options.rounds,
            threshold: this.options.threshold,
            phase: this.phase,
            turn: this.turn,
            dealer: this.dealer,
            field: [...this.field],
            stacks: { ...this.stacks },
            stockCount: this.stock.length,
            pending: this.pending ? { card: this.pending.card, targets: [...this.pending.targets] } : null,
            players: this.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU, handCount: p.hand.length, captured: [...p.captured], score: p.score, wins: p.wins, go: p.go }))
        };
    }

    // イベントには、その時点の見せてよい状態と、各自の手札（ビューで本人の分だけにする）を付ける
    emit(event) {
        this.events.push({ seq: ++this.eventSeq, ...event, hands: this.players.map(p => [...p.hand]), state: this.publicState() });
        if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS);
    }

    logDraw(seat, card, took) {
        this.log(`${this.players[seat].name}：山から${cardName(card)}。${took.length ? `${took.map(cardName).join('・')}を取った` : '場に置いた'}`);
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

    persist() {
        return {
            players: this.players.map(p => ({ name: p.name, isCPU: p.isCPU })),
            options: { ...this.options },
            commands: this.commands.map(entry => ({ seat: entry.seat, command: { ...entry.command } }))
        };
    }

    static replay(players, options, commands) {
        const game = new Game(players, options);
        commands.forEach((entry, index) => {
            if (!game.applyCommand(entry.seat, entry.command)) {
                throw new Error(`操作 ${index} を再現できませんでした: ${game.lastError}`);
            }
        });
        return game;
    }
}
