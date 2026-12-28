/**
 * 画面：1人プレイと、オンライン対戦の盤面の表示
 * 判定は logic.js、部屋と通信は online.js が行う
 */

import { KANJI_KEYS } from './jukugo.js';
import { BLANK, MAX_ROWS, MODES, PLAY_VARIANTS, variantsFor, answerText, baseKana, boardCount, boardWidth, cycleVariant, dailySeed, evaluateGuess, joinAnswers, jstDate, maxRows, normalizeLetter, pickAnswers, secretsFor, shareText, strongerStatus, submitError, suggest, usesBlank, variantResult } from './logic.js';
import { resultMessage, setupOnline } from './online.js';
import { music } from './music.js';
import { recordResult } from './netplay/user-stats.js';
import * as Motion from './motion/motion.js';
import { renderHelpPictures } from './help-pictures.js';
import { preventZoom, registerServiceWorker } from './pwa.mjs';
import { createSeed } from './random.js';

const MODE_STORAGE_KEY = 'wordle-mode';
const VARIANT_STORAGE_KEY = 'wordle-variant'; // 遊び方（ふつう・毎日の1問・ハードコア・ダブル・4つ同時・逃げる）
const GAME_STORAGE_KEY = 'wordle-game'; // 1人プレイの途中経過（モード・遊び方・シード・入れた単語）。毎日の1問は別に持つ
const DAILY_STORAGE_KEY = 'wordle-daily'; // 毎日の1問：その日に入れた単語（モードごと）。1日1回なので、日付が変わるまで残す
const RESULT_DELAY_MS = 1500; // 最後の行をめくり終えてから結果を出すまで
const CONFIRM_MS = 4000;        // 「やめて新しく？」が元に戻るまで
const CONFIRM_GUARD_MS = 450;   // 続けざまの2回目の click を無視する間
const FLIP_MS = 450; // 1マスをめくる時間（css/style.css の .flip と同じ）
const FLIP_STAGGER_MS = 200; // となりのマスをめくり始めるまで

// キーの並び（右から あ か さ … の五十音。空文字は空き、BLANK は空白のキー）。濁音・半濁音・小さい字は「゛゜小」で切り替える
const KEY_ROWS = [
    ['わ', 'ら', 'や', 'ま', 'は', 'な', 'た', 'さ', 'か', 'あ'],
    ['を', 'り', '', 'み', 'ひ', 'に', 'ち', 'し', 'き', 'い'],
    ['ん', 'る', 'ゆ', 'む', 'ふ', 'ぬ', 'つ', 'す', 'く', 'う'],
    ['ー', 'れ', '', 'め', 'へ', 'ね', 'て', 'せ', 'け', 'え'],
    [BLANK, 'ろ', 'よ', 'も', 'ほ', 'の', 'と', 'そ', 'こ', 'お']
];
const BLANK_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10v5h16v-5"/></svg>';
const BACKSPACE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5h12a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H8l-6-7z"/><path d="M11 9l6 6M17 9l-6 6"/></svg>';

// 遊び方の表示（button は短い名前、name は結果などに出す名前、desc はタイトルの1行の説明）
const VARIANT_INFO = {
    standard: { button: 'ふつう', name: 'ふつう', desc: 'ふつうのルール。10回まで挑戦できます' },
    daily: { button: '毎日', name: '毎日の1問', desc: '日替わりの1問。1日1回、みんな同じ答え' },
    hardcore: { button: 'ハード', name: 'ハードコア', desc: '挑戦できるのは4回だけ。ヒントもなし' },
    double: { button: 'ダブル', name: 'ダブル・ワードル', desc: '2つの盤を同時に。7回で両方当てよう' },
    quad: { button: '4つ同時', name: '4つ同時', desc: '4つの盤を同時に。9回で全部当てよう' },
    escape: { button: '逃げる', name: '答えが逃げる', desc: '答えは予想に合わせて逃げ回る。12回で追いつめよう' }
};
const MODE_NAMES = { word: 'ことば', pokemon: 'ポケモン', jukugo: '熟語' };

// ゲームの状態
const state = {
    mode: loadMode(),
    variant: loadVariant(),
    screen: 'title', // title・game
    secrets: [], // 盤ごとの答え（ダブルだけ2つ。オンライン対戦は端末に持たない）
    solved: [], // 盤ごとに、当て終えたか
    boards: 1,
    maxRows: MAX_ROWS,
    dailyDate: '', // 毎日の1問の日付（JST）
    seed: 0,
    words: [], // 1人プレイで決定した単語（続きからで並べ直す）
    length: 5,
    grid: [],
    currentRow: 0,
    currentCol: 0,
    gameOver: false,
    online: null // オンライン対戦中は { matchId, seat, waiting, view }
};

// 保存したモードを読み込む
function loadMode() {
    try {
        const mode = localStorage.getItem(MODE_STORAGE_KEY);
        return MODES.includes(mode) ? mode : 'word';
    } catch (e) {
        return 'word';
    }
}

function saveMode(mode) {
    try {
        localStorage.setItem(MODE_STORAGE_KEY, mode);
    } catch (e) {
        // 保存できなくても遊べるので無視する
    }
}

function loadVariant() {
    try {
        const variant = localStorage.getItem(VARIANT_STORAGE_KEY);
        return PLAY_VARIANTS.includes(variant) ? variant : 'standard';
    } catch (e) {
        return 'standard';
    }
}

function saveVariant(variant) {
    try {
        localStorage.setItem(VARIANT_STORAGE_KEY, variant);
    } catch (e) {
        // 保存できなくても遊べるので無視する
    }
}

