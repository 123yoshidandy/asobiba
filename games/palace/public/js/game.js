/**
 * パレス（トランプの手札なくしゲーム）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方・最初に出す席はシードから決まる）
 *
 * カードは「ランク＋スート」の2文字（例：'AS'・'TD'・'3H'）。T は10。ジョーカーは使わない
 * 席は 0 から順に回る
 *
 * ルール
 * - 2〜4人。52枚を使う。各自に、伏せた3枚（下の札）・その上に表向きの3枚（上の札）・手札3枚を配り、残りを山札にする
 * - 最初に、手札と上の札を入れ替えられる（全員が同時に。「これでよい」を押したら終わり）。全員が終えたら始まる
 * - 自分の番には、場の札と同じか大きい札を出す。同じ数字なら、何枚でもまとめて出せる。数字の強さは 3 < … < 9 < J < Q < K < A（2 は一番小さいが、下の特別な札）
 * - 2：いつでも出せる。出すと場がリセットされ、次の人は何でも出せる
 * - 10：いつでも出せる。出すと場の札をすべて捨てて（焼却）、もう一度出す
 * - 場の一番上から同じ数字が4枚続いたら、これも焼却して、もう一度出す（人をまたいでもよい）
 * - 出したあと、手札が3枚に足りなければ、山札から3枚になるまで補う
 * - 出せる札がないとき（手札・上の札のとき）は、場の札を全部取って手札に加える。次の人の番になる
 * - 山札がなくなったら、手札 → 上の札 → 下の札の順に使う。手札があるうちは上の札は出せない
 * - 下の札は、見ずに1枚選んで出す。出せたらそのまま続く。出せなければ、その札も含めて場の札を全部取る
 * - 持っている札（手札・上の札・下の札）を最初にすべてなくした人が勝ち
 *
 * 細かい所は、次のように決めた
 * - 最初に出す人は、シードから決める
 * - 場が空のとき（焼却のあと・取ったあと）は、何でも出せる
 * - 同じ数字を4枚そろえて出すときも、場の上と合わせて4枚続くときも焼却する（出した人がもう一度出す）。2 が4枚続いても焼却する
 * - 焼却したあと、出す札が残っていなければ、その人が勝ち（10 を最後の1枚に出しても勝ち）
 * - 取る操作は、出せる札がないときだけできる（出せるのに取ることはできない）
 * - 手札は、いつも数字の順（2・3・…・A）に並べる（並べ替えの操作はない）
 * - 勝ち負けは、最初に上がった1人だけ。ほかの人は、残った枚数が少ない順に並べる
 *
 * だれが何を知っているか：その席から見える情報だけが、ビュー（game-view.js）に入る。CPU とヒントもビューだけで決める
 * - 上の札は全員が見える。下の札は、だれも（本人も）見ない。出したとき（めくったとき）に全員が見る
 * - known[席]：その席が手札に持っていると全員が知っている札（場の札を取ったとき・上の札を手札に入れ替えたとき）
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const SUITS = ['S', 'H', 'C', 'D'];
export const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
export const DECK = SUITS.flatMap(s => RANKS.map(r => r + s));
export const HAND_SIZE = 3;
const MAX_LOGS = 300;
const MAX_EVENTS = 160;
// 操作が多すぎて終わらないときの安全装置（ふつうは届かない）
const MAX_COMMANDS = 6000;
// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { swap: ['hand', 'up'], ready: [], play: ['cards'], blind: ['index'], take: [] };

export const rankOf = (card) => card[0];
export const suitOf = (card) => card[1];
export const valueOf = (card) => RANKS.indexOf(card[0]) + 2;
export const isSpecial = (card) => card[0] === '2' || card[0] === 'T';

// 手札の並び：数字の順、同じ数字はスートの順
const sortKey = (card) => RANKS.indexOf(rankOf(card)) * 4 + SUITS.indexOf(suitOf(card));
export const sortHand = (hand) => hand.sort((a, b) => sortKey(a) - sortKey(b));

// 場の一番上（top。空なら null）に対して、card が出せるか
export function canPlayOn(card, top) {
    if (top === null || top === undefined) return true;
    if (isSpecial(card) || rankOf(top) === '2') return true;
    return valueOf(card) >= valueOf(top);
}

// 場の上から、同じ数字が何枚続いているか
export function runLength(pile) {
    let n = 0;
    while (n < pile.length && rankOf(pile.at(-1 - n)) === rankOf(pile.at(-1))) n++;
    return n;
}

// 札を出したあとに焼却になるか：'ten'（10を出した）・'four'（同じ数字が4枚続いた）・null
export function burnReason(pile) {
    if (pile.length === 0) return null;
    if (rankOf(pile.at(-1)) === 'T') return 'ten';
    return runLength(pile) >= 4 ? 'four' : null;
}

export default class Game {
    // players: [{ name, isCPU }]、options: { seed }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, hand: [], up: [], down: []
        }));
        this.phase = 'swap';          // swap：入れ替え / play：遊んでいる / end：終わり
        this.ready = this.players.map(() => false);
        this.turn = null;
        this.pile = [];               // 場の札。一番上（最後）が場の札
        this.gone = [];               // 焼却されて、ゲームから出た札
        this.drawPile = [];
        this.known = this.players.map(() => []);
        this.winners = [];
        this.stalled = false;
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;     // 上限で前から捨てた行の数
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
        this.first = Math.floor(this.random() * this.players.length);
        this.deal();
    }

    isOver() {
        return this.phase === 'end';
    }

    // 今操作が必要な人（入れ替えのあいだは、まだ終えていない全員）
    actors() {
        if (this.phase === 'swap') return this.players.filter(p => !this.ready[p.id]).map(p => p.id);
        return this.phase === 'play' && this.turn !== null ? [this.turn] : [];
    }

    get top() {
        return this.pile.at(-1) ?? null;
    }

    // seat が今出す札の置き場：hand（手札）・up（上の札）・down（下の札）
    stage(seat) {
        const p = this.players[seat];
        if (p.hand.length > 0) return 'hand';
        return p.up.length > 0 ? 'up' : 'down';
    }

    // seat が今出せる札（下の札は選べないので、手札か上の札だけ）
    playable(seat) {
        const stage = this.stage(seat);
        if (stage === 'down') return [];
        return this.players[seat][stage].filter(card => canPlayOn(card, this.top));
    }

    cardsLeft(seat) {
        const p = this.players[seat];
        return p.hand.length + p.up.length + p.down.length;
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        if (!Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        const handler = { swap: this.swap, ready: this.finishSwap, play: this.play, blind: this.blind, take: this.take }[command.type];
        if (!handler.call(this, playerId, command)) return false;
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = command[key] ?? null; });
        if (command.type === 'play') recorded.cards = [...command.cards];
        this.commands.push({ playerId, command: recorded });
        if (this.phase !== 'end' && this.commands.length >= MAX_COMMANDS) this.stall();
        return true;
    }

    // ---- 入れ替え ----

    // { type: 'swap', hand, up }：手札の hand と、上の札の up を入れ替える
    swap(seat, { hand, up }) {
        if (this.phase !== 'swap') return this.fail('入れ替えは、始まる前だけです');
        if (this.ready[seat]) return this.fail('入れ替えは終わっています');
        const me = this.players[seat];
        if (typeof hand !== 'string' || !me.hand.includes(hand)) return this.fail('その札は手札にありません');
        if (typeof up !== 'string' || !me.up.includes(up)) return this.fail('その札は上の札にありません');
        me.hand[me.hand.indexOf(hand)] = up;
        me.up[me.up.indexOf(up)] = hand;
        sortHand(me.hand);
        sortHand(me.up);
        // 上の札は全員が見える。手札に入れた上の札は、みんなが知っている
        this.known[seat] = this.known[seat].filter(card => card !== hand);
        this.known[seat].push(up);
        this.log(`${me.name}が手札と上の札を入れ替えた`);
        this.emit({ type: 'swap', seat, hand, up });
        return true;
    }

    // { type: 'ready' }：入れ替えを終える。全員が終えたら始まる
    finishSwap(seat) {
        if (this.phase !== 'swap') return this.fail('入れ替えは、始まる前だけです');
        if (this.ready[seat]) return this.fail('入れ替えは終わっています');
        this.ready[seat] = true;
        this.emit({ type: 'ready', seat });
        if (this.ready.every(Boolean)) {
            this.phase = 'play';
            this.turn = this.first;
            this.log(`始めます。${this.players[this.turn].name}の番から`);
            this.emit({ type: 'start' });
        }
        return true;
    }

    // ---- 札を出す・取る ----

    // { type: 'play', cards }：cards（同じ数字の札）を、手札か上の札から出す
    play(seat, { cards }) {
        if (this.phase !== 'play') return this.fail('まだ始まっていません');
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        const stage = this.stage(seat);
        if (stage === 'down') return this.fail('下の札は、見ずに1枚選んでめくります');
        const me = this.players[seat];
        if (!Array.isArray(cards) || cards.length === 0 || cards.length > 4) return this.fail('出す札を選んでください');
        if (cards.some(card => typeof card !== 'string') || new Set(cards).size !== cards.length) return this.fail('出す札が正しくありません');
        if (cards.some(card => !me[stage].includes(card))) return this.fail(stage === 'hand' ? 'その札は手札にありません' : 'その札は上の札にありません');
        if (cards.some(card => rankOf(card) !== rankOf(cards[0]))) return this.fail('同じ数字の札だけ、まとめて出せます');
        if (!canPlayOn(cards[0], this.top)) return this.fail('その札は出せません');

        cards.forEach(card => me[stage].splice(me[stage].indexOf(card), 1));
        this.pile.push(...cards);
        this.known[seat] = this.known[seat].filter(card => !cards.includes(card));
        this.log(`${me.name}が${cardsText(cards)}を出した`);
        this.emit({ type: 'play', seat, cards: [...cards], source: stage });
        this.afterPlay(seat);
        return true;
    }

    // { type: 'blind', index }：下の札の index 番めを、見ずにめくって出す。出せなければ、場の札を全部取る
    blind(seat, { index }) {
        if (this.phase !== 'play') return this.fail('まだ始まっていません');
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        if (this.stage(seat) !== 'down') return this.fail('下の札は、手札と上の札がなくなってから出します');
        const me = this.players[seat];
        if (!Number.isInteger(index) || index < 0 || index >= me.down.length) return this.fail('その下の札はありません');

        const [card] = me.down.splice(index, 1);
        const ok = canPlayOn(card, this.top);
        this.pile.push(card);
        this.log(`${me.name}が下の札をめくった：${cardText(card)}`);
        this.emit({ type: 'blind', seat, card, index, ok });
        if (ok) this.afterPlay(seat);
        else this.takePile(seat, true);
        return true;
    }

    // { type: 'take' }：場の札を全部取る（出せる札がないときだけ）
    take(seat) {
        if (this.phase !== 'play') return this.fail('まだ始まっていません');
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        if (this.stage(seat) === 'down') return this.fail('下の札は、めくって出します');
        if (this.playable(seat).length > 0) return this.fail('出せる札があるときは、場の札を取れません');
        this.takePile(seat, false);
        return true;
    }

    takePile(seat, blind) {
        const me = this.players[seat];
        const cards = [...this.pile];
        this.pile = [];
        me.hand.push(...cards);
        sortHand(me.hand);
        this.known[seat].push(...cards);
        this.log(`${me.name}が場の札${cards.length}枚を取った`);
        this.emit({ type: 'take', seat, cards, blind });
        this.nextTurn(seat);
    }

    // 札を出したあと：手札を補い、上がりか焼却かを見て、番を移す
    afterPlay(seat) {
        const me = this.players[seat];
        const drawn = [];
        while (me.hand.length + drawn.length < HAND_SIZE && this.drawPile.length > 0) drawn.push(this.drawPile.pop());
        if (drawn.length > 0) {
            me.hand.push(...drawn);
            sortHand(me.hand);
            this.emit({ type: 'refill', seat, cards: drawn, count: drawn.length });
        }
        if (this.cardsLeft(seat) === 0) return this.endGame(seat);
        const reason = burnReason(this.pile);
        if (reason) {
            const count = this.pile.length;
            this.gone.push(...this.pile);
            this.pile = [];
            this.log(reason === 'ten' ? `10で場の札${count}枚を焼却。${me.name}がもう一度出す` : `同じ数字が4枚続いて、場の札${count}枚を焼却。${me.name}がもう一度出す`);
            this.emit({ type: 'burn', seat, reason, count });
            return undefined; // 同じ人がもう一度出す
        }
        return this.nextTurn(seat);
    }

    nextTurn(seat) {
        this.turn = (seat + 1) % this.players.length;
    }

    // ---- 進行 ----

    deal() {
        const deck = shuffle([...DECK], this.random);
        this.players.forEach(p => {
            p.down = deck.splice(0, 3);
            p.up = sortHand(deck.splice(0, 3));
            p.hand = sortHand(deck.splice(0, HAND_SIZE));
        });
        this.drawPile = deck;
        this.log('札を配りました。手札と上の札を入れ替えられます');
        this.emit({ type: 'deal' });
    }

    endGame(winner) {
        this.phase = 'end';
        this.turn = null;
        this.winners = [winner];
        this.log(`${this.players[winner].name}が全部の札をなくして、勝ち`);
        this.emit({ type: 'end', winners: [winner], stalled: false });
    }

    // 終わらなかったとき：残りの枚数が最も少ない人（同じなら全員）を勝ちにする
    stall() {
        const left = this.players.map(p => this.cardsLeft(p.id));
        const best = Math.min(...left);
        this.phase = 'end';
        this.turn = null;
        this.stalled = true;
        this.winners = this.players.filter(p => left[p.id] === best).map(p => p.id);
        this.log('なかなか終わらないので、ここで終わり。残りが少ない人の勝ち');
        this.emit({ type: 'end', winners: [...this.winners], stalled: true });
    }

    // ---- 道具 ----

    // 全員に見せてよい状態（イベントに付けて、画面がその時点の様子を描けるようにする）
    publicState() {
        return {
            phase: this.phase,
            turn: this.turn,
            top: this.top,
            pileCount: this.pile.length,
            run: runLength(this.pile),
            drawCount: this.drawPile.length,
            goneCount: this.gone.length,
            ready: [...this.ready],
            known: this.known.map(list => [...list]),
            players: this.players.map(p => ({
                id: p.id, name: p.name, isCPU: p.isCPU, count: p.hand.length, up: [...p.up], downCount: p.down.length, left: this.cardsLeft(p.id)
            }))
        };
    }

    // イベントには全員の手札を付けておき、ビューを作るときに本人の分だけを残す（game-view.js）
    emit(event) {
        this.events.push({ seq: ++this.eventSeq, ...event, hands: this.players.map(p => [...p.hand]), state: this.publicState() });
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

export const SUIT_NAMES = { S: 'スペード', H: 'ハート', C: 'クラブ', D: 'ダイヤ' };

// ログに出す札（10 は T と書かない）
export function cardText(card) {
    return `${SUIT_NAMES[suitOf(card)]}の${rankOf(card) === 'T' ? '10' : rankOf(card)}`;
}

// 同じ数字の札をまとめて：「ハートの7・スペードの7」
export const cardsText = (cards) => cards.map(cardText).join('・');
