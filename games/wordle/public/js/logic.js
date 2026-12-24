/**
 * ゲームの判定（画面とオンライン対戦のサーバーで共通）。DOM には触らない
 */

import { ANSWER_WORDS } from './words.js';
import { POKEMON_NAMES } from './pokemon-names.js';
import { JUKUGO, KANJI_KEYS } from './jukugo.js';
import { createRandom, hashSeed } from './random.js';

// 同じシードなら同じ答えになる乱数（画面と対戦の側からも、ここから使う）
export { createRandom };

export const MAX_ROWS = 10;
export const MODES = ['word', 'pokemon', 'jukugo']; // jukugo：漢字2字の熟語

// 遊び方（モード＝答えの種類とは別の軸）。standard が従来のルール
// daily：日付（JST）から答えが決まる、1日1回の問題　hardcore：4回まで　double・quad：2つ・4つの盤に同じ入力を使う（全部当てたら勝ち）
// escape：答えを先に決めず、予想のたびに、残る候補がいちばん多くなる色を返す（1人用）
export const PLAY_VARIANTS = ['standard', 'daily', 'hardcore', 'double', 'quad', 'escape'];
export const ONLINE_VARIANTS = ['standard', 'hardcore']; // 対戦の部屋で選べる遊び方
export const VARIANT_ROWS = { standard: MAX_ROWS, daily: 6, hardcore: 4, double: 7, quad: 9, escape: 12 };

// その遊び方で挑戦できる回数
export function maxRows(variant, mode) {
    return (mode === 'jukugo' ? JUKUGO_ROWS[variant] : null) ?? VARIANT_ROWS[variant] ?? MAX_ROWS;
}

// 盤の数（ダブルは2つ、4つ同時は4つ）
export function boardCount(variant) {
    return { double: 2, quad: 4 }[variant] ?? 1;
}

const POKEMON_NAME_SET = new Set(POKEMON_NAMES);
const KANJI_SET = new Set(KANJI_KEYS);

// そのモードで選べる遊び方。熟語は、ふつうとハードコアだけ（色から分かることが少なく、複数の盤や逃げる答えは回数が足りない）
export const variantsFor = (mode) => (mode === 'jukugo' ? ['standard', 'hardcore'] : PLAY_VARIANTS);
// 熟語は2字しかなく手がかりが少ないので、回数を増やす
const JUKUGO_ROWS = { standard: 14, hardcore: 8 };

// ひらがな⇔カタカナの変換（1文字）
export function toKatakana(ch) {
    const code = ch.charCodeAt(0);
    return code >= 0x3041 && code <= 0x3096 ? String.fromCharCode(code + 0x60) : ch;
}

export function toHiragana(ch) {
    const code = ch.charCodeAt(0);
    return code >= 0x30A1 && code <= 0x30F6 ? String.fromCharCode(code - 0x60) : ch;
}

// モードに合わせた文字にそろえる
export function normalizeLetter(mode, ch) {
    return mode === 'pokemon' ? toKatakana(ch) : toHiragana(ch);
}

// 「゛゜小」キーで切り替わる字（清音 → 濁音・半濁音・小さい字 → 清音 の順に回る）
const VARIANTS = {
    'か': 'が', 'き': 'ぎ', 'く': 'ぐ', 'け': 'げ', 'こ': 'ご',
    'さ': 'ざ', 'し': 'じ', 'す': 'ず', 'せ': 'ぜ', 'そ': 'ぞ',
    'た': 'だ', 'ち': 'ぢ', 'つ': 'っづ', 'て': 'で', 'と': 'ど',
    'は': 'ばぱ', 'ひ': 'びぴ', 'ふ': 'ぶぷ', 'へ': 'べぺ', 'ほ': 'ぼぽ',
    'あ': 'ぁ', 'い': 'ぃ', 'う': 'ぅゔ', 'え': 'ぇ', 'お': 'ぉ',
    'や': 'ゃ', 'ゆ': 'ゅ', 'よ': 'ょ', 'わ': 'ゎ'
};
const FAMILY = {};
for (const [base, variants] of Object.entries(VARIANTS)) {
    const family = [base, ...variants];
    family.forEach(ch => { FAMILY[ch] = family; });
}

const isKatakana = (ch) => ch !== toHiragana(ch);

// 清音の字（が → か、ッ → ツ）。切り替えのない字はそのまま
export function baseKana(ch) {
    const family = FAMILY[toHiragana(ch)];
    if (!family) return ch;
    return isKatakana(ch) ? toKatakana(family[0]) : family[0];
}

// 「゛゜小」で次の字にする。切り替えのない字なら null
export function cycleVariant(ch) {
    const hira = toHiragana(ch);
    const family = FAMILY[hira];
    if (!family) return null;
    const next = family[(family.indexOf(hira) + 1) % family.length];
    return isKatakana(ch) ? toKatakana(next) : next;
}