// 毎日の1問：その日・そのモードで入れた単語（なければ null）
function loadDaily(date, mode) {
    try {
        const record = JSON.parse(localStorage.getItem(DAILY_STORAGE_KEY));
        const words = record?.date === date ? record.words?.[mode] : null;
        return Array.isArray(words) && words.every(word => typeof word === 'string') ? words : null;
    } catch (e) {
        return null;
    }
}

function saveDaily(date, mode, words) {
    try {
        let record = JSON.parse(localStorage.getItem(DAILY_STORAGE_KEY));
        if (record?.date !== date) record = { date, words: {} };
        record.words[mode] = words;
        localStorage.setItem(DAILY_STORAGE_KEY, JSON.stringify(record));
    } catch (e) {
        // 保存できなくても遊べるので無視する
    }
}

// 途中の保存（続きから）：書けないときは消してから書き直し、だめなら消したままにする（古い局面から再開させない）
function saveResume(value) {
    const text = JSON.stringify(value);
    try {
        localStorage.setItem(GAME_STORAGE_KEY, text);
    } catch {
        localStorage.removeItem(GAME_STORAGE_KEY);
        localStorage.setItem(GAME_STORAGE_KEY, text);
    }
}

// 1人プレイの途中経過。答えはシードから作り直す（毎日の1問は、日付ごとの記録に入れた単語を残す）
function saveGame() {
    try {
        if (state.variant === 'daily') saveDaily(state.dailyDate, state.mode, state.words);
        else if (state.gameOver) localStorage.removeItem(GAME_STORAGE_KEY);
        else saveResume({ mode: state.mode, variant: state.variant, seed: state.seed, words: state.words });
    } catch (e) {
        // 保存できなくても遊べるので無視する
    }
}

// 続きから遊べる途中のゲーム（1つも決定していなければ、続きとみなさない。古い保存は遊び方がなく、ふつうとして読む）
function loadGame() {
    try {
        const game = JSON.parse(localStorage.getItem(GAME_STORAGE_KEY));
        if (!game || !MODES.includes(game.mode) || !Number.isInteger(game.seed) || !Array.isArray(game.words)) return null;
        const variant = game.variant ?? 'standard';
        if (!PLAY_VARIANTS.includes(variant) || variant === 'daily') return null;
        return game.words.length > 0 && game.words.length < maxRows(variant, game.mode) ? { ...game, variant } : null;
    } catch (e) {
        return null;
    }
}

// ===== 画面の切り替え =====

function showScreen(name) {
    disarm();
    state.screen = name;
    document.getElementById('screen-title').classList.toggle('hidden', name !== 'title');
    document.getElementById('screen-game').classList.toggle('hidden', name !== 'game');
    if (name === 'title') document.getElementById('resume').classList.toggle('hidden', !loadGame());
    const hasSave = !document.getElementById('resume').classList.contains('hidden'); // 途中の対局があるときは「続きから」が主
    document.getElementById('start').className = hasSave ? 'secondary-button title-button' : 'primary-button title-button';
}

// タイトルへ戻る（途中のゲームは保存してあるので、「続きから」で再開できる）
function showTitle() {
    showScreen('title');
    updateStartLabel();
}

// ===== 2回押し（遊びかけが消える操作） =====

let armed = null;

// needed のときは、2回押して初めて run する。1回目は arm() で見た目を変え、返った関数で戻す
function confirmTwice(button, event, needed, arm, run) {
    if (needed && armed?.button !== button) {
        disarm();
        armed = { button, restore: arm(), guardUntil: performance.now() + CONFIRM_GUARD_MS, timer: setTimeout(disarm, CONFIRM_MS) };
        return;
    }
    if (needed && event.detail > 0 && performance.now() < armed.guardUntil) return;
    disarm();
    run();
}

function disarm() {
    if (!armed) return;
    clearTimeout(armed.timer);
    armed.restore();
    armed = null;
}

// 文のあるボタン（はじめる）
function armStart(button) {
    const text = button.textContent;
    button.textContent = 'やめて新しく？';
    return () => { button.textContent = text; };
}

// 絵だけのボタン（回る矢印）：色と読み上げの名前を変えて、短い知らせを出す
function armNewGame(button) {
    const { title } = button;
    const label = 'もう一度押すと、やめて新しく始めます';
    button.classList.add('armed');
    button.title = label;
    button.setAttribute('aria-label', label);
    showMessage(label);
    return () => {
        button.classList.remove('armed');
        button.title = title;
        button.setAttribute('aria-label', title);
    };
}

// ===== 盤面 =====

// ゲームボードを初期化
function initializeBoard() {
    const board = document.getElementById('board');
    board.innerHTML = '';
    board.style.setProperty('--len', state.length); // マスの大きさは CSS が、あいた場所と文字数から決める
    board.style.setProperty('--rows', state.maxRows);
    board.style.setProperty('--half', Math.ceil(state.maxRows / 2));
    board.classList.toggle('one-col', state.maxRows <= 7); // 回数が少ない遊び方は、いつも1列
    board.classList.toggle('double', state.boards === 2);
    board.classList.toggle('quad', state.boards === 4);

    // 4つ同時は、盤を2列2段に並べる
    if (state.boards === 4) {
        for (let b = 0; b < state.boards; b++) {
            const quad = document.createElement('div');
            quad.classList.add('quad-board');
            quad.dataset.board = b;
            for (let i = 0; i < state.maxRows; i++) {
                const row = document.createElement('div');
                row.classList.add('row');
                row.dataset.row = i;
                for (let j = 0; j < state.length; j++) row.appendChild(createTile(i, j, b));
                quad.appendChild(row);
            }
            board.appendChild(quad);
        }
        return;
    }

    for (let i = 0; i < state.maxRows; i++) {
        const row = document.createElement('div');
        row.classList.add('row');
        row.dataset.row = i;
        row.dataset.number = i + 1; // 2列に折り返すときに、行の順が分かるよう番号を出す

        // ダブルは、同じ行に2つの盤のマスを並べる（入力した文字は、まだ当てていない盤の両方に出る）
        for (let b = 0; b < state.boards; b++) {
            if (b > 0) {
                const gap = document.createElement('div');
                gap.classList.add('board-gap');
                row.appendChild(gap);
            }
            for (let j = 0; j < state.length; j++) row.appendChild(createTile(i, j, b));
        }

        board.appendChild(row);
    }
}

