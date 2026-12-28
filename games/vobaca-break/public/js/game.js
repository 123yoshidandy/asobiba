/**
 * ハイキュー!! バボカ!! BREAK の進行（試合の中身は match.js）
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じ試合を再現できる（山札の並びはシードから決まる）
 */

import { createSeed, createRandom } from './random.js';
import { AREA_NAMES, DECKS, DECK_KEYS, nameOf, shortOf } from './cards.js';
import { createMatch, moveError, applyMove } from './match.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 2;
const DECK_VALUES = [...DECK_KEYS.map(value => ({ value, label: DECKS[value].short })), { value: 'random', label: 'おまかせ' }];
// deckA は先頭の席（CPU 戦のあなた・部屋を作った人）、deckB はもう1人
export const OPTIONS = [
    { key: 'deckA', label: 'あなた', onlineLabel: '部屋を作った人のデッキ', default: 'karasuno', values: DECK_VALUES },
    { key: 'deckB', label: '相手', onlineLabel: 'もう1人のデッキ', default: 'nekoma', values: DECK_VALUES }
];
export const COMMAND_FIELDS = {
    mulligan: ['cards'], mode: ['mode'], enter: ['cards'], lost: [], skill: ['use', 'card'], event: ['card'], look: ['card'], next: []
};
export const PLAYER_COMMANDS = Object.keys(COMMAND_FIELDS);

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, cpuLevel, deckA, deckB }
    constructor(players, options = {}) {
        if (players.length !== 2) throw new Error('人数は2人です');
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed };
        OPTIONS.forEach(o => { this.options[o.key] = o.values.some(v => v.value === options[o.key]) ? options[o.key] : o.default; });
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU }));
        this.decks = OPTIONS.map(o => (this.options[o.key] === 'random' ? DECK_KEYS[Math.floor(this.random() * DECK_KEYS.length)] : this.options[o.key]));
        this.winners = [];
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;
        this.lastError = null;
        this.match = createMatch(this.decks, this.random, Math.floor(this.random() * 2));
        this.log(`${this.players.map((p, i) => `${p.name}（${DECKS[this.decks[i]].short}）`).join(' 対 ')}。最初のサーブは${this.players[this.match.first].name}`);
    }

    get phase() {
        return this.match.over ? 'end' : this.match.phase;
    }

    get turn() {
        return this.match.turn;
    }

    isOver() {
        return this.match.over !== null;
    }

    actors() {
        return this.isOver() ? [] : [this.match.turn];
    }

    applyCommand(seat, command) {
        this.lastError = null;
        if (this.isOver()) return this.fail('試合は終わっています');
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (!this.players[seat]) return this.fail('参加していません');
        if (this.match.turn !== seat) return this.fail('あなたの番ではありません');
        const move = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { move[key] = structuredClone(command[key] ?? null); });
        const error = moveError(this.match, move);
        if (error) return this.fail(error);
        applyMove(this.match, move, { random: this.random, say: (kind, data) => this.say(kind, data) });
        if (this.match.over) this.winners = [this.match.over.winner];
        this.commands.push({ playerId: seat, command: move });
        return true;
    }

    // 起きたことを、履歴の文にする（引いた札の名前は書かない）
    say(kind, data) {
        const name = this.players[data.seat]?.name;
        const lines = {
            mulligan: () => `${name}：${data.count ? `${data.count}枚を引き直した` : '引き直さない'}`,
            set: () => `第${data.set}セット：${name}のサーブ`,
            mode: () => `${name}：${data.mode === 'block' ? 'ブロック' : 'レシーブ'}を選んだ`,
            enter: () => `${name}：${AREA_NAMES[data.area]}に${data.cards.map(shortOf).join('・')}`,
            skill: () => `${name}：${shortOf(data.card)}のスキル${data.discarded === null ? '' : `（${shortOf(data.discarded)}をドロップ）`}`,
            event: () => `${name}：イベント「${nameOf(data.card)}」`,
            found: () => (data.card === null ? `${name}：手札に加えなかった` : `${name}：${shortOf(data.card)}を手札に加えた`),
            judge: () => `${name}：${AREA_NAMES[data.area]}${data.ok ? '成功' : '失敗'}（${data.dp} 対 ${data.op}）`,
            shut: () => `${name}：ドシャット${data.value}`,
            op: () => `${name}の${AREA_NAMES[data.from]}：オフェンス${data.value}`,
            giveUp: () => `${name}：ロストを選んだ`,
            lose: () => (data.left === null ? `${name}のロスト。セットカードがないので試合終了` : `${name}のロスト（残りのセットカード${data.left}枚）`)
        };
        this.log(lines[kind]());
        if (kind === 'lose' && data.left === null) this.log(`${this.players[1 - data.seat].name}の勝ち`);
    }

    get logTotal() {
        return this.logDropped + this.logs.length;
    }

    log(text) {
        this.logs.push(text);
        if (this.logs.length > 300) this.logDropped += this.logs.splice(0, this.logs.length - 300).length;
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