// 空白：答えの文字数を伏せるため、短い答えの後ろをこの字で埋める。空白も当てる字の1つとして判定する
export const BLANK = '_';

const answerList = (mode) => (mode === 'pokemon' ? POKEMON_NAMES : mode === 'jukugo' ? JUKUGO : ANSWER_WORDS);

// マスの数（そのモードで一番長い答えの文字数）
export function boardWidth(mode) {
    return Math.max(...answerList(mode).map(word => word.length));
}

// 空白を使うモードか（答えの文字数がそろっていないモードだけ、空白のキーを出す）
export function usesBlank(mode) {
    return answerList(mode).some(word => word.length !== boardWidth(mode));
}

// 空白を除いた答え（正解の表示に使う）
export function trimBlanks(word) {
    return word.replaceAll(BLANK, '');
}

// 答えを選び、マスの数まで後ろを空白で埋める（random は 0 以上 1 未満を返す関数。1人プレイは createRandom(シード)、対戦はサーバーの乱数）
export function pickAnswer(mode, random) {
    const answers = answerList(mode);
    const answer = answers[Math.floor(random() * answers.length)];
    return answer + BLANK.repeat(boardWidth(mode) - answer.length);
}

// 答えを選ぶ（盤の数だけ。同じ答えにならないよう引き直す）。1つ目は pickAnswer と同じなので、従来のシードから同じ答えが決まる
export function pickAnswers(mode, variant, seed) {
    const random = createRandom(seed);
    const answers = [pickAnswer(mode, random)];
    while (answers.length < boardCount(variant)) {
        const next = pickAnswer(mode, random);
        if (!answers.includes(next)) answers.push(next);
    }
    return answers;
}

// 色の並びの手がかりの多さ（緑の数, 黄の数）。候補の数が同じ組は、手がかりの少ないほうを選ぶ
const clue = (pattern) => [pattern.split('correct').length - 1, pattern.split('present').length - 1];

// 「逃げる」の答え：入れた単語の順に、色が同じになる候補の組のうち、いちばん大きい組だけを残す
// 同じ単語の順なら、いつも同じ結果になる。返すのは残った候補の先頭（どの候補でも、これまでの色は同じ）
export function escapeSecret(mode, words) {
    const width = boardWidth(mode);
    let candidates = answerList(mode).map(answer => answer + BLANK.repeat(width - answer.length));
    for (const word of words) {
        const groups = new Map();
        for (const candidate of candidates) {
            const pattern = evaluateGuess(word, candidate).join();
            if (!groups.has(pattern)) groups.set(pattern, []);
            groups.get(pattern).push(candidate);
        }
        // 数が同じなら、緑が少ない→黄が少ない→並びの順（全部緑の組は、ほかに選べる組があれば選ばない）
        [, candidates] = [...groups].sort(([a, x], [b, y]) =>
            y.length - x.length || clue(a)[0] - clue(b)[0] || clue(a)[1] - clue(b)[1] || (a < b ? -1 : 1))[0];
    }
    return candidates[0];
}

// 盤ごとの答え。「逃げる」は、これまでに入れた単語で変わる
export function secretsFor(mode, variant, seed, words = []) {
    return variant === 'escape' ? [escapeSecret(mode, words)] : pickAnswers(mode, variant, seed);
}

