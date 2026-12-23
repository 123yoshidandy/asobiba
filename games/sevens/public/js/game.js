/**
 * 七並べのゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方はシードから決まる）
 *
 * カードは「ランク＋スート」の2文字（例：'AS'・'7D'・'TH'・'KC'）。T は10。スートは S♠・H♥・D♦・C♣。ジョーカーは 'JO'
 * 席は時計回りに 0→1→2→3
 *
 * ルール
 * - 3〜4人。52枚（ジョーカーありなら53枚）を、席0から1枚ずつ配りきる
 * - 配られた7は、全員がすぐ場に並べる。ダイヤの7を持っていた人から始め、時計回りに進む
 * - 手番では、場の札と数字がつながる札（7から外へ、6・5・…・A と 8・9・…・K）を1枚出すか、パスする
 * - パスは回数の上限まで（既定は3回）。出せる札があってもパスしてよい
 * - パスを使い切った人が、出せる札のない番を迎えたら脱落。手札をすべて場に並べる（ジョーカーは場から除く）
 * - 手札がなくなった人から上がり。上がった順が順位。脱落した人は、あとに脱落した人ほど上の順位
 * - 残りが1人になったら終わり（その人は残った順位）
 *
 * 設定
 * - パスの回数：1〜5回（既定は3回）
 * - トンネル（既定はなし）：A と K がつながる。A まで並んだスートは K・Q・…と、K まで並んだスートは A・2・…と続けられる
 * - ジョーカー（既定はなし）：出せる場所の札の代わりに出す。その札を持っている人は、すぐにその札を場に出し、ジョーカーを引き取る
 *   - 自分が持っている札の代わりには出せない
 *   - 最後の1枚としては出せない（ジョーカーでは上がれない）
 *
 * 公式のルールがないので、次のように決めた
 * - 脱落した人の札は、離れた場所でもそのまま場に置く。出せる場所は、7からつながっている列の、次の空きだけ
 *   （離れて置かれた札まで列が届いたら、その先へ続けられる）
 * - 上限を超えるパスにあたる脱落は、操作を待たずに進める（ほかにできることがないため）
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 4;
export const MAX_PASSES = 3; // パスの回数の既定
export const PASS_CHOICES = [1, 2, 3, 4, 5];
// 選んだ回数に直す（知らない値と、項目のない古い保存は既定）
export const normalizePasses = (value) => (PASS_CHOICES.includes(Number(value)) ? Number(value) : MAX_PASSES);
export const SUITS = ['S', 'H', 'D', 'C'];
export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K'];
export const JOKER = 'JO';
export const FIRST_CARD = '7D';
const MAX_LOGS = 200;
const MAX_EVENTS = 30;
// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { play: ['card'], joker: ['as'], pass: [] };

export const isJoker = (card) => card === JOKER;
export const suitOf = (card) => card[1];
export const rankOf = (card) => RANKS.indexOf(card[0]) + 1; // 1〜13
export const cardOf = (rank, suit) => RANKS[rank - 1] + suit;
export const DECK = SUITS.flatMap(s => RANKS.map(r => r + s));
export const isCard = (card) => typeof card === 'string' && DECK.includes(card);

// 手札の並び（スペード・ハート・ダイヤ・クラブの順に、小さい順。ジョーカーは最後）
const order = (card) => (isJoker(card) ? 999 : SUITS.indexOf(suitOf(card)) * 13 + rankOf(card));
export const sortCards = (cards) => [...cards].sort((a, b) => order(a) - order(b));

// card から dir（-1：小さいほう、+1：大きいほう）へ進んだ次の札。端の先は、トンネルならつながり、なければ null
export function nextCard(card, dir, tunnel) {
    let rank = rankOf(card) + dir;
    if (rank < 1 || rank > 13) {
        if (!tunnel) return null;
        rank = rank < 1 ? 13 : 1;
    }
    return cardOf(rank, suitOf(card));
}

// 7から dir へつながっている列の、次の空き（なければ null）
export function frontier(table, suit, dir, tunnel) {
    const placed = table instanceof Set ? table : new Set(table);
    let card = '7' + suit;
    if (!placed.has(card)) return null;
    for (let i = 0; i < 12; i++) {
        card = nextCard(card, dir, tunnel);
        if (card === null) return null;
        if (!placed.has(card)) return card;
    }
    return null;
}

// 今出せる場所（札の名前）の一覧
export function openSlots(table, { tunnel = false } = {}) {
    const placed = new Set(table);
    const slots = [];
    SUITS.forEach(suit => [-1, 1].forEach(dir => {
        const slot = frontier(placed, suit, dir, tunnel);
        if (slot && !slots.includes(slot)) slots.push(slot);
    }));
    return slots;
}

// slot に札が置かれたあと、その先に続く場所（まだ場にない札）を、近い順に返す。dir は slot が開いている向き
export function beyond(table, slot, dir, tunnel) {
    const placed = table instanceof Set ? table : new Set(table);
    const list = [];
    let card = slot;
    for (let i = 0; i < 12; i++) {
        card = nextCard(card, dir, tunnel);
        if (card === null || placed.has(card) || card === slot) break;
        list.push(card);
    }
    return list;
}

// 手札から、今できること。cards：出せる札、joker：ジョーカーを代わりに出せる場所
export function legalMoves(hand, table, { tunnel = false } = {}) {
    const slots = openSlots(table, { tunnel });
    const cards = slots.filter(slot => hand.includes(slot));
    const joker = hand.includes(JOKER) && hand.length > 1 ? slots.filter(slot => !hand.includes(slot)) : [];
    return { cards, joker };
}

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, joker, tunnel, passes, level }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed, joker: !!options.joker, tunnel: !!options.tunnel, passes: normalizePasses(options.passes) };
        if (options.level !== undefined) this.options.level = String(options.level); // CPU の強さ（オンライン対戦で、部屋の設定を残す）
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU,
            hand: [], passes: 0, status: 'play', rank: null // status：play（遊んでいる）・done（上がり）・out（脱落）・last（最後まで残った）
        }));
        this.phase = 'play';         // play：遊んでいる / end：終わり
        this.table = [];             // 場の札
        this.turn = null;
        this.finished = 0;           // 上がった人の数
        this.dropped = 0;            // 脱落した人の数
        this.jokerAt = null;         // ジョーカーを引き取った人（全員が知っている持ち主）。まだ分からなければ null、場から除かれたら -1
        this.winners = [];
        this.result = null;          // 終わったら { standings: [{ seat, rank }] }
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
        return this.phase === 'play' ? [this.turn] : [];
    }

    activePlayers() {
        return this.players.filter(p => p.status === 'play');
    }

    // seat の人が今できること（手番でなければ何もない）
    legalFor(seat) {
        const none = { cards: [], joker: [], pass: false };
        if (this.phase !== 'play' || seat !== this.turn) return none;
        const player = this.players[seat];
        return { ...legalMoves(player.hand, this.table, this.options), pass: player.passes < this.options.passes };
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (playerId !== this.turn) return this.fail('あなたの番ではありません');
        const handler = { play: this.play, joker: this.playJoker, pass: this.pass }[command.type];
        if (!handler.call(this, playerId, command)) return false;
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = command[key]; });
        this.commands.push({ playerId, command: recorded });
        return true;
    }

    // { type: 'play', card }：手番の人が1枚出す
    play(seat, { card }) {
        const player = this.players[seat];
        if (!isCard(card) || !player.hand.includes(card)) return this.fail('持っていない札です');
        if (!this.legalFor(seat).cards.includes(card)) return this.fail('場の札とつながっていません');
        player.hand.splice(player.hand.indexOf(card), 1);
        this.table.push(card);
        this.emit({ type: 'play', seat, card });
        this.log(`${player.name}：${cardText(card)}`);
        this.afterMove(seat);
        return true;
    }

    // { type: 'joker', as }：ジョーカーを as の札の代わりに出す。as を持っている人は、すぐに出してジョーカーを引き取る
    playJoker(seat, { as }) {
        const player = this.players[seat];
        if (!player.hand.includes(JOKER)) return this.fail('ジョーカーを持っていません');
        if (player.hand.length === 1) return this.fail('ジョーカーでは上がれません');
        if (!isCard(as) || !this.legalFor(seat).joker.includes(as)) return this.fail('そこにはジョーカーを出せません');
        const holder = this.players.find(p => p.hand.includes(as));
        if (!holder) return this.fail('そこにはジョーカーを出せません');
        player.hand.splice(player.hand.indexOf(JOKER), 1);
        holder.hand = sortCards([...holder.hand.filter(c => c !== as), JOKER]);
        this.table.push(as);
        this.jokerAt = holder.id;
        this.emit({ type: 'joker', seat, card: as, holder: holder.id });
        this.log(`${player.name}：ジョーカー（${cardText(as)}）→ ${holder.name}が引き取る`);
        this.afterMove(seat);
        return true;
    }

    // { type: 'pass' }：パスする（回数の上限まで）
    pass(seat) {
        const player = this.players[seat];
        if (player.passes >= this.options.passes) return this.fail(`パスは${this.options.passes}回までです`);
        player.passes++;
        this.emit({ type: 'pass', seat, left: this.options.passes - player.passes });
        this.log(`${player.name}：パス（残り${this.options.passes - player.passes}回）`);
        this.advance(seat);
        return true;
    }

    // ---- 進行 ----

    deal() {
        const deck = shuffle(this.options.joker ? [...DECK, JOKER] : [...DECK], this.random);
        deck.forEach((card, i) => this.players[i % this.players.length].hand.push(card));
        const first = this.players.find(p => p.hand.includes(FIRST_CARD)).id;
        const sevens = [];
        this.players.forEach(p => {
            p.hand.filter(c => c[0] === '7').forEach(card => sevens.push({ seat: p.id, card }));
            p.hand = sortCards(p.hand.filter(c => c[0] !== '7'));
        });
        this.table = SUITS.map(s => '7' + s);
        this.turn = first;
        this.emit({ type: 'deal', sevens, first });
        this.log(`${this.players[first].name}から始めます`);
        this.settle(first);
    }

    // 出したあと：手札がなくなったら上がり。次の人へ
    afterMove(seat) {
        const player = this.players[seat];
        if (player.hand.length === 0) {
            player.status = 'done';
            player.rank = ++this.finished;
            this.emit({ type: 'finish', seat, rank: player.rank });
            this.log(`${player.name}：${player.rank}位で上がり`);
        }
        this.advance(seat);
    }

    // seat の次の人へ手番を移す
    advance(seat) {
        if (this.activePlayers().length <= 1) return this.endGame();
        let next = seat;
        do next = (next + 1) % this.players.length; while (this.players[next].status !== 'play');
        this.settle(next);
    }

    // seat の番を始める。パスを使い切っていて出せる札もなければ脱落させ、次の人へ
    settle(seat) {
        this.turn = seat;
        const player = this.players[seat];
        const { cards, joker } = legalMoves(player.hand, this.table, this.options);
        if (cards.length > 0 || joker.length > 0 || player.passes < this.options.passes) return;
        const placed = player.hand.filter(c => !isJoker(c));
        if (placed.length < player.hand.length) this.jokerAt = -1;
        this.table.push(...placed);
        player.hand = [];
        player.status = 'out';
        player.rank = this.players.length - this.dropped++;
        this.emit({ type: 'out', seat, cards: placed, rank: player.rank });
        this.log(`${player.name}：脱落（${placed.length}枚を場に並べる）`);
        this.advance(seat);
    }

    endGame() {
        // 残った1人は、空いている順位になる
        this.activePlayers().forEach(p => {
            p.status = 'last';
            p.rank = this.finished + 1;
        });
        this.phase = 'end';
        this.turn = null;
        this.winners = this.players.filter(p => p.rank === 1).map(p => p.id);
        this.result = { standings: this.ranking() };
        this.emit({ type: 'end', ranking: this.ranking() });
        this.log(`${this.winners.map(id => this.players[id].name).join('と')}の勝ちです`);
    }

    // 順位（[{ seat, rank }]、上から）。終わるまでは、決まった人だけ
    ranking() {
        return this.players.filter(p => p.rank !== null).map(p => ({ seat: p.id, rank: p.rank })).sort((a, b) => a.rank - b.rank);
    }

    // ---- 道具 ----

    // 全員に見せてよい状態（イベントに付けて、画面がその時点の様子を描けるようにする）
    publicState() {
        return {
            phase: this.phase,
            turn: this.turn,
            table: [...this.table],
            jokerAt: this.jokerAt,
            rules: { joker: this.options.joker, tunnel: this.options.tunnel, maxPasses: this.options.passes },
            players: this.players.map(p => ({
                id: p.id, name: p.name, isCPU: p.isCPU, count: p.hand.length,
                passes: p.passes, status: p.status, rank: p.rank
            }))
        };
    }

    // hands は、その時点の全員の手札（ビューを作るときに、本人の分だけを残す）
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

const SUIT_MARKS = { S: '♠', H: '♥', D: '♦', C: '♣' };
// ログに書く札の名前（♠10 など）
export const cardText = (card) => (isJoker(card) ? 'ジョーカー' : `${SUIT_MARKS[suitOf(card)]}${card[0] === 'T' ? '10' : card[0]}`);
