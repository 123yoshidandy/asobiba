/**
 * ヒット&ブロー：隠された色の並びを、ヒントを頼りに当てる
 * ヒット＝色も位置も合っている数、ブロー＝色は合っているが位置が違う数
 *
 * 1人用：シードから作った並びを、回数内に当てる
 * 2人対戦：1人が並びを決め（出題）、もう1人が当てる（回答）。出題と回答を交代して2回行い、少ない回数で当てた人の勝ち
 * 「1回だけ嘘」（lie）：1回の出題につき、ヒットとブローの答えが1度だけ本当と違ってよい
 *   1人用は CPU（シード）が嘘の回を決め、2人対戦は出題する人が決める（setCode の lie。0 は嘘なし）
 *   嘘の数は、その予想に対してありえる組から選ぶ。当たり（全部ヒット）は隠さず、外れを当たりとも言わない
 *
 * 個数（length：3〜5）と同じ色を使えるか（repeat）は、難しさの値から変えられる。変えた項目だけを設定と保存に持つ
 *
 * ゲームの状態は、操作の記録（commands）と最初の設定（players・level・seed・lie・length・repeat）から再現できる
 */

import { createRandom } from './random.js';

// 難しさ：色の数・桁数・同じ色を重ねられるか・回数
export const LEVELS = {
    easy: { label: 'かんたん', colors: 5, length: 4, repeat: false, tries: 10 },
    normal: { label: 'ふつう', colors: 6, length: 4, repeat: true, tries: 10 },
    hard: { label: 'むずかしい', colors: 7, length: 5, repeat: true, tries: 12 }
};
export const LEVEL_IDS = Object.keys(LEVELS);
export const DEFAULT_LEVEL = 'normal';
export const MAX_COLORS = 7;

// 知らない値や古い値は、ふつうにする
export const normalizeLevel = (id) => (LEVEL_IDS.includes(id) ? id : DEFAULT_LEVEL);
export const LENGTHS = [3, 4, 5];

// 難しさの値と違う個数・同じ色だけを取り出す（知らない値は、難しさどおり）
export function customOf(level, { length, repeat } = {}) {
    const base = LEVELS[normalizeLevel(level)];
    return {
        ...(LENGTHS.includes(length) && length !== base.length && { length }),
        ...(typeof repeat === 'boolean' && repeat !== base.repeat && { repeat })
    };
}
export const configOf = (level, custom) => ({ ...LEVELS[normalizeLevel(level)], ...customOf(level, custom) });

// 色の名前（色だけに頼らないよう、図柄とともに文字でも伝える）
export const COLOR_NAMES = ['赤', '青', '緑', '黄', '紫', '橙', '水'];

// ヒットとブローの数
export function score(secret, guess) {
    let hit = 0;
    const left = new Map();
    const mine = new Map();
    secret.forEach((color, i) => {
        if (color === guess[i]) {
            hit++;
        } else {
            left.set(color, (left.get(color) ?? 0) + 1);
            mine.set(guess[i], (mine.get(guess[i]) ?? 0) + 1);
        }
    });
    let blow = 0;
    for (const [color, count] of mine) blow += Math.min(count, left.get(color) ?? 0);
    return { hit, blow };
}

// 並びとして正しいか。断るときは理由の文を、よければ null を返す
export function codeError(code, config) {
    if (!Array.isArray(code) || code.length !== config.length) return `${config.length}個の色を並べてください`;
    if (!code.every(color => Number.isInteger(color) && color >= 0 && color < config.colors)) return '色の指定が正しくありません';
    if (!config.repeat && new Set(code).size !== code.length) return '同じ色は使えません';
    return null;
}

// 並びの全部（辞書順）。ヒントのために、最大でも 7^5 = 16807 通り
export function allCodes(config) {
    const out = [];
    const walk = (prefix) => {
        if (prefix.length === config.length) {
            out.push(prefix);
            return;
        }
        for (let color = 0; color < config.colors; color++) {
            if (!config.repeat && prefix.includes(color)) continue;
            walk([...prefix, color]);
        }
    };
    walk([]);
    return out;
}

export function randomCode(config, random) {
    const code = [];
    while (code.length < config.length) {
        const color = Math.floor(random() * config.colors);
        if (!config.repeat && code.includes(color)) continue;
        code.push(color);
    }
    return code;
}

// これまでの答え（guesses）のヒントと矛盾しない並びか。lie なら、1つまでは嘘かもしれないとみなす
export function fitsHistory(code, guesses, lie = false) {
    let wrong = 0;
    return guesses.every(g => {
        const s = score(code, g.code);
        if (s.hit === g.hit && s.blow === g.blow) return true;
        // 当たりは嘘をつかないので、外れた予想そのものは答えではない
        return lie && s.hit < code.length && ++wrong <= 1;
    });
}

// guess への嘘の答えになれる組（どれかの並びで実際に出る組のうち、本当の答えと当たりを除く）
export function lieOptions(config, guess, truth) {
    const found = new Map();
    for (const code of allCodes(config)) {
        const s = score(code, guess);
        if (s.hit < config.length && (s.hit !== truth.hit || s.blow !== truth.blow)) found.set(s.hit * 10 + s.blow, s);
    }
    return [...found.keys()].sort((a, b) => a - b).map(key => found.get(key));
}

const SOLO_LIE_TURNS = 4; // 1人用の嘘は、最初の4回のどれか

