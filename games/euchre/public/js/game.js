/**
 * ユーカー（Euchre）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方はシードから決まる）
 *
 * カードは「ランク＋スート」の2文字（例：'9C'・'TD'・'JS'・'AH'）。T は10。スートは C♣・D♦・S♠・H♥
 * 席は時計回りに 0→1→2→3。向かい合う席（0と2、1と3）が組
 *
 * ルール
 * - 9・10・J・Q・K・A の24枚。4人で、向かい合う2人が組。各自に5枚を配り、1枚を表向きにする（切り札の候補）
 * - 親の左隣から時計回りに、1周目：表向きの札のスートを切り札にするか（オーダー）、パスするか
 *   オーダーされたら、親がその札を手札に加え、1枚を捨てる
 * - 4人ともパスしたら2周目：表向きの札のスート以外から切り札を選ぶか、パスする。2周目も全員パスなら、親を替えて配り直す
 * - 切り札を決めた人が「メーカー」。「ひとりで」を選ぶと、メーカーの味方は降りて（手札を使わない）、1人対2人で戦う
 * - 親の左隣から時計回りに（降りた人は飛ばして）、5回のトリックを行う。最初のトリックは親の左隣が出し、そのあとは取った人が出す
 * - 最初に出されたスートを持っていれば、それを出す（マスト・フォロー）。なければ何を出してもよい
 * - 切り札のジャックが一番強い（右ジャック）。次が、同じ色のスートのジャック（左ジャック。切り札の一員として扱う）。
 *   そのあとは切り札の A・K・Q・10・9。切り札でないスートは A・K・Q・J・10・9 の順
 * - トリックは、切り札が出ていれば一番強い切り札、なければ最初のスートの一番高い札を出した人が取る。取った人が次を始める
 * - 得点：メーカーの組が3トリック以上取れば1点（5トリックで2点。ひとりで5トリックなら4点）。取れなければ相手の組に2点（ユーカー）
 * - 先に目標の点（5点か10点）に着いた組の勝ち
 *
 * 公式ルールにないので、次のように決めた
 * - 親が最初の親になる席は決めておく（1回目は席3。そのあとは時計回りに替わる）
 * - 親の味方がひとりでオーダーしたら、親は降りる。このとき、親は表向きの札を取らず、捨てもしない
 * - 2周目も全員パスなら、点は動かさずに配り直す。options.stick のとき（スティック・ザ・ディーラー）は、親がパスできず必ず指名する
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const PLAYERS = 4;
export const HAND_SIZE = 5;
export const SUITS = ['C', 'D', 'S', 'H'];
export const RANKS = ['9', 'T', 'J', 'Q', 'K', 'A'];
export const TARGETS = [5, 10];
export const DEFAULT_TARGET = 10;
export const FIRST_DEALER = 3;
const MAX_LOGS = 200;
const MAX_EVENTS = 120;
// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { pass: [], order: ['alone'], call: ['suit', 'alone'], discard: ['card'], play: ['card'] };
// 切り札と同じ色のスート（左ジャックの持ち主）
export const SAME_COLOR = { C: 'S', S: 'C', D: 'H', H: 'D' };

export const normalizeTarget = (value) => (TARGETS.includes(Number(value)) ? Number(value) : DEFAULT_TARGET);
export const SUIT_NAMES = { C: 'クラブ', D: 'ダイヤ', S: 'スペード', H: 'ハート' };
const SUIT_MARKS = { C: '♣', D: '♦', S: '♠', H: '♥' };
export const cardText = (card) => `${SUIT_MARKS[card[1]]}${card[0] === 'T' ? '10' : card[0]}`;
export const DECK = SUITS.flatMap(s => RANKS.map(r => r + s));
export const teamOf = (seat) => seat % 2;
export const partnerOf = (seat) => (seat + 2) % 4;
export const suitOf = (card) => card[1];
export const rankIndex = (card) => RANKS.indexOf(card[0]);

// 切り札があるときの、その札のスート（左ジャックは切り札として扱う）
export const effSuit = (card, trump) => (trump && card[0] === 'J' && suitOf(card) === SAME_COLOR[trump] ? trump : suitOf(card));
export const isRightBower = (card, trump) => !!trump && card === `J${trump}`;
export const isLeftBower = (card, trump) => !!trump && card === `J${SAME_COLOR[trump]}`;

// 札の強さ。trump：切り札、led：最初のスート（切り札でも最初のスートでもない札は 0 = 勝てない）
export function cardPower(card, trump, led) {
    const suit = effSuit(card, trump);
    if (suit === trump) {
        if (card[0] === 'J') return suitOf(card) === trump ? 120 : 119;
        return 100 + rankIndex(card);
    }
    return suit === led ? 10 + rankIndex(card) : 0;
}

// 札の価値（出す順や捨てる札を決める物差し。最初のスートに関係なく、切り札が一番高い）
export const cardValue = (card, trump) => (effSuit(card, trump) === trump ? cardPower(card, trump, trump) : rankIndex(card));

// 手札の並び：切り札を左に（強い順）、ほかのスートは強い順。切り札がまだなければスートの順
export function sortCards(cards, trump = null) {
    const group = (card) => (effSuit(card, trump) === trump ? -1 : SUITS.indexOf(effSuit(card, trump)));
    const power = (card) => (trump ? cardPower(card, trump, effSuit(card, trump)) : rankIndex(card));
    return [...cards].sort((a, b) => group(a) - group(b) || power(b) - power(a));
}

// トリックを取る人
export function trickWinner(trick, trump) {
    const led = effSuit(trick[0].card, trump);
    return trick.reduce((best, t) => (cardPower(t.card, trump, led) > cardPower(best.card, trump, led) ? t : best)).seat;
}

// 出せる札。最初のスート（左ジャックは切り札）を持っていれば、それだけ
export function legalCards(hand, trick, trump) {
    if (trick.length === 0) return [...hand];
    const led = effSuit(trick[0].card, trump);
    const follow = hand.filter(c => effSuit(c, trump) === led);
    return follow.length > 0 ? follow : [...hand];
}

// 1回の配りの得点：メーカーの組が取ったトリックの数から、点を受ける組とその点
export function handScore(makerTeam, makerTricks, alone) {
    if (makerTricks >= 3) return { team: makerTeam, points: makerTricks === 5 ? (alone ? 4 : 2) : 1, euchred: false };
    return { team: 1 - makerTeam, points: 2, euchred: true };
}

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, target }
    constructor(players, options = {}) {
        if (players.length !== PLAYERS) throw new Error(`人数は${PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed, target: normalizeTarget(options.target) };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        if (options.stick === true) this.options.stick = true; // スティック・ザ・ディーラー（ないものは、配り直す）
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, hand: [], tricks: 0
        }));
        this.scores = [0, 0];        // 組ごとの得点（組0：席0と2、組1：席1と3）
        this.round = 0;              // 何回目の配りか
        this.dealer = null;
        this.phase = 'bid1';         // bid1：1周目 / bid2：2周目 / discard：親が捨てる / play：出す / end：終わり
        this.upcard = null;          // 表向きの札
        this.upState = null;         // up：表向き / taken：親が取った / down：伏せた（2周目・取らなかったとき）
        this.kitty = [];
        this.bids = [];              // この配りの宣言 [{ seat, action, suit?, alone? }]
        this.bidCount = 0;
        this.trump = null;
        this.maker = null;
        this.alone = false;
        this.sitOut = null;          // ひとりのとき、降りた席
        this.trick = [];             // 場のトリック [{ seat, card }]
        this.trickNo = 0;
        this.tricksDone = [];        // このラウンドで終わったトリック [{ plays, winner }]
        this.played = [];            // このラウンドで出された札
        this.teamTricks = [0, 0];
        this.turn = null;
        this.winners = [];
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

    activeCount() {
        return this.sitOut === null ? PLAYERS : PLAYERS - 1;
    }

    // seat の次に手番になる席（降りた席は飛ばす）
    nextActive(seat) {
        let next = (seat + 1) % PLAYERS;
        if (next === this.sitOut) next = (next + 1) % PLAYERS;
        return next;
    }

    // 今操作が必要な人
    actors() {
        if (this.phase === 'bid1' || this.phase === 'bid2' || this.phase === 'play') return [this.turn];
        if (this.phase === 'discard') return [this.dealer];
        return [];
    }

    // 出せる札（親が捨てるときは、手札のどれでも）
    legalFor(seat) {
        if (this.phase === 'play' && seat === this.turn) return legalCards(this.players[seat].hand, this.trick, this.trump);
        if (this.phase === 'discard' && seat === this.dealer) return [...this.players[seat].hand];
        return [];
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        const table = {
            bid1: { pass: this.pass, order: this.order },
            bid2: { pass: this.pass, call: this.call },
            discard: { discard: this.discard },
            play: { play: this.play }
        }[this.phase];
        const handler = table?.[command.type];
        if (!handler || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (command.alone !== undefined && typeof command.alone !== 'boolean') return this.fail('操作が正しくありません');
        if (!handler.call(this, playerId, command)) return false;
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = command[key]; });
        this.commands.push({ playerId, command: recorded });
        return true;
    }

    // 2周目の親で、パスできない（スティック・ザ・ディーラー）
    mustCall(seat) {
        return Boolean(this.options.stick) && this.phase === 'bid2' && seat === this.dealer;
    }

    // { type: 'pass' }：宣言しない
    pass(seat) {
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        if (this.mustCall(seat)) return this.fail('親は、切り札を指名してください');
        this.bids.push({ seat, action: 'pass' });
        this.emit({ type: 'bid', seat, action: 'pass' });
        this.log(`${this.players[seat].name}：パス`);
        this.bidCount++;
        if (this.bidCount < PLAYERS) {
            this.turn = (seat + 1) % PLAYERS;
            return true;
        }
        if (this.phase === 'bid1') {
            this.phase = 'bid2';
            this.upState = 'down';
            this.bidCount = 0;
            this.turn = (this.dealer + 1) % PLAYERS;
            this.emit({ type: 'turnDown', card: this.upcard });
            this.log('全員がパス。表向きの札を伏せて、2周目');
            return true;
        }
        this.log('全員がパスしたので、配り直します');
        this.emit({ type: 'redeal' });
        this.deal();
        return true;
    }

    // { type: 'order', alone }：1周目。表向きの札のスートを切り札にする
    order(seat, { alone = false }) {
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        this.bids.push({ seat, action: 'order', suit: suitOf(this.upcard), alone });
        this.emit({ type: 'bid', seat, action: 'order', suit: suitOf(this.upcard), alone });
        this.setTrump(seat, suitOf(this.upcard), alone);
        // 親が降りるときは、表向きの札は使わない
        if (this.sitOut === this.dealer) {
            this.upState = 'down';
            return this.startPlay();
        }
        const dealer = this.players[this.dealer];
        dealer.hand = sortCards([...dealer.hand, this.upcard], this.trump);
        this.upState = 'taken';
        this.phase = 'discard';
        this.turn = this.dealer;
        this.emit({ type: 'pickup', seat: this.dealer, card: this.upcard });
        return true;
    }

    // { type: 'call', suit, alone }：2周目。表向きの札以外のスートを切り札にする
    call(seat, { suit, alone = false }) {
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        if (!SUITS.includes(suit)) return this.fail('スートを選んでください');
        if (suit === suitOf(this.upcard)) return this.fail('表向きだった札のスートは選べません');
        this.bids.push({ seat, action: 'call', suit, alone });
        this.emit({ type: 'bid', seat, action: 'call', suit, alone });
        this.setTrump(seat, suit, alone);
        return this.startPlay();
    }

    // { type: 'discard', card }：親が手札から1枚捨てる
    discard(seat, { card }) {
        if (seat !== this.dealer) return this.fail('捨てるのは親です');
        const dealer = this.players[seat];
        if (!dealer.hand.includes(card)) return this.fail('持っていない札です');
        dealer.hand = dealer.hand.filter(c => c !== card);
        this.emit({ type: 'discard', seat });
        return this.startPlay();
    }

    // { type: 'play', card }：手番の人が1枚出す
    play(seat, { card }) {
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        const player = this.players[seat];
        if (!player.hand.includes(card)) return this.fail('持っていない札です');
        if (!this.legalFor(seat).includes(card)) return this.fail('出された札のスートを出してください');
        player.hand.splice(player.hand.indexOf(card), 1);
        this.trick.push({ seat, card });
        this.played.push(card);
        this.emit({ type: 'play', seat, card });
        if (this.trick.length < this.activeCount()) {
            this.turn = this.nextActive(seat);
            return true;
        }
        this.finishTrick();
        return true;
    }

    // ---- 進行 ----

    deal() {
        this.round++;
        this.dealer = (FIRST_DEALER + this.round - 1) % PLAYERS;
        const deck = shuffle([...DECK], this.random);
        this.players.forEach(p => {
            p.hand = sortCards(deck.splice(0, HAND_SIZE));
            p.tricks = 0;
        });
        this.upcard = deck.shift();
        this.kitty = deck;
        this.upState = 'up';
        this.bids = [];
        this.bidCount = 0;
        this.trump = null;
        this.maker = null;
        this.alone = false;
        this.sitOut = null;
        this.trick = [];
        this.trickNo = 0;
        this.tricksDone = [];
        this.played = [];
        this.teamTricks = [0, 0];
        this.phase = 'bid1';
        this.turn = (this.dealer + 1) % PLAYERS;
        this.emit({ type: 'deal', round: this.round, dealer: this.dealer, upcard: this.upcard });
        this.log(`第${this.round}回：親は${this.players[this.dealer].name}、表向きの札は${SUIT_NAMES[suitOf(this.upcard)]}の${this.upcard[0] === 'T' ? '10' : this.upcard[0]}`);
    }

    setTrump(seat, suit, alone) {
        this.trump = suit;
        this.maker = seat;
        this.alone = alone;
        this.sitOut = alone ? partnerOf(seat) : null;
        if (this.sitOut !== null) this.players[this.sitOut].hand = [];
        this.players.forEach(p => { p.hand = sortCards(p.hand, suit); });
        this.emit({ type: 'trump', seat, suit, alone, sitOut: this.sitOut });
        this.log(`${this.players[seat].name}が${SUIT_NAMES[suit]}を切り札に${alone ? '（ひとりで）' : ''}`);
    }

    startPlay() {
        this.phase = 'play';
        this.trickNo = 1;
        this.turn = this.nextActive(this.dealer);
        this.emit({ type: 'lead', seat: this.turn });
        return true;
    }

    finishTrick() {
        const winner = trickWinner(this.trick, this.trump);
        const cards = this.trick.map(t => ({ ...t }));
        this.teamTricks[teamOf(winner)]++;
        this.players[winner].tricks++;
        this.tricksDone.push({ plays: cards, winner });
        this.trick = [];
        this.emit({ type: 'trick', winner, cards, trickNo: this.trickNo });
        const shown = cards.map(t => `${this.players[t.seat].name} ${cardText(t.card)}`).join('、');
        this.log(`${this.trickNo}トリック目：${shown} → ${this.players[winner].name}が取る`);
        if (this.trickNo < HAND_SIZE) {
            this.trickNo++;
            this.turn = winner;
            return;
        }
        this.finishHand();
    }

    // 1回の配りの終わり：得点を足す
    finishHand() {
        const makerTeam = teamOf(this.maker);
        const makerTricks = this.teamTricks[makerTeam];
        const { team, points, euchred } = handScore(makerTeam, makerTricks, this.alone);
        this.scores[team] += points;
        this.turn = null;
        this.emit({
            type: 'handEnd', round: this.round, maker: this.maker, alone: this.alone, trump: this.trump,
            makerTricks, team, points, euchred, scores: [...this.scores]
        });
        this.log(`${euchred ? 'ユーカー！' : ''}${this.players[team].name}と${this.players[team + 2].name}の組が${points}点（メーカーは${makerTricks}トリック）`);
        if (this.scores.some(s => s >= this.options.target)) return this.endGame();
        this.deal();
    }

    endGame() {
        this.phase = 'end';
        const team = this.scores[0] >= this.options.target ? 0 : 1;
        this.winners = [team, team + 2];
        this.emit({ type: 'end', winners: [...this.winners], scores: [...this.scores] });
        this.log(`${this.winners.map(id => this.players[id].name).join('と')}の組の勝ちです`);
    }

    // ---- 道具 ----

    // 全員に見せてよい状態（イベントに付けて、画面がその時点の様子を描けるようにする）
    publicState() {
        return {
            phase: this.phase,
            round: this.round,
            dealer: this.dealer,
            target: this.options.target,
            ...(this.options.stick && { stick: true }),
            scores: [...this.scores],
            upcard: this.upcard,
            upState: this.upState,
            bids: this.bids.map(b => ({ ...b })),
            trump: this.trump,
            maker: this.maker,
            alone: this.alone,
            sitOut: this.sitOut,
            turn: this.turn,
            trickNo: this.trickNo,
            trick: this.trick.map(t => ({ ...t })),
            tricksDone: this.tricksDone.map(t => ({ plays: t.plays.map(p => ({ ...p })), winner: t.winner })),
            played: [...this.played],
            teamTricks: [...this.teamTricks],
            players: this.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU, count: p.hand.length, tricks: p.tricks }))
        };
    }

    // 手札は本人にしか見せないので、イベントには全員分を付けておき、ビューを作るときに本人の分だけにする
    emit(event) {
        this.events.push({ seq: ++this.eventSeq, ...event, state: this.publicState(), hands: this.players.map(p => [...p.hand]) });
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