function createTile(row, col, board) {
    const tile = document.createElement('div');
    tile.classList.add('tile');
    tile.dataset.row = row;
    tile.dataset.col = col;
    tile.dataset.board = board;
    return tile;
}

// 盤面と入力の状態を空にする
function resetBoard() {
    state.grid = Array(state.maxRows).fill().map(() => Array(state.length).fill(''));
    state.currentRow = 0;
    state.currentCol = 0;
    state.gameOver = false;
    updateAnswer();

    initializeBoard();
    updateCurrentRowFocus();

    document.querySelectorAll('#keyboard .key').forEach(key => {
        key.classList.remove('correct', 'present', 'absent');
        delete key.dataset.variant;
        for (let b = 0; b < 4; b++) delete key.dataset[`b${b}`];
    });
    document.getElementById('keyboard').classList.toggle('double', state.boards === 2);
    document.getElementById('keyboard').classList.toggle('quad', state.boards === 4);
}

function rowTiles(row, board) {
    return document.querySelectorAll(`.tile[data-row="${row}"][data-board="${board}"]`);
}

// 入力中の字を出すマス（まだ当てていない盤の、その行・その列）
function typingTiles(row, col) {
    return [...document.querySelectorAll(`.tile[data-row="${row}"][data-col="${col}"]`)].filter(tile => !state.solved[tile.dataset.board]);
}

// マスに字を置く（空白は字を出さず、印を CSS で描く）
function setTileLetter(tile, letter) {
    tile.textContent = letter === BLANK ? '' : letter;
    tile.classList.toggle('blank', letter === BLANK);
}

// 行に文字を入れる（入力中の文字も含めて置き換える）
function fillRow(row, word) {
    [...word].forEach((letter, i) => {
        state.grid[row][i] = letter;
        typingTiles(row, i).forEach(tile => setTileLetter(tile, letter));
    });
}

// 判定した行をめくる（results は盤ごとの判定。当て終えた盤は null で、めくらない）
function flipRow(row, word, results) {
    document.querySelector(`.row[data-row="${row}"]`)?.classList.remove('pending');

    // めくりの長さ（速さ設定に連動）。結果の表示は、この動きが終わるまで待たせる
    const flipTotal = (state.length - 1) * FLIP_STAGGER_MS + FLIP_MS;
    Motion.hold(flipTotal);

    // 1マスずつめくり、真横を向いた（見えない）ところで色を付ける
    results.forEach((statuses, board) => {
        if (!statuses) return;
        const tiles = rowTiles(row, board);
        for (let i = 0; i < statuses.length; i++) {
            const tile = tiles[i];
            setTimeout(() => {
                tile.classList.add('flip');
                setTimeout(() => tile.classList.add(statuses[i]), Motion.ms(FLIP_MS) / 2);
            }, Motion.ms(i * FLIP_STAGGER_MS));
        }
    });
    // キーボードは、行をめくり終えてからまとめて塗る（マスより先に色が付かないように）
    setTimeout(() => {
        results.forEach((statuses, board) => statuses?.forEach((status, i) => updateKeyboard(word[i], status, board)));
    }, Motion.ms(flipTotal));
}

// 1人プレイで決定した単語を盤に出して判定する（決定したときも、続きからの並べ直しも同じ）
function applyWord(row, word) {
    // 「逃げる」は、この単語を入れたあとに残る答えに差し替える（前の行の色は変わらない）
    if (state.variant === 'escape') state.secrets = secretsFor(state.mode, 'escape', state.seed, [...state.words, word]);
    fillRow(row, word);
    const results = state.secrets.map((secret, board) => (state.solved[board] ? null : evaluateGuess(word, secret)));
    flipRow(row, word, results);
    results.forEach((_, board) => {
        if (results[board] && word === state.secrets[board]) markSolved(board, row);
    });
}

// 盤を当て終えた：あとの行は、その盤を薄くして入力しない（盤が複数のときだけ）
function markSolved(board, row) {
    state.solved[board] = true;
    if (state.boards < 2) return;
    document.querySelectorAll(`.tile[data-board="${board}"]`).forEach(tile => {
        if (Number(tile.dataset.row) > row) tile.classList.add('done');
    });
}

// 決定できない入力のとき、今の行を横に揺らす
function shakeRow(row) {
    // 4つ同時は、同じ行が盤の数だけある
    document.querySelectorAll(`.row[data-row="${row}"]`).forEach(element => {
        element.classList.remove('shake');
        void element.offsetWidth; // 続けて断られたときも、揺れを最初からやり直す
        element.classList.add('shake');
    });
}

