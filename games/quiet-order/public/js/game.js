/**
 * ザ・マインドの進行（DOM に依存しない。ブラウザ・テスト・オンライン対戦のサーバーで共通）
 * 全員で協力する。1〜100の札を、番を決めずに小さい順に出す。段が上がるごとに、手札が1枚増える
 * 進行は時間を持たず、操作を受けた順だけで決まる（間合いを計るのは CPU を動かす側）
 *
 * phase：ready（全員の「準備OK」を待つ）→ play（出し合う）→ ミスか段の終わりで ready → … → end
 * ミスのあとは準備に戻るので、ほぼ同時に押した次の札は受け付けない
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const LENGTHS = [5, 8];
export const BONUS_LEVELS = [3, 6];   // この段を越えると、ライフが1増える
export const PLAYER_COMMANDS = ['ready', 'play'];

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, levels, cpuLevel }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        const levels = LENGTHS.includes(options.levels) ? options.levels : LENGTHS[0];
        this.options = { seed, levels };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU }));
        this.levels = levels;
        this.lives = this.players.length;
        this.level = 0;
        this.mistakes = 0;
        this.won = false;
        this.last = null;      // 直前の手 { seat, card, dropped: [{ seat, card }], cleared }
        this.commands = [];
        this.logs = [];
        this.lastError = null;
        this.deal();
    }

    deal() {
        this.level++;
        const cards = shuffle(Array.from({ length: 100 }, (_, i) => i + 1), this.random);
        this.hands = this.players.map((_, seat) => cards.slice(seat * this.level, (seat + 1) * this.level).sort((a, b) => a - b));
        this.pile = [];
        this.wait();
        this.log(`${this.level}段目：ひとり${this.level}枚`);
    }

    wait() {
        this.phase = 'ready';
        this.ready = this.players.map(() => false);
    }

    isOver() {
        return this.phase === 'end';
    }

    // 今、操作できる席
    actors() {
        if (this.phase === 'end') return [];
        return this.players.map(p => p.id).filter(seat => (this.phase === 'ready' ? !this.ready[seat] : this.hands[seat].length > 0));
    }

    applyCommand(seat, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!command || typeof command !== 'object' || !PLAYER_COMMANDS.includes(command.type)) return this.fail('今はその操作はできません');
        if (!this.players[seat]) return this.fail('参加していません');
        const recorded = command.type === 'play' ? { type: 'play', card: command.card } : { type: 'ready' };
        if (!(command.type === 'play' ? this.play(seat, recorded.card) : this.setReady(seat))) return false;
        this.commands.push({ playerId: seat, command: recorded });
        return true;
    }

    setReady(seat) {
        if (this.phase !== 'ready' || this.ready[seat]) return this.fail('今は準備を待っていません');
        this.ready[seat] = true;
        if (this.ready.every(Boolean)) this.phase = 'play';
        return true;
    }

    play(seat, card) {
        if (this.phase !== 'play') return this.fail('準備がそろうまで、札は出せません');
        if (this.hands[seat][0] === undefined || this.hands[seat][0] !== card) return this.fail('その札は、もう出せません');
        this.hands[seat].shift();
        this.pile.push(card);
        // ほかの人の、より小さい札は捨てる
        const dropped = [];
        this.hands.forEach((hand, other) => {
            while (hand.length && hand[0] < card) dropped.push({ seat: other, card: hand.shift() });
        });
        dropped.sort((a, b) => a.card - b.card);
        this.last = { seat, card, dropped, cleared: null };
        this.log(`${this.players[seat].name}：${card}`);
        if (dropped.length) {
            this.mistakes++;
            this.lives--;
            this.log(`ミス！ ${dropped.map(d => `${this.players[d.seat].name}の${d.card}`).join('・')}が残っていました（ライフ${this.lives}）`);
            if (!this.lives) return this.finish(false);
        }
        if (this.hands.every(hand => !hand.length)) this.clearLevel();
        else if (dropped.length) this.wait();
        return true;
    }

    clearLevel() {
        this.last.cleared = this.level;
        this.log(`${this.level}段目を越えました`);
        if (this.level >= this.levels) return this.finish(true);
        if (BONUS_LEVELS.includes(this.level)) {
            this.lives++;
            this.log(`ライフが1増えて${this.lives}になりました`);
        }
        return this.deal();
    }

    finish(won) {
        this.won = won;
        this.phase = 'end';
        this.log(won ? '成功！ 最後の段まで出し切りました' : '失敗。ライフがなくなりました');
        return true;
    }

    log(text) {
        this.logs.push(text);
    }

    fail(message) {
        this.lastError = message;
        return false;
    }

    persist() {
        return {
            players: this.players.map(p => ({ name: p.name, isCPU: p.isCPU })),
            options: { ...this.options },
            commands: structuredClone(this.commands)
        };
    }

    static replay(players, options, commands) {
        const game = new Game(players, options);
        commands.forEach(({ playerId, command }, index) => {
            if (!game.applyCommand(playerId, command)) throw new Error(`操作 ${index} を再現できませんでした: ${game.lastError}`);
        });
        return game;
    }
}