const newLeg = (maker, guesser, secret, lieAt = 0) => ({ maker, guesser, secret, lieAt, guesses: [], solved: false, done: false });

export default class Game {
    // players: [{ name }]（1人なら1人用、2人なら2人対戦）／ options: { level, seed, lie }（lie がない古い保存は、嘘なし）
    constructor(players, { level = DEFAULT_LEVEL, seed = 1, lie = false, length, repeat } = {}) {
        this.lie = Boolean(lie);
        this.players = players.map(player => ({ name: player.name }));
        this.level = normalizeLevel(level);
        this.custom = customOf(this.level, { length, repeat });
        this.config = configOf(this.level, this.custom);
        this.seed = seed >>> 0;
        this.mode = this.players.length === 1 ? 'solo' : 'duel';
        this.commands = [];
        this.lastError = null;
        this.result = null;
        this.legIndex = 0;
        if (this.mode === 'solo') {
            const lieAt = this.lie ? 1 + Math.floor(createRandom((this.seed ^ 0x5bd1e995) >>> 0)() * SOLO_LIE_TURNS) : 0;
            this.legs = [newLeg(null, 0, randomCode(this.config, createRandom(this.seed)), lieAt)];
            this.phase = 'guess';
        } else {
            this.legs = [newLeg(0, 1, null), newLeg(1, 0, null)];
            this.phase = 'setCode';
        }
    }

    // 操作の記録から再現する
    static replay(players, setup, commands) {
        const game = new Game(players, setup);
        for (const command of commands) {
            if (!game.applyCommand(command.seat, command)) throw new Error(`記録を再現できません: ${game.lastError}`);
        }
        return game;
    }

    get leg() { return this.legs[this.legIndex]; }
    get isOver() { return this.phase === 'end'; }

    // 今、操作する席
    get current() {
        if (this.phase === 'setCode') return this.leg.maker;
        if (this.phase === 'guess') return this.leg.guesser;
        return null;
    }

    // 席が回答側として使った回数（当てられなければ、回数＋1）
    triesOf(seat) {
        const leg = this.legs.find(l => l.guesser === seat);
        if (!leg || !leg.done) return null;
        return leg.solved ? leg.guesses.length : this.config.tries + 1;
    }

    // 予想への答え。嘘の回なら { hit, blow, truth }
    answer(code) {
        const leg = this.leg;
        const truth = score(leg.secret, code);
        if (leg.guesses.length + 1 !== leg.lieAt || truth.hit === this.config.length) return truth;
        const options = lieOptions(this.config, code, truth);
        const random = createRandom((this.seed + (this.legIndex + 1) * 104729) >>> 0);
        return { ...options[Math.floor(random() * options.length)], truth };
    }

    // 操作を受ける。{ type: 'setCode' | 'guess', code }（嘘ありの setCode は lie も）と、対戦から抜ける { type: 'abandon' }。断ったら false（理由は lastError）
    applyCommand(seat, command) {
        this.lastError = null;
        const fail = (message) => {
            this.lastError = message;
            return false;
        };
        if (this.isOver) return fail('対戦は終わっています');
        const type = command?.type;
        if (type === 'abandon') {
            if (this.mode !== 'duel' || !Number.isInteger(seat) || !this.players[seat]) return fail('その操作はできません');
            this.commands.push({ seat, type });
            this.finish(1 - seat);
            return true;
        }
        if (type !== 'setCode' && type !== 'guess') return fail('その操作はできません');
        if (type === 'setCode' && this.phase !== 'setCode') return fail('今は並びを決める番ではありません');
        if (type === 'guess' && this.phase !== 'guess') return fail('まだ出題されていません');
        if (seat !== this.current) return fail('あなたの番ではありません');
        const error = codeError(command.code, this.config);
        if (error) return fail(error);

        const lie = type === 'setCode' && this.lie ? command.lie ?? 0 : null;
        if (lie !== null && !(Number.isInteger(lie) && lie >= 0 && lie <= this.config.tries)) return fail('嘘をつく回が正しくありません');

        const code = command.code.slice();
        this.commands.push({ seat, type, code, ...(lie !== null && { lie }) });
        const leg = this.leg;
        if (type === 'setCode') {
            leg.secret = code;
            leg.lieAt = lie ?? 0;
            this.phase = 'guess';
            return true;
        }
        const answer = this.answer(code);
        leg.guesses.push({ code, ...answer });
        if (answer.hit === this.config.length) leg.solved = true;
        if (leg.solved || leg.guesses.length >= this.config.tries) this.endLeg();
        return true;
    }

    endLeg() {
        this.leg.done = true;
        if (this.legIndex + 1 < this.legs.length) {
            this.legIndex++;
            this.phase = 'setCode';
        } else {
            this.finish();
        }
    }

    // 終わりにする。winner を渡すと、その席の勝ち（相手が抜けたとき）。なければ回数で決める
    finish(winner = null) {
        this.phase = 'end';
        if (this.mode === 'solo') {
            this.result = { winners: this.leg.solved ? [0] : [], tries: [this.leg.solved ? this.leg.guesses.length : null] };
            return;
        }
        const tries = [this.triesOf(0), this.triesOf(1)];
        let winners;
        if (winner !== null) winners = [winner];
        else if (tries[0] === tries[1]) winners = [0, 1];
        else winners = [tries[0] < tries[1] ? 0 : 1];
        this.result = { winners, tries, abandoned: winner !== null };
    }
}
