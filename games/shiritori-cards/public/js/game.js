/**
 * かなしりとりの早出しの進行（DOM に依存しない。ブラウザ・テスト・オンライン対戦のサーバーで共通）
 * 場の字で始まり、手札の字で終わる3文字以上の言葉を言うと、その札を場に出す。手札が先になくなった人の勝ち
 * 番はない。進行は時間を持たず、操作を受けた順だけで決まる
 *
 * 操作：say（言葉を言う）・pass（むり。全員がそろうと場の字を替える）・swap（手札を捨てて1枚多く引き直す。場の字ごとに1回）
 * say と pass は、見ていた場の番号（field）を付ける。場が替わったあとに届いたものは断る
 */

import { createSeed, createRandom, shuffle } from './random.js';
import { toHiragana, isKana, headOf, tailOf } from './kana.js';
import { isWord, MIN_LENGTH } from './dictionary.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;
export const HAND_SIZES = [5, 7];
export const MAX_HAND = 10;
export const MAX_DRY = 12;   // 続けてこの回数、だれも出せずに場が替わったら終わる
export const PLAYER_COMMANDS = ['say', 'pass', 'swap'];

// 札の枚数（言葉の一覧で、その字で終わる言葉が多いほど多い）
export const CARD_COUNTS = {
    あ: 1, い: 4, う: 4, え: 2, お: 1, か: 2, き: 4, く: 3, け: 2, こ: 3, さ: 2, し: 4, す: 2, せ: 1, そ: 1, た: 2,
    ち: 2, つ: 3, て: 1, と: 3, な: 2, に: 1, ぬ: 1, ね: 1, の: 2, は: 2, ひ: 2, ふ: 2, へ: 1, ほ: 1, ま: 2, み: 2,
    む: 1, め: 2, も: 1, や: 2, ゆ: 1, よ: 1, ら: 2, り: 4, る: 2, れ: 1, ろ: 2, わ: 1
};
export const LETTERS = Object.keys(CARD_COUNTS);

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, handSize, cpuLevel }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        const handSize = HAND_SIZES.includes(options.handSize) ? options.handSize : HAND_SIZES[0];
        this.options = { seed, handSize };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU }));
        this.deck = shuffle(LETTERS.flatMap((letter) => Array(CARD_COUNTS[letter]).fill(letter)), this.random);
        this.discard = [];
        this.hands = this.players.map(() => this.deck.splice(0, handSize));
        this.used = [];          // 出た言葉
        this.fieldId = 0;
        this.field = null;
        this.dry = 0;
        this.winners = null;
        this.last = null;        // { type, seat, word }
        this.commands = [];
        this.logs = [];
        this.lastError = null;
        this.phase = 'play';
        this.flip();
    }

    isOver() {
        return this.phase === 'end';
    }

    draw() {
        if (!this.deck.length) {
            this.deck = shuffle(this.discard, this.random);
            this.discard = [];
        }
        return this.deck.shift();
    }

    // 場の字を替える
    setField(letter) {
        if (this.field) this.discard.push(this.field);
        this.field = letter;
        this.fieldId += 1;
        this.passed = this.players.map(() => false);
        this.swapped = this.players.map(() => false);
    }

    // 山札から、場の字を引く
    flip() {
        const letter = this.draw();
        if (letter) this.setField(letter);
    }

    // その人が今この言葉を言えるか。言えないときは理由の文、言えるときは null
    reasonFor(seat, input) {
        const word = toHiragana(input);
        if (!word) return '言葉を入れてください';
        if (!isKana(word)) return 'ひらがなで入れてください';
        if ([...word].length < MIN_LENGTH) return `${MIN_LENGTH}文字以上の言葉にします`;
        if (headOf(word) !== this.field) return `「${this.field}」で始まる言葉にします`;
        if (!this.hands[seat]?.includes(tailOf(word))) return `手札に「${tailOf(word)}」がありません`;
        if (this.used.includes(word)) return `「${word}」は、もう出ました`;
        if (!isWord(word)) return `「${word}」は言葉の一覧にありません`;
        return null;
    }

    applyCommand(seat, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!command || typeof command !== 'object' || !PLAYER_COMMANDS.includes(command.type)) return this.fail('今はその操作はできません');
        if (!this.players[seat]) return this.fail('参加していません');
        if (command.field !== this.fieldId) return this.fail('場の字が替わりました。先に出されています');
        let record;
        if (command.type === 'say') {
            const reason = this.reasonFor(seat, command.word);
            if (reason) return this.fail(reason);
            record = { type: 'say', word: toHiragana(command.word), field: command.field };
            this.say(seat, record.word);
        } else if (command.type === 'pass') {
            if (this.passed[seat]) return this.fail('もう「むり」を出しています');
            record = { type: 'pass', field: command.field };
            this.pass(seat);
        } else {
            if (this.swapped[seat]) return this.fail('交換は、場の字ごとに1回です');
            record = { type: 'swap', field: command.field };
            this.swap(seat);
        }
        this.commands.push({ playerId: seat, command: record });
        return true;
    }

    say(seat, word) {
        const hand = this.hands[seat];
        const letter = tailOf(word);
        hand.splice(hand.indexOf(letter), 1);
        this.used.push(word);
        this.dry = 0;
        this.last = { type: 'say', seat, word };
        this.log(`${this.players[seat].name}：${word}`);
        this.setField(letter);
        if (!hand.length) this.finish();
    }

    pass(seat) {
        this.passed[seat] = true;
        this.last = { type: 'pass', seat, word: null };
        this.log(`${this.players[seat].name}：むり`);
        if (!this.passed.every(Boolean)) return;
        this.dry += 1;
        if (this.dry >= MAX_DRY) {
            this.finish();
            return;
        }
        this.flip();
        this.last = { type: 'flip', seat: null, word: null };
        this.log(`だれも出せないので、場の字は「${this.field}」に替わりました`);
    }

    swap(seat) {
        const old = this.hands[seat].splice(0);
        const count = Math.min(old.length + 1, MAX_HAND);
        this.discard.push(...old);
        this.hands[seat] = Array.from({ length: count }, () => this.draw()).filter(Boolean);
        this.swapped[seat] = true;
        this.passed[seat] = false;
        this.last = { type: 'swap', seat, word: null };
        this.log(`${this.players[seat].name}：手札を交換（${this.hands[seat].length}枚）`);
    }

    // 手札がいちばん少ない人の勝ち
    finish() {
        const best = Math.min(...this.hands.map((h) => h.length));
        this.winners = this.players.map((p) => p.id).filter((seat) => this.hands[seat].length === best);
        this.phase = 'end';
        this.log(`終了：${this.winners.map((seat) => this.players[seat].name).join('・')}の勝ち`);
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
            players: this.players.map((p) => ({ name: p.name, isCPU: p.isCPU })),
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