// キーボードの色を更新（強い判定で上書きし、弱い判定では戻さない）
// 濁音・半濁音・小さい字の判定は、清音のキーの角の点で見せる
// 盤が複数なら盤ごとに色を持つ（ダブルはキーの左右、4つ同時はキーを4つに分けて盤と同じ並び）
function updateKeyboard(letter, status, board = 0) {
    const base = baseKana(letter);
    const key = document.querySelector(`#keyboard .key[data-key="${base}"]`);
    if (!key) return;

    if (base !== letter) {
        key.dataset.variant = strongerStatus(key.dataset.variant, status);
        return;
    }
    if (state.boards > 1) {
        key.dataset[`b${board}`] = strongerStatus(key.dataset[`b${board}`], status);
        return;
    }
    const current = ['correct', 'present', 'absent'].find(name => key.classList.contains(name));
    const next = strongerStatus(current, status);
    if (next === current) return;
    key.classList.remove('correct', 'present', 'absent');
    key.classList.add(next);
}

// 現在の行にフォーカススタイルを適用する
function updateCurrentRowFocus() {
    document.querySelectorAll('.row').forEach(row => {
        row.classList.remove('current-row');
    });

    if (!state.gameOver && !state.online?.waiting) {
        document.querySelectorAll(`.row[data-row="${state.currentRow}"]`).forEach(row => row.classList.add('current-row'));
    }
}

// ===== 入力 =====

function canType() {
    return state.screen === 'game' && !state.gameOver && !state.online?.waiting && !state.online?.spectator;
}

// キーボードを組み立てる
function setupKeyboard() {
    const keyboard = document.getElementById('keyboard');
    const addKey = (className, key, label, ariaLabel) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = `key ${className}`.trim();
        if (key) button.dataset.key = key;
        if (ariaLabel) button.setAttribute('aria-label', ariaLabel);
        button.innerHTML = label;
        keyboard.appendChild(button);
        return button;
    };

    // 50個の場所は、熟語モードでは漢字に使う（中身は updateKeyboardLabels が、モードに合わせて入れる）
    KEY_ROWS.flat().forEach((kana, slot) => {
        const button = addKey('', null, '');
        button.dataset.slot = slot;
        button.dataset.kana = kana;
    });
    addKey('action mod', 'MODIFIER', '゛゜小', '濁点・半濁点・小さい字');
    addKey('action backspace', 'BACKSPACE', BACKSPACE_ICON, '1文字消す');
    addKey('action enter', 'ENTER', '決定');

    keyboard.addEventListener('click', (e) => {
        const button = e.target.closest('.key');
        if (!button || button.classList.contains('spacer')) return;
        const key = button.dataset.key;
        if (key === 'ENTER') {
            handleEnterKey();
        } else if (key === 'BACKSPACE') {
            handleBackspace();
        } else if (key === 'MODIFIER') {
            handleModifier();
        } else {
            handleLetter(key);
        }
    });
}

// キーボードの文字をモードに合わせる
function updateKeyboardLabels() {
    const kanji = state.mode === 'jukugo';
    document.querySelectorAll('#keyboard .key[data-slot]').forEach(key => {
        const { kana } = key.dataset;
        const blank = !kanji && kana === BLANK;
        const letter = kanji ? KANJI_KEYS[key.dataset.slot] : blank ? BLANK : kana && normalizeLetter(state.mode, kana);
        // 空白のキーは、答えの文字数がそろっていないモードだけで使う（ほかでは空きにする）
        const spacer = !letter || (blank && !usesBlank(state.mode));
        key.classList.toggle('blank-key', blank);
        key.classList.toggle('spacer', spacer);
        key.tabIndex = spacer ? -1 : 0;
        if (letter) key.dataset.key = letter;
        else delete key.dataset.key;
        if (blank) {
            key.innerHTML = BLANK_ICON;
            key.setAttribute('aria-label', '空白');
            key.title = '空白';
        } else {
            key.textContent = letter;
            key.removeAttribute('aria-label');
            key.removeAttribute('title');
        }
    });
    // 漢字には、濁点などの切り替えがない
    document.querySelector('#keyboard .key.mod').style.visibility = kanji ? 'hidden' : '';
}

// 直前の字を、濁音・半濁音・小さい字に切り替える（か→が→か、は→ば→ぱ→は）
function handleModifier() {
    if (!canType() || state.currentCol === 0) return;
    const col = state.currentCol - 1;
    const next = cycleVariant(state.grid[state.currentRow][col]);
    if (!next) return;

    state.grid[state.currentRow][col] = next;
    const tiles = typingTiles(state.currentRow, col);
    tiles.forEach(tile => {
        tile.textContent = next;
        tile.classList.add('pop');
    });
    setTimeout(() => tiles.forEach(tile => tile.classList.remove('pop')), Motion.ms(100));
    music.play('select');
}

// 文字入力の処理
function handleLetter(key) {
    if (!canType()) return;
    if (state.currentCol >= state.length) return;

    const tiles = typingTiles(state.currentRow, state.currentCol);
    state.grid[state.currentRow][state.currentCol] = key;

    tiles.forEach(tile => {
        setTileLetter(tile, key);
        tile.classList.add('pop');
    });
    setTimeout(() => {
        tiles.forEach(tile => tile.classList.remove('pop'));
    }, Motion.ms(100));

    state.currentCol++;
    clearHint();
    music.play('select');
    updateCurrentRowFocus();
}

// バックスペースの処理
function handleBackspace() {
    if (!canType()) return;
    if (state.currentCol === 0) return;

    state.currentCol--;
    state.grid[state.currentRow][state.currentCol] = '';

    typingTiles(state.currentRow, state.currentCol).forEach(tile => setTileLetter(tile, ''));
    clearHint();
    music.play('cancel');
    updateCurrentRowFocus();
}

