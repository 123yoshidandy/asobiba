/**
 * ピノクル（2人用）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方はシードから決まる）
 *
 * カードは「ランク＋スート」の2文字（例：'9C'・'TD'・'JS'・'AH'）。T は10。スートは C♣・D♦・S♠・H♥
 * 札は 9・10・J・Q・K・A の各スート2枚ずつ、全部で48枚（同じ札が2枚ずつある）
 *
 * ルール（2人用）
 * - 12枚ずつ配り、次の1枚をめくって切り札のスートを決める（めくった札は山札の一番下に置く）。残りの山札は24枚（めくった札を含む）
 * - 親でない人が最初の札を出す。強さは A > 10 > K > Q > J > 9。最初のスートで一番強い札か、切り札を出した人がトリックを取る
 *   （同じ札が並んだら、先に出したほうが取る）
 * - 山札があるあいだ（最初の12トリック）：どの札を出してもよい。トリックを取った人は、手札から役（メルド）を1つだけ宣言でき、
 *   そのあと、取った人から順に山札を1枚ずつ引く
 * - 山札がなくなってから（最後の12トリック）：マスト・フォロー。最初のスートを持っていれば出し、出せるなら勝つ札を出す。
 *   持っていなければ切り札を出す（あれば）。役の宣言はもうできない
 * - 点札（カウンター）：A=11・10=10・K=4・Q=3・J=2・9=0。最後のトリックを取った人に10点。取った札の点札と役の点が、配りの得点
 * - 1000点を先取するか、決めた局数（1・3・5）の合計が高いほうの勝ち。同点なら続ける
 *
 * 公式ルールにないので、次のように決めた
 * - 役に使った札は手札に残り、相手にも見える。別の種類の役には、同じ札をまた使える
 * - 同じ名前の役は、1回の配りで1人1回だけ（ディクスは、手札にある切り札の9の数だけ）
 * - 切り札の9とめくった札の交換は入れない。めくった札が9なら、親にディクスの10点が入る
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const PLAYERS = 2;
export const HAND_SIZE = 12;
export const SUITS = ['S', 'H', 'C', 'D'];
export const RANKS = ['9', 'J', 'Q', 'K', 'T', 'A']; // 弱い順
export const COUNTER = { A: 11, T: 10, K: 4, Q: 3, J: 2, 9: 0 };
export const LAST_TRICK_POINTS = 10;
export const FIRST_DEALER = 1;
export const GOALS = ['p1000', 'h1', 'h3', 'h5'];
export const DEFAULT_GOAL = 'p1000';
export const GOAL_LABELS = { p1000: '1000点', h1: '1局', h3: '3局', h5: '5局' };
const MAX_LOGS = 200;
const MAX_EVENTS = 120;
// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { play: ['card'], meld: ['kind'], pass: [] };

export const normalizeGoal = (value) => (GOALS.includes(value) ? value : DEFAULT_GOAL);
export const SUIT_NAMES = { C: 'クラブ', D: 'ダイヤ', S: 'スペード', H: 'ハート' };
export const DECK = SUITS.flatMap(s => RANKS.flatMap(r => [r + s, r + s]));
export const suitOf = (card) => card[1];
export const rankPower = (card) => RANKS.indexOf(card[0]);
export const rankName = (card) => (card[0] === 'T' ? '10' : card[0]);
export const counterOf = (card) => COUNTER[card[0]];
export const cardLabel = (card) => `${SUIT_NAMES[suitOf(card)]}の${rankName(card)}`;

// 手札の並び：切り札を左に、ほかのスートはスートごとに、どれも強い順
export function sortCards(cards, trump = null) {
    const group = (card) => (suitOf(card) === trump ? -1 : SUITS.indexOf(suitOf(card)));
    return [...cards].sort((a, b) => group(a) - group(b) || rankPower(b) - rankPower(a));
}

export const countCards = (cards) => {
    const counts = {};
    cards.forEach(c => { counts[c] = (counts[c] ?? 0) + 1; });
    return counts;
};

// 後に出した札 follow が、先に出した札 lead に勝つか
export function beats(follow, lead, trump) {
    if (suitOf(follow) === suitOf(lead)) return rankPower(follow) > rankPower(lead);
    return suitOf(follow) === trump;
}

// トリック [{ seat, card }, { seat, card }] を取る席
export function trickWinner(trick, trump) {
    return beats(trick[1].card, trick[0].card, trump) ? trick[1].seat : trick[0].seat;
}

// 出せる札（重なりなし）。山札がなくなったあとは、マスト・フォローと、出せるなら勝つ
export function legalCards(hand, trick, trump, stockEmpty) {
    const unique = [...new Set(hand)];
    if (!stockEmpty || trick.length === 0) return unique;
    const lead = trick[0].card;
    const follow = unique.filter(c => suitOf(c) === suitOf(lead));
    if (follow.length > 0) {
        const higher = follow.filter(c => rankPower(c) > rankPower(lead));
        return higher.length > 0 ? higher : follow;
    }
    const trumps = unique.filter(c => suitOf(c) === trump);
    return trumps.length > 0 ? trumps : unique;
}

// ---- 役（メルド） ----

const NAMES = {
    run: 'ラン', double_run: 'ダブルラン', royal: '切り札のマリッジ', dix: 'ディクス（切り札の9）',
    pinochle: 'ピノクル', double_pinochle: 'ダブルピノクル',
    aces: 'エース・アラウンド', double_aces: 'ダブルエース', kings: 'キング・アラウンド', double_kings: 'ダブルキング',
    queens: 'クイーン・アラウンド', double_queens: 'ダブルクイーン', jacks: 'ジャック・アラウンド', double_jacks: 'ダブルジャック',
    roundhouse: 'ラウンドアバウト'
};

// 役の一覧（得点表）。need：必要な札と枚数。blockedBy：これを宣言済みなら、この役は出せない
export function meldSpecs(trump) {
    const around = (rank) => Object.fromEntries(SUITS.map(s => [rank + s, 1]));
    const double = (need) => Object.fromEntries(Object.entries(need).map(([card, n]) => [card, n * 2]));
    const run = Object.fromEntries(['A', 'T', 'K', 'Q', 'J'].map(r => [r + trump, 1]));
    const specs = [
        { kind: 'double_run', points: 1500, need: double(run) },
        { kind: 'run', points: 150, need: run, blockedBy: ['double_run'] },
        { kind: 'royal', points: 40, need: { ['K' + trump]: 1, ['Q' + trump]: 1 } },
        { kind: 'dix', points: 10, need: { ['9' + trump]: 1 } },
        { kind: 'double_pinochle', points: 300, need: { QS: 2, JD: 2 } },
        { kind: 'pinochle', points: 40, need: { QS: 1, JD: 1 }, blockedBy: ['double_pinochle'] },
        { kind: 'double_aces', points: 1000, need: double(around('A')) },
        { kind: 'aces', points: 100, need: around('A'), blockedBy: ['double_aces'] },
        { kind: 'double_kings', points: 800, need: double(around('K')) },
        { kind: 'kings', points: 80, need: around('K'), blockedBy: ['double_kings'] },
        { kind: 'double_queens', points: 600, need: double(around('Q')) },
        { kind: 'queens', points: 60, need: around('Q'), blockedBy: ['double_queens'] },
        { kind: 'double_jacks', points: 400, need: double(around('J')) },
        { kind: 'jacks', points: 40, need: around('J'), blockedBy: ['double_jacks'] },
        { kind: 'roundhouse', points: 240, need: Object.fromEntries(SUITS.flatMap(s => [['K' + s, 1], ['Q' + s, 1]])) }
    ];
    SUITS.filter(s => s !== trump).forEach(s => {
        specs.push({ kind: `marriage_${s}`, points: 20, need: { ['K' + s]: 1, ['Q' + s]: 1 } });
    });
    return specs.map(spec => ({ ...spec, name: spec.kind.startsWith('marriage_') ? `マリッジ（${SUIT_NAMES[spec.kind[9]]}）` : NAMES[spec.kind] }));
}

// 表に載せる役（得点表）。切り札のスートは H として並べる（画面の遊び方の表用）
export const meldTable = (trump = 'H') => meldSpecs(trump);

const isFull = (counts, need) => Object.entries(need).every(([card, n]) => (counts[card] ?? 0) >= n);

// いま宣言できる役：手札にある札だけで作れて、まだ宣言していないもの。点の高い順
// declared：その人が宣言した役の種類の並び
export function availableMelds(hand, declared, trump) {
    if (!trump) return [];
    const counts = countCards(hand);
    return meldSpecs(trump)
        .filter(spec => {
            if (!isFull(counts, spec.need)) return false;
            if (spec.blockedBy?.some(k => declared.includes(k))) return false;
            if (spec.kind === 'dix') return declared.filter(k => k === 'dix').length < counts['9' + trump];
            return !declared.includes(spec.kind);
        })
        .map(({ kind, name, points, need }) => ({
            kind, name, points,
            cards: Object.entries(need).flatMap(([card, n]) => Array(n).fill(card))
        }))
        .sort((a, b) => b.points - a.points);
}

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, goal }
    constructor(players, options = {}) {
        if (players.length !== PLAYERS) throw new Error(`人数は${PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed, goal: normalizeGoal(options.goal) };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU,
            hand: [], known: [], melds: [], taken: [], bonus: 0
        }));
        this.scores = [0, 0];
        this.round = 0;
        this.dealer = null;
        this.phase = 'play';         // play：札を出す / meld：トリックを取った人が役を選ぶ / end：終わり
        this.stock = [];             // 山札（先頭から引く。最後がめくった札）
        this.trumpCard = null;       // めくった札
        this.trump = null;
        this.trick = [];
        this.trickNo = 0;
        this.played = [];            // この配りで出された札
        this.turn = null;
        this.upDix = false;
        this.lastWinner = null;      // 直前のトリックを取った席（役の宣言のあと、この人から引く）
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

    actors() {
        return this.phase === 'end' ? [] : [this.turn];
    }

    stockEmpty() {
        return this.stock.length === 0;
    }

    // 出せる札
    legalFor(seat) {
        if (this.phase === 'play' && seat === this.turn) return legalCards(this.players[seat].hand, this.trick, this.trump, this.stockEmpty());
        return [];
    }

    // 宣言できる役
    meldOptions(seat) {
        if (this.phase !== 'meld' || seat !== this.turn) return [];
        return availableMelds(this.players[seat].hand, this.players[seat].melds.map(m => m.kind), this.trump);
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        if (!Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        const ok = command.type === 'play' ? this.play(playerId, command)
            : command.type === 'meld' ? this.meld(playerId, command)
                : this.pass(playerId);
        if (!ok) return false;
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = command[key]; });
        this.commands.push({ playerId, command: recorded });
        return true;
    }

    // { type: 'play', card }：手番の人が1枚出す
    play(seat, { card }) {
        if (this.phase !== 'play') return this.fail('今は札を出す場面ではありません');
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        const player = this.players[seat];
        if (typeof card !== 'string' || !player.hand.includes(card)) return this.fail('持っていない札です');
        if (!this.legalFor(seat).includes(card)) return this.fail(this.illegalReason(seat));
        player.hand.splice(player.hand.indexOf(card), 1);
        const k = player.known.indexOf(card);
        if (k >= 0) player.known.splice(k, 1);
        this.trick.push({ seat, card });
        this.played.push(card);
        this.emit({ type: 'play', seat, card });
        if (this.trick.length < PLAYERS) {
            this.turn = 1 - seat;
            return true;
        }
        this.finishTrick();
        return true;
    }

    illegalReason(seat) {
        const lead = this.trick[0]?.card;
        if (!lead) return 'その札は出せません';
        const hand = this.players[seat].hand;
        if (hand.some(c => suitOf(c) === suitOf(lead))) {
            return hand.some(c => suitOf(c) === suitOf(lead) && rankPower(c) > rankPower(lead))
                ? `${SUIT_NAMES[suitOf(lead)]}の、勝てる札を出します` : `${SUIT_NAMES[suitOf(lead)]}を出します`;
        }
        return `切り札（${SUIT_NAMES[this.trump]}）を出します`;
    }

    // { type: 'meld', kind }：トリックを取った人が、役を1つ宣言する
    meld(seat, { kind }) {
        if (this.phase !== 'meld' || seat !== this.turn) return this.fail('今は役を宣言できません');
        const option = this.meldOptions(seat).find(m => m.kind === kind);
        if (!option) return this.fail('その役は宣言できません');
        const player = this.players[seat];
        player.melds.push({ kind: option.kind, name: option.name, points: option.points, cards: [...option.cards] });
        player.bonus += option.points;
        // 見せた札：同じ札を何度使っても、手札に残っている分より多くは数えない
        const need = countCards(option.cards);
        const known = countCards(player.known);
        Object.entries(need).forEach(([card, n]) => {
            for (let i = known[card] ?? 0; i < n; i++) player.known.push(card);
        });
        this.emit({ type: 'meld', seat, kind: option.kind, name: option.name, points: option.points, cards: [...option.cards] });
        this.log(`${player.name}が${option.name}（${option.points}点）を宣言`);
        this.drawCards();
        return true;
    }

    // { type: 'pass' }：役を宣言しない
    pass(seat) {
        if (this.phase !== 'meld' || seat !== this.turn) return this.fail('今は役を宣言できません');
        this.drawCards();
        return true;
    }

    // ---- 進行 ----

    deal() {
        this.round++;
        this.dealer = (FIRST_DEALER + this.round - 1) % PLAYERS;
        const deck = shuffle([...DECK], this.random);
        const first = 1 - this.dealer;
        const hands = [[], []];
        for (let i = 0; i < HAND_SIZE * 2; i++) hands[(first + i) % PLAYERS].push(deck[i]);
        this.trumpCard = deck[HAND_SIZE * 2];
        this.trump = suitOf(this.trumpCard);
        this.stock = [...deck.slice(HAND_SIZE * 2 + 1), this.trumpCard];
        this.players.forEach((p, seat) => {
            p.hand = sortCards(hands[seat], this.trump);
            p.known = [];
            p.melds = [];
            p.taken = [];
            p.bonus = 0;
        });
        this.trick = [];
        this.trickNo = 1;
        this.played = [];
        this.lastWinner = null;
        this.phase = 'play';
        this.turn = first;
        // めくった札が9なら、親にディクスの10点
        this.upDix = this.trumpCard[0] === '9';
        if (this.upDix) this.players[this.dealer].bonus += COUNTER_DIX;
        this.emit({ type: 'deal', round: this.round, dealer: this.dealer, trumpCard: this.trumpCard });
        this.log(`第${this.round}局：親は${this.players[this.dealer].name}、切り札は${SUIT_NAMES[this.trump]}（${cardLabel(this.trumpCard)}をめくった）`);
        if (this.upDix) this.log(`${this.players[this.dealer].name}にディクス（めくった9）の${COUNTER_DIX}点`);
    }

    finishTrick() {
        const winner = trickWinner(this.trick, this.trump);
        const cards = this.trick.map(t => ({ ...t }));
        this.players[winner].taken.push(...cards.map(t => t.card));
        this.trick = [];
        this.lastWinner = winner;
        this.turn = winner;
        const last = this.trickNo === HAND_SIZE * 2;
        if (last) this.players[winner].bonus += LAST_TRICK_POINTS;
        this.emit({ type: 'trick', winner, cards, trickNo: this.trickNo, last });
        this.log(`${cards.map(t => `${this.players[t.seat].name} ${cardLabel(t.card)}`).join('、')} → ${this.players[winner].name}が取った`);
        if (last) return this.finishHand(winner);
        if (!this.stockEmpty()) {
            // 山札があるあいだ：役を宣言できるなら選ばせる。なければそのまま引く
            if (this.meldOptions2(winner).length > 0) {
                this.phase = 'meld';
                return;
            }
            return this.drawCards();
        }
        this.trickNo++;
    }

    // phase を meld にする前に、役があるかを調べる（meldOptions は phase を見るので別に持つ）
    meldOptions2(seat) {
        return availableMelds(this.players[seat].hand, this.players[seat].melds.map(m => m.kind), this.trump);
    }

    // 取った人から順に、山札を1枚ずつ引いて、次のトリックへ
    drawCards() {
        const winner = this.lastWinner;
        const drawn = [null, null];
        [winner, 1 - winner].forEach(seat => {
            const card = this.stock.shift();
            drawn[seat] = card;
            this.players[seat].hand = sortCards([...this.players[seat].hand, card], this.trump);
            // 最後に引く札は、めくった札（みんなが知っている）
            if (this.stock.length === 0 && card === this.trumpCard) this.players[seat].known.push(card);
        });
        this.phase = 'play';
        this.trickNo++;
        this.turn = winner;
        this.emit({ type: 'draw', winner, drawn });
    }

    // 配りの終わり：点札と役と最後のトリックを数える
    finishHand(lastWinner) {
        const detail = this.players.map(p => {
            const counters = p.taken.reduce((s, c) => s + counterOf(c), 0);
            const meld = p.melds.reduce((s, m) => s + m.points, 0) + (p.id === this.dealer && this.upDix ? COUNTER_DIX : 0);
            const last = p.id === lastWinner ? LAST_TRICK_POINTS : 0;
            return { counters, meld, last, total: counters + meld + last };
        });
        detail.forEach((d, seat) => { this.scores[seat] += d.total; });
        this.turn = null;
        this.phase = 'play'; // 終わりかどうかは下で決める
        this.emit({ type: 'handEnd', round: this.round, trump: this.trump, detail, scores: [...this.scores], dealer: this.dealer });
        this.log(`第${this.round}局：${detail.map((d, i) => `${this.players[i].name} ${d.total}点（役${d.meld}・点札${d.counters}${d.last ? '・最後のトリック10' : ''}）`).join(' / ')}`);
        if (this.goalReached()) return this.endGame();
        this.deal();
    }

    goalReached() {
        const goal = this.options.goal;
        const [a, b] = this.scores;
        if (a === b) return false;
        if (goal === 'p1000') return Math.max(a, b) >= 1000;
        return this.round >= Number(goal.slice(1));
    }

    endGame() {
        this.phase = 'end';
        this.turn = null;
        this.winners = [this.scores[0] > this.scores[1] ? 0 : 1];
        this.emit({ type: 'end', winners: [...this.winners], scores: [...this.scores] });
        this.log(`${this.players[this.winners[0]].name}の勝ちです（${this.scores[0]} 対 ${this.scores[1]}）`);
    }

    // ---- 道具 ----

    // 取った札の点札の合計（取ったトリックは全部表向きなので、見せてよい）
    takenPoints(seat) {
        return this.players[seat].taken.reduce((s, c) => s + counterOf(c), 0);
    }

    // 全員に見せてよい状態（イベントに付けて、画面がその時点の様子を描けるようにする）
    publicState() {
        return {
            phase: this.phase,
            round: this.round,
            dealer: this.dealer,
            goal: this.options.goal,
            scores: [...this.scores],
            trump: this.trump,
            trumpCard: this.stock.length > 0 ? this.trumpCard : null,
            upDix: this.upDix,   // めくった札が9（親にディクスの点が入っている）
            stockCount: this.stock.length,
            turn: this.turn,
            trickNo: this.trickNo,
            trick: this.trick.map(t => ({ ...t })),
            played: [...this.played],
            players: this.players.map(p => ({
                id: p.id, name: p.name, isCPU: p.isCPU, count: p.hand.length, known: sortCards(p.known, this.trump),
                melds: p.melds.map(m => ({ ...m, cards: [...m.cards] })), bonus: p.bonus,
                taken: p.taken.length / 2, takenPoints: p.taken.reduce((s, c) => s + counterOf(c), 0)
            }))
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

const COUNTER_DIX = 10;
