/**
 * ナポレオンのゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方はシードから決まる）
 *
 * カードは「ランク＋マーク」の2文字（例：'AS'・'TD'・'3C'）。T は10。マークは S♠・H♥・D♦・C♣。ジョーカーは 'JO'（1枚）
 * 席は時計回りに 0→1→2→3→4。切り札は、マークの文字か、なし（null）
 *
 * ルール（日本のナポレオン。地方で差が大きいので、採ったものをここに書く）
 * - 5人。ジョーカーを入れた53枚を、10枚ずつ配り、残りの3枚を場（ふせ札）に置く
 * - 宣言（ビッド）：取る絵札（10・J・Q・K・A）の枚数（13〜20）と切り札のマーク（か、切り札なし）を宣言する
 *   配った回ごとに、始める席を1つずつ回す。前の宣言より、枚数が多いか、同じ枚数で切り札なしなら、宣言し直せる。パスしたら、その回はもう宣言できない
 *   だれも宣言しなければ、配り直す（ラウンドには数えない）
 * - いちばん強く宣言した人がナポレオン。場の3枚を取って（手札13枚）、不要な3枚を捨てる。捨てた絵札は、数えない
 * - ナポレオンは、副官になる札を1枚指名する（持っている人が副官。副官は、その札が出るまで、ほかの人にはわからない）
 *   自分が持つ札や、場に置かれた札を指名すると、副官はいない（ナポレオンひとり）
 * - ナポレオンから始め、時計回りに1枚ずつ出す。出されたマークを持っていれば、それを出す（マスト・フォロー）。なければ何でもよい
 *   ジョーカーは、いつでも出せる。ジョーカーで始めるときは、始める人が、ほかの人が出すマークを決める
 * - 強さ（強い順）：マイティ（スペードのエース。切り札がスペードなら、ハートのエース）＞ 正ジャック（切り札のジャック）
 *   ＞ 裏ジャック（切り札と同じ色のジャック）＞ ジョーカー ＞ 切り札（A が最強）＞ 最初のマーク（A が最強）
 *   切り札がないときは、正ジャックと裏ジャックはない。強い札を出した人が、そのトリックの札を取って、次を始める
 * - ナポレオンと副官が取った絵札の合計が、宣言した枚数以上ならナポレオンの勝ち。足りなければ負け
 * - 点：勝ち＝（取った絵札−12）、負け＝（宣言した枚数−取った枚数）を、1単位とする（切り札なしは2倍）
 *   副官がいるとき、ナポレオンが2単位、副官が1単位、守る3人が1単位ずつ（勝てばナポレオン側が受け取り、負ければ払う）
 *   副官がいないときは、ナポレオンが4単位、守る4人が1単位ずつ
 * - 決めた回数（1・3・5回）が終わったとき、点の合計が一番多い人の勝ち
 *
 * 切り替えられるルール（options.rules。既定はどれもなし）
 * - jokerKiller ジョーカー殺し：ジョーカーが出たトリックでは、スペードの3（切り札がスペードならクラブの3）が勝つ
 *   （マイティ・正ジャック・裏ジャックがあれば、そちらが勝つ）
 * - same2 セイムツー：同じ数字の札が2枚以上出たら、その数字の最後に出した札が勝つ（マイティ・ジャック・ジョーカーを除く）
 * - firstTrick 先取り副官：副官を、札でなく「最初のトリックを取った人」と指名できる（ナポレオン自身が取ったら、ひとり）
 *
 * 公式のルールにないので、次のように決めた
 * - ジョーカーは、最初のトリックでも最後のトリックでも、ふつうに強い
 * - ナポレオンは最初のトリックで、切り札で始めてもよい。宣言のあとの切り札の変更はない
 * - 点の合計が一番多い人が複数いたら、その全員を勝ちとする
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const PLAYERS = 5;
export const HAND_SIZE = 10;
export const KITTY_SIZE = 3;
export const SUITS = ['S', 'H', 'D', 'C'];
export const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
export const JOKER = 'JO';
export const DECK = [...SUITS.flatMap(s => RANKS.map(r => r + s)), JOKER];
export const NO_TRUMP = 'N';
export const MIN_BID = 13;
export const MAX_BID = 20;
export const ROUND_CHOICES = [1, 3, 5];
export const DEFAULT_ROUNDS = 3;
// 切り替えられるルール（名前と、既定で使うか）
export const RULES = {
    jokerKiller: { label: 'ジョーカー殺し', default: false },
    same2: { label: 'セイムツー', default: false },
    firstTrick: { label: '先取り副官', default: false }
};
const MAX_LOGS = 300;
const MAX_EVENTS = 160;
// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { bid: ['count', 'suit'], pass: [], discard: ['cards'], adjutant: ['card', 'first'], play: ['card', 'suit'] };

export const SUIT_MARKS = { S: '♠', H: '♥', D: '♦', C: '♣' };
export const SUIT_NAMES = { S: 'スペード', H: 'ハート', D: 'ダイヤ', C: 'クラブ', N: '切り札なし' };
const SAME_COLOR = { S: 'C', C: 'S', H: 'D', D: 'H' };

export const isJoker = (card) => card === JOKER;
export const suitOf = (card) => (card === JOKER ? null : card[1]);
export const rankOf = (card) => (card === JOKER ? 15 : RANKS.indexOf(card[0]) + 2); // 2〜14、ジョーカーは15
export const rankLabel = (card) => (card === JOKER ? 'ジョーカー' : card[0] === 'T' ? '10' : card[0]);
export const cardText = (card) => (card === JOKER ? 'ジョーカー' : `${SUIT_MARKS[card[1]]}${rankLabel(card)}`);
export const isFace = (card) => card !== JOKER && 'TJQKA'.includes(card[0]);
export const isCard = (card) => typeof card === 'string' && DECK.includes(card);
export const facesIn = (cards) => cards.filter(isFace).length;

// 手札の並び（スペード・ハート・ダイヤ・クラブの順に強い順。ジョーカーは最初）
export const sortCards = (cards) => [...cards].sort((a, b) => {
    if (a === JOKER || b === JOKER) return (b === JOKER) - (a === JOKER);
    return SUITS.indexOf(suitOf(a)) - SUITS.indexOf(suitOf(b)) || rankOf(b) - rankOf(a);
});

// 特別な札（trump：切り札のマーク。なければ null）
export const mightyOf = (trump) => (trump === 'S' ? 'AH' : 'AS');
export const rightJackOf = (trump) => (trump ? `J${trump}` : null);
export const leftJackOf = (trump) => (trump ? `J${SAME_COLOR[trump]}` : null);
export const killerOf = (trump) => (trump === 'S' ? '3C' : '3S');

export function normalizeRules(rules = {}) {
    const result = {};
    for (const [key, { default: fallback }] of Object.entries(RULES)) {
        const value = rules?.[key];
        result[key] = value === true || value === 'on' ? true : value === false || value === 'off' ? false : fallback;
    }
    return result;
}

export const normalizeRounds = (rounds) => (ROUND_CHOICES.includes(Number(rounds)) ? Number(rounds) : DEFAULT_ROUNDS);

// 宣言 a が、宣言 b（なければ null）より強いか。{ count, suit }（suit は SUITS か 'N'）
export function outranks(a, b) {
    if (!b) return true;
    return a.count > b.count || (a.count === b.count && a.suit === NO_TRUMP && b.suit !== NO_TRUMP);
}

export const trumpOfSuit = (suit) => (suit && suit !== NO_TRUMP ? suit : null);

// 1つのトリックの出し順。trick：[{ seat, card, suit? }]（最初の札がジョーカーなら、suit が決めたマーク）
export const leadSuitOf = (trick) => (trick.length === 0 ? null : trick[0].card === JOKER ? trick[0].suit : suitOf(trick[0].card));

// 札の強さ（特別な札と、ジョーカーを除く）。切り札 ＞ 最初のマーク ＞ そのほか
function plainStrength(card, trump, leadSuit) {
    const suit = suitOf(card);
    if (trump && suit === trump) return 100 + rankOf(card);
    if (suit === leadSuit) return rankOf(card);
    return 0;
}

// 特別な札の印（マ：マイティ、正：正ジャック、裏：裏ジャック、殺：ジョーカー殺し）。ふつうの札は null
export function specialMark(card, { trump = null, rules = {} } = {}) {
    if (card === mightyOf(trump)) return 'マ';
    if (card === rightJackOf(trump)) return '正';
    if (card === leftJackOf(trump)) return '裏';
    return rules.jokerKiller && card === killerOf(trump) ? '殺' : null;
}

export const REASON_NAMES = { killer: 'ジョーカー殺し', same2: 'セイムツー' };

// トリックを取る席。ctx：{ trump, rules }
export const trickWinner = (trick, ctx) => judgeTrick(trick, ctx).winner;

// 取る席と、特別な決まりで取ったときの理由（'killer' か 'same2'、ほかは null）
export function judgeTrick(trick, { trump = null, rules = {} } = {}) {
    for (const special of [mightyOf(trump), rightJackOf(trump), leftJackOf(trump)]) {
        const hit = special && trick.find(t => t.card === special);
        if (hit) return { winner: hit.seat, reason: null };
    }
    const joker = trick.find(t => t.card === JOKER);
    if (joker) {
        const killer = rules.jokerKiller && trick.find(t => t.card === killerOf(trump));
        return killer ? { winner: killer.seat, reason: 'killer' } : { winner: joker.seat, reason: null };
    }
    if (rules.same2) {
        const ranks = new Map();
        trick.forEach(t => ranks.set(rankOf(t.card), [...(ranks.get(rankOf(t.card)) ?? []), t]));
        const pair = [...ranks.entries()].filter(([, list]) => list.length >= 2).sort((a, b) => b[0] - a[0])[0];
        if (pair) return { winner: pair[1].at(-1).seat, reason: 'same2' };
    }
    const leadSuit = leadSuitOf(trick);
    const best = trick.reduce((top, t) => (plainStrength(t.card, trump, leadSuit) > plainStrength(top.card, trump, leadSuit) ? t : top));
    return { winner: best.seat, reason: null };
}

// 出せる札。hand：手札、trick：場のトリック。ジョーカーは、いつでも出せる
export function legalCards(hand, trick) {
    if (trick.length === 0) return [...hand];
    const leadSuit = leadSuitOf(trick);
    const follow = hand.filter(c => c !== JOKER && suitOf(c) === leadSuit);
    return follow.length === 0 ? [...hand] : hand.filter(c => c === JOKER || suitOf(c) === leadSuit);
}

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, rules, rounds, cpuLevel }
    constructor(players, options = {}) {
        if (players.length !== PLAYERS) throw new Error(`人数は${PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed, rules: normalizeRules(options.rules), rounds: normalizeRounds(options.rounds) };
        if (typeof options.cpuLevel === 'string') this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU,
            hand: [], taken: [], faces: 0, score: 0
        }));
        this.round = 0;
        this.dealNo = 0;
        this.redeals = 0;            // 続けて流れた回数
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

    get trump() {
        return this.contract ? trumpOfSuit(this.contract.suit) : null;
    }

    get napoleon() {
        return this.contract ? this.contract.seat : null;
    }

    // 副官がいない（ナポレオンひとり）か。指名したあと、先取り副官が決まったあとにだけ決まっている
    get alone() {
        return this.adjutantMode !== null && this.adjutantSet && this.adjutant === null;
    }

    ctx() {
        return { trump: this.trump, rules: this.options.rules };
    }

    // 今操作が必要な人
    actors() {
        if (this.phase === 'bid' || this.phase === 'play') return [this.turn];
        if (this.phase === 'discard' || this.phase === 'adjutant') return [this.napoleon];
        return [];
    }

    legalFor(seat) {
        if (this.phase !== 'play' || seat !== this.turn) return [];
        return legalCards(this.players[seat].hand, this.trick);
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        const handlers = { bid: { bid: this.bid, pass: this.pass }, discard: { discard: this.discard }, adjutant: { adjutant: this.designate }, play: { play: this.play } };
        const handler = handlers[this.phase]?.[command.type];
        if (!handler || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        // マークは、ジョーカーで始めるときだけ記録する
        const jokerLead = command.type === 'play' && command.card === JOKER && this.trick.length === 0;
        if (!handler.call(this, playerId, command)) return false;
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => {
            if (command[key] === undefined || (key === 'suit' && command.type === 'play' && !jokerLead)) return;
            recorded[key] = Array.isArray(command[key]) ? [...command[key]] : command[key];
        });
        this.commands.push({ playerId, command: recorded });
        return true;
    }

    // ---- 宣言 ----

    // { type: 'bid', count, suit }：宣言する
    bid(seat, { count, suit }) {
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        if (!Number.isInteger(count) || count < MIN_BID || count > MAX_BID) return this.fail(`宣言は${MIN_BID}〜${MAX_BID}枚です`);
        if (suit !== NO_TRUMP && !SUITS.includes(suit)) return this.fail('切り札のマークが正しくありません');
        if (!outranks({ count, suit }, this.highest)) return this.fail('今の宣言より強く宣言してください');
        this.highest = { seat, count, suit };
        this.bids[seat] = { count, suit };
        this.emit({ type: 'bid', seat, count, suit });
        this.log(`${this.players[seat].name}：${count}枚 ${SUIT_NAMES[suit]}`);
        this.nextBidder(seat);
        return true;
    }

    // { type: 'pass' }：パスする
    pass(seat) {
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        this.passed[seat] = true;
        this.bids[seat] = 'pass';
        this.emit({ type: 'pass', seat });
        this.log(`${this.players[seat].name}：パス`);
        this.nextBidder(seat);
        return true;
    }

    nextBidder(seat) {
        const live = this.players.filter(p => !this.passed[p.id]).map(p => p.id);
        if (live.length === 0) return this.noBid();
        if (live.length === 1 && this.highest) return this.decideNapoleon();
        for (let i = 1; i <= PLAYERS; i++) {
            const next = (seat + i) % PLAYERS;
            if (!this.passed[next]) {
                this.turn = next;
                return null;
            }
        }
        return null;
    }

    // だれも宣言しなかった：配り直す
    noBid() {
        this.redeals++;
        this.emit({ type: 'noBid' });
        this.log('全員がパスしたので、配り直します');
        this.deal();
    }

    decideNapoleon() {
        const { seat, count, suit } = this.highest;
        this.contract = { seat, count, suit };
        this.redeals = 0;
        this.turn = null;
        const player = this.players[seat];
        player.hand = sortCards([...player.hand, ...this.kitty]);
        this.phase = 'discard';
        this.emit({ type: 'napoleon', seat, count, suit, kitty: [...this.kitty] });
        this.log(`${player.name}がナポレオン（${count}枚 ${SUIT_NAMES[suit]}）`);
    }

    // { type: 'discard', cards: [3枚] }：ナポレオンが、不要な3枚を捨てる
    discard(seat, { cards }) {
        if (seat !== this.napoleon) return this.fail('ナポレオンだけが捨てます');
        const hand = this.players[seat].hand;
        if (!Array.isArray(cards) || cards.length !== KITTY_SIZE || new Set(cards).size !== KITTY_SIZE) return this.fail(`${KITTY_SIZE}枚を選んでください`);
        if (!cards.every(c => hand.includes(c))) return this.fail('持っていない札です');
        this.discards = sortCards(cards);
        this.players[seat].hand = hand.filter(c => !cards.includes(c));
        this.phase = 'adjutant';
        this.emit({ type: 'discard', seat, cards: [...this.discards] });
        this.log(`${this.players[seat].name}が${KITTY_SIZE}枚を捨てました`);
        return true;
    }

    // { type: 'adjutant', card } か { type: 'adjutant', first: true }：副官を指名する
    designate(seat, { card, first }) {
        if (seat !== this.napoleon) return this.fail('ナポレオンだけが指名します');
        if (first === true) {
            if (!this.options.rules.firstTrick) return this.fail('先取り副官は使いません');
            this.adjutantMode = 'first';
            this.adjutant = null;
            this.adjutantSet = false;
        } else {
            if (!isCard(card)) return this.fail('札が正しくありません');
            const holder = this.players.find(p => p.hand.includes(card));
            this.adjutantMode = 'card';
            this.adjutantCard = card;
            this.adjutant = holder && holder.id !== seat ? holder.id : null;
            this.adjutantSet = true;
        }
        this.emit({ type: 'adjutant', seat, card: this.adjutantMode === 'card' ? this.adjutantCard : null, first: this.adjutantMode === 'first' });
        this.log(this.adjutantMode === 'first' ? `${this.players[seat].name}：副官は、最初のトリックを取った人` : `${this.players[seat].name}：副官は、${cardText(this.adjutantCard)}を持つ人`);
        this.startPlay();
        return true;
    }

    // ---- 出す ----

    // { type: 'play', card, suit? }：手番の人が1枚出す（ジョーカーで始めるときは、suit が出させるマーク）
    play(seat, { card, suit }) {
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        if (!this.players[seat].hand.includes(card)) return this.fail('持っていない札です');
        if (!this.legalFor(seat).includes(card)) return this.fail(`${SUIT_NAMES[leadSuitOf(this.trick)]}を出してください`);
        const leading = this.trick.length === 0;
        if (leading && card === JOKER && !SUITS.includes(suit)) return this.fail('ジョーカーで始めるときは、出させるマークを選んでください');
        const player = this.players[seat];
        player.hand.splice(player.hand.indexOf(card), 1);
        const play = leading && card === JOKER ? { seat, card, suit } : { seat, card };
        this.trick.push(play);
        this.played.push(card);
        this.emit({ type: 'play', seat, card, ...(play.suit ? { suit: play.suit } : {}) });
        if (card === this.adjutantCard && this.adjutantMode === 'card' && !this.revealed) this.reveal();
        if (this.trick.length < PLAYERS) {
            this.turn = (seat + 1) % PLAYERS;
            return true;
        }
        this.finishTrick();
        return true;
    }

    // 副官がわかる（指名の札が出たとき、先取り副官が決まったとき）
    reveal() {
        this.revealed = true;
        this.adjutantSet = true;
        this.emit({ type: 'reveal', adjutant: this.adjutant });
        this.log(this.adjutant === null ? 'ナポレオンはひとりです' : `${this.players[this.adjutant].name}が副官です`);
    }

    // ---- 進行 ----

    startRound() {
        this.round++;
        this.redeals = 0;
        this.deal();
    }

    deal() {
        this.dealNo++;
        const deck = shuffle([...DECK], this.random);
        this.players.forEach(p => {
            p.hand = sortCards(deck.splice(0, HAND_SIZE));
            p.taken = [];
            p.faces = 0;
        });
        this.kitty = sortCards(deck.splice(0, KITTY_SIZE));
        this.discards = [];
        this.contract = null;
        this.highest = null;
        this.bids = this.players.map(() => null);
        this.passed = this.players.map(() => false);
        this.adjutantMode = null;
        this.adjutantCard = null;
        this.adjutant = null;
        this.adjutantSet = false;
        this.revealed = false;
        this.trick = [];
        this.trickNo = 0;
        this.played = [];
        this.history = [];
        this.phase = 'bid';
        this.turn = (this.dealNo - 1) % PLAYERS;
        this.emit({ type: 'deal', round: this.round, first: this.turn, hands: this.players.map(p => [...p.hand]) });
        if (this.redeals === 0) this.log(`第${this.round}ラウンド`);
    }

    startPlay() {
        this.phase = 'play';
        this.trickNo = 1;
        this.turn = this.napoleon;
        this.emit({ type: 'lead', seat: this.turn });
    }

    finishTrick() {
        const { winner, reason } = judgeTrick(this.trick, this.ctx());
        const cards = this.trick.map(t => t.card);
        const faces = facesIn(cards);
        const player = this.players[winner];
        player.taken.push(...cards);
        player.faces += faces;
        const record = { leader: this.trick[0].seat, leadSuit: leadSuitOf(this.trick), plays: this.trick.map(t => ({ ...t })), winner };
        this.history.push(record);
        this.emit({ type: 'trick', winner, cards: this.trick.map(t => ({ ...t })), faces, trickNo: this.trickNo });
        const plays = record.plays.map(t => `${this.players[t.seat].name} ${cardText(t.card)}${t.card === JOKER && t.suit ? `（${SUIT_MARKS[t.suit]}）` : ''}`).join('、');
        this.log(`${this.trickNo}回目：${plays} → ${player.name}が取る（${reason ? `${REASON_NAMES[reason]}、` : ''}絵札${faces}）`);
        this.trick = [];
        if (this.adjutantMode === 'first' && this.trickNo === 1) {
            this.adjutant = winner === this.napoleon ? null : winner;
            this.reveal();
        }
        if (this.players[winner].hand.length > 0) {
            this.trickNo++;
            this.turn = winner;
            return;
        }
        this.finishRound();
    }

    // ラウンドの終わり：ナポレオン側の絵札を数えて、点を配る
    finishRound() {
        const napoleon = this.napoleon;
        const { count: declared, suit } = this.contract;
        const side = this.players[napoleon].faces + (this.adjutant === null ? 0 : this.players[this.adjutant].faces);
        const win = side >= declared;
        const unit = (win ? side - 12 : declared - side) * (suit === NO_TRUMP ? 2 : 1);
        const sign = win ? 1 : -1;
        const added = this.players.map(() => 0);
        if (this.adjutant === null) {
            this.players.forEach(p => { added[p.id] = p.id === napoleon ? sign * 4 * unit : -sign * unit; });
        } else {
            this.players.forEach(p => { added[p.id] = p.id === napoleon ? sign * 2 * unit : p.id === this.adjutant ? sign * unit : -sign * unit; });
        }
        this.players.forEach(p => { p.score += added[p.id]; });
        this.revealed = true;
        this.turn = null;
        this.emit({
            type: 'roundEnd', round: this.round, napoleon, adjutant: this.adjutant, declared, suit, side, win, unit, added,
            faces: this.players.map(p => p.faces), scores: this.players.map(p => p.score)
        });
        this.log(`${this.players[napoleon].name}は${side}枚で${win ? '勝ち' : '負け'}（宣言 ${declared}枚）`);
        if (this.round >= this.options.rounds) return this.endGame();
        this.startRound();
    }

    endGame() {
        this.phase = 'end';
        const best = Math.max(...this.players.map(p => p.score));
        this.winners = this.players.filter(p => p.score === best).map(p => p.id);
        this.emit({ type: 'end', winners: [...this.winners], scores: this.players.map(p => p.score) });
        this.log(`${this.winners.map(id => this.players[id].name).join('と')}の勝ちです`);
    }

    // ---- 道具 ----

    // 全員に見せてよい状態（イベントに付けて、画面がその時点の様子を描けるようにする）
    publicState() {
        return {
            phase: this.phase,
            round: this.round,
            rounds: this.options.rounds,
            rules: { ...this.options.rules },
            redeals: this.redeals,
            turn: this.turn,
            bids: this.bids.map(b => (b && b !== 'pass' ? { ...b } : b)),
            highest: this.highest ? { ...this.highest } : null,
            contract: this.contract ? { ...this.contract } : null,
            adjutantMode: this.adjutantMode,
            adjutantCard: this.adjutantCard,
            revealed: this.revealed,
            adjutant: this.revealed ? this.adjutant : undefined,
            trick: this.trick.map(t => ({ ...t })),
            trickNo: this.trickNo,
            players: this.players.map(p => ({
                id: p.id, name: p.name, isCPU: p.isCPU, count: p.hand.length, faces: p.faces, score: p.score, passed: this.passed[p.id]
            }))
        };
    }

    emit(event) {
        this.events.push({ seq: ++this.eventSeq, ...event, state: this.publicState() });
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
            options: structuredClone(this.options),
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
