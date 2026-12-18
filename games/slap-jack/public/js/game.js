/**
 * うすのろ（スラップジャック）のルールと状態（DOM に依存しない。ブラウザ・サーバー・テストで同じものを使う）
 *
 * トランプ 52 枚（ジョーカーなし）。全部を裏のまま配り切り、手番の順に、自分の山札の一番上を表にして、場の真ん中の1つの山に重ねる
 * 場に出た一番上のカードが「ジャック」のとき、いちばん早く押した人が、場のカードを全部もらう（自分の山札の下へ）。もらった人が次にめくる
 * 設定「同じ数字が続いたときも押す」（既定は OFF）がONのときは、場の一番上と、その1枚下が同じ数字でも押せる
 * 押せないときに押したら（お手つき）、ほかの全員に1枚ずつ払う
 * 山札がなくなった人は、脱落せず「ラストチャンス」になる。次に押せる場（ジャック）が来たときに押せたら復活（場をもらう）。
 *   押せる場が来たのに押せなかった（ほかの人が取った・次のカードがめくられた）ら脱落。ラストチャンスのお手つきも脱落
 * 全部のカードを集めた人の勝ち。残りが1人になるか、時間切れで終わる。時間切れなら、山札の枚数の多い人の勝ち
 *
 * 早さを競うゲームなので、操作には時刻 t（対戦の始まりからのミリ秒）が付く。時刻は記録に入り、記録から同じ展開を再現できる
 * ロジックは時計を見ない。t は操作を送る側（ローカルの時計・サーバーの時計）が決める
 * 断る操作は状態を変えない（判定をすべて済ませてから変える）
 */

