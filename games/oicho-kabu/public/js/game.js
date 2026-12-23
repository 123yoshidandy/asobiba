/**
 * おいちょかぶのゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（山札の並びはシードから決まる）
 *
 * カードは「数字＋スート」の文字列（例：'7S'・'10H'・'1D'）。数字は 1〜10、スートは S♠・H♥・D♦・C♣。全40枚
 * 席は 0 から。1ラウンドに親が1人（ラウンドごとに席の順に回る）、ほかは子
 *
 * ルール
 * - 2〜6人。ラウンドごとに、親と子が1対1で勝負する（子どうしは競わない）。賭け金の代わりに、ポイントを動かす
 * - 全員に2枚ずつ配る。自分の札は自分にだけ見える（ほかの席の札は、勝負のときまで伏せたまま）
 * - 札の数字を足して、下1桁が手の強さ（0〜9）。0 は「ブタ」、8 は「オイチョ」、9 は「カブ」で最高
 * - 子が全員同時に進める：もう1枚引く（ヒット。3枚まで）か、勝負する（スタンド）。子が終えたら、親が同じように進める
 *   最初の2枚で 8 か 9（オイチョ・カブ）か、ピンゾロのときは、そのまま勝負（引けない）。3枚になったら、そこで終わり
 * - 特別な手は2つだけ：
 *   - ピンゾロ：最初の2枚が 1 と 1。アラシ以外には負けない（引けない）
 *   - アラシ：3枚とも同じ数字（2〜10。1 のアラシは、1・1 でピンゾロになるので出ない）。いちばん強い
 *   強さの順：アラシ ＞ ピンゾロ ＞ 9 ＞ 8 ＞ … ＞ 1 ＞ 0（ブタ）。同じ強さは、親の勝ち
 * - 子は、親より強ければ勝ち（子が +1・親が −1）、同じか弱ければ負け（子が −1・親が +1）
 *   勝ったほうの手がピンゾロなら 2倍、アラシなら 3倍。親の増減は、子全員との合計
 * - 回数（5・10・20）を終えたとき、ポイントの合計がいちばん多い席が勝ち（同じなら、同じ順位の引き分け）
 *
 * 時間（オンライン対戦）：手の選択・次へ、には時間があり、切れたら自動で進む
 *   手はスタンド。端末から時刻は送らせず、サーバーが付けた t（始まりからの経過ミリ秒）を記録して再現する
 *
 * 公式のルールの揺れは、次のように決めた
 * - 花札の「クッピン」「シッピン」などの役は入れない。ピンゾロとアラシだけ
 * - 山札は、残りが配る枚数（人数×3）を下回ったら、ラウンドの初めにシャッフルし直す（出た札の記録も消える）
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;
export const ROUND_COUNTS = [5, 10, 20];
export const DEFAULT_ROUNDS = 10;
// 時間（ミリ秒）。オンライン対戦のサーバーだけが使う
export const TIME_LIMITS = { play: 30000, result: 15000 };
export const SUITS = ['S', 'H', 'D', 'C'];
export const RANKS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
export const DECK = SUITS.flatMap(s => RANKS.map(r => `${r}${s}`));
export const MAX_CARDS = 3;
// 強さ：0〜9 は下1桁そのもの、ピンゾロ・アラシは別に持つ
export const PINZORO = 10;
export const ARASHI = 11;
const MAX_LOGS = 200;
const MAX_EVENTS = 80;
// 操作の種類ごとに、記録する項目（timeup はサーバーだけが記録する）
export const COMMAND_FIELDS = { hit: [], stand: [], next: [], timeup: [] };
export const CLIENT_COMMANDS = ['hit', 'stand', 'next'];

export const rankOf = (card) => parseInt(card, 10);
export const suitOf = (card) => card.at(-1);
export const isCard = (card) => typeof card === 'string' && DECK.includes(card);

// 手の判定：{ kind: 'normal'|'pinzoro'|'arashi', digit: 下1桁, strength: 強さ }
export function evaluate(cards) {
    const ranks = cards.map(rankOf);
    const digit = ranks.reduce((sum, r) => sum + r, 0) % 10;
    if (ranks.length === 2 && ranks[0] === 1 && ranks[1] === 1) return { kind: 'pinzoro', digit, strength: PINZORO };
    if (ranks.length === 3 && ranks.every(r => r === ranks[0])) return { kind: 'arashi', digit, strength: ARASHI };
    return { kind: 'normal', digit, strength: digit };
}

// 引けない手（最初の2枚が 8・9・ピンゾロ、または3枚）
export function mustStand(cards) {
    if (cards.length >= MAX_CARDS) return true;
    const { kind, digit } = evaluate(cards);
    return kind === 'pinzoro' || digit >= 8;
}

// 手の名前（画面とログに出す）
export function handName(cards) {
    const { kind, digit } = evaluate(cards);
    if (kind === 'pinzoro') return 'ピンゾロ';
    if (kind === 'arashi') return 'アラシ';
    return digit === 0 ? 'ブタ' : digit === 8 ? 'オイチョ' : digit === 9 ? 'カブ' : String(digit);
}

// 勝ったときの倍率（強さから）
export const multiplierOf = (strength) => (strength === ARASHI ? 3 : strength === PINZORO ? 2 : 1);

// 子の手が親の手に勝つか（同じ強さは親の勝ち）
export const childWins = (childCards, parentCards) => evaluate(childCards).strength > evaluate(parentCards).strength;

const clampInt = (value, fallback, min, max) => (Number.isInteger(value) && value >= min && value <= max ? value : fallback);

const SUIT_MARKS = { S: '♠', H: '♥', D: '♦', C: '♣' };
// ログに書く札の名前（♠10 など）
export const cardText = (card) => `${SUIT_MARKS[suitOf(card)]}${rankOf(card)}`;

export default class Game {
    // players: [{ name, isCPU, human? }]、options: { seed, rounds, level }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = {
            seed,
            rounds: ROUND_COUNTS.includes(options.rounds) ? options.rounds : clampInt(options.rounds, DEFAULT_ROUNDS, 1, 1000000)
        };
        if (options.level !== undefined) this.options.level = String(options.level); // CPU の強さ（オンライン対戦で、部屋の設定を残す）
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU,
            human: p.human ?? !p.isCPU,      // 最初から人間の席（途中で CPU に替わっても変わらない）
            total: 0,                        // ポイントの合計
            cards: [], done: false, ready: false,
            outcome: null,                   // 勝負のあと：win・lose（親は、増えたら win・減ったら lose・同じなら even）
            delta: 0                         // そのラウンドの増減
        }));
        this.deck = [];
        this.seen = [];              // 山札をシャッフルしてから、勝負で開いた札（全員に見える）
        this.revealed = false;       // 勝負で全員の札を開いたか
        this.parent = 0;             // 親の席
        this.parentTurn = false;     // 子が終えて、親の番になったか
        this.phase = 'play';         // play：手の選択 / result：ラウンドの結果 / end：終わり
        this.round = 0;
        this.clock = 0;              // 最後に受け付けた操作の時刻（始まりからのミリ秒。サーバーが付ける）
        this.phaseSince = 0;         // いまの段階が始まった時刻
        this.winners = [];
        this.result = null;
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;     // 上限で前から捨てた行の数
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
        this.quiet = false;          // true なら、演出用のイベントとログを作らない（CPU 同士の多数回の試合用）
        this.newDeck();
        this.startRound();
    }

    isOver() {
        return this.phase === 'end';
    }

    children() {
        return this.players.filter(p => p.id !== this.parent);
    }

    // seat が今できること
    legalFor(seat) {
        const none = { hit: false, stand: false, next: false };
        const player = this.players[seat];
        if (!player || this.phase === 'end') return none;
        if (this.phase === 'result') return { ...none, next: !player.ready };
        const turn = player.id === this.parent ? this.parentTurn : true;
        if (!turn || player.done) return none;
        return { ...none, hit: player.cards.length < MAX_CARDS, stand: true };
    }

    // 今、その席の操作が必要か（手の途中・次へを押す前）
    needsAction(seat) {
        const legal = this.legalFor(seat);
        return legal.hit || legal.stand || legal.next;
    }

    // 今操作が必要な席
    actors() {
        return this.players.filter(p => this.needsAction(p.id)).map(p => p.id);
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）
    // t：サーバーが付ける、始まりからの経過ミリ秒（段階が始まった時刻に使う）
    applyCommand(playerId, command, t) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        const before = this.clock;
        if (Number.isFinite(t)) this.clock = Math.max(this.clock, t);
        let ok;
        if (command.type === 'timeup') {
            ok = playerId === null ? this.timeup() : this.fail('今はその操作はできません');
        } else if (!this.players[playerId]) {
            ok = this.fail('参加していません');
        } else {
            const handler = { hit: this.hit, stand: this.stand, next: this.next }[command.type];
            ok = handler.call(this, playerId);
        }
        if (!ok) {
            this.clock = before;
            return false;
        }
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = command[key]; });
        const entry = { playerId, command: recorded };
        if (Number.isFinite(t)) entry.t = t;
        this.commands.push(entry);
        return true;
    }

    // { type: 'hit' }：もう1枚引く
    hit(seat) {
        if (!this.canPlay(seat)) return false;
        const player = this.players[seat];
        if (player.cards.length >= MAX_CARDS) return this.fail('引けるのは3枚までです');
        const card = this.draw();
        player.cards.push(card);
        this.emit({ type: 'hit', seat, card });
        this.log(`${player.name}：もう1枚引きました`);
        if (mustStand(player.cards)) player.done = true;
        this.advance();
        return true;
    }

    // { type: 'stand' }：勝負する
    stand(seat) {
        if (!this.canPlay(seat)) return false;
        const player = this.players[seat];
        player.done = true;
        this.emit({ type: 'stand', seat });
        this.log(`${player.name}：勝負`);
        this.advance();
        return true;
    }

    // { type: 'next' }：結果を見終わった
    next(seat) {
        const player = this.players[seat];
        if (this.phase !== 'result') return this.fail('今は進められません');
        if (player.ready) return this.fail('もう進めています');
        player.ready = true;
        this.checkReady();
        return true;
    }

    // 時間切れ：選んでいない席は、勝負。次へを押していない席は、次へ
    timeup() {
        if (this.phase === 'play') {
            const waiting = this.actors();
            if (waiting.length === 0) return false;
            this.emit({ type: 'timeup' });
            this.log('時間切れ：選んでいない席は、勝負');
            waiting.forEach(seat => { this.players[seat].done = true; });
            this.advance();
            return true;
        }
        if (this.phase === 'result') {
            const waiting = this.players.filter(p => !p.ready);
            if (waiting.length === 0) return false;
            waiting.forEach(p => { p.ready = true; });
            this.checkReady();
            return true;
        }
        return false;
    }

    // ---- 進行 ----

    // 手を選べる席か（選べなければ失敗にする）
    canPlay(seat) {
        if (this.phase !== 'play') return this.fail('今は選べません');
        const player = this.players[seat];
        if (player.done) return this.fail('あなたの手は終わっています');
        if (seat === this.parent && !this.parentTurn) return this.fail('親は、子が選び終えてからです');
        return true;
    }

    newDeck() {
        this.deck = shuffle([...DECK], this.random);
        this.seen = [];
        this.emit({ type: 'shuffle' });
        this.log('山札をシャッフルしました');
    }

    draw() {
        // ラウンドの途中で尽きることはない（初めに人数×3枚あるか確かめる）が、念のため
        if (this.deck.length === 0) this.newDeck();
        return this.deck.pop();
    }

    startRound() {
        if (this.round > 0 && this.deck.length < this.players.length * MAX_CARDS) this.newDeck();
        this.round++;
        this.parent = (this.round - 1) % this.players.length;
        this.parentTurn = false;
        this.revealed = false;
        this.players.forEach(p => {
            p.cards = [];
            p.done = false;
            p.ready = false;
            p.outcome = null;
            p.delta = 0;
        });
        this.phase = 'play';
        this.phaseSince = this.clock;
        this.emit({ type: 'round', round: this.round });
        this.log(`${this.round}/${this.options.rounds} 回戦：親は ${this.players[this.parent].name}`);
        this.deal();
    }

    deal() {
        const order = [];
        for (let pass = 0; pass < 2; pass++) {
            this.players.forEach(p => {
                const card = this.draw();
                p.cards.push(card);
                order.push({ to: p.id, card });
            });
        }
        this.emit({ type: 'deal', order });
        this.log('2枚ずつ配りました');
        this.players.forEach(p => {
            if (mustStand(p.cards)) p.done = true; // 8・9・ピンゾロは、引けずにそのまま勝負
        });
        this.advance();
    }

    // 子が全員終えたら親の番、親も終えたら勝負
    advance() {
        if (this.phase !== 'play') return;
        if (!this.children().every(p => p.done)) return;
        const parent = this.players[this.parent];
        if (!parent.done) {
            if (!this.parentTurn) {
                this.parentTurn = true;
                this.phaseSince = this.clock;
                this.emit({ type: 'parentTurn', seat: parent.id });
                this.log(`親（${parent.name}）の番`);
            }
            return;
        }
        this.settle();
    }

    // 全員の札を開いて、ポイントを動かす
    settle() {
        this.revealed = true;
        this.emit({ type: 'reveal' });
        const parent = this.players[this.parent];
        const parentHand = evaluate(parent.cards);
        this.players.forEach(p => this.log(`${p.id === this.parent ? '親 ' : ''}${p.name}：${p.cards.map(cardText).join(' ')}（${handName(p.cards)}）`));
        let parentDelta = 0;
        this.children().forEach(child => {
            const hand = evaluate(child.cards);
            const win = hand.strength > parentHand.strength;
            const times = multiplierOf(win ? hand.strength : parentHand.strength);
            child.delta = win ? times : -times;
            child.outcome = win ? 'win' : 'lose';
            parentDelta -= child.delta;
        });
        parent.delta = parentDelta;
        parent.outcome = parentDelta > 0 ? 'win' : parentDelta < 0 ? 'lose' : 'even';
        this.players.forEach(p => { p.total += p.delta; });
        this.players.forEach(p => this.seen.push(...p.cards));
        this.emit({ type: 'settle' });
        this.players.forEach(p => this.log(`${p.name}：${signed(p.delta)}（合計 ${signed(p.total)}）`));
        if (this.round >= this.options.rounds) return this.endGame();
        this.phase = 'result';
        this.phaseSince = this.clock;
        this.players.forEach(p => { p.ready = false; });
    }

    // 全員が次へ進めたら、次のラウンドを始める
    checkReady() {
        if (this.phase === 'result' && this.players.every(p => p.ready)) this.startRound();
    }

    endGame() {
        this.phase = 'end';
        const best = Math.max(...this.players.map(p => p.total));
        this.winners = this.players.filter(p => p.total === best).map(p => p.id);
        this.result = { standings: this.ranking(), winners: [...this.winners] };
        this.emit({ type: 'end', ranking: this.ranking() });
        this.log(`${this.winners.map(id => this.players[id].name).join('と')}の勝ちです`);
    }

    // 順位（[{ seat, rank, total }]、ポイントの多い順。同じ点は同じ順位）
    ranking() {
        const sorted = [...this.players].sort((a, b) => b.total - a.total || a.id - b.id);
        return sorted.map(p => ({ seat: p.id, rank: 1 + sorted.filter(q => q.total > p.total).length, total: p.total }));
    }

    // ---- 道具 ----

    // 全部の札を含む状態（イベントに付ける）。端末に送るときは、game-view.js が見てよい札だけに絞る
    fullState() {
        return {
            phase: this.phase,
            round: this.round,
            parent: this.parent,
            parentTurn: this.parentTurn,
            revealed: this.revealed,
            rules: { rounds: this.options.rounds },
            deckLeft: this.deck.length,
            players: this.players.map(p => ({
                id: p.id, name: p.name, isCPU: p.isCPU, total: p.total, done: p.done, ready: p.ready,
                cards: [...p.cards], outcome: p.outcome, delta: p.delta
            }))
        };
    }

    emit(event) {
        if (this.quiet) return;
        this.events.push({ seq: ++this.eventSeq, ...event, state: this.fullState() });
        if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS);
    }

    // これまでに記録した行の数（前を捨てても減らない。オンラインで新しい行だけを送る番号）
    get logTotal() {
        return this.logDropped + this.logs.length;
    }

    log(text) {
        if (this.quiet) return;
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
            players: this.players.map(p => ({ name: p.name, isCPU: p.isCPU, human: p.human })),
            options: { ...this.options },
            commands: structuredClone(this.commands)
        };
    }

    // 操作の記録から同じゲームを作り直す
    static replay(players, options, commands) {
        const game = new Game(players, options);
        commands.forEach(({ playerId, command, t }, index) => {
            if (!game.applyCommand(playerId, command, t)) {
                throw new Error(`操作 ${index} を再現できませんでした: ${game.lastError}`);
            }
        });
        return game;
    }
}

export const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '±0');
export const OUTCOME_TEXT = { win: '勝ち', lose: '負け', even: '±0' };
