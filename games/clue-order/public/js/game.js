/**
 * ことばの順番のゲームの進行（DOM に依存しない。ブラウザ・テスト・オンライン対戦のサーバーで共通）
 * 全員で協力する。秘密の数（1〜100）をお題の言葉で表し、小さい順に並べる
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（お題と数はシードから決まる）
 *
 * phase：clue（順に言葉を言う）→ place（順に列へ入れる）→ reveal（開く）→ … → end
 */

import { createSeed, createRandom, shuffle } from './random.js';
import { THEMES } from './themes.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 8;
// ライフは人数で決まる（どの人数でも同じくらいの難しさになるように決めた表。2人から8人の順）
const LIVES = [2, 5, 3, 4, 6, 7, 9];
export const livesFor = (count) => LIVES[count - MIN_PLAYERS];
export const MAX_TEXT = 10;
export const ROUNDS = 5;
export const OPTIONS = [];   // 部屋とタイトルで選ぶ決まりは、人数と CPU の強さだけ
const MAX_LOGS = 300;

export const COMMAND_FIELDS = { clue: ['word', 'text'], place: ['pos'], next: [] };
export const PLAYER_COMMANDS = Object.keys(COMMAND_FIELDS);

// 1人あたりの枚数。少ない人数では2枚にして、列が4枚以上になるようにする
export const cardsEach = (count) => (count <= 3 ? 2 : 1);

// 小さい順に並んだ札を、いちばん多く残したときに外れる位置（同じ枚数の残し方があれば、左を残す）
export function outOfOrder(numbers) {
    // best[i]：i の札から右に向かって残せる、いちばん多い枚数
    const best = numbers.map(() => 1);
    for (let i = numbers.length - 1; i >= 0; i--) {
        for (let j = i + 1; j < numbers.length; j++) if (numbers[j] > numbers[i]) best[i] = Math.max(best[i], best[j] + 1);
    }
    let need = Math.max(0, ...best);
    let last = 0;
    const missed = [];
    numbers.forEach((number, i) => {
        if (need && best[i] === need && number > last) {
            last = number;
            need--;
        } else missed.push(i);
    });
    return missed;
}

// 自由に書いた言葉。数字は使えない
export function cleanText(text) {
    if (typeof text !== 'string') return null;
    const value = text.replace(/\s+/g, ' ').trim();
    if (!value || [...value].length > MAX_TEXT || /[0-9０-９]/.test(value)) return null;
    return value;
}

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, cpuLevel }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU }));
        // 言葉を自由に書けるのは、始めたときに CPU がいないときだけ（CPU は表にない言葉を読めない）
        // 途中で席が CPU に替わっても、保存からやり直せるように、書けるときは記録に残す
        this.freeText = options.freeText === true || this.players.every(p => !p.isCPU);
        if (this.freeText) this.options.freeText = true;
        this.order = shuffle(THEMES.map((_, i) => i), this.random);
        this.rounds = ROUNDS;
        this.round = 0;
        this.maxLives = livesFor(players.length);
        this.lives = this.maxLives;
        this.perfect = 0;
        this.won = false;
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;
        this.lastError = null;
        this.setupRound();
    }

    setupRound() {
        this.round++;
        this.theme = this.order[this.round - 1];
        const numbers = shuffle(Array.from({ length: 100 }, (_, i) => i + 1), this.random);
        const count = this.players.length;
        this.cards = [];
        for (let k = 0; k < cardsEach(count) * count; k++) {
            const seat = (this.round - 1 + k) % count; // 言い始める人は、お題ごとに替わる
            this.cards.push({ seat, number: numbers[k], word: null, text: null });
        }
        this.wordOrder = shuffle(THEMES[this.theme].words.map((_, i) => i), this.random);
        this.row = [];
        this.step = 0;
        this.result = null;
        this.phase = 'clue';
        this.log(`第${this.round}題：${THEMES[this.theme].name}`);
    }

    isOver() {
        return this.phase === 'end';
    }

    // 今、操作できる席
    actors() {
        if (this.phase === 'end') return [];
        if (this.phase !== 'reveal') return [this.cards[this.step].seat];
        const humans = this.players.filter(p => !p.isCPU).map(p => p.id);
        return humans.length ? humans : [0];
    }

    applyCommand(seat, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (!this.players[seat]) return this.fail('参加していません');
        // 答え合わせの「次へ」は、だれが押してもよい（押した人があとで CPU に替わっても、記録からやり直せる）
        if (this.phase !== 'reveal' && !this.actors().includes(seat)) return this.fail('今はあなたの番ではありません');
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = command[key] ?? null; });
        if (!this[`do_${command.type}`](seat, recorded)) return false;
        this.commands.push({ playerId: seat, command: recorded });
        return true;
    }

    do_clue(seat, { word, text }) {
        if (this.phase !== 'clue') return this.fail('今は言葉を言う番ではありません');
        const words = THEMES[this.theme].words;
        let said;
        let index = null;
        if (word !== null) {
            if (!Number.isInteger(word) || !words[word]) return this.fail('言葉を選んでください');
            index = word;
            said = words[word][0];
        } else {
            if (!this.freeText) return this.fail('表の言葉から選んでください');
            said = cleanText(text);
            if (!said) return this.fail(`言葉は${MAX_TEXT}文字まで。数字は使えません`);
        }
        if (this.cards.some(c => c.text === said)) return this.fail('その言葉は、もう出ています');
        Object.assign(this.cards[this.step], { word: index, text: said });
        this.log(`${this.players[seat].name}：「${said}」`);
        if (++this.step >= this.cards.length) {
            this.phase = 'place';
            this.step = 0;
        }
        return true;
    }

    do_place(seat, { pos }) {
        if (this.phase !== 'place') return this.fail('今は並べる番ではありません');
        if (!Number.isInteger(pos) || pos < 0 || pos > this.row.length) return this.fail('そこには入れられません');
        this.row.splice(pos, 0, this.step);
        this.log(`${this.players[seat].name}が「${this.cards[this.step].text}」を${pos + 1}番目に入れた`);
        if (++this.step >= this.cards.length) this.reveal();
        return true;
    }

    // 開く。並びを正しくするために抜く、いちばん少ない枚数が失敗
    reveal() {
        const missed = outOfOrder(this.row.map(id => this.cards[id].number)).map(i => this.row[i]);
        this.lives = Math.max(0, this.lives - missed.length);
        if (!missed.length) this.perfect++;
        this.result = { missed };
        this.phase = 'reveal';
        this.log(missed.length ? `失敗が${missed.length}枚（ライフ${this.lives}）` : '全部そろいました');
        if (!this.lives || this.round >= this.rounds) {
            this.won = this.lives > 0;
            this.phase = 'end';
            this.log(this.won ? `成功！ ${this.rounds}題を乗り切りました` : `失敗。第${this.round}題で力尽きました`);
        }
    }

    do_next() {
        if (this.phase !== 'reveal') return this.fail('今は進めません');
        this.setupRound();
        return true;
    }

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
