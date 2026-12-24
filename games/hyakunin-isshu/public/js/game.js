/**
 * 百人一首かるたのルールと状態（DOM に触れない）
 *
 * 場に取り札（下の句）を size 枚並べ、場の歌と空札（場にない歌）をまぜて1首ずつ読む。上の句の読みは1字ずつ出る
 * - 読まれた歌の札を早く取れば1枚。場にない歌のときや、ちがう札に触れるとお手つきで -1 点。その首はもう取れない
 * - 「見送る」と、その首は取れない。全員が取れなくなるか、読み終わって時間が過ぎると、次の首へ
 * - 取られなかった場の札は、後でもう一度読む（MAX_READS 回まで）
 * - 場の札がなくなったら終わり。点は「取った枚数 − お手つき」
 *
 * 時間で起きること（字が出る・時間切れ）も記録に入れるので、記録をなぞれば同じ局面になる
 * ルールは、席が CPU かどうかを見ない
 */

import { createRandom, shuffle } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';
import { poemOf, POEM_COUNT } from './poems.js';
import { decidedLength } from './kimariji.js';

export const MIN_PLAYERS = 1;   // 覚える練習は1人（オンラインは2人から）
export const MAX_PLAYERS = 4;
export const SIZES = [10, 12, 16];
export const CHAR_MS = { slow: 800, normal: 550, fast: 380 };
export const LEAD_MS = 700;           // 首が始まってから、1字目が出るまで
export const PAUSE_MS = 2200;         // 首が終わってから、次の首が始まるまで
export const GRACE_MS = 6000;         // 読み終わってから、時間切れまで
export const PRACTICE_GRACE_MS = 20000;
export const MEMORIZE_MS = 6000;
export const PRACTICE_MEMORIZE_MS = 2000;
export const MAX_READS = 3;           // 取られない札を読む回数の上限
export const MODES = ['practice', 'cpu', 'online'];
export const normalizeLevel = createNormalizeLevel();
export const normalizeSize = (size) => (SIZES.includes(Number(size)) ? Number(size) : 12);
export const normalizeSpeed = (speed) => (Object.hasOwn(CHAR_MS, speed) ? speed : 'normal');

export const upperChars = (no) => poemOf(no).upper.replace(/ /g, '');
// 句の区切りを残したまま、はじめの count 字
export function shownText(no, count) {
    let left = count;
    return poemOf(no).upper.split(' ').map((phrase) => {
        const part = phrase.slice(0, Math.max(0, left));
        left -= part.length;
        return part;
    }).filter(Boolean).join(' ');
}

