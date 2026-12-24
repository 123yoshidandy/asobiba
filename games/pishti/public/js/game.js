/**
 * ピシュティ（Pişti）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方はシードから決まる）
 *
 * カードは「ランク＋スート」（例：'AS'・'10D'・'KH'）。ランクは A・2〜10・J・Q・K、スートは S スペード・H ハート・D ダイヤ・C クラブ（52枚）
 *
 * ルール（トルコの取り札。公式のルールをもとにした簡易版）
 * - 2〜4人（4人も個人戦）。最初に場へ4枚を置き、いちばん上の1枚だけを表にする（残り3枚は伏せたまま）。各自に4枚ずつ配る。
 *   手札を使い切ったら、また4枚ずつ配る（山札がなくなるまで。1ラウンドで全部の札を使い切る）。表にした札が J のときは、配り直す
 * - 手番は、手札を1枚、場の上に出す。出した札が、場のいちばん上の札と同じランクか、J なら、場の札をぜんぶ取る
 *   （J は、どんな札の上でも取れる。場が空のときは、取るものがない）。取れないときは、そのまま場に重なる
 * - ピシュティ：場に1枚しかないときに取ると、同じランクなら10点。場の1枚が J で、J で取ると20点（J 以外の1枚を J で取っても、点は付かない）
 * - 最後の1手のあと、場に残った札は、最後に札を取った人のもの（ピシュティにはならない）
 * - ラウンドの終わりに、取った札で点を数える
 *   札の枚数が一番多い人 3点・クラブの2 2点・ダイヤの10 3点・A と J は 1枚ごとに1点・ピシュティの点
 *   （札の枚数は、同数だとだれにも入らない。ピシュティ抜きで、1ラウンドの札の点は合計16点）
 * - 目標の点（51点か151点）に届いた人がいれば、ラウンドの終わりでゲームが終わる。一番点の多い人の勝ち。
 *   一番が同点なら、次のラウンドで決める（最大 MAX_ROUNDS ラウンド。それでも同点なら、その全員を勝ちとする）。
 *   目標の点を「1ラウンド」にすると、1ラウンドで終わる（同点なら、その全員を勝ちとする）
 * - 最初に出す人は、ラウンドごとに1つずつ席が進む
 * 公式のルールにある、チーム戦（4人を2組）は、この簡易版にはない
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const HAND_SIZE = 4;
export const TABLE_START = 4;
export const HIDDEN_START = 3; // 最初の場の、伏せた札の枚数
export const TARGET_CHOICES = [0, 51, 151]; // 0 は「1ラウンドだけ」
export const DEFAULT_TARGET = 51;
export const MAX_ROUNDS = 15;
const MAX_LOGS = 300;
const MAX_EVENTS = 120;
// 操作の種類ごとに、記録する項目（出す札だけ）
export const COMMAND_FIELDS = { play: ['card'] };

export const SUITS = ['S', 'H', 'D', 'C'];
export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
export const SUIT_NAMES = { S: 'スペード', H: 'ハート', D: 'ダイヤ', C: 'クラブ' };
export const TWO_CLUBS = '2C';
export const TEN_DIAMONDS = '10D';
// ラウンドの点
export const POINTS = { cards: 3, ace: 1, jack: 1, twoClubs: 2, tenDiamonds: 3, pishti: 10, jackPishti: 20 };

export const suitOf = (card) => card.slice(-1);
export const rankOf = (card) => card.slice(0, -1);
export const isJack = (card) => rankOf(card) === 'J';
export const isAce = (card) => rankOf(card) === 'A';
export const DECK = SUITS.flatMap(s => RANKS.map(r => r + s));

export const cardName = (card) => `${SUIT_NAMES[suitOf(card)]}の${rankOf(card)}`;

// 並び：ランクの小さい順、同じランクならスペード・ハート・ダイヤ・クラブの順
export const sortCards = (cards) => [...cards].sort((a, b) => RANKS.indexOf(rankOf(a)) - RANKS.indexOf(rankOf(b)) || SUITS.indexOf(suitOf(a)) - SUITS.indexOf(suitOf(b)));

export const normalizeTarget = (value) => (TARGET_CHOICES.includes(Number(value)) ? Number(value) : DEFAULT_TARGET);
export const targetLabel = (target) => (target === 0 ? '1ラウンド' : `${target}点`);

// 札の点（ピシュティ以外）：A と J は1点、クラブの2は2点、ダイヤの10は3点
export const cardPoints = (card) => (isAce(card) ? POINTS.ace : isJack(card) ? POINTS.jack : card === TWO_CLUBS ? POINTS.twoClubs : card === TEN_DIAMONDS ? POINTS.tenDiamonds : 0);

// card を、いちばん上が top の場（空なら null）に出して、場を取れるか
export const captures = (card, top) => top !== null && top !== undefined && (isJack(card) || rankOf(card) === rankOf(top));

// いちばん上が top で pileCount 枚の場を card で取ると、ピシュティの点（なければ 0）。同じランクで取ったときだけ付く
export const pishtiPoints = (card, top, pileCount) => (pileCount === 1 && captures(card, top) && rankOf(card) === rankOf(top) ? (isJack(card) ? POINTS.jackPishti : POINTS.pishti) : 0);

// 打てる手の一覧 [{ card }]（手札のどの札でも出せる）
export const legalMoves = (hand) => [...new Set(hand)].map(card => ({ card }));

// 取った札の一覧（席ごと）とピシュティの点から、そのラウンドの点を数える
// pishtis：席ごとの { normal, jack }（ピシュティの回数）
// 返す値：cards（枚数と勝った席）、aces・jacks（枚数）、twoClubs・tenDiamonds（持っている席）、pishti、points（席ごとの点）
export function scoreRound(captured, pishtis = captured.map(() => ({ normal: 0, jack: 0 }))) {
    const most = (counts) => {
        const top = Math.max(...counts);
        const leaders = counts.flatMap((n, seat) => (n === top ? [seat] : []));
        return top > 0 && leaders.length === 1 ? leaders[0] : null;
    };
    const holder = (card) => { const seat = captured.findIndex(list => list.includes(card)); return seat >= 0 ? seat : null; };
    const cards = captured.map(list => list.length);
    const aces = captured.map(list => list.filter(isAce).length);
    const jacks = captured.map(list => list.filter(isJack).length);
    const winners = { cards: most(cards), twoClubs: holder(TWO_CLUBS), tenDiamonds: holder(TEN_DIAMONDS) };
    const pishtiPts = pishtis.map(p => p.normal * POINTS.pishti + p.jack * POINTS.jackPishti);
    const points = captured.map((_, seat) => (winners.cards === seat ? POINTS.cards : 0) + (winners.twoClubs === seat ? POINTS.twoClubs : 0)
        + (winners.tenDiamonds === seat ? POINTS.tenDiamonds : 0) + aces[seat] * POINTS.ace + jacks[seat] * POINTS.jack + pishtiPts[seat]);
    return {
        cards: { counts: cards, winner: winners.cards },
        aces: { counts: aces },
        jacks: { counts: jacks },
        twoClubs: winners.twoClubs,
        tenDiamonds: winners.tenDiamonds,
        pishti: { normal: pishtis.map(p => p.normal), jack: pishtis.map(p => p.jack), points: pishtiPts },
        points
    };
}

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, target, cpuLevel }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed, target: normalizeTarget(options.target), cpuLevel: typeof options.cpuLevel === 'string' ? options.cpuLevel : 'normal' };
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU,
            hand: [], captured: [], shown: [], pishti: { normal: 0, jack: 0 }, score: 0
        }));
        this.round = 0;
        this.phase = 'play';         // play：出す / end：終わり
        this.deck = [];
        this.pile = [];              // 場の札（下から順。いちばん上が最後）
        this.hidden = 0;             // 場の下のほうの、伏せたままの札の枚数
        this.played = [];            // このラウンドで、みんなが表で見た札（最初の表の札と、出された札）
        this.turn = 0;
        this.first = 0;              // このラウンドで最初に出す席
        this.dealNo = 0;             // このラウンドで何回目の配りか
        this.lastCapturer = null;
        this.lastRound = null;       // 直前のラウンドの結果 { round, details }
        this.history = [];           // ラウンドごとの点 [[席ごとの点]]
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

    // 今操作が必要な人
    actors() {
        return this.phase === 'play' ? [this.turn] : [];
    }

    top() {
        return this.pile.at(-1) ?? null;
    }

    legalFor(seat) {
        if (this.phase !== 'play' || seat !== this.turn) return [];
        return legalMoves(this.players[seat].hand);
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        if (command.type !== 'play' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (!this.play(playerId, command)) return false;
        this.commands.push({ playerId, command: { type: 'play', card: command.card } });
        return true;
    }

    // { type: 'play', card }：手番の人が1枚出す。受け付けたら true。断ったら false
    play(seat, { card }) {
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        const player = this.players[seat];
        if (typeof card !== 'string' || !player.hand.includes(card)) return this.fail('持っていない札です');

        const before = this.top();
        const count = this.pile.length;
        player.hand.splice(player.hand.indexOf(card), 1);
        this.played.push(card);
        if (captures(card, before)) {
            const pishtiPts = pishtiPoints(card, before, count);
            const hiddenCards = this.pile.slice(0, this.hidden);
            const taken = [...this.pile, card];
            player.captured.push(...taken);
            player.shown.push(...taken.filter(c => !hiddenCards.includes(c)));
            if (pishtiPts > 0) player.pishti[isJack(card) ? 'jack' : 'normal']++;
            this.pile = [];
            this.hidden = 0;
            this.lastCapturer = seat;
            this.log(pishtiPts > 0
                ? `${player.name}は${cardName(card)}で、場の${cardName(before)}を取りました（${isJack(card) ? 'ジャック・' : ''}ピシュティ ${pishtiPts}点）`
                : `${player.name}は${cardName(card)}で、場の${taken.length}枚を取りました`);
            this.emit({ type: 'play', seat, card, capture: true, taken: count, before, pishti: pishtiPts, count: taken.length });
        } else {
            this.pile.push(card);
            this.log(`${player.name}は${cardName(card)}を出しました`);
            this.emit({ type: 'play', seat, card, capture: false, taken: 0, before, pishti: 0, count: 0 });
        }
        this.advance(seat);
        return true;
    }

    // ---- 進行 ----

    startRound() {
        this.round++;
        // 表にする札（4枚のいちばん上）が J のときは、配り直す
        let deck;
        let tries = 0;
        do {
            deck = shuffle([...DECK], this.random);
        } while (isJack(deck[TABLE_START - 1]) && ++tries < 100);
        this.deck = deck;
        this.pile = this.deck.splice(0, TABLE_START);
        this.hidden = HIDDEN_START;
        this.played = [this.top()];
        this.players.forEach(p => { p.captured = []; p.shown = []; p.pishti = { normal: 0, jack: 0 }; p.hand = []; });
        this.lastCapturer = null;
        this.dealNo = 0;
        this.first = (this.round - 1) % this.players.length;
        this.turn = this.first;
        this.log(`第${this.round}ラウンド`);
        this.dealHands();
    }

    dealHands() {
        this.dealNo++;
        this.players.forEach(p => { p.hand = sortCards(this.deck.splice(0, HAND_SIZE)); });
        this.emit({ type: 'deal', round: this.round, dealNo: this.dealNo, hands: this.players.map(p => [...p.hand]) });
    }

    // 次の手番へ。全員の手札がなくなったら、配り直すか、ラウンドを終える
    advance(seat) {
        if (this.players.every(p => p.hand.length === 0)) {
            if (this.deck.length > 0) {
                this.turn = (seat + 1) % this.players.length;
                this.dealHands();
                return;
            }
            this.finishRound();
            return;
        }
        this.turn = (seat + 1) % this.players.length;
    }

    // ラウンドの終わり：場に残った札は最後に取った人のもの。点を数えて足す
    finishRound() {
        if (this.pile.length > 0 && this.lastCapturer !== null) {
            const owner = this.players[this.lastCapturer];
            const rest = this.pile;
            const hiddenCards = rest.slice(0, this.hidden);
            owner.captured.push(...rest);
            owner.shown.push(...rest.filter(c => !hiddenCards.includes(c)));
            this.pile = [];
            this.hidden = 0;
            this.log(`${owner.name}が場に残った札${rest.length}枚を取りました`);
            this.emit({ type: 'sweep', seat: this.lastCapturer, count: rest.length });
        }
        const details = scoreRound(this.players.map(p => p.captured), this.players.map(p => ({ ...p.pishti })));
        this.players.forEach((p, i) => { p.score += details.points[i]; });
        this.history.push([...details.points]);
        this.lastRound = { round: this.round, details: structuredClone(details) };
        this.turn = null;
        this.emit({ type: 'roundEnd', round: this.round, details: structuredClone(details), scores: this.players.map(p => p.score) });
        this.log(`第${this.round}ラウンドが終わりました（${this.players.map((p, i) => `${p.name}+${details.points[i]}`).join('・')}）`);
        const scores = this.players.map(p => p.score);
        const top = Math.max(...scores);
        const leaders = scores.filter(s => s === top).length;
        const target = this.options.target;
        if (target === 0 || (top >= target && leaders === 1) || this.round >= MAX_ROUNDS) return this.endGame();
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
    // 場は、いちばん上の札と枚数だけ（下の伏せた札は含めない）。みんなが見た札（played）は、数えるのに使ってよい
    publicState() {
        return {
            phase: this.phase,
            round: this.round,
            target: this.options.target,
            turn: this.turn,
            first: this.first,
            dealNo: this.dealNo,
            deckCount: this.deck.length,
            top: this.top(),
            pileCount: this.pile.length,
            pileKnown: this.pile.slice(this.hidden), // 場のうち、表で見えた札（下から順）
            played: [...this.played],
            lastCapturer: this.lastCapturer,
            lastRound: this.lastRound ? structuredClone(this.lastRound) : null,
            history: this.history.map(points => [...points]),
            players: this.players.map(p => ({
                id: p.id, name: p.name, isCPU: p.isCPU, count: p.hand.length,
                cards: p.captured.length, aces: p.shown.filter(isAce).length, jacks: p.shown.filter(isJack).length,
                twoClubs: p.shown.includes(TWO_CLUBS), tenDiamonds: p.shown.includes(TEN_DIAMONDS),
                pishti: p.pishti.normal + p.pishti.jack, score: p.score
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