// 日本時間（JST）の日付 'YYYY-MM-DD'（毎日の1問は、世界のどこで開いても同じ日付になる）
export function jstDate(nowMs) {
    return new Date(nowMs + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

// 毎日の1問のシード：日付とモードから決める（FNV-1a）。同じ日・同じモードなら、だれでも同じ答え
export function dailySeed(date, mode) {
    return hashSeed(`wordle-daily:${date}:${mode}`);
}

// 決定できる入力か。だめなら理由を返し、よければ null
export function checkGuess(mode, guess, length) {
    if (typeof guess !== 'string' || guess.length !== length) {
        return usesBlank(mode) ? `空白も入れて${length}文字にしてください` : `${length}文字入力してください`;
    }
    const word = guess.replace(/_+$/, '');
    if (word.includes(BLANK)) return '空白は後ろにまとめてください';
    if (mode === 'pokemon') {
        return POKEMON_NAME_SET.has(word) ? null : '図鑑にない名前です';
    }
    if (mode === 'jukugo') return [...word].every(ch => KANJI_SET.has(ch)) ? null : 'キーの漢字で入力してください';
    return /^[ぁ-ゖー]+$/.test(word) ? null : 'ひらがなで入力してください';
}

// 決定のときに断る理由（よければ null）。字数が足りなければ断る。
// 字の中身は、ポケモンモードと対戦だけ確かめる（ことばモードの1人プレイは、ひらがな5文字なら何でも決定できる）
export function submitError(mode, word, length, { online = false } = {}) {
    if (word.length !== length) return checkGuess(mode, '', length);
    return mode === 'pokemon' || online ? checkGuess(mode, word, length) : null;
}

// 1文字ずつの判定：correct（位置も合う）・present（含まれるが位置が違う）・absent（含まれない）
export function evaluateGuess(guess, secret) {
    const result = Array(guess.length).fill('absent');
    const remaining = {};

    // 正しい位置の文字を先に数え、残った文字で位置違いを判定する
    for (let i = 0; i < secret.length; i++) {
        if (guess[i] === secret[i]) {
            result[i] = 'correct';
        } else {
            remaining[secret[i]] = (remaining[secret[i]] || 0) + 1;
        }
    }
    for (let i = 0; i < guess.length; i++) {
        if (result[i] !== 'correct' && remaining[guess[i]] > 0) {
            result[i] = 'present';
            remaining[guess[i]]--;
        }
    }
    return result;
}

const STATUS_RANK = { absent: 1, present: 2, correct: 3 };

// キーの色：今の色と新しい判定の強いほう（correct > present > absent）。弱い判定では戻さない
export function strongerStatus(current, status) {
    return (STATUS_RANK[current] ?? 0) >= (STATUS_RANK[status] ?? 0) ? current : status;
}

// 1人プレイの決着：答えを当てたら 'win'、当てずに MAX_ROWS 回使い切ったら 'lose'、まだなら null（words は決定した単語の順）
export function gameResult(words, secret) {
    if (words.includes(secret)) return 'win';
    return words.length >= MAX_ROWS ? 'lose' : null;
}

// 遊び方ごとの決着：すべての盤で答えを当てたら 'win'、回数を使い切ったら 'lose'、まだなら null（words は決定した単語の順、secrets は盤ごとの答え）
export function variantResult(variant, words, secrets) {
    if (secrets.every(secret => words.includes(secret))) return 'win';
    const mode = KANJI_SET.has(secrets[0]?.[0]) ? 'jukugo' : undefined; // 回数は、熟語だけ違う
    return words.length >= maxRows(variant, mode) ? 'lose' : null;
}

// 共有する結果の文（絵文字の升目）。盤が2つなら、盤ごとに升目を並べる。boards は盤ごとの [{ word, result }]（その盤で判定した行だけ）
const EMOJI = { correct: '🟩', present: '🟨', absent: '⬛' };
export function shareText({ title, date, variant, boards, solved, url = '' }) {
    const rows = maxRows(variant);
    const used = Math.max(...boards.map(board => board.length));
    const score = solved ? `${used}/${rows}` : `X/${rows}`;
    const lines = [`${title} ${date} ${score}`, ''];
    boards.forEach((board, i) => {
        if (boards.length > 1) lines.push(`${i + 1}つ目`);
        board.forEach(({ result }) => lines.push(result.map(status => EMOJI[status]).join('')));
        if (boards.length > 1 && i < boards.length - 1) lines.push('');
    });
    if (url) lines.push('', url);
    return lines.join('\n');
}

// word を入れたとき、残る候補の数の見込み（色の並びごとの組の大きさの二乗の和。当たりの組は数えない）
function left(word, candidates) {
    const sizes = new Map();
    for (const answer of candidates) {
        if (answer === word) continue;
        const key = evaluateGuess(word, answer).join();
        sizes.set(key, (sizes.get(key) ?? 0) + 1);
    }
    let sum = 0;
    for (const n of sizes.values()) sum += n * n;
    return sum;
}

// ヒント：これまでの答えと判定にすべて合う答えの候補から1つ選ぶ（guesses は [{ word, result }]）
// 候補の中で多く出る字を多く含むものを選ぶ（同じなら一覧の順）。候補がなければ null
export function suggest(mode, guesses) {
    const width = boardWidth(mode);
    const tried = new Set(guesses.map(g => g.word));
    const candidates = answerList(mode)
        .map(answer => answer + BLANK.repeat(width - answer.length))
        .filter(c => !tried.has(c) && guesses.every(g => evaluateGuess(g.word, c).join() === g.result.join()));
    if (candidates.length === 0) return null;
    const count = {};
    candidates.forEach(c => new Set(c).forEach(ch => { count[ch] = (count[ch] ?? 0) + 1; }));
    const score = (c) => [...new Set(c)].reduce((sum, ch) => sum + count[ch], 0);
    // 熟語は、入れたあとに残る候補が少なくなる語を選ぶ
    if (mode === 'jukugo') return candidates.reduce((best, c) => (left(c, candidates) < left(best, candidates) ? c : best));
    return candidates.reduce((best, c) => (score(c) > score(best) ? c : best));
}

// 盤ごとの答えを並べた文（後ろの空白は外す）
export function joinAnswers(secrets) {
    return secrets.map(trimBlanks).join(secrets.length > 2 ? '・' : ' と ');
}

// 決着したあとに見せる正解（盤の数だけ）。決着していなければ空文字
export function answerText(variant, words, secrets) {
    return variantResult(variant, words, secrets) ? `正解：${joinAnswers(secrets)}` : '';
}
