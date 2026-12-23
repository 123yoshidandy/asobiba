/**
 * スパイト・アンド・マリスのゲームの進行（2人用）
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方・山札の戻し方はシードから決まる）
 *
 * カードは「ランク＋スート」の2文字（例：'AS'・'TD'・'KH'）。T は10。トランプ2組（104枚）を使う。ジョーカーは使わない
 * 席は 0 と 1。席 0 から始まるとは限らない（最初の人はシードから決める）
 *
 * ルール
 * - それぞれ「個人の山札」（20枚。短い対戦は10枚）を持つ。一番上の札だけが表向きで、これを先に全部出し切った人の勝ち
 * - 残りの札は、共通の引く山札になる。手札は5枚。自分の番の初めに、5枚になるまで引く
 * - 場の中央には、4つの「組み上げの山」を置く。どれも空から始め、A、2、3…と1つずつ大きい札を重ね、Q まで来たら片づける（札は引く山札に戻る）
 * - K は何にでも使える（ワイルド）。出した山の、次に要る数として数える
 * - 自分の番には、次の札を、何枚でも、好きな順に、組み上げの山へ出せる
 *   ・手札の札　・個人の山札の一番上　・自分の4つの「捨て札の山」のそれぞれの一番上
 * - 手札を全部出したら、すぐ5枚引き直して、そのまま続けてよい
 * - 番の終わりは、手札から1枚を、自分の捨て札の山のどれかに置く（4つの山のどれでもよい。重ねていく）
 *   捨て札の山の札は、一番上のものだけが、あとで組み上げの山へ出せる
 *
 * 細かい所は、次のように決めた
 * - 最初の人は、シードから決める。2人とも手札は、最初に5枚ずつ配る
 * - 引く山札がなくなったら、片づけた札（Q まで積んだ山の札）を切り直して山札にする（シードの乱数を使う）。それもなければ、引ける分だけ引く
 * - 手札が0枚で引くこともできないときは、捨て札を置けないので「パス」で番を移す
 * - 組み上げの山を1枚も進められない番（捨てるだけ・パスだけ）が、続けて IDLE_LIMIT 回になったら、決着がつかないとして終える。個人の山札が少ない人の勝ち（同じなら引き分け）
 *
 * だれが何を知っているか：その席から見える情報だけが、ビュー（game-view.js）に入る。CPU とヒントもビューだけで決める
 * - 手札は本人だけ。個人の山札は、一番上の札と残りの枚数だけ（全員に見える）。捨て札の山と組み上げの山は、全員に見える
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 2;
export const SUITS = ['S', 'H', 'C', 'D'];
export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q'];   // 組み上げの順（K はワイルド）
export const WILD = 'K';
export const DECK = [...Array(2)].flatMap(() => SUITS.flatMap(s => [...RANKS, WILD].map(r => r + s)));
export const STOCK_CHOICES = [10, 20];
export const HAND_SIZE = 5;
export const PILE_COUNT = 4;            // 組み上げの山と、各人の捨て札の山の数
export const TOP_VALUE = RANKS.length;  // Q。ここまで来たら片づける
export const IDLE_LIMIT = 40;
const MAX_LOGS = 300;
const MAX_EVENTS = 120;
// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { play: ['from', 'card', 'slot', 'to'], discard: ['card', 'to'], pass: [] };
export const SOURCES = ['hand', 'stock', 'discard'];

export const rankOf = (card) => card[0];
export const suitOf = (card) => card[1];
export const isWild = (card) => card[0] === WILD;
// ワイルドでない札の数（A=1 … Q=12）。K は null
export const valueOf = (card) => (isWild(card) ? null : RANKS.indexOf(card[0]) + 1);
export const normalizeStock = (value) => (Number(value) === 10 ? 10 : 20);

// 組み上げの山（札の配列）に、card を出せるか。山の高さが、今の数（空なら 0）。次の数の札か、K だけが出せる
export const canBuild = (card, pile) => isWild(card) || valueOf(card) === pile.length + 1;

// 手札の並び：数の順。K は最後
const sortKey = (card) => (isWild(card) ? 99 : valueOf(card)) * 4 + SUITS.indexOf(suitOf(card));
export const sortHand = (hand) => hand.sort((a, b) => sortKey(a) - sortKey(b));

export default class Game {
    // players: [{ name, isCPU }]（2人）、options: { seed, stock }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error('人数は2人です');
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed, stock: normalizeStock(options.stock) };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, hand: [], stock: [], discards: Array.from({ length: PILE_COUNT }, () => [])
        }));
        this.phase = 'play';          // play：遊んでいる / end：終わり
        this.turn = null;
        this.drawPile = [];
        this.builds = Array.from({ length: PILE_COUNT }, () => []);
        this.completed = [];          // 片づけた札
        this.progressed = false;      // 今の番に、組み上げの山を進めたか
        this.idle = 0;                // 組み上げの山を進められなかった番が、続けて何回か
        this.winners = [];
        this.stalled = false;         // 決着がつかずに終わったか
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
        return this.phase === 'play' && this.turn !== null ? [this.turn] : [];
    }

    stockTop(seat) {
        return this.players[seat].stock.at(-1) ?? null;
    }

    // seat が今できる「組み上げの山へ出す」手。手札は同じ札を1つにまとめる
    legalPlays(seat) {
        const me = this.players[seat];
        const sources = [];
        [...new Set(me.hand)].forEach(card => sources.push({ from: 'hand', card, slot: null }));
        const top = this.stockTop(seat);
        if (top) sources.push({ from: 'stock', card: top, slot: null });
        me.discards.forEach((pile, slot) => { if (pile.length) sources.push({ from: 'discard', card: pile.at(-1), slot }); });
        const plays = [];
        sources.forEach(source => this.builds.forEach((pile, to) => {
            if (canBuild(source.card, pile)) plays.push({ ...source, to });
        }));
        return plays;
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        if (!Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        const handler = { play: this.play, discard: this.discard, pass: this.pass }[command.type];
        const recorded = handler.call(this, playerId, command);
        if (!recorded) return false;
        this.commands.push({ playerId, command: { type: command.type, ...recorded } });
        return true;
    }

    // { type: 'play', from: 'hand'|'stock'|'discard', card（手札のとき）, slot（捨て札の山のとき 0〜3）, to: 組み上げの山 0〜3 }
    play(seat, { from, card, slot, to }) {
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        const me = this.players[seat];
        if (!Number.isInteger(to) || to < 0 || to >= PILE_COUNT) return this.fail('出す山を選んでください');
        let played;
        if (from === 'hand') {
            if (typeof card !== 'string' || !me.hand.includes(card)) return this.fail('その札は持っていません');
            played = card;
        } else if (from === 'stock') {
            played = this.stockTop(seat);
            if (!played) return this.fail('個人の山札がありません');
        } else if (from === 'discard') {
            if (!Number.isInteger(slot) || slot < 0 || slot >= PILE_COUNT || me.discards[slot].length === 0) return this.fail('その捨て札の山には札がありません');
            played = me.discards[slot].at(-1);
        } else {
            return this.fail('その札は出せません');
        }
        if (!canBuild(played, this.builds[to])) return this.fail('その札は、その山には出せません');

        // 受け付けが決まったので、状態を変える
        if (from === 'hand') me.hand.splice(me.hand.indexOf(played), 1);
        else if (from === 'stock') me.stock.pop();
        else me.discards[slot].pop();
        const pile = this.builds[to];
        pile.push(played);
        const value = pile.length;
        const completed = value === TOP_VALUE;
        if (completed) {
            this.completed.push(...pile);
            this.builds[to] = [];
        }
        this.progressed = true;
        const where = from === 'hand' ? '手札' : from === 'stock' ? '個人の山札' : '捨て札';
        this.log(`${me.name}が${where}の${cardText(played)}を${isWild(played) ? `${valueName(value)}として` : ''}出した${completed ? '（Q まで積んで片づけた）' : ''}`);
        this.emit({ type: 'play', seat, from, card: played, slot: from === 'discard' ? slot : null, to, value, completed });
        if (from === 'stock' && me.stock.length === 0) {
            this.endGame([seat], false);
        } else if (from === 'hand' && me.hand.length === 0) {
            // 手札を出し切ったら、すぐ引き直して続ける
            this.drawUp(seat);
        }
        return { from, card: from === 'hand' ? played : null, slot: from === 'discard' ? slot : null, to };
    }

    // { type: 'discard', card, to: 捨て札の山 0〜3 }：手札の1枚を捨て札の山に置いて、番を終える
    discard(seat, { card, to }) {
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        const me = this.players[seat];
        if (typeof card !== 'string' || !me.hand.includes(card)) return this.fail('その札は持っていません');
        if (!Number.isInteger(to) || to < 0 || to >= PILE_COUNT) return this.fail('置く山を選んでください');
        me.hand.splice(me.hand.indexOf(card), 1);
        me.discards[to].push(card);
        this.log(`${me.name}が${cardText(card)}を捨てて、番を終えた`);
        this.emit({ type: 'discard', seat, card, to });
        this.endTurn();
        return { card, to };
    }

    // { type: 'pass' }：手札が0枚で引けないときに、番を移す
    pass(seat) {
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        if (this.players[seat].hand.length > 0) return this.fail('手札があるときは、パスできません');
        this.log(`${this.players[seat].name}は手札がなく、パス`);
        this.emit({ type: 'pass', seat });
        this.endTurn();
        return {};
    }

    // ---- 進行 ----

    // 配る：個人の山札と、手札5枚
    deal() {
        const deck = shuffle([...DECK], this.random);
        this.players.forEach(p => {
            p.stock = deck.splice(0, this.options.stock);
            p.hand = sortHand(deck.splice(0, HAND_SIZE));
        });
        this.drawPile = deck;
        this.turn = Math.floor(this.random() * this.players.length);
        this.log('始めます');
        this.emit({ type: 'deal' });
        this.startTurn();
    }

    startTurn() {
        this.progressed = false;
        this.drawUp(this.turn);
    }

    // 手札が5枚になるまで引く。山札がなければ、片づけた札を切り直す
    drawUp(seat) {
        const me = this.players[seat];
        const cards = [];
        let reshuffled = false;
        while (me.hand.length < HAND_SIZE) {
            if (this.drawPile.length === 0) {
                if (this.completed.length === 0) break;
                this.drawPile = shuffle(this.completed, this.random);
                this.completed = [];
                reshuffled = true;
            }
            const card = this.drawPile.pop();
            me.hand.push(card);
            cards.push(card);
        }
        sortHand(me.hand);
        if (reshuffled) this.log('引く山札がなくなったので、片づけた札を切り直した');
        if (cards.length > 0) {
            this.log(`${me.name}が${cards.length}枚引いた`);
            this.emit({ type: 'draw', seat, cards, reshuffled });
        }
    }

    endTurn() {
        this.idle = this.progressed ? 0 : this.idle + 1;
        if (this.idle >= IDLE_LIMIT) {
            const [a, b] = this.players.map(p => p.stock.length);
            this.endGame(a === b ? [0, 1] : [a < b ? 0 : 1], true);
            return;
        }
        this.turn = (this.turn + 1) % this.players.length;
        this.startTurn();
    }

    endGame(winners, stalled) {
        this.phase = 'end';
        this.turn = null;
        this.winners = winners;
        this.stalled = stalled;
        const names = winners.map(id => this.players[id].name).join('・');
        this.log(stalled ? `決着がつかないので終わり。${winners.length === 2 ? '引き分け' : `個人の山札が少ない${names}の勝ち`}` : `終わり。${names}が個人の山札を出し切って、勝ち`);
        this.emit({ type: 'end', winners: [...winners], stalled });
    }

    // ---- 道具 ----

    // 全員に見せてよい状態（イベントに付けて、画面がその時点の様子を描けるようにする）
    publicState() {
        return {
            phase: this.phase,
            turn: this.turn,
            drawCount: this.drawPile.length,
            completedCount: this.completed.length,
            builds: this.builds.map(pile => [...pile]),
            stalled: this.stalled,
            stockSize: this.options.stock,
            players: this.players.map(p => ({
                id: p.id, name: p.name, isCPU: p.isCPU, count: p.hand.length,
                stockCount: p.stock.length, stockTop: p.stock.at(-1) ?? null,
                discards: p.discards.map(pile => [...pile])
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

// 数の読み方（K をその数として出したときの、ログ用）
export const valueName = (value) => RANKS[value - 1] === 'T' ? '10' : RANKS[value - 1];

// ログに出す札（10 は T と書かない）
export function cardText(card) {
    return isWild(card) ? `${SUIT_NAMES[suitOf(card)]}のK（ワイルド）` : `${SUIT_NAMES[suitOf(card)]}の${valueName(valueOf(card))}`;
}