// Enterキーの処理
function handleEnterKey() {
    if (!canType()) return;

    const word = state.grid[state.currentRow].slice(0, state.currentCol).join('');
    const error = submitError(state.mode, word, state.length, { online: Boolean(state.online) });
    if (error) {
        music.play('error');
        showMessage(error);
        shakeRow(state.currentRow);
        return;
    }
    clearHint();

    if (state.online) {
        submitOnline(word);
        return;
    }
    applyWord(state.currentRow, word);
    // 決着の行は、結果を出すときに勝ち負けを鳴らす
    if (!variantResult(state.variant, [...state.words, word], state.secrets)) music.play('place');

    state.currentRow++;
    state.currentCol = 0;
    state.words.push(word);
    setTimeout(updateCurrentRowFocus, 800);
    checkGameEnd();
    saveGame();
}

// ===== ヒント =====

// これまでの判定に合う候補の単語を、今の行に入れる（「決定」で答えられる）。対戦中は使えない
function showHint() {
    if (state.online) {
        showMessage('対戦中はヒントを使えません');
        return;
    }
    if (!canType()) return;
    // 盤が複数なら、まだ当てていない最初の盤について考える
    const secret = state.secrets[Math.max(0, state.solved.indexOf(false))];
    const guesses = state.words.map(word => ({ word, result: evaluateGuess(word, secret) }));
    const word = suggest(state.mode, guesses);
    if (!word) {
        music.play('error');
        showMessage('合う候補が見つかりません');
        return;
    }
    fillRow(state.currentRow, word);
    state.currentCol = state.length;
    updateCurrentRowFocus();
    music.play('select');
    document.querySelector('.key.enter')?.classList.add('recommended');
    showMessage('ヒント：これまでの色に合う候補です');
}

function clearHint() {
    document.querySelector('.key.enter.recommended')?.classList.remove('recommended');
}

// ===== 1人プレイ =====

// ゲーム終了の確認
function checkGameEnd() {
    const result = variantResult(state.variant, state.words, state.secrets);
    if (result) {
        state.gameOver = true;
        // ひとり用の結果を、ログインしている人の記録に送る（当てたら勝ち、外したら負け）
        // id はシードから作る（同じ対戦を2回数えない。毎日の1問は日付とモードで1日1回）。オンライン対戦はサーバーが記録する
        if (!state.online) recordResult({ game: 'wordle', id: resultId(), outcome: result === 'win' ? 'win' : 'loss' });
        updateResultButton();
    }

    const seed = state.seed;
    const answer = joinAnswers(state.secrets);
    // 最後の行のめくりが終わってから結果を出す（めくりがないときも、同じだけ待ってから出す）
    const flipTotal = (state.length - 1) * FLIP_STAGGER_MS + FLIP_MS;
    resultTimer?.();
    resultTimer = Motion.afterIdle(() => {
        resultTimer = null;
        if (seed !== state.seed || state.online) return; // 待つ間に新しいゲームが始まった
        updateAnswer();

        if (result === 'win') {
            music.play('win');
            showMessage(state.boards > 1 ? `素晴らしい！${state.boards}つとも正解です！` : '素晴らしい！正解です！');
        } else if (result === 'lose') {
            music.play('lose');
            showMessage(`ゲームオーバー! 正解は ${answer} でした`);
        }
        if (result && state.variant === 'daily') openResult();
    }, Math.max(0, RESULT_DELAY_MS - Motion.ms(flipTotal)));
}

// ユーザーごとの記録に送る id（同じ対戦を2回数えないための印）
function resultId() {
    if (state.variant === 'daily') return `wordle-daily-${state.dailyDate}-${state.mode}`;
    return state.variant === 'standard' ? `wordle-${state.seed}` : `wordle-${state.variant}-${state.seed}`;
}

// 盤をその遊び方の形にそろえ、答えをシードから決める（文字数は伏せ、マスの数はモードで一番長い答えに合わせる。短い答えは後ろが空白になる）
function setupBoard(variant, seed) {
    state.variant = variant;
    state.seed = seed;
    state.secrets = secretsFor(state.mode, variant, seed);
    state.boards = boardCount(variant);
    state.maxRows = maxRows(variant, state.mode);
    state.length = boardWidth(state.mode);
    state.solved = Array(state.boards).fill(false);
    state.words = [];
    resetBoard();
}

// 保存した単語を並べ直す。決着していれば、入力を止める
function replayWords(words) {
    words.forEach(word => {
        applyWord(state.currentRow, word);
        state.currentRow++;
        state.words.push(word);
    });
    if (variantResult(state.variant, state.words, state.secrets)) state.gameOver = true;
    updateAnswer();
    setTimeout(updateCurrentRowFocus, 800);
}

// 決着した1人プレイは、盤の上に正解を出し続ける（決着前は DOM にも入れない）
function updateAnswer() {
    const text = state.gameOver && !state.online ? answerText(state.variant, state.words, state.secrets) : '';
    const element = document.getElementById('answer');
    element.textContent = text;
    element.classList.toggle('hidden', !text);
}

// 新しいゲームを開始（ページを開いたときは、開始の案内を出さない）
function startNewGame(announce = true) {
    resultTimer?.();
    resultTimer = null;
    if (state.variant === 'daily') {
        startDaily(announce);
        return;
    }
    setupBoard(state.variant, createSeed()); // 答えはこの seed から決まる
    saveGame();
    updateResultButton();

    if (announce) {
        music.play('shuffle');
        showMessage('新しいゲームを開始しました');
    }
}

