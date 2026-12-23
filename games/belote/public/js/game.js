/**
 * ベロット（Belote）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方はシードから決まる）
 *
 * カードは「ランク＋スート」の2文字（例：'9C'・'TD'・'JS'・'AH'）。T は10。スートは C♣・D♦・S♠・H♥
 * 席は時計回りに 0→1→2→3。向かい合う席（0と2、1と3）が組
 *
 * ルール
 * - 7・8・9・10・J・Q・K・A の32枚。4人で、向かい合う2人が組。親の左隣から時計回りに、まず各自に5枚（3枚＋2枚）を配り、1枚を表向きにする
 * - 親の左隣から時計回りに、1周目：表向きの札のスートを切り札にして「取る」か、パス
 * - 4人ともパスしたら2周目：表向きの札のスート以外から切り札を選んで「取る」か、パス。2周目も全員パスなら、親を替えて配り直す
 * - 取った人（テイカー）が表向きの札を手札に加え、残りの札を配る（テイカーは2枚、ほかの3人は3枚）。全員8枚になる
 * - 親の左隣が最初に出し、そのあとはトリックを取った人が出す。8回のトリックを行う
 * - 出し方の決まり：最初のスートを持っていれば、それを出す。切り札が出ていれば、持っている切り札のうち、
 *   場の一番強い切り札より強いものを出す（なければ、どの切り札でもよい）。最初のスートを持っていなければ、切り札を出す
 *   （場に切り札があれば、それより強い切り札。なければ、どの切り札でもよい）。ただし、味方が今取っているなら、切り札を出さなくてよい
 * - 札の強さ：切り札は J・9・A・10・K・Q・8・7 の順。切り札でないスートは A・10・K・Q・J・9・8・7 の順
 * - 札の点：切り札は J=20・9=14・A=11・10=10・K=4・Q=3、切り札でないスートは A=11・10=10・K=4・Q=3・J=2、残りは0点。
 *   最後のトリックを取った組に10点。合計162点
 * - ベロット：切り札の K と Q を両方持つ人は、1枚目を出すときに「ベロット」、2枚目を出すときに「ルベロット」と言い、その組に20点
 * - 得点：テイカーの組の点（ベロットを含む）が82点以上なら成功で、両方の組がそれぞれ取った点を得る。
 *   81点以下なら失敗（ドゥダン）で、テイカーの組は0点、相手の組が162点を得る（ベロットの20点は持ち主の組のまま）。
 *   一方の組が8トリックすべてを取ったら、カペ（全取り）で90点を足す
 * - 先に目標の点（301・501・1001点）に着いた組の勝ち（両方着いたときは、点の高いほう。同点なら続ける）
 *
 * 公式ルールにないので、次のように決めた（README にも書いた）
 * - 最初の親は席3（自分の右隣）で、配りのたびに時計回りに替わる。自分が最初に宣言する
 * - ベロットは、持っていれば自動で言ったことにする（宣言を忘れても失わない。20点は、2枚目を出した時点で決まる）
 * - 点は10点刻みに丸めず、取った点そのままを足す。コントレ（ダブル）・スーラ・テルスなどの宣言や役は使わない
 * - 2周目も全員パスなら、点は動かさずに配り直す
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const PLAYERS = 4;
export const HAND_SIZE = 8;
export const SUITS = ['C', 'D', 'S', 'H'];
export const RANKS = ['7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
export const TARGETS = [301, 501, 1001];
export const DEFAULT_TARGET = 501;
export const FIRST_DEALER = 3;
export const CONTRACT = 82;        // テイカーの組がこの点以上なら成功
export const TOTAL_POINTS = 162;   // 札の152点＋最後のトリック10点
export const CAPOT_BONUS = 90;
export const BELOTE_POINTS = 20;
const MAX_LOGS = 200;
const MAX_EVENTS = 120;
// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { pass: [], take: [], call: ['suit'], play: ['card'] };

// 弱い順の並びと、札の点
const TRUMP_ORDER = ['7', '8', 'Q', 'K', 'T', 'A', '9', 'J'];
const PLAIN_ORDER = ['7', '8', '9', 'J', 'Q', 'K', 'T', 'A'];
const TRUMP_POINTS = { 7: 0, 8: 0, Q: 3, K: 4, T: 10, A: 11, 9: 14, J: 20 };
const PLAIN_POINTS = { 7: 0, 8: 0, 9: 0, J: 2, Q: 3, K: 4, T: 10, A: 11 };

export const normalizeTarget = (value) => (TARGETS.includes(Number(value)) ? Number(value) : DEFAULT_TARGET);
export const SUIT_NAMES = { C: 'クラブ', D: 'ダイヤ', S: 'スペード', H: 'ハート' };
export const DECK = SUITS.flatMap(s => RANKS.map(r => r + s));
export const teamOf = (seat) => seat % 2;
export const partnerOf = (seat) => (seat + 2) % 4;
export const suitOf = (card) => card[1];
export const isTrump = (card, trump) => !!trump && card[1] === trump;

// 札の強さ。trump：切り札、led：最初のスート（切り札でも最初のスートでもない札は 0 = 勝てない）
export function cardPower(card, trump, led) {
    const suit = suitOf(card);
    if (suit === trump) return 100 + TRUMP_ORDER.indexOf(card[0]);
    return suit === led ? 10 + PLAIN_ORDER.indexOf(card[0]) : 0;
}

// 札の価値（出す順や手札の評価の物差し。最初のスートに関係なく、切り札が一番高い）
export const cardValue = (card, trump) => (isTrump(card, trump) ? 100 + TRUMP_ORDER.indexOf(card[0]) : PLAIN_ORDER.indexOf(card[0]));

// 札の点
export const cardPoints = (card, trump) => (isTrump(card, trump) ? TRUMP_POINTS[card[0]] : PLAIN_POINTS[card[0]]);

// 手札の並び：切り札を左に（強い順）、ほかのスートは強い順。切り札がまだなければスートの順
export function sortCards(cards, trump = null) {
    const group = (card) => (isTrump(card, trump) ? -1 : SUITS.indexOf(suitOf(card)));
    const power = (card) => (isTrump(card, trump) ? TRUMP_ORDER.indexOf(card[0]) : PLAIN_ORDER.indexOf(card[0]));
    return [...cards].sort((a, b) => group(a) - group(b) || power(b) - power(a));
}

// トリックを取る人
export function trickWinner(trick, trump) {
    const led = suitOf(trick[0].card);
    return trick.reduce((best, t) => (cardPower(t.card, trump, led) > cardPower(best.card, trump, led) ? t : best)).seat;
}

// トリックの札の点の合計
export const trickPoints = (trick, trump) => trick.reduce((sum, t) => sum + cardPoints(t.card, trump), 0);

// 出せる札（出し方の決まり。上の説明を参照）。seat：出す人（味方が取っているかを見るため）
export function legalCards(hand, trick, trump, seat) {
    if (trick.length === 0) return [...hand];
    const led = suitOf(trick[0].card);
    const trumps = hand.filter(c => isTrump(c, trump));
    const topTrump = trick.reduce((best, t) => (isTrump(t.card, trump) ? Math.max(best, cardPower(t.card, trump, led)) : best), -1);
    const overTrumps = () => {
        const higher = trumps.filter(c => cardPower(c, trump, led) > topTrump);
        return higher.length > 0 ? higher : trumps;
    };
    if (led === trump) return trumps.length > 0 ? overTrumps() : [...hand];
    const follow = hand.filter(c => suitOf(c) === led);
    if (follow.length > 0) return follow;
    if (trumps.length === 0) return [...hand];
    // 味方が今取っているなら、切り札を出さなくてよい
    if (teamOf(trickWinner(trick, trump)) === teamOf(seat)) return [...hand];
    return overTrumps();
}

// 出せない理由（ルールの言葉で短く）
export function illegalReason(hand, trick, trump, card) {
    if (trick.length === 0) return 'その札は出せません';
    const led = suitOf(trick[0].card);
    if (led === trump) return '切り札を出します（強い切り札があれば、それを出します）';
    if (hand.some(c => suitOf(c) === led)) return `${SUIT_NAMES[led]}を出します`;
    if (isTrump(card, trump) || !hand.some(c => isTrump(c, trump))) return 'その札は出せません';
    return '切り札を出します（味方が取っているときは、出さなくてよい）';
}

// 1回の配りの得点。trickPts：組ごとの、取った札の点（最後のトリックの10点を含む）、tricks：組ごとのトリック数、
// beloteTeam：ベロットを言った組（なければ null）
export function handResult({ takerTeam, trickPts, tricks, beloteTeam }) {
    const capot = tricks[0] === HAND_SIZE ? 0 : tricks[1] === HAND_SIZE ? 1 : null;
    const belote = [0, 1].map(t => (beloteTeam === t ? BELOTE_POINTS : 0));
    const contract = trickPts[takerTeam] + belote[takerTeam];
    const success = contract >= CONTRACT;
    const defender = 1 - takerTeam;
    const gained = [0, 0];
    if (success) {
        [0, 1].forEach(t => { gained[t] = trickPts[t] + belote[t] + (capot === t ? CAPOT_BONUS : 0); });
    } else {
        gained[takerTeam] = belote[takerTeam];
        gained[defender] = TOTAL_POINTS + belote[defender] + (capot === defender ? CAPOT_BONUS : 0);
    }
    return { success, capot, contract, gained };
}

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, target }
    constructor(players, options = {}) {
        if (players.length !== PLAYERS) throw new Error(`人数は${PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed, target: normalizeTarget(options.target) };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, hand: [], tricks: 0
        }));
        this.scores = [0, 0];        // 組ごとの得点（組0：席0と2、組1：席1と3）
        this.round = 0;              // 何回目の配りか
        this.dealer = null;
        this.phase = 'bid1';         // bid1：1周目 / bid2：2周目 / play：出す / end：終わり
        this.upcard = null;          // 表向きの札
        this.upState = null;         // up：表向き / taken：テイカーが取った / down：伏せた（2周目）
        this.stock = [];             // まだ配っていない札（テイカーが決まってから配る）
        this.bids = [];              // この配りの宣言 [{ seat, action, suit? }]
        this.bidCount = 0;
        this.trump = null;
        this.taker = null;
        this.trick = [];             // 場のトリック [{ seat, card }]
        this.trickNo = 0;
        this.tricksDone = [];        // このラウンドで終わったトリック [{ plays, winner }]
        this.played = [];            // このラウンドで出された札
        this.teamTricks = [0, 0];
        this.teamPoints = [0, 0];    // 取った札の点（最後のトリックの10点は、配りの終わりに足す）
        this.beloteSeat = null;      // 切り札の K と Q を両方持つ席（持ち主が出すまでは、ほかの人にはわからない）
        this.belote = null;          // 言ったあとの { seat, stage }（1：ベロット、2：ルベロット）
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

    // 今操作が必要な人
    actors() {
        return this.phase === 'bid1' || this.phase === 'bid2' || this.phase === 'play' ? [this.turn] : [];
    }

    // 出せる札
    legalFor(seat) {
        if (this.phase === 'play' && seat === this.turn) return legalCards(this.players[seat].hand, this.trick, this.trump, seat);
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
            bid1: { pass: this.pass, take: this.take },
            bid2: { pass: this.pass, call: this.call },
            play: { play: this.play }
        }[this.phase];
        const handler = table?.[command.type];
        if (!handler || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (!handler.call(this, playerId, command)) return false;
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = command[key]; });
        this.commands.push({ playerId, command: recorded });
        return true;
    }

    // { type: 'pass' }：宣言しない
    pass(seat) {
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        this.bids.push({ seat, action: 'pass' });
        this.emit({ type: 'bid', seat, action: 'pass' });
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

    // { type: 'take' }：1周目。表向きの札のスートを切り札にして取る
    take(seat) {
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        this.bids.push({ seat, action: 'take', suit: suitOf(this.upcard) });
        this.emit({ type: 'bid', seat, action: 'take', suit: suitOf(this.upcard) });
        return this.startTaking(seat, suitOf(this.upcard));
    }

    // { type: 'call', suit }：2周目。表向きの札以外のスートを切り札にして取る
    call(seat, { suit }) {
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        if (!SUITS.includes(suit)) return this.fail('スートを選んでください');
        if (suit === suitOf(this.upcard)) return this.fail('表向きだった札のスートは選べません');
        this.bids.push({ seat, action: 'call', suit });
        this.emit({ type: 'bid', seat, action: 'call', suit });
        return this.startTaking(seat, suit);
    }

    // { type: 'play', card }：手番の人が1枚出す
    play(seat, { card }) {
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        const player = this.players[seat];
        if (!player.hand.includes(card)) return this.fail('持っていない札です');
        if (!this.legalFor(seat).includes(card)) return this.fail(illegalReason(player.hand, this.trick, this.trump, card));
        player.hand.splice(player.hand.indexOf(card), 1);
        this.trick.push({ seat, card });
        this.played.push(card);
        this.emit({ type: 'play', seat, card });
        this.announceBelote(seat, card);
        if (this.trick.length < PLAYERS) {
            this.turn = (seat + 1) % PLAYERS;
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
            p.hand = sortCards(deck.splice(0, 5));
            p.tricks = 0;
        });
        this.upcard = deck.shift();
        this.stock = deck;
        this.upState = 'up';
        this.bids = [];
        this.bidCount = 0;
        this.trump = null;
        this.taker = null;
        this.trick = [];
        this.trickNo = 0;
        this.tricksDone = [];
        this.played = [];
        this.teamTricks = [0, 0];
        this.teamPoints = [0, 0];
        this.beloteSeat = null;
        this.belote = null;
        this.phase = 'bid1';
        this.turn = (this.dealer + 1) % PLAYERS;
        this.emit({ type: 'deal', round: this.round, dealer: this.dealer, upcard: this.upcard });
        this.log(`第${this.round}回：親は${this.players[this.dealer].name}、表向きの札は${SUIT_NAMES[suitOf(this.upcard)]}の${this.upcard[0] === 'T' ? '10' : this.upcard[0]}`);
    }

    // 切り札が決まる：テイカーが表向きの札を取り、残りの札を配ってから、出す段階へ
    startTaking(seat, suit) {
        this.trump = suit;
        this.taker = seat;
        this.players.forEach(p => { p.hand = sortCards(p.hand, suit); });
        this.emit({ type: 'trump', seat, suit });
        this.log(`${this.players[seat].name}が${SUIT_NAMES[suit]}を切り札に取りました`);
        // 表向きの札と残りの札を配る（テイカーは表向きの札のほかに2枚、ほかの3人は3枚）
        this.players[seat].hand.push(this.upcard);
        for (let i = 1; i <= PLAYERS; i++) {
            const s = (this.dealer + i) % PLAYERS;
            this.players[s].hand.push(...this.stock.splice(0, s === seat ? 2 : 3));
        }
        this.players.forEach(p => { p.hand = sortCards(p.hand, suit); });
        this.upState = 'taken';
        this.stock = [];
        const holder = this.players.find(p => p.hand.includes(`K${suit}`) && p.hand.includes(`Q${suit}`));
        this.beloteSeat = holder ? holder.id : null;
        this.emit({ type: 'fill', seat, card: this.upcard });
        this.phase = 'play';
        this.trickNo = 1;
        this.turn = (this.dealer + 1) % PLAYERS;
        this.emit({ type: 'lead', seat: this.turn });
        return true;
    }

    // 切り札の K・Q を出すとき、持ち主なら「ベロット」「ルベロット」
    announceBelote(seat, card) {
        if (seat !== this.beloteSeat || !(card === `K${this.trump}` || card === `Q${this.trump}`)) return;
        const stage = (this.belote?.stage ?? 0) + 1;
        this.belote = { seat, stage };
        this.emit({ type: 'belote', seat, stage });
        this.log(`${this.players[seat].name}：${stage === 1 ? 'ベロット' : 'ルベロット（20点）'}`);
    }

    finishTrick() {
        const winner = trickWinner(this.trick, this.trump);
        const cards = this.trick.map(t => ({ ...t }));
        const points = trickPoints(cards, this.trump);
        this.teamTricks[teamOf(winner)]++;
        this.teamPoints[teamOf(winner)] += points;
        this.players[winner].tricks++;
        this.tricksDone.push({ plays: cards, winner });
        this.trick = [];
        this.emit({ type: 'trick', winner, cards, points, trickNo: this.trickNo });
        if (this.trickNo < HAND_SIZE) {
            this.trickNo++;
            this.turn = winner;
            return;
        }
        this.finishHand(winner);
    }

    // 1回の配りの終わり：最後のトリックの10点を足して、得点を決める
    finishHand(lastWinner) {
        const trickPts = [...this.teamPoints];
        trickPts[teamOf(lastWinner)] += 10;
        const beloteTeam = this.belote?.stage === 2 ? teamOf(this.belote.seat) : null;
        const takerTeam = teamOf(this.taker);
        const result = handResult({ takerTeam, trickPts, tricks: this.teamTricks, beloteTeam });
        this.scores[0] += result.gained[0];
        this.scores[1] += result.gained[1];
        this.turn = null;
        this.emit({
            type: 'handEnd', round: this.round, taker: this.taker, trump: this.trump, trickPts, tricks: [...this.teamTricks],
            beloteTeam, capot: result.capot, contract: result.contract, success: result.success, gained: result.gained, scores: [...this.scores]
        });
        this.log(`${result.success ? '成功' : '失敗（ドゥダン）'}：${this.players[takerTeam].name}の組は${result.gained[takerTeam]}点、${this.players[1 - takerTeam].name}の組は${result.gained[1 - takerTeam]}点`);
        const [a, b] = this.scores;
        if (Math.max(a, b) >= this.options.target && a !== b) return this.endGame();
        this.deal();
    }

    endGame() {
        this.phase = 'end';
        const team = this.scores[0] > this.scores[1] ? 0 : 1;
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
            scores: [...this.scores],
            upcard: this.upcard,
            upState: this.upState,
            bids: this.bids.map(b => ({ ...b })),
            trump: this.trump,
            taker: this.taker,
            belote: this.belote ? { ...this.belote } : null,
            turn: this.turn,
            trickNo: this.trickNo,
            trick: this.trick.map(t => ({ ...t })),
            tricksDone: this.tricksDone.map(t => ({ plays: t.plays.map(p => ({ ...p })), winner: t.winner })),
            played: [...this.played],
            teamTricks: [...this.teamTricks],
            teamPoints: [...this.teamPoints],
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
