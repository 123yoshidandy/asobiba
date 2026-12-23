/**
 * ナインティナイン（99）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方・山札の戻し方はシードから決まる）
 *
 * カードは「ランク＋スート」の2文字（例：'AS'・'TD'・'8H'）。T は10。ジョーカーは使わない
 * 席は 0 から順に回る
 *
 * ルール
 * - 2〜5人。52枚を使い、3枚ずつ配る。場の「合計」は0から始める
 * - 自分の番には、手札から1枚を出して、合計を変える。出したら山札から1枚引いて、手札を3枚に戻す
 *   A：+1か+11（選ぶ）、2・3・5・6・7・8：その数を足す、4：順番の向きが逆になる（合計は変わらない）、
 *   9：合計は変わらない、10：-10か+10（選ぶ）、J・Q：+10、K：合計を99にする
 * - 合計が99を超える出し方はできない。手札のどれを出しても99を超えるなら、その人は脱落する（手札は捨てる）
 * - 最後に残った1人の勝ち
 *
 * 細かい所は、次のように決めた
 * - 最初に出す人は、シードから決める。向きは、席の番号が増える方から始まる
 * - 10の-10は、合計が10以上のときだけ出せる（合計が0より小さくならない）
 * - 脱落は、その人の番が来たときに自動で決まる。脱落した人の手札は、全員に見せて、捨て札に入れる
 * - 山札がなくなったら、場の一番上以外の捨て札を切り直して山札にする（シードの乱数を使う）。切り直す札もないときは、引かない
 * - 手札は、いつも数字の順に並べる（並べ替えの操作はない）
 *
 * だれが何を知っているか：その席から見える情報だけが、ビュー（game-view.js）に入る
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 5;
export const LIMIT = 99;
export const HAND_SIZE = 3;
export const SUITS = ['S', 'H', 'C', 'D'];
export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K'];
export const DECK = RANKS.flatMap(r => SUITS.map(s => r + s));
const MAX_LOGS = 300;
const MAX_EVENTS = 120;
// 操作の種類ごとに、記録する項目（delta：A と 10 で、どちらの数を足すか選んだとき）
export const COMMAND_FIELDS = { play: ['card', 'delta'] };

export const rankOf = (card) => card[0];
export const suitOf = (card) => card[1];

// total のときに card を出して、合計に足せる数の選び方（空なら出せない）。K は、合計を99にする差
export function deltasOf(card, total) {
    const rank = rankOf(card);
    let list;
    if (rank === 'A') list = [1, 11];
    else if (rank === 'T') list = [-10, 10];
    else if (rank === 'J' || rank === 'Q') list = [10];
    else if (rank === 'K') list = [LIMIT - total];
    else if (rank === '4' || rank === '9') list = [0];
    else list = [Number(rank)];
    return list.filter(delta => total + delta <= LIMIT && total + delta >= 0);
}

export const isPlayable = (card, total) => deltasOf(card, total).length > 0;
export const isReverse = (card) => rankOf(card) === '4';

// 手札の並び：数字の順、同じ数字はスートの順
const sortKey = (card) => RANKS.indexOf(rankOf(card)) * 4 + SUITS.indexOf(suitOf(card));
export const sortHand = (hand) => hand.sort((a, b) => sortKey(a) - sortKey(b));

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, cpuLevel }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, hand: [], alive: true
        }));
        this.phase = 'play';          // play：遊んでいる / end：終わり
        this.turn = null;
        this.dir = 1;                 // 順番の向き（1：席の番号が増える方、-1：減る方）
        this.total = 0;
        this.drawPile = [];
        this.discardPile = [];        // 一番上（最後）が、最後に出された札
        this.out = [];                // 脱落した席（脱落した順）
        this.winners = [];
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;     // 上限で前から捨てた行の数
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
        this.start();
    }

    isOver() {
        return this.phase === 'end';
    }

    // 今操作が必要な人
    actors() {
        return this.phase === 'play' && this.turn !== null ? [this.turn] : [];
    }

    get top() {
        return this.discardPile.at(-1) ?? null;
    }

    aliveSeats() {
        return this.players.filter(p => p.alive).map(p => p.id);
    }

    // seat の今出せる札
    playable(seat) {
        return this.players[seat].hand.filter(card => isPlayable(card, this.total));
    }

    // seat の次に番が来る席（今の向きで、脱落していない人）
    nextAlive(seat, dir = this.dir) {
        const count = this.players.length;
        for (let i = 1; i <= count; i++) {
            const next = (seat + dir * i + count * i) % count;
            if (this.players[next].alive) return next;
        }
        return seat;
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        if (!Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        const delta = this.play(playerId, command);
        if (delta === false) return false;
        const recorded = { type: 'play', card: command.card, delta };
        this.commands.push({ playerId, command: recorded });
        return true;
    }

    // { type: 'play', card, delta }：card を出す。A と 10 は、delta で足す数を選ぶ
    // 受け付けたら、記録する delta（選んだときだけ数、選ぶ余地がなければ null）を返す。できなければ false
    play(seat, { card, delta }) {
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        const me = this.players[seat];
        if (typeof card !== 'string' || !me.hand.includes(card)) return this.fail('その札は持っていません');
        const options = deltasOf(card, this.total);
        if (options.length === 0) return this.fail('その札を出すと、合計が99を超えます');
        const chosen = options.length === 1 ? options[0] : delta;
        if (!options.includes(chosen)) return this.fail('足す数を選んでください');

        me.hand.splice(me.hand.indexOf(card), 1);
        this.discardPile.push(card);
        this.total += chosen;
        if (isReverse(card)) this.dir = -this.dir;
        this.log(`${me.name}が${cardText(card)}を出して、${effectText(card, chosen, this.total)}`);
        this.emit({ type: 'play', seat, card, delta: chosen, reversed: isReverse(card) });
        this.refill(seat);
        this.nextTurn(seat);
        return options.length > 1 ? chosen : null;
    }

    // ---- 進行 ----

    // 配って、最初の人を決める
    start() {
        const deck = shuffle([...DECK], this.random);
        this.players.forEach(p => { p.hand = sortHand(deck.splice(0, HAND_SIZE)); });
        this.drawPile = deck;
        this.turn = Math.floor(this.random() * this.players.length);
        this.log('始めます');
        this.emit({ type: 'deal' });
        this.settle();
    }

    // 手札が3枚になるまで山札から引く（出した直後の1枚）
    refill(seat) {
        const me = this.players[seat];
        while (me.hand.length < HAND_SIZE) {
            if (this.drawPile.length === 0) {
                if (this.discardPile.length <= 1) return;
                this.reshuffle();
            }
            const card = this.drawPile.pop();
            me.hand.push(card);
            sortHand(me.hand);
            this.emit({ type: 'draw', seat, card });
        }
    }

    nextTurn(seat) {
        this.turn = this.nextAlive(seat);
        this.settle();
    }

    // 今の席が出せる札を持つまで、出せない人を脱落させる。1人だけが残ったら終わり
    settle() {
        while (this.phase === 'play') {
            if (this.aliveSeats().length === 1) return this.endGame(this.aliveSeats()[0]);
            if (this.playable(this.turn).length > 0) return;
            this.eliminate(this.turn);
        }
    }

    eliminate(seat) {
        const me = this.players[seat];
        const reveal = [...me.hand];
        me.alive = false;
        this.out.push(seat);
        this.discardPile.unshift(...me.hand);
        me.hand = [];
        this.log(`${me.name}は、出せる札がなくて脱落（手札は${reveal.map(cardText).join('・')}）`);
        this.emit({ type: 'out', seat, reveal });
        this.turn = this.nextAlive(seat);
    }

    // 山札がなくなったとき：場の一番上以外の捨て札を切り直して山札にする
    reshuffle() {
        const top = this.discardPile.pop();
        this.drawPile = shuffle(this.discardPile, this.random);
        this.discardPile = [top];
        this.log('山札がなくなったので、捨て札を切り直した');
        this.emit({ type: 'reshuffle' });
    }

    endGame(winner) {
        this.phase = 'end';
        this.turn = null;
        this.winners = [winner];
        this.log(`終わり。${this.players[winner].name}の勝ち`);
        this.emit({ type: 'end', winners: [winner] });
    }

    // ---- 道具 ----

    // 全員に見せてよい状態（イベントに付けて、画面がその時点の様子を描けるようにする）
    publicState() {
        return {
            phase: this.phase,
            turn: this.turn,
            total: this.total,
            dir: this.dir,
            top: this.top,
            drawCount: this.drawPile.length,
            discardCount: this.discardPile.length,
            out: [...this.out],
            players: this.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU, count: p.hand.length, alive: p.alive }))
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

// 札の効果の文（total：出したあとの合計）
export function effectText(card, delta, total) {
    const rank = rankOf(card);
    if (rank === 'K') return `合計は${total}になった`;
    if (rank === '4') return `順番が逆になった（合計は${total}のまま）`;
    if (delta === 0) return `合計は${total}のまま`;
    return `合計は${total}になった（${delta > 0 ? '+' : '−'}${Math.abs(delta)}）`;
}