// 毎日の1問：今日（JST）の答えで始める。入れた単語は残してあるので、開き直すと続きから。決着していれば結果を見せる
function startDaily(announce) {
    state.dailyDate = jstDate(Date.now());
    setupBoard('daily', dailySeed(state.dailyDate, state.mode));
    const words = loadDaily(state.dailyDate, state.mode) ?? [];
    replayWords(words);
    updateResultButton();
    if (state.gameOver) {
        showMessage('今日の1問は挑戦済みです');
        openResult();
    } else if (announce) {
        showMessage(words.length > 0 ? '続きから再開します' : '今日の1問です');
    }
}

// 保存した途中のゲームを並べ直す
function resumeGame() {
    const game = loadGame();
    if (!game) return false;
    state.mode = game.mode;
    state.variant = game.variant;
    saveMode(state.mode);
    saveVariant(state.variant);
    applyMode();
    setupBoard(game.variant, game.seed);
    replayWords(game.words);
    updateResultButton();
    return true;
}

// ===== 毎日の1問の結果（絵文字の升目をコピーして共有する） =====

// 盤ごとの判定（その盤を当てた行まで）
function boardRows() {
    return state.secrets.map(secret => {
        const rows = [];
        for (const word of state.words) {
            rows.push({ word, result: evaluateGuess(word, secret) });
            if (word === secret) break;
        }
        return rows;
    });
}

function currentShareText() {
    return shareText({
        title: `Wordle ${MODE_NAMES[state.mode]}・${VARIANT_INFO[state.variant].name}`,
        date: state.dailyDate,
        variant: state.variant,
        boards: boardRows(),
        solved: variantResult(state.variant, state.words, state.secrets) === 'win',
        url: location.origin + location.pathname
    });
}

function openResult() {
    document.getElementById('result-answer').textContent = answerText(state.variant, state.words, state.secrets); // 共有の文には入れない
    document.getElementById('share-text').textContent = currentShareText();
    document.getElementById('result-modal').classList.remove('hidden');
}

// 結果のボタンは、毎日の1問が決着したときだけ出す
function updateResultButton() {
    document.getElementById('open-result').classList.toggle('hidden', !(state.variant === 'daily' && state.gameOver));
}

async function copyResult() {
    try {
        await navigator.clipboard.writeText(currentShareText());
        showMessage('結果をコピーしました');
    } catch (e) {
        // コピーできなければ、文を選んでもらう
        const range = document.createRange();
        range.selectNodeContents(document.getElementById('share-text'));
        getSelection().removeAllRanges();
        getSelection().addRange(range);
        showMessage('コピーできませんでした。選んだ文をコピーしてください');
    }
}

let swapped = null; // 熟語にして「ふつう」に替える前の遊び方（ほかのモードに戻したら、元に戻す）

// モード（答えの種類）と遊び方に合わせて表示を切り替える
function applyMode() {
    // 熟語には毎日の1問がないので、選んでいればふつうにする（保存した選び方は変えない）
    const allowed = variantsFor(state.mode);
    if (!allowed.includes(state.variant)) {
        swapped = state.variant;
        state.variant = 'standard';
    } else if (swapped && allowed.includes(swapped)) {
        state.variant = swapped;
        swapped = null;
    }
    document.querySelectorAll('.mode-button[data-variant]').forEach(button => button.classList.toggle('hidden', !allowed.includes(button.dataset.variant)));
    document.querySelectorAll('.mode-button[data-mode]').forEach(button => {
        button.classList.toggle('active', button.dataset.mode === state.mode);
    });
    document.querySelectorAll('.mode-button[data-variant]').forEach(button => {
        button.classList.toggle('active', button.dataset.variant === state.variant);
    });

    const width = boardWidth(state.mode);
    const rows = maxRows(state.variant, state.mode);
    const info = VARIANT_INFO[state.variant];
    document.getElementById('mode-label').textContent = [MODE_NAMES[state.mode], state.variant === 'standard' ? '' : info.name].filter(Boolean).join('・');
    // 熟語は回数が違う
    document.getElementById('variant-desc').textContent = state.mode !== 'jukugo' ? info.desc
        : state.variant === 'hardcore' ? `挑戦できるのは${rows}回だけ。ヒントもなし` : `漢字2字の熟語。${rows}回まで挑戦できます`;
    document.getElementById('rule-text').textContent = state.mode === 'pokemon'
        ? `ポケモンの名前をカタカナで当ててください。文字数は伏せてあり、${width}文字より短い名前は、後ろを空白で埋めた形が答えです。図鑑にある名前だけ入力できます。${rows}回まで挑戦できます。`
        : state.mode === 'jukugo'
            ? `漢字2字の熟語を当ててください。下のキーにある50字でできる、よく知られた熟語です。どの2字の組でも決定できます。${rows}回まで挑戦できます。`
            : `${width}文字のひらがなの単語を当ててください。${rows}回まで挑戦できます。`;
    document.body.classList.toggle('mode-jukugo', state.mode === 'jukugo');
    document.getElementById('blank-example').classList.toggle('hidden', !usesBlank(state.mode));
    document.body.classList.toggle('variant-daily', state.variant === 'daily');
    document.body.classList.toggle('no-hint', state.variant === 'daily' || state.variant === 'hardcore');

    updateKeyboardLabels();
    updateStartLabel();
}

// 毎日の1問は、今日の進み具合を「はじめる」の文字に出す
function updateStartLabel() {
    const start = document.getElementById('start');
    if (!start || state.online) return;
    let label = 'はじめる';
    if (state.variant === 'daily') {
        const words = loadDaily(jstDate(Date.now()), state.mode);
        if (words?.length) {
            const done = variantResult('daily', words, pickAnswers(state.mode, 'daily', dailySeed(jstDate(Date.now()), state.mode)));
            label = done ? '今日の結果を見る' : '今日の続きから';
        }
    }
    start.textContent = label;
}

