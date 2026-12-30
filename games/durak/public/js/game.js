/**
 * ドゥラーク（ロシアのトランプ）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方はシードから決まる）
 *
 * カードは「ランク＋スート」の2文字（例：'AS'・'TD'・'6H'）。T は10。36枚（6〜A）
 * 席は 0 から順に回る
 *
 * ルール
 * - 2〜4人。6枚ずつ配り、残りは山札。山札の底の1枚をめくって切り札のスートを決める（その札は、山札の最後の1枚になる）
 * - 攻める人と、守る人（攻める人の次の席）に分かれる。攻める人が1枚（同じ数字なら何枚でも）出し、守る人は、出された札1枚ずつに札を重ねて受ける
 *   - 受けられる札：同じスートで強い札か、切り札（出された札が切り札のときは、より強い切り札だけ）。強さは 6 < 7 … < A
 * - 全部受けたら、攻める人は、場にある数字（出した札も、受けた札も）と同じ数字の札を足して出せる（足せる数は、守る人の手札の枚数まで・最大6組）
 *   足せなくなる（足さない）と、場の札はすべて捨て札になり、守った人が次に攻める
 * - 受けられない（受けない）と、場の札をすべて引き取る。この場合、守った人は飛ばされ、次の人が攻める
 * - 終わったら、攻めた人から順に、手札が6枚になるまで山札から引く（守った人は最後）。切り札の1枚は、山札の最後に引かれる
 * - 山札がなくなったあと、手札をなくした人は上がり。最後に手札が残った人が負け（ドゥラーク）。同時に全員がなくなったら引き分け
 *
 * 設定「受け流し」（既定 OFF）：まだ1枚も受けていないとき、守る人は、場と同じ数字の札を出して、次の人に守りを回せる（3人以上のとき。
 *   次の人の手札の枚数が、場の札の枚数より多いこと）。回した人は、そのあと攻める側になる
 *
 * 細かい所は、次のように決めた
 * - 攻める側は、1人だけ（3人以上でも、ほかの人は札を足せない）。守る人が引き取ったあとに、攻める側が足せる「追い札」はない
 * - 最初に攻める人は、いちばん弱い切り札を持っている人。1人もいなければ、シードから決める
 * - 手札は、いつも並べる（切り札は右。同じスートは数字の順）。出す札は、手札の何番目かで指す
 *
 * 「何がわかるか」（CPU とヒントの手がかり。全員に見えるものだけ）
 * - 場の札はすべて表向き。捨て札も見える。切り札の1枚は、山札の底に見えている
 * - known：場から引き取った札や、切り札を引いた札など、だれの手札に入ったと全員が知っている札
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const SUITS = ['S', 'H', 'D', 'C'];
export const RANKS = ['6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
export const DECK = SUITS.flatMap(s => RANKS.map(r => r + s));
export const HAND_SIZE = 6;
export const MAX_TABLE = 6;
export const TRANSFERS = { off: 'なし', on: 'あり' };
const MAX_LOGS = 300;
const MAX_EVENTS = 120;
// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { attack: ['indices'], defend: ['slot', 'index'], transfer: ['index'], take: [], done: [] };
export const PLAYER_COMMANDS = Object.keys(COMMAND_FIELDS);

export const rankOf = (card) => card[0];
export const suitOf = (card) => card[1];
export const rankIndex = (card) => RANKS.indexOf(card[0]);
export const normalizeTransfer = (value) => (value === 'on' ? 'on' : 'off');
// 数字の表示（10 は T と書かない）
export const rankName = (card) => (card[0] === 'T' ? '10' : card[0]);
// 札の強さ：切り札は、どの切り札でない札よりも強い
export const power = (card, trump) => rankIndex(card) + (suitOf(card) === trump ? RANKS.length : 0);
// defense が attack を受けられるか
export const beats = (defense, attack, trump) => (suitOf(defense) === suitOf(attack)
    ? rankIndex(defense) > rankIndex(attack)
    : suitOf(defense) === trump);
// 手札の並び：切り札が右。同じスートは数字の順
export const cardOrder = (card, trump) => (suitOf(card) === trump ? 100 : 0) + SUITS.indexOf(suitOf(card)) * 10 + rankIndex(card);
export const sortHand = (hand, trump) => hand.sort((a, b) => cardOrder(a, trump) - cardOrder(b, trump));

// 受け流せない理由（受け流せるなら null）。全員に見えるもの（場と手札の枚数）だけで決まるので、画面も同じ判定を使う
export function transferBlock({ transfer, table, counts, attacker, defender }) {
    if (transfer !== 'on') return '受け流しはなしの設定です';
    if (table.length === 0 || table.some(slot => slot.defense !== null)) return '受けたあとは受け流せません';
    if (counts.filter(count => count > 0).length < 3) return '残り2人なので受け流せません';
    let next = null;
    for (let i = 1; i <= counts.length && next === null; i++) {
        const seat = (defender + i) % counts.length;
        if (counts[seat] > 0) next = seat;
    }
    if (next === null || next === attacker) return '今は受け流せません';
    if (table.length + 1 > MAX_TABLE) return `場は最大${MAX_TABLE}組までなので受け流せません`;
    if (table.length + 1 > counts[next]) return '次の人の手札が足りないので受け流せません';
    return null;
}

const SUIT_MARKS = { S: '♠', H: '♥', D: '♦', C: '♣' };
export const cardText = (card) => `${SUIT_MARKS[suitOf(card)]}${rankName(card)}`;

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, transfer }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed, transfer: normalizeTransfer(options.transfer) };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, hand: []
        }));
        this.phase = 'attack';      // attack：攻める（足す）/ defend：守る / end：終わり
        this.stock = [];            // 山札（末尾が上。[0] が、めくった切り札）
        this.trumpCard = null;      // めくった札
        this.trump = null;          // 切り札のスート
        this.discard = [];          // 捨て札（出た順）
        this.table = [];            // 場 [{ attack, defense }]
        this.attacker = null;
        this.defender = null;
        this.cap = 0;               // 今の守り（受け流しで変わる）で、場に出せる攻めの札の数の上限
        this.known = this.players.map(() => []);
        this.out = [];              // 上がった席（上がった順）
        this.places = this.players.map(() => null); // 上がった順位（同じ攻めで上がった人は同じ順位）
        this.loser = null;
        this.winners = [];
        this.rounds = 0;
        // 山札がなくなってから、引き取りが続いた回数（同じ形の繰り返しから、CPU のつよいが抜けるために使う。ビューと保存には入れず、記録の再現で同じになる）
        this.takeStreak = 0;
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
        if (this.phase === 'attack') return [this.attacker];
        if (this.phase === 'defend') return [this.defender];
        return [];
    }

    // 手札が残っている席
    activeSeats() {
        return this.players.filter(p => p.hand.length > 0).map(p => p.id);
    }

    // seat の次に手札のある席（seat は含まない）
    nextActive(seat) {
        for (let i = 1; i <= this.players.length; i++) {
            const next = (seat + i) % this.players.length;
            if (this.players[next].hand.length > 0) return next;
        }
        return null;
    }

    // 場にある数字（出した札も、受けた札も）
    tableRanks() {
        return new Set(this.table.flatMap(slot => [slot.attack, slot.defense]).filter(Boolean).map(rankOf));
    }

    tableCards() {
        return this.table.flatMap(slot => [slot.attack, slot.defense]).filter(Boolean);
    }

    uncovered() {
        return this.table.map((slot, i) => (slot.defense === null ? i : -1)).filter(i => i >= 0);
    }

    // 攻める人が、いま足せる札（手札の場所）。足す枠がなければ空
    addable() {
        if (this.phase !== 'attack' || this.table.length === 0 || this.table.length >= this.cap) return [];
        const ranks = this.tableRanks();
        const hand = this.players[this.attacker].hand;
        return hand.map((card, i) => (ranks.has(rankOf(card)) ? i : -1)).filter(i => i >= 0);
    }

    // 守る人が、受け流しできる札（手札の場所）
    transferable() {
        if (this.phase !== 'defend') return [];
        const counts = this.players.map(p => p.hand.length);
        if (transferBlock({ transfer: this.options.transfer, table: this.table, counts, attacker: this.attacker, defender: this.defender })) return [];
        const rank = rankOf(this.table[0].attack);
        return this.players[this.defender].hand.map((card, i) => (rankOf(card) === rank ? i : -1)).filter(i => i >= 0);
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        if (!Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (!this.players[playerId]) return this.fail('参加していません');
        const handler = { attack: this.attack, defend: this.defend, transfer: this.transfer, take: this.take, done: this.done }[command.type];
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = Array.isArray(command[key]) ? [...command[key]] : command[key] ?? null; });
        if (!handler.call(this, playerId, recorded)) return false;
        this.commands.push({ playerId, command: recorded });
        return true;
    }

    // { type: 'attack', indices }：攻める人が、手札の indices 番目の札を出す（最初は同じ数字の札だけ。足すときは、場にある数字の札）
    attack(seat, { indices }) {
        if (this.phase !== 'attack') return this.fail('今は攻められません');
        if (seat !== this.attacker) return this.fail('あなたの番ではありません');
        const hand = this.players[seat].hand;
        if (!Array.isArray(indices) || indices.length < 1) return this.fail('札を選んでください');
        if (new Set(indices).size !== indices.length || indices.some(i => !Number.isInteger(i) || i < 0 || i >= hand.length)) return this.fail('その札はありません');
        const cards = indices.map(i => hand[i]);
        if (this.table.length === 0) {
            if (new Set(cards.map(rankOf)).size !== 1) return this.fail('最初は、同じ数字の札だけを出せます');
        } else {
            const ranks = this.tableRanks();
            if (cards.some(card => !ranks.has(rankOf(card)))) return this.fail('場にある数字の札だけを足せます');
        }
        if (this.table.length + cards.length > this.cap) return this.fail(`これ以上は出せません（守る人の手札まで・最大${MAX_TABLE}組）`);
        this.removeFromHand(seat, indices);
        const first = this.table.length;
        cards.forEach(card => this.table.push({ attack: card, defense: null }));
        this.phase = 'defend';
        this.log(`${this.players[seat].name}が${cards.map(rankName).join('・')}を出した`);
        this.emit({ type: 'attack', seat, cards: [...cards], first });
        return true;
    }

    // { type: 'defend', slot, index }：守る人が、場の slot 番目の札を、手札の index 番目で受ける
    defend(seat, { slot, index }) {
        if (this.phase !== 'defend') return this.fail('今は守れません');
        if (seat !== this.defender) return this.fail('あなたの守る番ではありません');
        if (!Number.isInteger(slot) || slot < 0 || slot >= this.table.length || this.table[slot].defense !== null) return this.fail('その札は受けられません');
        const hand = this.players[seat].hand;
        if (!Number.isInteger(index) || index < 0 || index >= hand.length) return this.fail('その札はありません');
        const card = hand[index];
        if (!beats(card, this.table[slot].attack, this.trump)) return this.fail('その札では受けられません');
        this.removeFromHand(seat, [index]);
        this.table[slot].defense = card;
        this.log(`${this.players[seat].name}が${this.cardText(this.table[slot].attack)}を${this.cardText(card)}で受けた`);
        this.emit({ type: 'defend', seat, slot, card });
        if (this.uncovered().length === 0) {
            this.phase = 'attack';
            if (this.addable().length === 0) this.endRound(false);
        }
        return true;
    }

    // { type: 'transfer', index }：受け流し。守る人が、場と同じ数字の札を出して、次の人に回す
    transfer(seat, { index }) {
        if (this.phase !== 'defend') return this.fail('今は受け流せません');
        if (seat !== this.defender) return this.fail('あなたの守る番ではありません');
        if (this.options.transfer !== 'on') return this.fail('受け流しはなしの設定です');
        const allowed = this.transferable();
        if (!Number.isInteger(index) || !allowed.includes(index)) return this.fail('受け流せません');
        const card = this.players[seat].hand[index];
        this.removeFromHand(seat, [index]);
        const next = this.nextActive(seat);
        this.table.push({ attack: card, defense: null });
        this.attacker = seat;
        this.defender = next;
        this.cap = Math.min(MAX_TABLE, this.players[next].hand.length);
        this.log(`${this.players[seat].name}が${this.cardText(card)}を出して、${this.players[next].name}に受け流した`);
        this.emit({ type: 'transfer', seat, card, to: next });
        return true;
    }

    // { type: 'take' }：守る人が受けずに、場の札をすべて引き取る
    take(seat) {
        if (this.phase !== 'defend') return this.fail('今は引き取れません');
        if (seat !== this.defender) return this.fail('あなたの守る番ではありません');
        this.endRound(true);
        return true;
    }

    // { type: 'done' }：攻める人が、これ以上足さない
    done(seat) {
        if (this.phase !== 'attack' || this.table.length === 0) return this.fail('今は終われません');
        if (seat !== this.attacker) return this.fail('あなたの番ではありません');
        this.endRound(false);
        return true;
    }

    // ---- 進行 ----

    deal() {
        const count = this.players.length;
        const deck = shuffle([...DECK], this.random);
        this.players.forEach((p, i) => { p.hand = deck.slice(i * HAND_SIZE, (i + 1) * HAND_SIZE); });
        this.stock = deck.slice(count * HAND_SIZE);
        this.trumpCard = this.stock[0];
        this.trump = suitOf(this.trumpCard);
        this.players.forEach(p => sortHand(p.hand, this.trump));
        // いちばん弱い切り札を持っている人から。いなければ、シードから決める
        let first = null;
        this.players.forEach(p => p.hand.forEach(card => {
            if (suitOf(card) !== this.trump) return;
            if (first === null || rankIndex(card) < first.rank) first = { seat: p.id, rank: rankIndex(card) };
        }));
        this.attacker = first ? first.seat : Math.floor(this.random() * count);
        this.defender = this.nextActive(this.attacker);
        this.cap = Math.min(MAX_TABLE, this.players[this.defender].hand.length);
        this.log(`ドゥラークを始めます。切り札は${this.cardText(this.trumpCard)}（${this.players[this.attacker].name}から）`);
        this.emit({ type: 'deal' });
    }

    removeFromHand(seat, indices) {
        const hand = this.players[seat].hand;
        const cards = indices.map(i => hand[i]);
        [...indices].sort((a, b) => b - a).forEach(i => hand.splice(i, 1));
        cards.forEach(card => {
            const at = this.known[seat].indexOf(card);
            if (at >= 0) this.known[seat].splice(at, 1);
        });
    }

    // 1回の攻めを終える：took なら、守る人が場を引き取る。そうでなければ捨て札。そのあと山札から引き、次の攻め・守りを決める
    endRound(took) {
        const { attacker, defender } = this;
        const names = this.players.map(p => p.name);
        const cards = this.tableCards();
        this.takeStreak = took && this.stock.length === 0 ? this.takeStreak + 1 : 0;
        if (took) {
            this.players[defender].hand.push(...cards);
            this.known[defender].push(...cards);
            this.log(`${names[defender]}が受けきれず、${cards.map(cardText).join(' ')}（${cards.length}枚）を引き取る`);
        } else {
            this.discard.push(...cards);
            this.log(`${names[defender]}が守りきった。${cards.length}枚は捨て札`);
        }
        this.table = [];
        this.rounds++;
        // 攻めた人から順に、守った人は最後に引く
        const order = [];
        for (let i = 0; i < this.players.length; i++) {
            const seat = (attacker + i) % this.players.length;
            if (seat !== defender) order.push(seat);
        }
        order.push(defender);
        const draws = [];
        order.forEach(seat => {
            const hand = this.players[seat].hand;
            let count = 0;
            while (hand.length < HAND_SIZE && this.stock.length > 0) {
                const card = this.stock.pop();
                hand.push(card);
                if (card === this.trumpCard) this.known[seat].push(card);
                count++;
            }
            sortHand(hand, this.trump);
            if (count > 0) draws.push({ seat, count });
        });
        if (this.stock.length === 0) {
            const place = this.out.length + 1; // 同じ攻めの終わりに上がった人は、同じ順位
            this.players.forEach(p => {
                if (p.hand.length === 0 && !this.out.includes(p.id)) {
                    this.out.push(p.id);
                    this.places[p.id] = place;
                    this.log(`${p.name}が手札をなくして、上がり`);
                }
            });
        }
        const active = this.activeSeats();
        const event = { type: 'round', took, attacker, defender, count: cards.length, draws, out: [...this.out] };
        if (active.length <= 1) {
            this.phase = 'end';
            this.attacker = null;
            this.defender = null;
            this.loser = active.length === 1 ? active[0] : null;
            this.winners = this.players.map(p => p.id).filter(id => id !== this.loser);
            this.log(this.loser === null ? '全員が上がって、引き分け' : `${names[this.loser]}がドゥラーク（負け）`);
        } else {
            const leader = this.nextActive(took ? defender : (defender + this.players.length - 1) % this.players.length);
            this.attacker = leader;
            this.defender = this.nextActive(leader);
            this.cap = Math.min(MAX_TABLE, this.players[this.defender].hand.length);
            this.phase = 'attack';
        }
        event.loser = this.loser;
        this.emit(event);
    }

    // ---- 道具 ----

    cardText(card) {
        return cardText(card);
    }

    // 全員に見せてよい状態（イベントに付けて、画面がその時点の様子を描けるようにする）
    publicState() {
        return {
            phase: this.phase,
            attacker: this.attacker,
            defender: this.defender,
            cap: this.cap,
            trump: this.trump,
            trumpCard: this.trumpCard,
            stockCount: this.stock.length,
            // 山札の底に残っている切り札（引かれたあとは null）
            trumpInStock: this.stock.length > 0 ? this.trumpCard : null,
            discard: [...this.discard],
            table: this.table.map(slot => ({ ...slot })),
            known: this.known.map(list => [...list]),
            transfer: this.options.transfer,
            rounds: this.rounds,
            out: [...this.out],
            places: [...this.places],
            loser: this.loser,
            winners: [...this.winners],
            players: this.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU, count: p.hand.length }))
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
