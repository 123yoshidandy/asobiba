/**
 * ピケ（Piquet）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方はシードから決まる）
 *
 * カードは「ランク＋スート」の2文字（例：'7C'・'TD'・'KS'・'AH'）。T は10。スートは C♣・D♦・S♠・H♥
 * 席は 0 と 1 の2人
 *
 * ルール（簡略にした点は README に書いた）
 * - 7・8・9・10・J・Q・K・A の32枚（強さもこの順）。1回の配り（ディール）：各自に12枚、残り8枚が山札（タロン）
 *   親でない人がエルダー（先に出す側・先に交換する側）、親がヤンガー。親はディールごとに交代する
 * - 交換：エルダーは山札の上から1〜5枚、手札を捨てて同じ枚数を引く。そのあとヤンガーが、残った山札の枚数まで（0枚でもよい）交換する
 * - 宣言（交換のあと、手札で自動的に比べる。強いほうだけが得点する）
 *   ポイント：いちばん枚数の多いスートの枚数。同数なら、札の数の合計（A は11、K・Q・J・10 は10、9〜7 はそのまま）が大きいほうが勝ち。得点は枚数
 *   シークエンス：同じスートの3枚以上の連続（7-8-9-10-J-Q-K-A の順）。長いほう（同じ長さなら、いちばん上の札が高いほう）が勝つ。
 *     得点：3枚 3・4枚 4・5枚 15・6枚 16・7枚 17・8枚 18。勝った人は、自分のシークエンスすべての分を得る
 *   セット：同じ数の3枚以上（A・K・Q・J・10 のどれか）。多いほう（同じ枚数なら数の大きいほう）が勝つ。得点：3枚 3・4枚 14。勝った人は、自分のセットすべての分を得る
 *   勝った種類の札は、相手にも見える（相手の手札のうち、その札が何かが分かる）
 * - トリック（12回）：エルダーが先に出す。出された札と同じスートを持っていれば、それを出す（なければ何でもよい。切り札はない）。
 *   同じスートの高いほうが取り、取った人が次に先に出す
 *   得点：10 以上（10・J・Q・K・A）の札を先に出すと1点。後から出した人が、10 以上の札でトリックを取ると1点。最後のトリックを取ると1点
 * - ディールの終わり：トリックを7回以上取った人に10点（12回全部取ると40点）。6回ずつなら、だれにも入らない
 * - ゲーム：決めた回数のディールを終えて、点が高い人の勝ち（同点なら、もう1ディール）
 *
 * 公式ルールにないので、次のように決めた
 * - 最初の親は席1（自分がエルダーで先に出す）。親はディールごとに交代する
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const PLAYERS = 2;
export const HAND_SIZE = 12;
export const TALON_SIZE = 8;
export const ELDER_MAX = 5;
export const SUITS = ['C', 'D', 'S', 'H'];
export const RANKS = ['7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
export const DEALS = [2, 4, 6];
export const DEFAULT_DEALS = 4;
export const FIRST_DEALER = 1;
export const MAJORITY_POINTS = 10;
export const CAPOT_POINTS = 40;
export const LAST_TRICK_POINTS = 1;
export const HIGH_RANK = 3; // 10 以上（RANKS の位置）の札が「高い札」
const MAX_LOGS = 200;
const MAX_EVENTS = 160;
// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { exchange: ['cards'], play: ['card'] };

export const normalizeDeals = (value) => (DEALS.includes(Number(value)) ? Number(value) : DEFAULT_DEALS);
export const SUIT_NAMES = { C: 'クラブ', D: 'ダイヤ', S: 'スペード', H: 'ハート' };
export const DECK = SUITS.flatMap(s => RANKS.map(r => r + s));
export const suitOf = (card) => card[1];
export const rankIndex = (card) => RANKS.indexOf(card[0]);
export const isHigh = (card) => rankIndex(card) >= HIGH_RANK;
export const otherSeat = (seat) => 1 - seat;
export const rankLabel = (card) => (card[0] === 'T' ? '10' : card[0]);
// ポイントの同数比べに使う、札の数（A は11、10・J・Q・K は10、あとはそのまま）
export const pipOf = (card) => (card[0] === 'A' ? 11 : isHigh(card) ? 10 : Number(card[0]));
export const SEQUENCE_POINTS = { 3: 3, 4: 4, 5: 15, 6: 16, 7: 17, 8: 18 };
export const SET_POINTS = { 3: 3, 4: 14 };
export const CATEGORY_NAMES = { point: 'ポイント', sequence: 'シークエンス', set: 'セット' };

// 手札の並び：スートの順に、同じスートは強い順
export function sortCards(cards) {
    return [...cards].sort((a, b) => SUITS.indexOf(suitOf(a)) - SUITS.indexOf(suitOf(b)) || rankIndex(b) - rankIndex(a));
}

// トリックを取る人（2人の2枚）。同じスートの高いほう。出し直せない（スートが違えば、先に出した人）
export function trickWinner(trick) {
    const [a, b] = trick;
    return suitOf(b.card) === suitOf(a.card) && rankIndex(b.card) > rankIndex(a.card) ? b.seat : a.seat;
}

// 出せる札。受ける側は、最初のスートを持っていればそのスートを出す
export function legalCards(cards, trick) {
    if (trick.length === 0) return [...cards];
    const follow = cards.filter(c => suitOf(c) === suitOf(trick[0].card));
    return follow.length > 0 ? follow : [...cards];
}

// ---- 宣言 ----

// 手札から、ポイント・シークエンス・セットの申告を作る
export function analyzeHand(hand) {
    let point = null;
    const sequences = [];
    for (const suit of SUITS) {
        const cards = hand.filter(c => suitOf(c) === suit).sort((a, b) => rankIndex(a) - rankIndex(b));
        if (cards.length === 0) continue;
        const sum = cards.reduce((s, c) => s + pipOf(c), 0);
        if (!point || cards.length > point.count || (cards.length === point.count && sum > point.sum)) point = { suit, count: cards.length, sum, cards };
        let run = [cards[0]];
        const close = () => {
            if (run.length >= 3) sequences.push({ suit, cards: [...run], length: run.length, top: rankIndex(run.at(-1)), points: SEQUENCE_POINTS[run.length] });
        };
        for (let i = 1; i < cards.length; i++) {
            if (rankIndex(cards[i]) === rankIndex(run.at(-1)) + 1) run.push(cards[i]);
            else {
                close();
                run = [cards[i]];
            }
        }
        close();
    }
    const sets = [];
    for (let r = HIGH_RANK; r < RANKS.length; r++) {
        const cards = hand.filter(c => rankIndex(c) === r);
        if (cards.length >= 3) sets.push({ rank: r, cards, length: cards.length, points: SET_POINTS[cards.length] });
    }
    return { point, sequences, sets };
}

// 申告の強さ（大きいほうが勝つ）。なければ null
const bestOf = (list, key) => list.reduce((best, item) => (!best || compareKeys(key(item), key(best)) > 0 ? item : best), null);
const compareKeys = (a, b) => {
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
    return 0;
};

// 2人の手札で宣言を比べる。{ results: [{ cat, winner, points, cards, text }], gains: [席ごとの点], revealed: [席ごとの見せる札] }
export function compareDeclarations(hands) {
    const infos = hands.map(analyzeHand);
    const results = [];
    const gains = [0, 0];
    const revealed = [[], []];
    const decide = (cat, keys, pointsOf, cardsOf, textOf) => {
        const [a, b] = keys;
        let winner = null;
        if (a && b) {
            const c = compareKeys(a, b);
            winner = c > 0 ? 0 : c < 0 ? 1 : null;
        } else if (a || b) winner = a ? 0 : 1;
        if (!a && !b) {
            results.push({ cat, winner: null, points: 0, cards: [], text: 'なし' });
            return;
        }
        if (winner === null) {
            results.push({ cat, winner: null, points: 0, cards: [], text: 'ひきわけ' });
            return;
        }
        const points = pointsOf(winner);
        gains[winner] += points;
        const cards = cardsOf(winner);
        cards.forEach(c => { if (!revealed[winner].includes(c)) revealed[winner].push(c); });
        results.push({ cat, winner, points, cards, text: textOf(winner) });
    };
    decide('point', infos.map(i => (i.point ? [i.point.count, i.point.sum] : null)),
        (w) => infos[w].point.count, (w) => [...infos[w].point.cards],
        (w) => `${SUIT_NAMES[infos[w].point.suit]} ${infos[w].point.count}枚`);
    const bestSeq = infos.map(i => bestOf(i.sequences, s => [s.length, s.top]));
    decide('sequence', bestSeq.map(s => (s ? [s.length, s.top] : null)),
        (w) => infos[w].sequences.reduce((sum, s) => sum + s.points, 0), (w) => infos[w].sequences.flatMap(s => s.cards),
        (w) => infos[w].sequences.map(s => `${SUIT_NAMES[s.suit]}の${s.length}枚`).join('・'));
    const bestSet = infos.map(i => bestOf(i.sets, s => [s.length, s.rank]));
    decide('set', bestSet.map(s => (s ? [s.length, s.rank] : null)),
        (w) => infos[w].sets.reduce((sum, s) => sum + s.points, 0), (w) => infos[w].sets.flatMap(s => s.cards),
        (w) => infos[w].sets.map(s => `${rankLabel(s.cards[0])}の${s.length}枚`).join('・'));
    return { results, gains, revealed };
}

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, deals }
    constructor(players, options = {}) {
        if (players.length !== PLAYERS) throw new Error(`人数は${PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed, deals: normalizeDeals(options.deals) };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU,
            hand: [],        // 手札
            discards: [],    // 交換で捨てた札（本人だけが知っている）
            tricks: 0
        }));
        this.scores = [0, 0];
        this.round = 0;
        this.dealer = null;
        this.elder = null;
        this.phase = 'exchange';     // exchange：交換 / play：トリック / end：終わり
        this.stock = [];             // 山札（先頭が上）
        this.exchanged = [null, null]; // 席ごとの交換した枚数（まだなら null）
        this.declaration = null;     // 宣言の結果（交換が終わるまで null）
        this.revealed = [[], []];    // 宣言で見せた札
        this.trick = [];             // 場のトリック [{ seat, card }]
        this.history = [];           // 終わったトリック [{ cards: [{ seat, card }], winner }]
        this.turn = null;
        this.dealStart = [0, 0];     // このディールが始まったときの点
        this.dealResult = null;      // 今のディールの結果（終わるまで null。次のディールが始まると消える）
        this.lastDeal = null;        // 最後に終わったディールの結果
        this.dealResults = [];       // 終わったディールの結果（最初から）
        this.winners = [];
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;     // 上限で前から捨てた行の数
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
        this.quiet = false;          // true のあいだは、ログ・イベントを残さず、ディールが終わったら止まる（CPU の読み用）
        this.deal();
    }

    isOver() {
        return this.phase === 'end';
    }

    // 今操作が必要な人
    actors() {
        return this.phase !== 'end' && this.turn !== null ? [this.turn] : [];
    }

    // 交換できる枚数の範囲（交換の番の人だけ）
    exchangeRange(seat) {
        if (this.phase !== 'exchange' || seat !== this.turn) return null;
        return seat === this.elder ? { min: 1, max: Math.min(ELDER_MAX, this.stock.length) } : { min: 0, max: this.stock.length };
    }

    legalFor(seat) {
        if (this.phase !== 'play' || seat !== this.turn) return [];
        return legalCards(this.players[seat].hand, this.trick);
    }

    // 見せた札のうち、まだ出していないもの（席ごと）
    knownCards() {
        return this.revealed.map((cards, seat) => cards.filter(c => this.players[seat].hand.includes(c)));
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        if (!Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (command.card !== undefined && typeof command.card !== 'string') return this.fail('操作が正しくありません');
        if (command.cards !== undefined && (!Array.isArray(command.cards) || command.cards.some(c => typeof c !== 'string'))) return this.fail('操作が正しくありません');
        const handler = { exchange: this.exchange, play: this.play }[command.type];
        if (!handler.call(this, playerId, command)) return false;
        if (!this.quiet) {
            const recorded = { type: command.type };
            COMMAND_FIELDS[command.type].forEach(key => {
                if (command[key] !== undefined) recorded[key] = Array.isArray(command[key]) ? [...command[key]] : command[key];
            });
            this.commands.push({ playerId, command: recorded });
        }
        return true;
    }

    // { type: 'exchange', cards }：手札から cards を捨てて、山札の上から同じ枚数を引く（0枚＝交換しない）
    exchange(seat, { cards = [] }) {
        if (this.phase !== 'exchange') return this.fail('今は交換できません');
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        const range = this.exchangeRange(seat);
        if (cards.length < range.min) return this.fail(`${range.min}枚以上は交換します`);
        if (cards.length > range.max) return this.fail(`交換できるのは${range.max}枚までです`);
        const player = this.players[seat];
        const rest = [...player.hand];
        for (const card of cards) {
            const i = rest.indexOf(card);
            if (i < 0) return this.fail('持っていない札です');
            rest.splice(i, 1);
        }
        const drawn = this.stock.splice(0, cards.length);
        player.discards = [...cards];
        player.hand = sortCards([...rest, ...drawn]);
        this.exchanged[seat] = cards.length;
        this.emit({ type: 'exchange', seat, count: cards.length });
        this.log(`${player.name}が${cards.length}枚交換しました`);
        if (seat === this.elder) {
            this.turn = otherSeat(seat);
            return true;
        }
        return this.startPlay();
    }

    // 交換が終わったら、宣言を比べて、トリックに入る
    startPlay() {
        const result = compareDeclarations(this.players.map(p => p.hand));
        this.declaration = { results: result.results, gains: result.gains };
        this.revealed = result.revealed.map(cards => [...cards]);
        result.gains.forEach((g, seat) => { this.scores[seat] += g; });
        this.phase = 'play';
        this.turn = this.elder;
        this.emit({ type: 'declare', results: structuredClone(result.results), gains: [...result.gains] });
        result.results.forEach(r => {
            if (r.winner !== null) this.log(`${CATEGORY_NAMES[r.cat]}：${this.players[r.winner].name}（${r.text}）+${r.points}点`);
            else this.log(`${CATEGORY_NAMES[r.cat]}：${r.text}`);
        });
        return true;
    }

    // { type: 'play', card }：手番の人が1枚出す
    play(seat, { card }) {
        if (this.phase !== 'play') return this.fail('今は札を出せません');
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        const player = this.players[seat];
        if (!player.hand.includes(card)) return this.fail('持っていない札です');
        if (!this.legalFor(seat).includes(card)) return this.fail(`${SUIT_NAMES[suitOf(this.trick[0].card)]}を出します`);
        player.hand.splice(player.hand.indexOf(card), 1);
        const leading = this.trick.length === 0;
        this.trick.push({ seat, card });
        const lead = leading && isHigh(card) ? 1 : 0;
        if (lead) this.scores[seat] += 1;
        this.emit({ type: 'play', seat, card, lead });
        if (this.trick.length < PLAYERS) {
            this.turn = otherSeat(seat);
            return true;
        }
        return this.finishTrick();
    }

    // ---- 進行 ----

    deal() {
        this.round++;
        this.dealer = (FIRST_DEALER + this.round - 1) % PLAYERS;
        this.elder = otherSeat(this.dealer);
        const deck = shuffle([...DECK], this.random);
        this.players[this.elder].hand = sortCards(deck.slice(0, HAND_SIZE));
        this.players[this.dealer].hand = sortCards(deck.slice(HAND_SIZE, HAND_SIZE * 2));
        this.stock = deck.slice(HAND_SIZE * 2);
        this.players.forEach(p => { p.discards = []; p.tricks = 0; });
        this.exchanged = [null, null];
        this.declaration = null;
        this.revealed = [[], []];
        this.phase = 'exchange';
        this.trick = [];
        this.history = [];
        this.dealStart = [...this.scores];
        this.dealResult = null;
        this.turn = this.elder;
        this.emit({ type: 'deal', round: this.round, dealer: this.dealer });
        this.log(`第${this.round}ディール：親は${this.players[this.dealer].name}、先に出すエルダーは${this.players[this.elder].name}`);
    }

    finishTrick() {
        const winner = trickWinner(this.trick);
        const cards = this.trick.map(t => ({ ...t }));
        const last = this.history.length === HAND_SIZE - 1;
        // 後から出した人が、高い札で取ると1点。最後のトリックを取ると1点
        const follower = this.trick[1].seat;
        const win = winner === follower && isHigh(this.trick[1].card) ? 1 : 0;
        const lastPoint = last ? LAST_TRICK_POINTS : 0;
        this.scores[winner] += win + lastPoint;
        this.players[winner].tricks++;
        this.history.push({ cards, winner });
        this.trick = [];
        this.emit({ type: 'trick', winner, cards, win, last: lastPoint });
        if (last) return this.finishDeal(winner);
        this.turn = winner;
        return true;
    }

    // 1回のディールの終わり：トリックの多数の点を足す
    finishDeal(lastWinner) {
        const tricks = this.players.map(p => p.tricks);
        const gain = tricks.map(t => (t === HAND_SIZE ? CAPOT_POINTS : t > HAND_SIZE / 2 ? MAJORITY_POINTS : 0));
        gain.forEach((g, seat) => { this.scores[seat] += g; });
        this.turn = null;
        // このディールで増えた点を、宣言・多数・トリックの点（先に出す・取る・最後）に分けて見せる
        const total = this.scores.map((score, seat) => score - this.dealStart[seat]);
        const declared = this.declaration.gains;
        this.dealResult = this.lastDeal = {
            round: this.round, lastWinner, tricks, majority: gain, declared, play: total.map((t, seat) => t - gain[seat] - declared[seat]),
            total, scores: [...this.scores]
        };
        this.dealResults.push(this.dealResult);
        this.emit({ type: 'dealEnd', ...structuredClone(this.dealResult) });
        this.log(`第${this.round}ディールの終わり：${this.players.map((p, i) => `${p.name} ${tricks[i]}トリック${gain[i] ? ` +${gain[i]}` : ''}`).join('、')}`);
        const [a, b] = this.scores;
        if (this.round >= this.options.deals && a !== b) return this.endGame(a > b ? 0 : 1);
        if (!this.quiet) this.deal();
        return true;
    }

    endGame(winner) {
        this.phase = 'end';
        this.turn = null;
        this.winners = [winner];
        this.emit({ type: 'end', winners: [...this.winners], scores: [...this.scores] });
        this.log(`${this.players[winner].name}の勝ちです`);
        return true;
    }

    // ---- 道具 ----

    cardText(card) {
        return `${SUIT_NAMES[suitOf(card)]}の${rankLabel(card)}`;
    }

    // 全員に見せてよい状態（イベントに付けて、画面がその時点の様子を描けるようにする）
    publicState() {
        return {
            phase: this.phase,
            round: this.round,
            deals: this.options.deals,
            dealer: this.dealer,
            elder: this.elder,
            scores: [...this.scores],
            stockCount: this.stock.length,
            exchanged: [...this.exchanged],
            declaration: this.declaration ? structuredClone(this.declaration) : null,
            known: this.knownCards(),
            revealed: this.revealed.map(cards => [...cards]),
            turn: this.turn,
            trick: this.trick.map(t => ({ ...t })),
            history: this.history.map(h => ({ cards: h.cards.map(t => ({ ...t })), winner: h.winner })),
            players: this.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU, count: p.hand.length, tricks: p.tricks }))
        };
    }

    // 手札は本人にしか見せないので、イベントには全員分を付けておき、ビューを作るときに本人の分だけにする
    emit(event) {
        if (this.quiet) return;
        this.events.push({ seq: ++this.eventSeq, ...event, state: this.publicState(), hands: this.players.map(p => [...p.hand]) });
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

    // CPU の読み用：トリックの途中の状態を、見えない札（相手の手札）を決めて作り直した、記録を残さないゲーム
    // hands：席ごとの手札
    static forSearch(state, hands) {
        const game = Object.create(Game.prototype);
        game.options = { deals: state.deals };
        game.players = state.players.map((p, id) => ({ id, name: p.name, isCPU: p.isCPU, hand: [...hands[id]], discards: [], tricks: p.tricks }));
        game.scores = [...state.scores];
        game.round = state.round;
        game.dealer = state.dealer;
        game.elder = state.elder;
        game.dealStart = [...state.scores];
        game.phase = 'play';
        game.stock = [];
        game.exchanged = [...state.exchanged];
        game.declaration = state.declaration;
        game.revealed = state.revealed.map(cards => [...cards]);
        game.trick = state.trick.map(t => ({ ...t }));
        game.history = state.history.map(h => ({ cards: h.cards.map(t => ({ ...t })), winner: h.winner }));
        game.turn = state.turn;
        game.dealResult = null;
        game.dealResults = [];
        game.winners = [];
        game.commands = [];
        game.logs = [];
        game.events = [];
        game.eventSeq = 0;
        game.lastError = null;
        game.quiet = true;
        return game;
    }
}