// モード・遊び方の切り替え（タイトル画面で選ぶ。選んだものは次に開いたときも残る）
function setupModeToggle() {
    document.querySelectorAll('.mode-button[data-mode]').forEach(button => {
        button.addEventListener('click', () => {
            disarm();
            state.mode = button.dataset.mode;
            saveMode(state.mode);
            applyMode();
        });
    });
    document.querySelectorAll('.mode-button[data-variant]').forEach(button => {
        button.addEventListener('click', () => {
            disarm();
            state.variant = button.dataset.variant;
            swapped = null;
            saveVariant(state.variant);
            applyMode();
        });
    });
}

// タイトル画面のボタン
function setupTitle() {
    const start = document.getElementById('start');
    start.addEventListener('click', event => {
        // 途中の対局があるときは2回押し。毎日の1問は別に保存するので、途中の対局は消えない
        const losing = state.variant !== 'daily' && Boolean(loadGame());
        confirmTwice(start, event, losing, () => armStart(start), () => {
            startNewGame(false);
            showScreen('game');
        });
    });
    document.getElementById('resume').addEventListener('click', () => {
        if (!resumeGame()) startNewGame(false);
        showScreen('game');
    });
    document.getElementById('home').addEventListener('click', showTitle);
}

// ===== オンライン対戦 =====

const online = setupOnline({
    onView: applyOnlineView,
    onExit: exitOnline,
    onFail: unlockPending,
    showMessage
});

// 送った答えが受け付けられなかったとき、もう一度送れるようにする
function unlockPending() {
    if (!state.online?.waiting) return;
    state.online.waiting = false;
    document.querySelector('.row.pending')?.classList.remove('pending');
    updateCurrentRowFocus();
}

// 自分の答えを送る。公開されるまで、その行は入力できない
function submitOnline(word) {
    if (!online.submit(state.online.view.round, word)) {
        showMessage('サーバーにつながっていません');
        return;
    }
    state.online.waiting = true;
    music.play('place');
    markPending();
}

function markPending() {
    const row = document.querySelector(`.row[data-row="${state.currentRow}"]`);
    row?.classList.add('pending');
    updateCurrentRowFocus();
}

// サーバーから届いたビューを盤面に映す（届くたびに呼ぶ。同じビューが続いても崩れない）
function applyOnlineView({ view, seat, matchId }) {
    document.body.classList.add('is-online');
    if (state.screen !== 'game') showScreen('game');

    // 新しい対戦なら盤面を作り直す
    if (state.online?.matchId !== matchId) {
        state.online = { matchId, seat, waiting: false, view, resultShown: false };
        state.mode = view.mode;
        state.variant = view.variant ?? 'standard';
        state.length = view.length;
        state.maxRows = view.maxRows ?? MAX_ROWS;
        state.boards = 1;
        state.solved = [false];
        state.secrets = [];
        applyMode();
        resetBoard();
        music.play('notify');
        showMessage('対戦開始');
    }
    state.online.view = view;
    state.online.seat = seat;

    // 観戦者（席がない）は、自分の盤とキーボードの代わりに、全員の盤を並べて見る
    const spectator = seat === null || seat === undefined;
    state.online.spectator = spectator;
    document.body.classList.toggle('spectating', spectator);
    if (spectator) {
        state.gameOver = view.phase === 'end';
        renderWatch(view);
        if (state.gameOver && !state.online.resultShown) {
            state.online.resultShown = true;
            music.play('notify');
            showMessage(resultMessage(view, seat));
        }
        return;
    }

    // 公開された行をめくる（再接続したときは、まとめてめくる）
    const me = view.players[seat];
    const revealed = state.currentRow < me.rows.length;
    while (state.currentRow < me.rows.length) {
        const { word, result } = me.rows[state.currentRow];
        fillRow(state.currentRow, word);
        flipRow(state.currentRow, word, [result]);
        state.currentRow++;
        state.currentCol = 0;
    }

    // このラウンドの答えを出し終えていれば、公開を待つ
    if (view.myPending) {
        fillRow(state.currentRow, view.myPending);
        state.currentCol = state.length;
        state.online.waiting = true;
        markPending();
    } else {
        state.online.waiting = false;
        document.querySelector('.row.pending')?.classList.remove('pending');
    }

    state.gameOver = view.phase === 'end';
    // 全員の答えが公開されて、次の行を入れられるようになった
    if (revealed && !state.gameOver) music.play('turn');
    setTimeout(updateCurrentRowFocus, 800);
    renderOpponents(view, seat);

    if (state.gameOver && !state.online.resultShown) {
        state.online.resultShown = true;
        const message = resultMessage(view, seat);
        const flipTotal = (state.length - 1) * FLIP_STAGGER_MS + FLIP_MS;
        resultTimer?.();
        resultTimer = Motion.afterIdle(() => {
            resultTimer = null;
            if (state.online?.matchId !== matchId) return;
            music.play(view.winners.length === 0 ? 'notify' : view.winners.includes(seat) ? 'win' : 'lose');
            showMessage(message);
        }, Math.max(0, RESULT_DELAY_MS - Motion.ms(flipTotal)));
    }
}

