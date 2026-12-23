/**
 * ゴニンカンのゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方はシードから決まる）
 *
 * カードは「ランク＋マーク」の2文字（例：'AS'・'TD'・'3C'）。T は10。マークは S♠・H♥・D♦・C♣。ジョーカーは 'JO'（1枚）
 * 席は時計回りに 0→1→2→3→4
 *
 * ルール（日本のゴニンカン。もとは6人の遊び方で、地方・遊ぶ人で差が大きいので、採ったものをここに書く）
 * - 5人。トランプ1組から、クラブ・ダイヤ・ハートの2を抜き、ジョーカーを加えた50枚を、10枚ずつ配る（残りの札はなし）
 * - ラウンドごとに、切り札（役）が、クラブ → ダイヤ → ハートの順に回る（3ラウンドで一巡）
 * - 「関係」：切り札のエースを持つ人と、ジョーカーを持つ人の2人（同じ人が両方持っていたら、配り直す）。残りの3人は「無関係」
 *   本家は関係の2人が「関係」と名乗って席を離すが、本作は名乗らず、2人は、相手がだれかを知ったまま、隠して戦う
 *   （切り札のエースか、ジョーカーが出たとき、出した人が関係だとわかる。無関係の人は、自分が無関係だとだけ知っている）
 *   選べるルール「関係を公開」：配ったときから、2人を全員に見せる（本家の名乗りに近い）
 * - 始めるのは、ラウンドごとに1つずつ回す席（第1ラウンドは席0）。時計回りに1枚ずつ出す（トリック）。10回で終わり
 * - 出されたマークを持っていれば、それを出す（マスト・フォロー）。なければ何でもよい
 * - ジョーカー：いつでも出せるが、最初のトリックを始めることと、最後のトリックに出すことはできない（9回目までに出し切る。
 *   持ったまま9回目になったら、9回目に出す）。ジョーカーで始めるときは、始める人が、ほかの人が出すマークを決める
 * - 強さ（強い順）：ジョーカー ＞ 切り札（A が最強）＞ 最初のマーク（A が最強）。強い札を出した人が、そのトリックの札を取って、次を始める
 * - 点札（絵札）：10・J・Q・K（4マークで16枚。A は数えない。地方によって、A を含める遊び方もある）
 *   関係の2人が取った点札が9枚以上なら関係の勝ち、8枚以下なら無関係の勝ち
 * - 点：1単位を、関係の2人が +3 ずつ、無関係の3人が −2 ずつ受け取る（合計が 0 になる）。関係が勝てば +1単位、負ければ −1単位
 *   スコンク（無関係が点札を1枚も取れずに関係が勝つ）：さらに +1単位（合計 +2単位）
 *   逆スコンク（関係が点札を1枚も取れずに負ける）：さらに −3単位（合計 −4単位）
 * - 決めた回数（3・6回）が終わったとき、点の合計が一番多い人の勝ち
 *
 * 本家にあって、本作にないもの：2戦目・3戦目（関係が勝ったときの連戦と、切り札の選び直し・札の受け渡し）、
 *   「じゅうろく」（点札16枚を全部取る宣言）とその外れ、配り役が関係に入ること（5人なので、関係は2人）
 * 公式のルールにないので、次のように決めた
 * - 点の合計が一番多い人が複数いたら、その全員を勝ちとする
 * - ジョーカーで始めるとき、出させるマークに切り札も選べる
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const PLAYERS = 5;
export const HAND_SIZE = 10;
export const SUITS = ['S', 'H', 'D', 'C'];
export const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
export const JOKER = 'JO';
// 2 は、クラブ・ダイヤ・ハートを抜く（スペードの2は残る）
export const REMOVED = ['2C', '2D', '2H'];
export const DECK = [...SUITS.flatMap(s => RANKS.map(r => r + s)).filter(c => !REMOVED.includes(c)), JOKER];
export const TRUMP_CYCLE = ['C', 'D', 'H'];
export const FACES_TOTAL = 16;
export const WIN_FACES = 9;          // 関係が勝つのに要る点札の枚数
export const ROUND_CHOICES = [3, 6];
export const DEFAULT_ROUNDS = 3;
// 切り替えられるルール（名前と、既定で使うか）
export const RULES = {
    open: { label: '関係を公開', default: false }
};
const MAX_LOGS = 300;
const MAX_EVENTS = 160;
export const COMMAND_FIELDS = { play: ['card', 'suit'] };

export const SUIT_MARKS = { S: '♠', H: '♥', D: '♦', C: '♣' };
export const SUIT_NAMES = { S: 'スペード', H: 'ハート', D: 'ダイヤ', C: 'クラブ' };

export const isJoker = (card) => card === JOKER;
export const suitOf = (card) => (card === JOKER ? null : card[1]);
export const rankOf = (card) => (card === JOKER ? 15 : RANKS.indexOf(card[0]) + 2); // 2〜14、ジョーカーは15
export const rankLabel = (card) => (card === JOKER ? 'ジョーカー' : card[0] === 'T' ? '10' : card[0]);
export const cardText = (card) => (card === JOKER ? 'ジョーカー' : `${SUIT_MARKS[card[1]]}${rankLabel(card)}`);
export const isFace = (card) => card !== JOKER && 'TJQK'.includes(card[0]);
export const isCard = (card) => typeof card === 'string' && DECK.includes(card);
export const facesIn = (cards) => cards.filter(isFace).length;

// 手札の並び（スペード・ハート・ダイヤ・クラブの順。ジョーカーは最初）
export const sortCards = (cards) => [...cards].sort((a, b) => {
    if (a === JOKER || b === JOKER) return (b === JOKER) - (a === JOKER);
    return SUITS.indexOf(suitOf(a)) - SUITS.indexOf(suitOf(b)) || rankOf(b) - rankOf(a);
});

export function normalizeRules(rules = {}) {
    const result = {};
    for (const [key, { default: fallback }] of Object.entries(RULES)) {
        const value = rules?.[key];
        result[key] = value === true || value === 'on' ? true : value === false || value === 'off' ? false : fallback;
    }
    return result;
}

export const normalizeRounds = (rounds) => (ROUND_CHOICES.includes(Number(rounds)) ? Number(rounds) : DEFAULT_ROUNDS);

// ラウンドの切り札と、始める席
export const trumpOfRound = (round) => TRUMP_CYCLE[(round - 1) % TRUMP_CYCLE.length];
export const leaderOfRound = (round) => (round - 1) % PLAYERS;

// 1つのトリックの出し順。trick：[{ seat, card, suit? }]（最初の札がジョーカーなら、suit が決めたマーク）
export const leadSuitOf = (trick) => (trick.length === 0 ? null : trick[0].card === JOKER ? trick[0].suit : suitOf(trick[0].card));

// 札の強さ（ジョーカーを除く）。切り札 ＞ 最初のマーク ＞ そのほか
function plainStrength(card, trump, leadSuit) {
    const suit = suitOf(card);
    if (suit === trump) return 100 + rankOf(card);
    if (suit === leadSuit) return rankOf(card);
    return 0;
}

// トリックを取る席。ctx：{ trump }
export function trickWinner(trick, { trump = null } = {}) {
    const joker = trick.find(t => t.card === JOKER);
    if (joker) return joker.seat;
    const leadSuit = leadSuitOf(trick);
    return trick.reduce((best, t) => (plainStrength(t.card, trump, leadSuit) > plainStrength(best.card, trump, leadSuit) ? t : best)).seat;
}

// 出せる札。hand：手札、trick：場のトリック
// ジョーカーは、いつでも出せるが、最初のトリックを始められない。9回目（手札2枚）に持っていたら、それを出す
export function legalCards(hand, trick) {
    const joker = hand.includes(JOKER);
    if (joker && hand.length <= 2) return [JOKER];
    if (trick.length === 0) return hand.length === HAND_SIZE ? hand.filter(c => c !== JOKER) : [...hand];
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

    ctx() {
        return { trump: this.trump };
    }

    legalFor(seat) {
        if (this.phase !== 'play' || seat !== this.turn) return [];
        return legalCards(this.players[seat].hand, this.trick);
    }

    isKankei(seat) {
        return this.kankei.includes(seat);
    }

    // seat の相方（関係の人だけ）。関係でなければ null
    partnerOf(seat) {
        return this.isKankei(seat) ? this.kankei.find(s => s !== seat) : null;
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        if (command.type !== 'play' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        // マークは、ジョーカーで始めるときだけ記録する
        const jokerLead = command.card === JOKER && this.trick.length === 0;
        if (!this.play(playerId, command)) return false;
        const recorded = { type: 'play' };
        COMMAND_FIELDS.play.forEach(key => {
            if (command[key] === undefined || (key === 'suit' && !jokerLead)) return;
            recorded[key] = command[key];
        });
        this.commands.push({ playerId, command: recorded });
        return true;
    }

    // ---- 出す ----

    // { type: 'play', card, suit? }：手番の人が1枚出す（ジョーカーで始めるときは、suit が出させるマーク）
    play(seat, { card, suit }) {
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        if (!this.players[seat].hand.includes(card)) return this.fail('持っていない札です');
        if (!this.legalFor(seat).includes(card)) {
            if (card === JOKER && this.trick.length === 0 && this.trickNo === 1) return this.fail('最初のトリックは、ジョーカーで始められません');
            if (card !== JOKER && this.players[seat].hand.includes(JOKER) && this.players[seat].hand.length <= 2) return this.fail('ジョーカーは、9回目までに出します');
            return this.fail(`${SUIT_NAMES[leadSuitOf(this.trick)]}を出してください`);
        }
        const leading = this.trick.length === 0;
        if (leading && card === JOKER && !SUITS.includes(suit)) return this.fail('ジョーカーで始めるときは、出させるマークを選んでください');
        const player = this.players[seat];
        player.hand.splice(player.hand.indexOf(card), 1);
        const play = leading && card === JOKER ? { seat, card, suit } : { seat, card };
        this.trick.push(play);
        this.played.push(card);
        this.emit({ type: 'play', seat, card, ...(play.suit ? { suit: play.suit } : {}) });
        // ジョーカーか切り札のエースが出たら、出した人が関係だとわかる
        if ((card === JOKER || card === this.trumpAce) && !this.revealed.includes(seat)) this.reveal(seat);
        if (this.trick.length < PLAYERS) {
            this.turn = (seat + 1) % PLAYERS;
            return true;
        }
        this.finishTrick();
        return true;
    }

    reveal(seat) {
        this.revealed.push(seat);
        this.emit({ type: 'reveal', seat });
        this.log(`${this.players[seat].name}は関係です`);
    }

    // ---- 進行 ----

    startRound() {
        this.round++;
        this.deal();
    }

    deal() {
        const trump = trumpOfRound(this.round);
        const ace = `A${trump}`;
        let holders;
        // 切り札のエースとジョーカーが同じ人にあったら、配り直す
        do {
            this.dealNo++;
            const deck = shuffle([...DECK], this.random);
            this.players.forEach(p => {
                p.hand = sortCards(deck.splice(0, HAND_SIZE));
                p.taken = [];
                p.faces = 0;
            });
            holders = [this.players.find(p => p.hand.includes(ace)).id, this.players.find(p => p.hand.includes(JOKER)).id];
        } while (holders[0] === holders[1]);
        this.trump = trump;
        this.trumpAce = ace;
        this.kankei = holders;
        this.revealed = this.options.rules.open ? [...holders] : [];
        this.trick = [];
        this.trickNo = 1;
        this.played = [];
        this.history = [];
        this.phase = 'play';
        this.turn = leaderOfRound(this.round);
        this.emit({ type: 'deal', round: this.round, first: this.turn, hands: this.players.map(p => [...p.hand]), kankei: [...holders] });
        this.log(`第${this.round}ラウンド（切り札 ${SUIT_NAMES[trump]}）`);
        this.emit({ type: 'lead', seat: this.turn });
    }

    finishTrick() {
        const winner = trickWinner(this.trick, this.ctx());
        const cards = this.trick.map(t => t.card);
        const faces = facesIn(cards);
        const player = this.players[winner];
        player.taken.push(...cards);
        player.faces += faces;
        const record = { leader: this.trick[0].seat, leadSuit: leadSuitOf(this.trick), plays: this.trick.map(t => ({ ...t })), winner };
        this.history.push(record);
        this.emit({ type: 'trick', winner, cards: this.trick.map(t => ({ ...t })), faces, trickNo: this.trickNo });
        this.trick = [];
        if (this.players[winner].hand.length > 0) {
            this.trickNo++;
            this.turn = winner;
            return;
        }
        this.finishRound();
    }

    // ラウンドの終わり：関係の点札を数えて、点を配る
    finishRound() {
        const side = this.kankei.reduce((sum, seat) => sum + this.players[seat].faces, 0);
        const other = FACES_TOTAL - side;
        const win = side >= WIN_FACES;
        const skunk = win && other === 0;
        const reverse = !win && side === 0;
        const units = (win ? 1 : -1) + (skunk ? 1 : 0) + (reverse ? -3 : 0);
        const added = this.players.map(p => (this.isKankei(p.id) ? 3 * units : -2 * units));
        this.players.forEach(p => { p.score += added[p.id]; });
        this.revealed = [...this.kankei];
        this.turn = null;
        this.emit({
            type: 'roundEnd', round: this.round, trump: this.trump, kankei: [...this.kankei], side, win, skunk, reverse, units, added,
            faces: this.players.map(p => p.faces), scores: this.players.map(p => p.score)
        });
        this.log(`関係（${this.kankei.map(s => this.players[s].name).join('・')}）は点札${side}枚で${win ? '勝ち' : '負け'}${skunk ? '（スコンク）' : reverse ? '（逆スコンク）' : ''}`);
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
    // 関係の2人は、わかった人だけを revealed に入れる（ラウンドが終わったら2人とも）
    publicState() {
        return {
            phase: this.phase,
            round: this.round,
            rounds: this.options.rounds,
            rules: { ...this.options.rules },
            trump: this.trump,
            turn: this.turn,
            revealed: [...this.revealed].sort(),
            trick: this.trick.map(t => ({ ...t })),
            trickNo: this.trickNo,
            players: this.players.map(p => ({
                id: p.id, name: p.name, isCPU: p.isCPU, count: p.hand.length, faces: p.faces, score: p.score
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
