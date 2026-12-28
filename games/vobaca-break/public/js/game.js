/**
 * ハイキュー!! バボカ!! BREAK の進行（試合の中身は match.js）
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じ試合を再現できる（山札の並びはシードから決まる）
 */

import { createSeed, createRandom } from './random.js';
import { AREA_NAMES, CARDS, DECKS, DECK_KEYS, nameOf, shortOf } from './cards.js';
import { createMatch, moveError, applyMove } from './match.js';
import { cleanName, expandDeck, validateDeck } from './deck-rules.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 2;
// 動きを直したら上げる。版を持たない記録は版1として再現し、途中の対局が変わらないようにする
// 版2：同じ名前の灰羽がブロックにいるときは、アタックの灰羽をブロックに加えられない
export const RULES_VERSION = 2;
const PLAY_LIMIT = 4;
const FIRST_POOL = 2;
const DECK_VALUES = [...DECK_KEYS.map(value => ({ value, label: DECKS[value].short })), { value: 'random', label: 'おまかせ' }];
// deckA は先頭の席（CPU 戦のあなた・部屋を作った人）、deckB はもう1人
export const OPTIONS = [
    { key: 'deckA', label: 'あなた', onlineLabel: '部屋を作った人のデッキ', default: 'karasuno', values: DECK_VALUES },
    { key: 'deckB', label: '相手', onlineLabel: 'もう1人のデッキ', default: 'nekoma', values: DECK_VALUES }
];
// 自分で組んだデッキは、設定の値を 'custom' にする。中身は options の customA・customB に入れるか、
// 入れずに始めて、各プレイヤーが deck の操作で持ち込む（オンライン対戦）
export const CUSTOM = 'custom';
export const CUSTOM_KEYS = ['customA', 'customB'];
export const SETTING_VALUES = [...DECK_VALUES, { value: CUSTOM, label: '持ち込み' }];
export const COMMAND_FIELDS = {
    deck: ['preset', 'name', 'cards'],
    mulligan: ['cards'], mode: ['mode'], enter: ['cards'], lost: [], skill: ['use', 'card'], event: ['card'], look: ['card'], choose: ['pick'], next: []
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
        // 「おまかせ」で選ぶ既製デッキの数。記録に残し、デッキが増えても同じ対局になるようにする
        // pool のない記録（seed があるもの）は、2つだったころの対局
        if (OPTIONS.some(o => this.options[o.key] === 'random')) this.options.pool = options.pool ?? (options.seed === undefined ? DECK_KEYS.length : FIRST_POOL);
        this.options.rules = options.rules ?? RULES_VERSION;
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU }));
        const records = OPTIONS.map((o, i) => {
            if (options[o.key] !== CUSTOM) return null;
            this.options[o.key] = CUSTOM;
            const record = options[CUSTOM_KEYS[i]];
            if (record === undefined) return null;
            const error = validateDeck(record?.cards);
            if (error) throw new Error(error);
            this.options[CUSTOM_KEYS[i]] = { name: cleanName(record.name), cards: { ...record.cards } };
            return this.options[CUSTOM_KEYS[i]];
        });
        // 持ち込みを待っている席
        this.pending = OPTIONS.map((o, i) => (this.options[o.key] === CUSTOM && !records[i] ? i : null)).filter(i => i !== null);
        this.records = records;
        this.presets = [null, null];   // 持ち込みで選んだ既製デッキ
        this.winners = [];
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;
        this.plays = [];       // 画面で大きく見せる出来事（登場・イベント・スキル・公開。だれが見てもよいものだけ）
        this.playCount = 0;
        this.lastError = null;
        if (!this.pending.length) return this.startMatch();
        this.decks = [null, null];
        this.lists = [null, null];
        // 持ち込みがそろうまでの、空の試合
        this.match = { ...createMatch([[], []], this.random, 0), phase: 'deck', wait: 'deck', turn: this.pending[0], rules: this.options.rules };
    }

    // 両方のデッキが決まったら、山札を切って配る
    startMatch() {
        this.decks = OPTIONS.map((o, i) => {
            if (this.records[i]) return CUSTOM;
            const key = this.presets[i] ?? this.options[o.key];
            return key === 'random' ? DECK_KEYS[Math.floor(this.random() * this.options.pool)] : key;
        });
        this.lists = this.records.map(record => (record ? expandDeck(record.cards) : null));
        this.match = createMatch(this.decks.map((key, i) => this.lists[i] ?? key), this.random, Math.floor(this.random() * 2));
        this.match.rules = this.options.rules;
        this.log(`${this.players.map((p, i) => `${p.name}（${this.deckLabel(i)}）`).join(' 対 ')}。最初のサーブは${this.players[this.match.first].name}`);
    }

    // 画面に出すデッキの名前（自作は付けた名前。持ち込みの前は null）
    deckLabel(seat) {
        const key = this.decks[seat];
        if (key === CUSTOM) return this.records[seat].name;
        return DECKS[key]?.short ?? null;
    }

    // 持ち込みのデッキを受け取る。中身はここで必ず確かめる
    submitDeck(seat, command) {
        if (command.type !== 'deck' || !this.pending.includes(seat)) return this.fail('今はその操作はできません');
        let record = null;
        let move;
        if (typeof command.preset === 'string') {
            if (!Object.hasOwn(DECKS, command.preset)) return this.fail('そのデッキはありません');
            move = { type: 'deck', preset: command.preset };
        } else {
            const error = validateDeck(command.cards);
            if (error) return this.fail(error);
            record = { name: cleanName(command.name), cards: { ...command.cards } };
            move = { type: 'deck', ...structuredClone(record) };
        }
        this.records[seat] = record;
        this.presets[seat] = move.preset ?? null;
        this.pending = this.pending.filter(i => i !== seat);
        this.commands.push({ playerId: seat, command: move });
        this.log(`${this.players[seat].name}：デッキを選んだ`);
        if (this.pending.length) this.match.turn = this.pending[0];
        else this.startMatch();
        return true;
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
        if (this.isOver()) return [];
        return this.pending.length ? [...this.pending] : [this.match.turn];
    }

    applyCommand(seat, command) {
        this.lastError = null;
        if (this.isOver()) return this.fail('試合は終わっています');
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (!this.players[seat]) return this.fail('参加していません');
        if (this.pending.length) return this.submitDeck(seat, command);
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
            skill: () => `${name}：${shortOf(data.card)}のスキル${data.discarded === null ? '' : `（${shortOf(data.discarded)}をドロップ）`}${data.bottomed ? '（手札1枚を山札の下へ）' : ''}${data.placed === null ? '' : `（「${nameOf(data.placed)}」をイベントエリアへ）`}`,
            scout: () => `${name}：「${nameOf(data.card)}」を公開して山札の下へ${data.hit ? '（次の相手のトス−2）' : ''}`,
            skip: () => `${name}：${data.value ? `ワンタッチ${data.value}。` : ''}ブロックを終えてドローへ`,
            refresh: () => `${name}：手札を山札に戻して混ぜ、6枚引いた`,
            recover: () => `${name}：ドロップから${shortOf(data.card)}を手札に加えた`,
            drew: () => `${name}：1枚引いた`,
            taxed: () => `${name}：手札の「${nameOf(data.card)}」をドロップ`,
            recall: () => `${name}：「${nameOf(data.card)}」を手札に戻した`,
            bottom: () => `${name}：手札1枚を山札の下へ`,
            option: () => `${name}：${data.pick === 'serveUp' ? 'サーブ+1' : '次の相手のトス−2'}を選んだ`,
            pay: () => `${name}：${data.guts}ガッツを払って1枚引いた`,
            reveal: () => `${name}：「${nameOf(data.card)}」を公開し、${data.hit ? '手札に加えた' : '山札の下に置いた'}`,
            event: () => `${name}：イベント「${nameOf(data.card)}」`,
            found: () => (data.card === null ? `${name}：手札に加えなかった` : `${name}：${shortOf(data.card)}を手札に加えた`),
            judge: () => `${name}：${AREA_NAMES[data.area]}${data.ok ? '成功' : '失敗'}（${data.dp} 対 ${data.op}）`,
            shut: () => `${name}：ドシャット${data.value}`,
            op: () => `${name}の${AREA_NAMES[data.from]}：オフェンス${data.value}`,
            giveUp: () => `${name}：ロストを選んだ`,
            lose: () => (data.left === null ? `${name}のロスト。セットカードがないので試合終了` : `${name}のロスト（残りのセットカード${data.left}枚）`)
        };
        this.log(lines[kind]());
        if (['enter', 'event', 'skill'].includes(kind)) this.addPlay(kind, data);
        // 山口の公開は、直前のスキルの出来事を置き換える（1回の操作で増える出来事を増やさない）
        if (kind === 'scout') Object.assign(this.plays.at(-1), { kind: 'reveal', source: this.plays.at(-1).cards[0], cards: [data.card], hit: data.hit });
        if (kind === 'lose' && data.left === null) this.log(`${this.players[1 - data.seat].name}の勝ち`);
    }

    addPlay(kind, { seat, area, cards, card }) {
        const skillArea = () => [].concat(CARDS[card].skill.area);
        const where = kind === 'enter' ? area : kind === 'event' ? this.match.phase : skillArea().find(a => a === this.match.phase) ?? skillArea()[0];
        this.plays.push({ seq: ++this.playCount, seat, kind, area: kind === 'skill' && CARDS[card].skill.kind === 'join' ? 'block' : where, cards: [...(cards ?? [card])] });
        if (this.plays.length > PLAY_LIMIT) this.plays.shift();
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
        const game = new Game(players, { ...options, rules: options.rules ?? 1 });
        commands.forEach(({ playerId, command }, index) => {
            if (!game.applyCommand(playerId, command)) throw new Error(`操作 ${index} を再現できませんでした: ${game.lastError}`);
        });
        return game;
    }
}