// 相手の進み具合（最後に公開した行と、このラウンドに答えを出したか）
function renderOpponents(view, seat) {
    const container = document.getElementById('opponents');
    container.innerHTML = '';
    container.classList.remove('hidden');

    view.players.forEach((player, s) => {
        if (s === seat) return;
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'opponent';
        card.addEventListener('click', () => openPlayerBoard(s));

        const head = document.createElement('div');
        head.className = 'opponent-head';
        const name = document.createElement('span');
        name.className = 'opponent-name';
        name.textContent = player.name;
        // 答えを出した（✓）・退出・正解だけを短く出す。考えている間は何も出さない
        const status = document.createElement('span');
        status.className = 'opponent-status';
        let playerState;
        if (player.left) {
            playerState = 'left';
        } else if (view.phase === 'end') {
            playerState = view.winners.includes(s) ? 'won' : 'lost';
        } else {
            playerState = player.submitted ? 'submitted' : 'thinking';
        }
        card.dataset.state = playerState;
        status.textContent = { left: '退出', won: '正解', submitted: '✓' }[playerState] ?? '';
        head.append(name, status);

        // マスは最大18px。入りきらないときは縮める
        const last = player.rows[player.rows.length - 1];
        card.append(head, miniRow(view.length, last, 'minmax(0, 18px)'));
        container.appendChild(card);
    });
}

// 観戦：全員の盤を並べる。決着するまでは色だけで、決着したら文字も出る
function renderWatch(view) {
    const container = document.getElementById('watch');
    container.replaceChildren(...view.players.map((player, s) => {
        const card = document.createElement('div');
        card.className = 'watch-player';
        const head = document.createElement('div');
        head.className = 'watch-head';
        const name = document.createElement('span');
        name.className = 'watch-name';
        name.textContent = player.name;
        const status = document.createElement('span');
        status.className = 'watch-status';
        if (player.left) status.textContent = '退出';
        else if (view.phase === 'end') status.textContent = view.winners.includes(s) ? '正解' : '';
        else status.textContent = player.submitted ? '✓' : '';
        head.append(name, status);
        card.appendChild(head);
        for (let i = 0; i < view.maxRows; i++) card.appendChild(miniRow(view.length, player.rows[i], 'minmax(0, 26px)'));
        return card;
    }));
}

// 小さな1行（文字と色）
function miniRow(length, row, column = '1fr') {
    const element = document.createElement('div');
    element.className = 'mini-row';
    element.style.gridTemplateColumns = `repeat(${length}, ${column})`;
    for (let i = 0; i < length; i++) {
        const tile = document.createElement('div');
        tile.className = 'mini-tile';
        if (row) {
            if (row.word) setTileLetter(tile, row.word[i]); // 観戦中は色だけ
            tile.classList.add(row.result[i]);
        }
        element.appendChild(tile);
    }
    return element;
}

// 相手の盤面を全部見る
function openPlayerBoard(s) {
    const view = state.online?.view;
    if (!view) return;
    const player = view.players[s];
    document.getElementById('player-name').textContent = player.name;
    const board = document.getElementById('player-board');
    board.innerHTML = '';
    for (let i = 0; i < view.maxRows; i++) {
        board.appendChild(miniRow(view.length, player.rows[i]));
    }
    document.getElementById('player-modal').classList.remove('hidden');
}

// 部屋を出たら、タイトル画面に戻る
function exitOnline() {
    if (!state.online && !document.body.classList.contains('is-online')) return;
    resultTimer?.();
    resultTimer = null;
    state.online = null;
    document.body.classList.remove('is-online', 'spectating');
    document.getElementById('opponents').classList.add('hidden');
    state.mode = loadMode();
    state.variant = loadVariant();
    applyMode();
    showTitle();
}

// ===== メッセージとダイアログ =====

let messageTimer = null;
let resultTimer = null; // 結果の表示の待ち（新しいゲームが始まったら取り消す）
function showMessage(msg) {
    const messageEl = document.getElementById('message');
    messageEl.textContent = msg;
    messageEl.style.opacity = '1';

    clearTimeout(messageTimer);
    messageTimer = setTimeout(() => {
        messageEl.style.opacity = '0';
    }, 2500);
}

// ダイアログ（外側のタップ・×・Esc で閉じる）
function setupModal(modalId, closeId, ...openButtonIds) {
    const modal = document.getElementById(modalId);
    const close = () => modal.classList.add('hidden');
    openButtonIds.forEach(id => {
        document.getElementById(id).addEventListener('click', () => {
            disarm();
            modal.classList.remove('hidden');
        });
    });
    document.getElementById(closeId).addEventListener('click', close);
    modal.addEventListener('click', (e) => {
        if (e.target === modal) close();
    });
}

// ===== 初期化 =====

// 画面を拡大させない（ふつうは css/style.css の touch-action で止まる。iOS は viewport の user-scalable を無視するので、2本指の操作を止める）
// document 全体の touchmove は止めない（passive でない touchmove があると、スクロールの始まりが遅れるため）
preventZoom();

const newGameButton = document.getElementById('new-game');
newGameButton.addEventListener('click', event => {
    // 1行以上決定していて決着していなければ2回押し（毎日の1問は、入れた行が残る）
    const losing = state.variant !== 'daily' && !state.gameOver && state.words.length > 0;
    confirmTwice(newGameButton, event, losing, () => armNewGame(newGameButton), () => startNewGame(true));
});
document.getElementById('hint').addEventListener('click', showHint);
// ヘッドレス Chrome での確認に使う
window.__app = { state, online };
setupKeyboard();
setupModeToggle();
setupTitle();
document.getElementById('online-button').addEventListener('click', disarm);
setupModal('info-modal', 'close-info', 'open-help-title', 'open-help-game');
renderHelpPictures(document.getElementById('info-modal'));
setupModal('player-modal', 'player-close');
setupModal('result-modal', 'result-close');
document.getElementById('open-result').addEventListener('click', openResult);
document.getElementById('share-copy').addEventListener('click', copyResult);
applyMode();
showTitle();
online.init();

// ホーム画面に置いて、オフラインでも開けるようにする（PWA）
registerServiceWorker();