const ALL = Array.from({ length: POEM_COUNT }, (_, i) => i + 1);

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, mode, level, size, speed, focus }
    constructor(players, { seed = 1, mode = 'cpu', level = 'normal', size = 12, speed = 'normal', focus = [] } = {}) {
        this.seed = seed >>> 0;
        this.mode = MODES.includes(mode) ? mode : 'cpu';
        this.level = normalizeLevel(level);
        this.size = normalizeSize(size);
        this.speed = normalizeSpeed(speed);
        this.focus = [...new Set(focus)].filter((no) => ALL.includes(no));
        this.players = players.map((p, seat) => ({ seat, name: p.name, isCPU: !!p.isCPU, cards: 0, faults: 0, out: false }));

        const random = createRandom(this.seed);
        // 苦手な札（focus）は、場の3分の2まで先に入れる
        const weak = shuffle([...this.focus], random).slice(0, Math.ceil(this.size * 2 / 3));
        const rest = shuffle(ALL.filter((no) => !weak.includes(no)), random);
        const onField = shuffle([...weak, ...rest.slice(0, this.size - weak.length)], random);
        const empty = this.mode === 'practice' ? [] : rest.slice(this.size - weak.length, this.size - weak.length + Math.floor(this.size / 2));
        this.field = onField.map((no) => ({ no, owner: null }));   // owner：null=場にある、-1=流れた、0〜=取った席
        this.queue = shuffle([...onField, ...empty], random);
        this.done = [];                                            // 読み終えた（もう読まない）歌
        this.reads = {};
        this.commands = [];
        this.events = [];
        this.lastT = 0;
        this.lastError = null;
        this.phase = 'play';
        this.readingId = 0;
        this.reading = null;
        // はじめは、札の場所を覚える時間を置く
        this.startReading(this.mode === 'practice' ? PRACTICE_MEMORIZE_MS : MEMORIZE_MS);
    }

    static replay(players, options, commands = []) {
        const game = new Game(players, options);
        for (const { seat, ...command } of commands) {
            if (!game.applyCommand(seat, command)) throw new Error(`記録を再現できない：${game.lastError}`);
        }
        return game;
    }

    get isOver() { return this.phase === 'end'; }
    get charMs() { return CHAR_MS[this.speed]; }
    get grace() { return this.mode === 'practice' ? PRACTICE_GRACE_MS : GRACE_MS; }

    startReading(at) {
        this.readingId += 1;
        this.reading = { id: this.readingId, no: this.queue.shift(), start: at, shown: 0 };
        this.players.forEach((p) => { p.out = false; });
    }

    // i 字目（1から）が出る時刻
    charAt(i) { return this.reading.start + LEAD_MS + (i - 1) * this.charMs; }

    // 時間で次に起きること
    timeEvent() {
        if (this.isOver) return null;
        const length = upperChars(this.reading.no).length;
        const due = this.reading.shown < length ? this.charAt(this.reading.shown + 1) : this.charAt(length) + this.grace;
        return { due: Math.max(due, this.lastT), seat: -1, command: { type: this.reading.shown < length ? 'reveal' : 'timeout' } };
    }

    // まだ読み終えていない歌（決まり字は、この中で数える）
    unread() {
        const done = new Set(this.done);
        return ALL.filter((no) => !done.has(no));
    }

    // 今の首が、出ている字だけで1首に決まるか
    decided() {
        return !this.isOver && this.reading.shown >= decidedLength(this.reading.no, this.unread());
    }

    cardOf(no) { return this.field.find((card) => card.no === no && card.owner === null) ?? null; }

    fail(message) {
        this.lastError = message;
        return false;
    }

    // 受け付けたら true。断るときは何も変えない
    applyCommand(seat, command) {
        const t = command?.t;
        if (this.isOver) return this.fail('対戦は終わっています');
        if (!Number.isFinite(t) || t < this.lastT) return this.fail('時刻が正しくありません');
        const { type } = command;
        let record;
        if (type === 'reveal' || type === 'timeout') {
            const next = this.timeEvent();
            if (seat !== -1 || next.command.type !== type || t !== next.due) return this.fail('まだその時刻ではありません');
            record = { seat, type, t };
            if (type === 'reveal') this.reading.shown += 1;
            else this.miss(t);
        } else if (type === 'take' || type === 'pass') {
            const player = this.players[seat];
            if (!player) return this.fail('席がありません');
            if (command.reading !== this.reading.id) return this.fail('間に合いませんでした');
            if (player.out) return this.fail('この首は、もう取れません');
            record = { seat, type, reading: command.reading, t };
            if (type === 'pass') {
                player.out = true;
                this.log({ type: 'pass', seat });
            } else {
                if (this.reading.shown < 1) return this.fail('まだ読まれていません');
                const card = this.cardOf(command.card);
                if (!card) return this.fail('その札はもうありません');
                record.card = command.card;
                if (card.no === this.reading.no) this.take(card, player, t);
                else {
                    player.faults += 1;
                    player.out = this.players.length > 1;
                    this.log({ type: 'fault', seat, card: card.no });
                }
            }
            if (this.reading.id === record.reading && this.players.every((p) => p.out)) this.miss(t);
        } else return this.fail('今はその操作はできません');
        this.lastT = t;
        this.commands.push(record);
        this.lastError = null;
        return true;
    }

    log(event) {
        this.events.push({ id: this.events.length + 1, read: this.reading.id, ...event });
    }

    take(card, player, t) {
        card.owner = player.seat;
        player.cards += 1;
        this.log({ type: 'take', seat: player.seat, no: card.no, chars: this.reading.shown, ms: Math.round(t - this.charAt(1)) });
        this.done.push(card.no);
        this.finishReading(t);
    }

    // 誰も取らずに首が終わる
    miss(t) {
        const { no } = this.reading;
        const card = this.cardOf(no);
        let again = false;
        if (card) {
            this.reads[no] = (this.reads[no] ?? 0) + 1;
            if (this.reads[no] < MAX_READS) { this.queue.push(no); again = true; } else card.owner = -1;
        }
        // また読む札の歌は、ほかの人と遊んでいるときは知らせない
        this.log({ type: 'miss', onField: Boolean(card), again, no: again && this.mode !== 'practice' ? null : no });
        if (!again) this.done.push(no);
        this.finishReading(t);
    }

    finishReading(t) {
        if (this.field.every((card) => card.owner !== null) || this.queue.length === 0) {
            this.phase = 'end';
            this.log({ type: 'end' });
        } else this.startReading(t + PAUSE_MS);
    }

    score(seat) { return this.players[seat].cards - this.players[seat].faults; }

    winners() {
        const best = Math.max(...this.players.map((p) => this.score(p.seat)));
        return this.players.filter((p) => this.score(p.seat) === best).map((p) => p.seat);
    }
}