import { createRandom, shuffle } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const DECK_SIZE = 52;
export const SUITS = ['spade', 'heart', 'diamond', 'club'];
export const SUIT_NAMES = ['スペード', 'ハート', 'ダイヤ', 'クラブ'];
export const SUIT_MARKS = ['♠', '♥', '♦', '♣'];
export const RANK_LABELS = ['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
export const JACK = 11;
export const SLAP_PAUSE_MS = 1500;      // 押したあと、次に自動でめくるまでの間
export const WRONG_LOCK_MS = 800;       // お手つきのあと、この間は押せない（続けて押したときの空振りを防ぐ）
export const MODES = ['practice', 'cpu', 'online'];
export const LEVELS = ['easy', 'normal', 'strong'];
// 旧い強さの名前（hard など）を今の名前に読み替える（保存・部屋の設定・画面で読むときに通す）
const OLD_LEVELS = { hard: 'strong', expert: 'strong', master: 'strong', practice: 'easy', novice: 'easy' };
export const normalizeLevel = createNormalizeLevel({ aliases: OLD_LEVELS });
// めくる間隔（自動でめくる人の、手番が来てからめくるまで）
export const SPEEDS = { slow: 2000, normal: 1500, fast: 1000 };
// 時間の制限
export const TIME_LIMITS = { short: 180000, normal: 300000, long: 600000 };
const LOG_LIMIT = 200;

export const cardSuit = card => Math.floor(card / 13);
export const cardRank = card => (card % 13) + 1;
export const cardLabel = card => `${SUIT_NAMES[cardSuit(card)]}の${RANK_LABELS[cardRank(card)]}`;
// 番号から作る（スート 0〜3・数 1〜13）
export const makeCard = (suit, rank) => suit * 13 + (rank - 1);

// 場の一番上 top と、その1枚下 below（なければ null）から、押せる理由（'jack'・'pair'）か、押せなければ null
export function slapReason(top, below, sameRank = false) {
    if (top === null || top === undefined) return null;
    if (cardRank(top) === JACK) return 'jack';
    if (sameRank && below !== null && below !== undefined && cardRank(below) === cardRank(top)) return 'pair';
    return null;
}

export default class Game {
    // players: [{ name, isCPU, auto? }]、options: { seed, mode, level, speed, timeLimit, sameRank, stopWhenHumansOut }
    constructor(players, { seed = 1, mode = 'cpu', level = 'normal', speed = 'normal', timeLimit = 'normal', sameRank = false, stopWhenHumansOut = false } = {}) {
        if (!Array.isArray(players) || players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) {
            throw new Error('人数が正しくありません');
        }
        this.seed = seed >>> 0;
        this.mode = MODES.includes(mode) ? mode : 'cpu';
        this.level = normalizeLevel(level);
        this.speed = speed in SPEEDS ? speed : 'normal';
        this.timeLimit = timeLimit in TIME_LIMITS ? timeLimit : 'normal';
        this.sameRank = Boolean(sameRank);
        this.stopWhenHumansOut = Boolean(stopWhenHumansOut);
        this.players = players.map((player, seat) => ({
            seat,
            name: String(player.name ?? `P${seat + 1}`),
            isCPU: Boolean(player.isCPU),
            auto: Boolean(player.auto),   // 人の自動めくり（CPU はいつも自動）
            deck: [],                     // 裏の山札（末尾が一番上。もらったカードは先頭＝一番下に入れる）
            lastChance: false,            // 山札がなくなって、次に押せる場を待っている
            out: false,
            outAt: null,
            outOrder: 0,                  // 脱落した順（1から）
            slaps: 0,
            misses: 0,
            lockUntil: 0,
            rangVersion: -1               // 最後に押したときの場の版（CPU は同じ場で2回押さない）
        }));
        this.pile = [];                   // 場の山（末尾が一番上。全部表向き）
        const random = createRandom(this.seed);
        const cards = shuffle(Array.from({ length: DECK_SIZE }, (_, i) => i), random);
        cards.forEach((card, i) => this.players[i % this.players.length].deck.push(card));
        this.outCount = 0;
        this.turn = 0;
        this.turnStartedAt = 0;
        this.pauseUntil = 0;
        this.tableVersion = 0;            // 場が変わるたびに増える
        this.slapVersion = -1;            // 最後に場が取られたときの版（押し負けた手を罰なしで断るため）
        this.changedAt = 0;               // 場が最後に変わった時刻
        this.lastT = 0;                   // 最後の操作の時刻（記録の時刻は減らない）
        this.phase = 'play';
        this.endT = null;
        this.commands = [];
        this.logs = [];
        this.events = [];                 // 起きたこと（画面の演出と音が拾う）。{ id, type, seat?, t, ... }
        this.eventCount = 0;
        this.lastError = null;
        this.result = null;
    }

    static replay(players, options, commands) {
        const game = new Game(players, options);
        for (const entry of commands) {
            const { seat, ...command } = entry;
            if (!game.applyCommand(seat, command)) {
                throw new Error(`記録を再現できません（${game.commands.length + 1} 手目：${game.lastError}）`);
            }
        }
        return game;
    }

    get isOver() {
        return this.phase === 'end';
    }

    get interval() {
        return SPEEDS[this.speed];
    }

    get limitMs() {
        return TIME_LIMITS[this.timeLimit];
    }

    // 場の一番上（空なら null）と、その1枚下
    top() {
        return this.pile.length ? this.pile[this.pile.length - 1] : null;
    }

    below() {
        return this.pile.length > 1 ? this.pile[this.pile.length - 2] : null;
    }

    // いま押せる場か（'jack'・'pair'・押せなければ null）
    slappable() {
        return slapReason(this.top(), this.below(), this.sameRank);
    }

    alive() {
        return this.players.filter(player => !player.out);
    }

    // 席が自動でめくるか（CPU はいつも自動）
    autoFlips(seat) {
        const player = this.players[seat];
        return Boolean(player) && (player.isCPU || player.auto);
    }

    // 手番の人が自動でめくる時刻（自動でなければ・めくれなければ Infinity）
    flipDue() {
        const player = this.players[this.turn];
        if (this.isOver || !player || player.out || player.deck.length === 0 || !this.autoFlips(this.turn)) return Infinity;
        return Math.max(this.turnStartedAt + this.interval, this.pauseUntil, this.lastT);
    }

    // ===== 操作 =====

    // command: { type: 'flip', t } / { type: 'slap', t, version? } / { type: 'auto', on, t } / { type: 'timeup', t }
    applyCommand(seat, command) {
        this.lastError = null;
        const player = Number.isInteger(seat) ? this.players[seat] : null;
        if (!player) return this.fail('席が正しくありません');
        if (this.phase !== 'play') return this.fail('ゲームは終わっています');
        if (!command || typeof command !== 'object') return this.fail('今はその操作はできません');
        const rawT = command.t;
        if (typeof rawT !== 'number' || !Number.isFinite(rawT) || rawT < 0) return this.fail('時刻が正しくありません');
        const t = Math.max(Math.round(rawT), this.lastT);

        switch (command.type) {
            case 'flip': return this.flip(player, t);
            case 'slap': return this.slap(player, command.version, t);
            case 'auto': return this.setAuto(player, command.on, t);
            case 'timeup': return this.timeup(player, t);
            default: return this.fail('今はその操作はできません');
        }
    }

    flip(player, t) {
        if (player.out) return this.fail('もう脱落しています');
        if (this.turn !== player.seat) return this.fail('あなたの番ではありません');
        if (player.deck.length === 0) return this.fail('山札がありません');
        this.record(player.seat, { type: 'flip', t });
        // 押せる場が誰にも押されずに次のカードがめくられたら、ラストチャンスの人は脱落する
        const missed = this.slappable() !== null;
        const card = player.deck.pop();
        this.pile.push(card);
        this.tableChanged(t);
        this.emit({ type: 'flip', seat: player.seat, card, t });
        if (missed) {
            for (const other of this.players) if (other.lastChance && !other.out) this.eliminate(other, t);
        }
        if (player.deck.length === 0) this.becomeLastChance(player, t);
        this.advanceTurn(player.seat, t);
        return true;
    }

    // version：押した人が見ていた場の版。見ていた場から変わっていて、今は押せない場なら、罰なしで断る
    // 場が取られた直後の間も同じ：画面は切り替わっていても（カードが飛ぶ演出の途中でも）、取られた場へ
    // 押し負けて押しただけなら罰なしで断る。取られたときの版より新しい場を見て押した場合は通常のお手つき
    slap(player, version, t) {
        if (player.out) return this.fail('もう脱落しています');
        if (t < player.lockUntil) return this.fail('少し待ってから押せます');
        const reason = this.slappable();
        const stale = Number.isInteger(version) && version !== this.tableVersion;
        if (stale && !reason) return this.fail('間に合いませんでした');
        // 版のない手（CPU）は、今の場を見て決め直されるので対象にしない
        const justLost = !reason && t < this.pauseUntil && Number.isInteger(version) && version <= this.slapVersion;
        if (justLost) return this.fail('間に合いませんでした');
        this.record(player.seat, Number.isInteger(version) ? { type: 'slap', version, t } : { type: 'slap', t });
        player.rangVersion = this.tableVersion;
        if (reason) {
            const cards = this.pile.splice(0, this.pile.length);
            player.deck.unshift(...cards);
            player.slaps += 1;
            player.lastChance = false;
            const what = reason === 'jack' ? 'ジャック' : '同じ数字';
            this.log(`${player.name}：${what}を押した。${cards.length}枚をもらう`);
            this.emit({ type: 'slap', seat: player.seat, ok: true, reason, gained: cards.length, t });
            this.tableChanged(t);
            this.slapVersion = this.tableVersion;
            this.turn = player.seat;
            this.turnStartedAt = t;
            this.pauseUntil = t + SLAP_PAUSE_MS;
            // 押せる場が取られたので、ほかのラストチャンスの人は脱落する
            for (const other of this.players) if (other.lastChance && !other.out) this.eliminate(other, t);
            this.checkEnd(t);
            return true;
        }

        player.misses += 1;
        player.lockUntil = t + WRONG_LOCK_MS;
        if (player.lastChance) {
            // 山札がないのにお手つき：払えないので脱落
            this.log(`${player.name}：まちがえて押した`);
            this.emit({ type: 'slap', seat: player.seat, ok: false, paid: 0, t });
            this.eliminate(player, t);
            this.settle(player, t);
            return true;
        }
        let paid = 0;
        for (let i = 1; i < this.players.length; i++) {
            const other = this.players[(player.seat + i) % this.players.length];
            if (other.out) continue;
            if (player.deck.length === 0) break;
            other.deck.unshift(player.deck.pop());
            other.lastChance = false;
            paid += 1;
        }
        this.log(`${player.name}：まちがえて押した。${paid}枚を払う`);
        this.emit({ type: 'slap', seat: player.seat, ok: false, paid, t });
        if (player.deck.length === 0) this.becomeLastChance(player, t);
        this.settle(player, t);
        return true;
    }

    // 人の自動めくりの切り替え（記録に入る。自動でめくる時刻が変わるため）
    setAuto(player, on, t) {
        if (player.isCPU) return this.fail('今はその操作はできません');
        if (typeof on !== 'boolean') return this.fail('今はその操作はできません');
        if (player.auto === on) return this.fail('もうその設定です');
        this.record(player.seat, { type: 'auto', on, t });
        player.auto = on;
        // 自動にしたら、そのときからめくる間隔を数える
        if (on && this.turn === player.seat) this.turnStartedAt = Math.max(this.turnStartedAt, t);
        return true;
    }

    // 時間切れ（時刻が制限を過ぎていなければ断る。どの席から送っても同じ）
    timeup(player, t) {
        if (t < this.limitMs) return this.fail('まだ時間があります');
        this.record(player.seat, { type: 'timeup', t });
        this.log('時間切れ');
        this.finish(t, 'time');
        return true;
    }

    // ===== 進行 =====

    // 山札がなくなった（めくり終えた・払い終えた）人は、ラストチャンスになる
    becomeLastChance(player, t) {
        player.lastChance = true;
        this.log(`${player.name}：カードがなくなり、ラストチャンス`);
        this.emit({ type: 'lastChance', seat: player.seat, t });
    }

    // お手つきのあとの整理：手番の人がめくれなくなっていたら次へ渡し、終わりを確かめる
    settle(player, t) {
        const turnPlayer = this.players[this.turn];
        if (!turnPlayer || turnPlayer.out || turnPlayer.deck.length === 0) this.advanceTurn(this.turn, t);
        else this.checkEnd(t);
    }

    // from の次の、山札のある人へ手番を渡す（ラストチャンスの人と脱落した人は飛ばす）
    advanceTurn(from, t) {
        const count = this.players.length;
        for (let i = 1; i <= count; i++) {
            const seat = (from + i) % count;
            const player = this.players[seat];
            if (player.out || player.deck.length === 0) continue;
            this.turn = seat;
            this.turnStartedAt = t;
            break;
        }
        this.checkEnd(t);
    }

    eliminate(player, t) {
        player.out = true;
        player.lastChance = false;
        player.outAt = t;
        this.outCount += 1;
        player.outOrder = this.outCount;
        this.log(`${player.name}：脱落`);
        this.emit({ type: 'out', seat: player.seat, t });
    }

    checkEnd(t) {
        if (this.isOver) return;
        const alive = this.alive();
        const holder = alive.find(player => player.deck.length === DECK_SIZE);
        if (holder) {
            this.finish(t, 'all');
            return;
        }
        if (alive.length <= 1) {
            this.finish(t, 'last');
            return;
        }
        // ローカルの CPU 対戦：人が全員脱落したら、残りを待たずに終わる
        if (this.stopWhenHumansOut && this.players.some(player => !player.isCPU) && alive.every(player => player.isCPU)) {
            this.finish(t, 'humansOut');
            return;
        }
        // 誰もめくれず、押せる場もなければ終わる
        if (alive.every(player => player.deck.length === 0) && !this.slappable()) this.finish(t, 'stuck');
    }

    tableChanged(t) {
        this.tableVersion += 1;
        this.changedAt = t;
    }

    // 順位：残っている人は枚数の多い順（同じ枚数は同じ順位）、脱落した人は後に脱落した順
    finish(t, reason) {
        this.phase = 'end';
        this.endT = t;
        const cardsOf = player => (player.out ? 0 : player.deck.length);
        const order = [...this.players].sort((a, b) => {
            if (a.out !== b.out) return a.out ? 1 : -1;
            if (!a.out) return cardsOf(b) - cardsOf(a) || a.seat - b.seat;
            return b.outOrder - a.outOrder;
        });
        const standings = order.map(player => ({
            seat: player.seat,
            cards: cardsOf(player),
            slaps: player.slaps,
            misses: player.misses,
            out: player.out,
            rank: 0
        }));
        standings.forEach((entry, i) => {
            const previous = standings[i - 1];
            entry.rank = previous && !entry.out && !previous.out && previous.cards === entry.cards ? previous.rank : i + 1;
        });
        this.result = {
            time: t,
            reason,
            standings,
            winners: standings.filter(entry => entry.rank === 1).map(entry => entry.seat)
        };
        const why = { all: '全部のカードを集めた', last: '残りが1人になった', time: '時間切れ', humansOut: 'あなたが脱落した', stuck: '誰もめくれない' }[reason] ?? '';
        this.log(`終わり（${why}）`);
        this.emit({ type: 'end', reason, t });
    }

    // ===== 記録 =====

    record(seat, command) {
        this.commands.push({ seat, ...command });
        this.lastT = command.t;
    }

    emit(event) {
        this.eventCount += 1;
        this.events.push({ id: this.eventCount, ...event });
        if (this.events.length > 30) this.events.shift();
    }

    log(text) {
        this.logs.push(text);
        if (this.logs.length > LOG_LIMIT) this.logs.shift();
    }

    fail(message) {
        this.lastError = message;
        return false;
    }
}
