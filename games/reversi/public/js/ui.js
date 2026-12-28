/**
 * 画面（タイトル・ゲーム・終わり・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * - 手番の人の置けるマスが光る。光るマスを押すと置く
 * - 置いた石は上から落ち、返る石は置いた石に近い順に裏返る。CPU の手も同じ動きで見せる
 * - パスは自動。誰がパスしたかを短く知らせる
 */

import { SIZES, colorOf, sqName, HOLE, HEX_SIZE, inHex } from './rules.js';
import { createSeed } from './random.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { normalizeLevel } from './cpu-player.js';
import { symbolsSvg, stoneSvg, COLOR_NAME } from './art.js';
import { pic } from './help-pictures.js';
import { CARDS, CARD_FROM } from './special.js';
import { reviewMoves, reviewView, rivalFlips, passedSeat } from './review.js';
import { createTurningPoints } from './turning-points.js';
import { judge, describe, turningNote, turningSteps, THRESHOLD } from './turning-judge.js';
import { blockedReason } from './game-view.js';
import { RULES, SHAPES } from './game.js';
import { music } from './music.js';
import { BLIND_LABELS, normalizeBlind, blindChoices, nextBlind, activeBlind, stoneVisible } from './blind.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { getServerUrl } from './online-config.js';
import { recordResult, currentUser } from './netplay/user-stats.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';
import { recordText } from './notation.js';
import { showRecordCopy } from './record-copy.js';
import { withClockUI, clockSetting } from './clock-ui.js';
import { FISCHER_PRESETS } from './clock-kit.js';

mountLevelNote(globalThis.document?.querySelector?.('#cpu-level'));

const GAME = 'reversi';

const SETTINGS_KEY = 'reversi.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const RESULT_DELAY_MS = 1100;
const FLIP_STEP_MS = 70;
const LEVEL_NAMES = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const reduceMotion = () => !Motion.enabled(); // 速さが「なし」（動きを減らす設定を含む）
// 席の石の色（3人は赤もある）
const colorFor = (view, seat) => (view.three ? view.colors[seat] : colorOf(seat, view.blackSeat ?? 0));
const chevron = (d) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;

function loadSettings(key = SETTINGS_KEY) {
    const defaults = { mode: 'cpu', level: 'normal', color: 1, size: 8, rule: 'normal', blind: 'off', holes: false, opening: 'standard', cards: false, noCorners: false, three: false, numbers: false, shape: 'normal' };
    try {
        const saved = loadJson(key, {});
        const three = saved.three === true && saved.mode !== 'coop' && saved.rule !== 'misere';
        const result = {
            mode: ['cpu', 'two', 'coop'].includes(saved.mode) ? saved.mode : defaults.mode,
            blind: normalizeBlind(saved.blind),
            level: normalizeLevel(saved.level ?? defaults.level),
            color: [1, 2].includes(saved.color) ? saved.color : defaults.color,
            size: SIZES.includes(saved.size) ? saved.size : defaults.size,
            rule: Object.hasOwn(RULES, saved.rule) ? saved.rule : defaults.rule,
            holes: saved.holes === true,
            cards: saved.cards === true && saved.mode !== 'coop' && saved.rule !== 'misere' && !three && saved.numbers !== true,
            numbers: saved.numbers === true && saved.rule !== 'misere' && !three,
            opening: saved.opening === 'random' && !three ? 'random' : defaults.opening,
            noCorners: saved.noCorners === true,
            three,
            shape: Object.hasOwn(SHAPES, saved.shape) ? saved.shape : defaults.shape
        };
        // 重力・六角の盤と一緒に使えない設定は外す
        return result.shape === 'normal' ? result : { ...result, holes: false, cards: false, numbers: false, opening: 'standard', noCorners: false, three: false };
    } catch {
        return defaults;
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.hintSq = null;
        this.cardOn = false;    // 特別な手を使うところ（次に押したマスで使う）
        this.view = null;
        this.lastSeq = 0;
        this.anim = null;       // 置いた石と返る石の演出 { sq, flips, color }
        this.resultTimer = null;
        this.resultShown = false;
        this.review = null;     // 終局のあとの見直しで、見せている手の数（null は最後の盤）
        // 分かれ目（終局のあとの見返し）
        this.turning = createTurningPoints({
            root: () => $('#screen-game'),
            judge,
            threshold: THRESHOLD,
            describe,
            jump: (index) => this.jumpReview(index),
            onDone: () => this.render()
        });
        $('#symbols').innerHTML = symbolsSvg();
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。2人で、足りない席は CPU
        this.online = new NetplayLobby({
            title: 'リバーシ',
            game: 'reversi',
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 700,
            minPlayers: 2,
            maxPlayers: 2,
            settings: [
                { key: 'team', label: '対戦の形', options: [{ value: 'versus', label: 'ふたりで対戦' }, { value: 'coop', label: '協力して CPU と' }] },
                { key: 'first', label: '協力の先手', options: [{ value: 'random', label: 'おまかせ' }, { value: 'team', label: 'ふたり' }, { value: 'cpu', label: 'CPU' }] },
                { key: 'shape', label: '盤の形（重力・六角は、配置・穴・四隅・3人・札・番号と選べない）', options: Object.entries(SHAPES).map(([value, label]) => ({ value, label })) },
                { key: 'size', label: '盤の大きさ（六角は決まった大きさ）', options: SIZES.map(n => ({ value: String(n), label: `${n}×${n}` })) },
                { key: 'rule', label: '遊び方', options: Object.entries(RULES).map(([value, r]) => ({ value, label: r.label })) },
                { key: 'opening', label: '最初の配置', options: [{ value: 'standard', label: 'ふつう' }, { value: 'random', label: 'ランダム' }] },
                { key: 'holes', label: '穴あき', options: [{ value: 'off', label: 'なし' }, { value: 'on', label: 'あり' }] },
                { key: 'noCorners', label: '四隅なし', options: [{ value: 'off', label: 'なし' }, { value: 'on', label: 'あり' }] },
                { key: 'count', label: '人数（3人は赤が CPU）', options: [{ value: '2', label: '2人' }, { value: '3', label: '3人' }] },
                { key: 'cards', label: '特別な手（協力・ミゼールとは選べない）', options: [{ value: 'off', label: 'なし' }, { value: 'on', label: 'あり' }] },
                { ...clockSetting(FISCHER_PRESETS), label: '持ち時間（対戦のみ）' },
                { key: 'numbers', label: '番号の石（ミゼール・3人・特別な手とは選べない）', options: [{ value: 'off', label: 'なし' }, { value: 'on', label: 'あり' }] },
                cpuLevelSetting()
            ],
            onStart: (controller) => this.beginGame(controller),
            onUpdate: () => this.onControllerUpdate(),
            onError: (message) => this.onControllerError(message),
            onExit: () => {
                this.stopGame();
                this.showTitle();
            }
        });
        this.bindStatic();
        // 動きの速さ：CSS の動きの長さに倍率を掛け、「なし」なら動かさない
        const applyScale = () => document.documentElement.style.setProperty('--motion-scale', String(Motion.speedScale()));
        applyScale();
        Motion.onSpeedChange(applyScale);
        this.renderTitleArt();
        this.renderHelp();
    }

    // ---- 画面の切り替え ----

    showTitle() {
        this.stopGame();
        $('#screen-game').hidden = true;
        $('#screen-title').hidden = false;
        $('#resume').hidden = !peekSavedGame();
        $('#start').className = $('#resume').hidden ? 'btn primary' : 'btn secondary'; // 途中の対局があるときは「続きから」が主
        $('#online-button').hidden = !this.online.available;
        this.renderSetup();
    }

    startGame(setup) {
        let controller;
        try {
            controller = new LocalGameController(setup, {
                onUpdate: () => this.onControllerUpdate(),
                onError: (message) => this.onControllerError(message)
            });
        } catch (error) {
            console.error(error);
            clearSavedGame();
            this.showTitle();
            return;
        }
        this.beginGame(controller);
        controller.scheduleCpu();
    }

    onControllerUpdate() {
        // ヒントを出している間は、今の場面のおすすめに出し直す
        if (this.hintSq !== null) this.hintSq = this.controller.hint()?.sq ?? null;
        this.render();
    }

    onControllerError(message) {
        music.play('error');
        this.toast(message);
    }

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id は始めた時刻から作る（同じ対戦を2回数えない）。2人で1台を使う対戦は送らない
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || this.hotseat(view) || !controller.game.options.startedAt) return;
        const outcome = view.winner === null ? 'draw' : view.winner === view.you ? 'win' : 'loss';
        recordResult({ game: GAME, id: `${GAME}-${controller.game.options.startedAt}`, outcome });
    }

    // 同じ端末で2人が交代で打つ遊び方か（オンラインは、それぞれの端末で自分の席だけを打つ）
    hotseat(view) {
        return !this.controller?.isOnline && view.players.every(p => !p.isCPU);
    }

    // ローカル対戦とオンライン対戦で同じ：前の対戦の表示を消して、コントローラーのビューを描く
    beginGame(controller) {
        if (this.controller !== controller) this.controller?.stop();
        this.hintSq = null;
        this.cardOn = false;
        this.resultTimer?.();
        this.resultTimer = null;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        this.view = null;
        this.anim = null;
        this.resultShown = false;
        this.review = null;
        this.turning.reset();
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.lastSeq = this.controller.getView().events.at(-1)?.seq ?? 0;
        this.render();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { mode, level, color, size, rule, holes, opening, noCorners, shape } = this.settings;
        const three = this.settings.three && mode !== 'coop' && rule !== 'misere';
        const numbers = this.settings.numbers && !three && rule !== 'misere';
        const cards = this.settings.cards && !numbers && !three && mode !== 'coop' && rule !== 'misere';
        const random = opening === 'random' && !three;
        const cpu = { name: 'CPU', isCPU: true, cpuLevel: level };
        const players = mode === 'two'
            ? [{ name: '黒', isCPU: false }, { name: '白', isCPU: false }]
            : mode === 'coop'
                ? [{ name: currentUser() || 'ひとりめ', isCPU: false }, { name: 'ふたりめ', isCPU: false }, cpu]
                : [{ name: currentUser() || 'あなた', isCPU: false }, cpu];
        if (three) {
            players.splice(0, players.length, ...(mode === 'two'
                ? ['黒', '白', '赤'].map(name => ({ name, isCPU: false }))
                : [players[0], { ...cpu, name: 'CPU1' }, { ...cpu, name: 'CPU2' }]));
        } else if (mode === 'cpu' && color === 2) players.reverse();
        // 協力は席の順を変えず、後手なら相手の側を先手にする
        // 3人の CPU 戦で白（2番目）を選んだら、最後の席を黒にする
        const team = mode === 'coop' ? { coop: true, ...(color === 2 ? { blackSeat: 1 } : {}) }
            : three ? { three: true, ...(mode === 'cpu' && color === 2 ? { blackSeat: 2 } : {}) } : {};
        this.startGame({ players, options: { startedAt: Date.now(), ...team, ...(size !== 8 && shape !== 'hex' ? { size } : {}), ...(shape !== 'normal' ? { [shape]: true } : {}), ...(rule === 'misere' ? { misere: true } : {}), ...(holes ? { holes: true } : {}), ...(random ? { opening } : {}), ...(cards ? { cards } : {}), ...(noCorners ? { noCorners } : {}), ...(numbers ? { numbers } : {}), ...(holes || random || cards || numbers ? { seed: createSeed() } : {}) } });
    }

    stopGame() {
        this.turning.reset();
        this.controller?.stop();
        this.controller = null;
        this.hintSq = null;
        this.resultTimer?.();
        this.resultTimer = null;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
    }

    bindStatic() {
        const pick = (selector, key, parse = (v) => v) => $(selector).addEventListener('click', (event) => {
            const button = event.target.closest('button[data-value]');
            if (!button) return;
            this.settings[key] = parse(button.dataset.value);
            saveSettings(this.settings);
            this.renderSetup();
        });
        pick('#mode', 'mode');
        pick('#blind', 'blind');
        $('#blind-toggle').addEventListener('click', () => this.cycleBlind());
        pick('#cpu-level', 'level');
        pick('#color', 'color', Number);
        pick('#size', 'size', Number);
        pick('#rule', 'rule');
        pick('#shape', 'shape');
        $('#opening-random').addEventListener('click', () => this.toggle({ opening: this.settings.opening === 'random' ? 'standard' : 'random' }));
        $('#holes').addEventListener('click', () => this.toggle({ holes: !this.settings.holes }));
        $('#cards').addEventListener('click', () => this.toggle({ cards: !this.settings.cards }));
        $('#no-corners').addEventListener('click', () => this.toggle({ noCorners: !this.settings.noCorners }));
        // 3人にするときは、一緒に使えない設定を外す
        $('#three').addEventListener('click', () => this.toggle(this.settings.three ? { three: false } : { three: true, opening: 'standard' }));
        $('#numbers').addEventListener('click', () => this.toggle({ numbers: !this.settings.numbers }));
        $('#card-use').addEventListener('click', () => this.toggleCard());
        guardStart($('#start'), peekSavedGame, () => this.newGame());
        $('#resume').addEventListener('click', () => {
            const saved = loadSavedGame();
            if (saved) this.startGame(saved);
            else {
                notifyBrokenSave();
                this.showTitle();
            }
        });
        $('#again').addEventListener('click', () => this.playAgain());
        // 終局のあと、盤の画面に出すボタン
        $('#again-board').addEventListener('click', () => this.playAgain());
        $('#result-open').addEventListener('click', () => {
            this.cancelResult();
            this.showResult();
        });
        $('#players').addEventListener('click', (event) => {
            const step = event.target.closest('[data-step]');
            if (step) this.stepReview(Number(step.dataset.step));
        });
        $('#online-button').addEventListener('click', () => this.online.open());
        $('#result-board').addEventListener('click', () => $('#result').close());
        // オンライン対戦は、確かめてから部屋を出る（対戦では、自分で出たら負け）
        $('#home').addEventListener('click', () => (this.controller?.isOnline ? this.online.confirmLeave() : this.showTitle()));
        $('#undo').addEventListener('click', () => this.undo());
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        $('#hint').addEventListener('click', () => this.showHint());
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => dialog.close()));
            dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
        });
        $('#board').addEventListener('click', (event) => {
            const cell = event.target.closest('[data-sq]');
            if (cell) this.onCell(Number(cell.dataset.sq));
        });
    }

    // ---- 操作 ----

    playAgain() {
        if (this.controller?.isOnline) {
            $('#result').close();
            this.online.rematch(); // ロビーを出し、ホストの「もう一度」で再戦する
            return;
        }
        this.startSameGame();
    }

    // 端末内の「もう一度」：終わった対局を始めたときの設定で始める（タイトルの選びは変えない）
    startSameGame() {
        if (!loadStartSettings(START_KEY)) return this.newGame();
        const chosen = this.settings;
        this.settings = { ...chosen, ...loadSettings(START_KEY), blind: chosen.blind };
        try {
            this.newGame();
        } finally {
            this.settings = chosen;
        }
    }

    // 出る前の結果の窓は、出さないことにする（盤を見ている間にかぶさらないように）
    cancelResult() {
        this.resultTimer?.();
        this.resultTimer = null;
        this.resultShown = true;
    }

    // 手順の見直し：画面だけを1手戻す・進める（対局と保存はそのまま）
    stepReview(step) {
        const moves = this.view && reviewMoves(this.view);
        if (!moves) return;
        const next = Math.max(0, Math.min(moves.length, (this.review ?? moves.length) + step));
        this.review = next === moves.length ? null : next;
        this.cancelResult();
        music.play('select');
        this.render();
    }

    // 分かれ目の局面へ移る（index 手目まで打ったところ）
    jumpReview(index) {
        const moves = this.view && reviewMoves(this.view);
        if (moves) this.stepReview(index - (this.review ?? moves.length));
    }

    // 見返している間だけ、分かれ目の欄を出して調べる
    updateTurning(view) {
        if (!view.over) return this.turning.reset();
        if (this.review === null) return this.turning.hide();
        return this.turning.show({ load: () => turningSteps(view), at: this.review, note: turningNote(view) });
    }

    myTurn() {
        const v = this.view;
        return !!v && !v.over && v.myTurn;
    }

    onCell(sq) {
        if (!this.myTurn()) return;
        // 重力では、列のどこを押しても、その列のいちばん下の空きに落ちる
        if (this.view.gravity) {
            const size = this.view.size;
            for (let r = size - 1; r >= 0; r--) {
                const low = r * size + (sq % size);
                if (!this.view.board[low]) { sq = low; break; }
            }
        }
        const card = this.cardOn && this.view.special?.usable ? this.view.special.cards[this.view.current] : null;
        if (card) {
            if (!this.view.special.squares.includes(sq)) {
                music.play('error');
                this.toast(`そこは選べません（${CARDS[card].desc}）`);
                return;
            }
            this.hintSq = null;
            this.cardOn = false;
            this.controller?.send({ type: 'move', sq, card });
            return;
        }
        if (!this.view.moves.includes(sq)) {
            music.play('error');
            this.toast(blockedReason(this.view, sq, { hidden: this.blindNow(this.view) !== 'off' }));
            return;
        }
        this.hintSq = null;
        this.controller?.send({ type: 'move', sq });
    }

    undo() {
        if (!this.controller?.undo()) return;
        music.play('cancel');
        this.resultTimer?.();
        this.resultTimer = null;
        $('#result').close();
    }

    toggleCard() {
        if (!this.myTurn() || !this.view.special?.usable) return;
        this.cardOn = !this.cardOn;
        this.hintSq = null;
        music.play(this.cardOn ? 'select' : 'cancel');
        if (this.cardOn) this.toast(CARDS[this.view.special.cards[this.view.current]].desc);
        this.render();
    }

    // 盤の下の札の欄（特別な手を使う対局だけ）
    renderCardBar(view) {
        const bar = $('#card-bar');
        bar.hidden = !view.special;
        $('.play-area').classList.toggle('with-cards', Boolean(view.special));
        if (!view.special) return;
        const blackSeat = view.blackSeat ?? 0;
        $('#card-list').innerHTML = [blackSeat, 1 - blackSeat].map(seat => {
            const used = view.special.used[seat];
            return `<span class="card${used ? ' used' : ''}">${stoneSvg(colorOf(seat, blackSeat))}${used ? '使用済み' : CARDS[view.special.cards[seat]].name}</span>`;
        }).join('');
        const usable = this.myTurn() && view.special.usable;
        $('#card-use').hidden = !usable;
        $('#card-use').textContent = this.cardOn ? 'やめる' : '使う';
        $('#card-use').setAttribute('aria-pressed', String(this.cardOn));
    }

    // ---- 目隠し ----

    // いまの場面で使う目隠し（終わったら全部見せる。オンラインでは使わない）
    blindNow(view) {
        return activeBlind(this.settings.blind, { over: view.over, online: Boolean(this.controller?.isOnline), twoPlayers: this.hotseat(view) });
    }

    cycleBlind() {
        if (!this.view || this.controller?.isOnline) return;
        const two = this.hotseat(this.view);
        this.settings.blind = nextBlind(activeBlind(this.settings.blind, { twoPlayers: two }), two);
        saveSettings(this.settings);
        music.play('select');
        this.render();
        this.toast(BLIND_LABELS[this.settings.blind]);
    }

    // ---- タイトル・遊び方 ----

    // ON/OFF の設定を切り替える
    toggle(patch) {
        Object.assign(this.settings, patch);
        saveSettings(this.settings);
        this.renderSetup();
    }

    renderSetup() {
        const { mode, level, color, size, rule } = this.settings;
        const mark = (selector, value) => document.querySelectorAll(`${selector} button`).forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === String(value))));
        mark('#mode', mode);
        // 2人で1台では「相手を隠す」は選べない
        if (mode === 'two' && this.settings.blind === 'rival') this.settings.blind = 'latest';
        mark('#blind', this.settings.blind);
        document.querySelectorAll('#blind button').forEach(b => { b.disabled = !blindChoices(mode === 'two').includes(b.dataset.value); });
        mark('#cpu-level', level);
        mark('#color', color);
        mark('#size', size);
        mark('#rule', rule);
        const three = Boolean(this.settings.three);
        $('#opening-random').setAttribute('aria-checked', String(this.settings.opening === 'random'));
        $('#opening-random').disabled = three;
        $('#no-corners').setAttribute('aria-checked', String(Boolean(this.settings.noCorners)));
        $('#three').setAttribute('aria-checked', String(three));
        const numbers = Boolean(this.settings.numbers);
        $('#three').disabled = !three && (mode === 'coop' || rule === 'misere' || numbers || Boolean(this.settings.cards));
        $('#numbers').setAttribute('aria-checked', String(numbers));
        $('#numbers').disabled = !numbers && (three || rule === 'misere' || Boolean(this.settings.cards));
        document.querySelector('#mode button[data-value="two"]').textContent = three ? '3人で対戦' : '2人で対戦';
        $('#holes').setAttribute('aria-checked', String(this.settings.holes));
        // 特別な手と、協力・ミゼールは一緒に選べない（理由を出して押せなくする）
        const cards = Boolean(this.settings.cards);
        const blockers = [mode === 'coop' && '協力', rule === 'misere' && 'ミゼール', numbers && '番号の石'].filter(Boolean);
        $('#cards').setAttribute('aria-checked', String(cards));
        $('#cards').disabled = three || (!cards && blockers.length > 0);
        const numbersNote = $('#numbers-note');
        numbersNote.hidden = !numbers && rule !== 'misere';
        numbersNote.textContent = numbers
            ? '番号の石では、ミゼール・3人で打つ・特別な手は使えません'
            : '「番号の石」は、ミゼールを外すと選べます';
        document.querySelector('#mode button[data-value="coop"]').disabled = cards || three;
        document.querySelector('#rule button[data-value="misere"]').disabled = cards || three || numbers;
        const note = $('#cards-note');
        note.hidden = !cards && !blockers.length;
        this.renderShape();
        note.textContent = cards
            ? '特別な手では、協力とミゼールは使えません（札は1人1枚で、ミゼールでは札の得と損が入れ替わるため）'
            : `「特別な手」は、${blockers.join('・')}を外すと選べます`;
        document.querySelectorAll('.cpu-only').forEach(el => el.classList.toggle('off', mode === 'two'));
        // 協力（席が3つ）では持ち時間を使わない
        const clock = document.querySelector('.clock-setting');
        if (clock) clock.style.display = mode === 'coop' || three ? 'none' : '';
    }

    // 盤の形（重力・六角）と、一緒に使えない設定を押せなくして、わけを出す
    renderShape() {
        const { shape, opening, holes, noCorners, three, cards, numbers } = this.settings;
        const shaped = shape !== 'normal';
        const used = [opening === 'random' && '配置ランダム', holes && '穴あき', noCorners && '四隅なし', three && '3人で打つ', cards && '特別な手', numbers && '番号の石'].filter(Boolean);
        document.querySelectorAll('#shape button').forEach(b => {
            b.setAttribute('aria-checked', String(b.dataset.value === shape));
            b.disabled = b.dataset.value !== 'normal' && used.length > 0;
        });
        document.querySelectorAll('#size button').forEach(b => { b.disabled = shape === 'hex'; });
        if (shaped) {
            ['#opening-random', '#holes', '#no-corners', '#three', '#cards', '#numbers'].forEach(sel => { $(sel).disabled = true; });
            $('#cards-note').hidden = true;
            $('#numbers-note').hidden = true;
        } else {
            $('#holes').disabled = false;
            $('#no-corners').disabled = false;
        }
        const note = $('#shape-note');
        note.hidden = !shaped && !used.length;
        note.textContent = shaped
            ? `${shape === 'hex' ? '六角の盤は一辺5の決まった大きさです。' : ''}${SHAPES[shape]}では、配置ランダム・穴あき・四隅なし・3人で打つ・特別な手・番号の石は使えません`
            : `「盤の形」は、${used.join('・')}を外すと選べます`;
    }

    // 盤の真ん中（c3〜f6）を切り取った絵。最初の配置に、黒の置けるマスを光らせる
    renderTitleArt() {
        const board = [0, 0, 0, 0, 0, 2, 1, 0, 0, 1, 2, 0, 0, 0, 0, 0];
        const hints = [1, 4, 11, 14];
        $('#title-art').innerHTML = board.map((s, i) => `<span class="cell">${s ? `<span class="disc">${stoneSvg(s)}</span>` : ''}${hints.includes(i) ? '<span class="hint c1"></span>' : ''}</span>`).join('');
    }

    renderHelp() {
        $('#help-body').innerHTML = `
            <h3>目的</h3>
            <p>盤に黒と白の石を交互に置き、最後に石の多い方が勝ちです。黒が先手です。盤は 8×8 が標準で、タイトル画面で 6×6 と 10×10 も選べます（置き方も終わり方も同じ。盤が小さいほど早く終わります）。</p>
            <h3>置き方</h3>
            <p>相手の石を、縦・横・斜めのどれかで自分の石ではさめるマスにだけ置けます。はさんだ石はすべて自分の色に返ります。</p>
            ${pic('flip')}
            ${pic('lines')}
            <p>返るのは、置いた石と元からある自分の石ではさんだ石だけです。返った石が、さらに別の石をはさんでも返りません。</p>
            ${pic('chain')}
            <h3>パスと終わり</h3>
            <p>置けるマスがあれば必ず置きます。置けるマスがないときだけパスになり、相手がもう一度置きます。両者とも置けなくなったら終わりです。</p>
            ${pic('legal')}
            <h3 data-tab="3人">3人で打つ</h3>
            <p>タイトル画面の<b>3人で打つ</b>をオンにすると、黒 → 白 → <b>赤</b>の順に打ちます（CPU 戦は CPU が2人。オンラインは、ロビーの「人数」を3人にすると、ふたりと CPU で遊びます）。最初は、真ん中の 3×3 に3色が3つずつ並びます。</p>
            <p>自分の石ではさんだ他の色の石は、2色がまじっていても、すべて自分の色になります。はさめるマスがないときは、<b>どれかの石のとなり</b>の空きマスに置けます（返りません）。パスはありません。</p>
            <p>置けるマスがなくなったら終わりで、石がいちばん多い人の勝ちです（いちばん多い人が2人以上なら引き分け）。協力・ミゼール・特別な手・配置ランダム・持ち時間とは一緒に使えません。</p>
            <h3 data-tab="勝ち方">ミゼールと番号の石</h3>
            <p>タイトル画面（オンラインはロビー）の<b>番号の石</b>をオンにすると、石に番号が付き、<b>返した石の番号の合計</b>が点になります。最後に点の多い方が勝ちです（石の数は関係ありません）。最初の4つは 1。置く石の番号は 1〜5 の並びで、黒と白で同じ順です。次の番号は名前の欄に出ます。番号は返されても変わらず、返し返されるたびに点が入ります。ミゼール・3人で打つ・特別な手とは一緒に使えません。</p>
            <p>タイトル画面の「遊び方」でミゼール（逆）を選ぶと、勝ち負けが逆になります。置き方・パス・終わり方は同じで、終わったとき<b>石の少ない方が勝ち</b>です（同じ数なら引き分け）。</p>
            <p>石をたくさん返すと負けに近づくので、返す数を抑えたり、置ける場所を残しておくことが大事です。角は取られると返らない石になり、増えるばかりなので、ふつうとは逆に不利になりがちです。CPU も、このルールに合わせて指します。</p>
            <h3>操作</h3>
            <p>置けるマスが光ります。押すと置きます。右上の矢印で1手戻せます（待った。CPU 戦では、あなたの手とそのあとの CPU の手を戻します）。</p>
            <p>相手が返した石には、次に自分が打つまで細い輪が付きます（目隠しのときは出ません）。パスした側の欄には、次の手まで「パス」と出ます。</p>
            <p>終わったあとは、右上の「もう一度」「結果」が使えます。石の数の欄の左右の矢印で、手順を1手ずつ見返せます。見返している間は、下の欄の ◆ が、形勢が大きく動いた「分かれ目」です。「次の分かれ目へ」で飛ぶと、ほかによさそうだった手を盤に示します（読みは CPU と同じで、正しいとはかぎりません）。</p>
            <p>結果の窓の「棋譜をコピー」で、置いたマスの並びを文字でコピーできます（ふつうの最初の配置の盤で打った対局だけ）。</p>
            <h3 data-tab="特別な手">特別な手</h3>
            <p>タイトル画面（オンラインはロビー）の<b>特別な手</b>をオンにすると、始まるときに<b>札が1人1枚</b>配られます。札は盤の下に出て、相手にも見えます。<b>1局に1度だけ</b>、${CARD_FROM + 1}手目から、自分の番に「使う」を押してからマスを押します。使わなければ、ふつうのリバーシです。</p>
            <ul>${Object.values(CARDS).map(c => `<li><b>${c.name}</b>：${c.desc}</li>`).join('')}</ul>
            <p>返されない石には金の四角の印が付き、その石を含む並びは返せません（持ち主がはさむときの端にはなります）。置けるマスがないときは、札があってもパスになります。協力・ミゼールとは一緒に選べません。</p>
            <h3 data-tab="盤">盤の配置と形</h3>
            <p>タイトル画面（オンラインはロビー）の<b>配置ランダム</b>で、最初の4つの石を、真ん中の 4×4 のどこかに置きます（ひとかたまりで、黒にも白にも置けるマスが4つ以上ある形）。<b>穴あき</b>では、黒い穴（6×6 は2、8×8 は4、10×10 は8）に石を置けず、はさむ並びもそこで切れます。穴の位置は対局ごとに点対称に決まります。<b>四隅なし</b>では、四隅が穴になります。</p>
            <p><b>重力</b>は、盤を立てて遊びます。石は列のいちばん下の空きに落ちるので、選ぶのは列だけです（列のどこを押しても同じです）。落ちた所で相手の石をはさめる列にだけ打てます。はさめる列がなければパスです。最初は、いちばん下の段が黒と白で交互に埋まり、その上の真ん中に黒と白が1つずつ乗っています。</p>
            <p><b>六角の盤</b>は、一辺5（61マス）の六角形で、真ん中を空けたまわりの6マスから始めます。はさむ向きは6方向です。返されないのは6つの角です。</p>
            <p>どちらも、盤の形はタイトル画面（オンラインはロビー）で選びます。ミゼール・協力・目隠しとは組み合わせられます。配置ランダム・穴あき・四隅なし・3人・特別な手・番号の石とは組み合わせられません。</p>
            <h3 data-tab="目隠し">目隠し</h3>
            <p>タイトル画面か、対局中の目のボタンで選びます。<b>直前だけ見える</b>は、直前の手の石だけが見えます。<b>相手を隠す</b>（CPU 戦だけ）は、自分の石は見えたまま、相手は直前の手だけが見えます。直前だけ見えるでは、ほかの石は色の分からない灰色になります（裏返った石も灰色）。相手を隠すでは、自分の色の石と直前の手だけが見えます（裏返されて相手の色になった石は消えます）。石の数は伏せ、置けるマスは光ります。終わると全部見えます。見え方だけの設定で、CPU は盤面を見て打ちます。オンライン対戦では使えません。</p>
            <h3 data-tab="協力">協力（ふたりで CPU と）</h3>
            <p>タイトル画面で「2人で協力」（オンラインはロビーの「協力して CPU と」）を選ぶと、ふたりが同じ色の石を<strong>交互に</strong>置き、CPU と戦います（ひとりめ → CPU → ふたりめ → CPU …）。勝ち負けはふたりいっしょです。</p>
            <p>どちらの番かは、盤の上の名前の欄に出ます。相談は声でどうぞ。先手・後手と CPU の強さは、CPU との対局と同じように選べます（オンラインは、CPU の強さをロビーで、先手を「協力の先手」で選びます）。</p>
            <p>協力では、持ち時間は使いません。</p>
            <p>オンラインで片方が部屋を出ると、その人の代わりを CPU が続けます。</p>
            <h3>CPU の強さ</h3>
            <p>やさしい・ふつう・つよい の3つ。強いほど先の手まで読み、終盤は最後まで読み切ります。ふつうは、ときどき見落とします。</p>`;
    }

    // ---- ゲーム画面 ----

    render() {
        if (!this.controller) return;
        const view = this.controller.getView();
        const prev = this.view;
        this.view = view;
        this.playEvents(view, prev);
        if (!view.over) this.review = null;
        this.updateTurning(view);
        const shown = reviewView(view, this.review);
        if (!view.special?.usable || !this.myTurn()) this.cardOn = false;
        this.renderPlayers(shown);
        this.renderBoard(shown);
        this.renderCardBar(shown);
        $('#undo').disabled = !view.canUndo;
        // ヒントと「一手戻す」はローカル対戦だけ
        $('#undo').hidden = Boolean(this.controller.isOnline);
        // 終わったら、使わない目隠しとヒントの代わりに「もう一度」「結果」を出す
        $('#blind-toggle').hidden = Boolean(this.controller.isOnline) || view.over;
        $('#blind-toggle').setAttribute('aria-pressed', String(this.settings.blind !== 'off'));
        $('#hint').hidden = Boolean(this.controller.isOnline) || view.over;
        $('#again-board').hidden = !view.over || Boolean(this.controller.lobby?.spectator);
        $('#result-open').hidden = !view.over;
        if (!view.over) this.resultShown = false;
        if (view.over && !$('#result').open && !this.resultTimer && !this.resultShown) {
            this.resultTimer = Motion.afterIdle(() => {
                this.resultTimer = null;
                this.showResult();
            }, RESULT_DELAY_MS);
        }
    }

    // 席の呼び名（CPU 戦は「あなた」「CPU」、2人で遊ぶときは「黒」「白」）
    nameOf(seat) {
        return this.view.players[seat].name;
    }

    // 協力で、次に打つ人の呼び方（相手の番・対戦では null）。オンラインの自分は「あなた」
    turnName(view) {
        const coop = view.coop;
        if (!coop || coop.turn === null) return null;
        return this.controller?.isOnline && coop.turn === coop.you ? 'あなた' : coop.names[coop.turn];
    }

    renderPlayers(view) {
        const blackSeat = view.blackSeat ?? 0;
        // 欄は打つ順（黒から）
        const order = view.players.length === 3 && view.three ? [0, 1, 2].map(i => (blackSeat + i) % 3) : [0, 1];
        const counts = this.blindNow(view) === 'off'
            ? Object.fromEntries(order.map(seat => [seat, view.numbers ? view.scores[seat] : view.counts[{ 1: 'black', 2: 'white', 4: 'red' }[colorFor(view, seat)]]]))
            : { 0: '?', 1: '?', 2: '?' };
        $('#players').classList.toggle('three', Boolean(view.three));
        // 名前は CPU 戦（あなた／CPU）とオンライン対戦のときに出す。同じ端末で2人で遊ぶときは石の色で分かる
        const named = view.players.some(p => p.isCPU) || Boolean(this.controller?.isOnline);
        // 終局のあとは、左右に手順を戻す・進めるボタンを置く。見直しの間は、名前の代わりに何手目かを出す
        const moves = reviewMoves(this.view);
        const at = moves ? this.review ?? moves.length : 0;
        const step = (by, label, d, off) => moves
            ? `<button type="button" class="step" data-step="${by}" aria-label="${label}" title="${label}"${off ? ' disabled' : ''}>${chevron(d)}</button>`
            : '';
        const reviewing = Boolean(moves) && this.review !== null;
        const passed = passedSeat(view);
        $('#players').classList.toggle('reviewing', Boolean(moves));
        const panels = order.map(seat => {
            const active = !view.over && view.current === seat;
            const thinking = active && view.players[seat].isCPU;
            const won = view.over && view.winner === seat;
            // オンラインでは、自分の欄がどれか分かるようにする（観戦は you が null）
            const mine = Boolean(this.controller?.isOnline) && !view.coop && view.you === seat;
            const name = named && !reviewing ? `<span class="name">${mine ? (passed === seat ? 'あなた' : `あなた・${escapeHtml(this.nameOf(seat))}`) : escapeHtml(active && this.turnName(view) ? `${this.turnName(view)}の番` : this.nameOf(seat))}</span>` : '';
            return `<div class="player ${active ? 'active' : ''} ${thinking ? 'thinking' : ''} ${won ? 'won' : ''}" data-seat="${seat}">
                ${stoneSvg(colorFor(view, seat))}<span class="count"${view.numbers ? ` aria-label="${counts[seat]}点"` : ''}>${counts[seat]}</span>${name}${view.numbers && !view.over ? `<span class="next" aria-label="次の番号${view.upcoming[seat][0]}、その次は${view.upcoming[seat][1]}">次<b>${view.upcoming[seat][0]}</b>→${view.upcoming[seat][1]}</span>` : ''}${passed === seat ? '<span class="pass">パス</span>' : ''}</div>`;
        });
        if (reviewing) panels.splice(1, 0, `<span class="review-count" role="status">${at} / ${moves.length}手</span>`);
        $('#players').classList.toggle('counting', reviewing);
        $('#players').innerHTML = step(-1, '前の手', 'M15 5l-7 7 7 7', at === 0) + panels.join('') + step(1, '次の手', 'M9 5l7 7-7 7', at === moves?.length);
    }

    renderBoard(view) {
        // 特別な手を使うところでは、札で置けるマスを光らせる
        const hints = new Set(!this.myTurn() ? [] : this.cardOn ? view.special.squares : view.moves);
        const hintColor = colorFor(view, view.current);
        const anim = this.anim;
        const last = view.lastMove?.sq ?? null;
        const cells = [];
        const size = view.size ?? 8;
        $('#board').style.setProperty('--n', size);
        const blind = this.blindNow(view);
        // 印を付ける石：相手が返した石（見直しでは、その手で返った石）。目隠しのときは出さない
        const marked = this.review !== null ? new Set(view.lastMove?.flips) : blind === 'off' ? rivalFlips(view) : new Set();
        const mine = colorFor(view, view.you ?? 0);
        // 分かれ目の手の前の局面では、一番の手を盤に示す
        const turn = this.review === null ? null : this.turning.markAt(this.review);
        $('#rule-tag').hidden = !view.misere && !view.numbers;
        $('#rule-tag').textContent = view.numbers ? '番号の石：返した番号の合計で勝負' : '少ない方が勝ち（ミゼール）';
        $('#board').classList.toggle('numbered', Boolean(view.numbers));
        const hex = Boolean(view.hex);
        $('#board').classList.toggle('hex', hex);
        $('#board').classList.toggle('gravity', Boolean(view.gravity));
        for (let sq = 0; sq < size * size; sq++) {
            const row = Math.floor(sq / size);
            const col = sq % size;
            if (hex && !inHex(row, col)) continue;     // 六角の外は描かない
            // 六角は、段ごとに半マスずらして置く（横に9マス分の正方形の中）
            const place = hex ? ` style="left:${((col - row / 2 + 2) / HEX_SIZE * 100).toFixed(3)}%;top:${((0.458 + row * 0.866) / HEX_SIZE * 100).toFixed(3)}%"` : '';
            const hole = view.board[sq] === HOLE;
            const s = hole ? 0 : view.board[sq];
            let disc = '';
            const visible = !!s && stoneVisible(blind, { mine: s === mine, latest: last === sq });
            if (s && !visible && blind === 'latest') disc = '<span class="disc shade"></span>';
            if (visible) {
                let cls = '';
                let style = '';
                let old = '';
                if (anim?.sq === sq) {
                    cls = 'drop';
                    if (view.gravity) style = `style="--fall:${row + 1}"`;
                }
                else if (anim?.flips.has(sq)) {
                    cls = 'flip';
                    style = `style="--delay:${(anim.flips.get(sq) * FLIP_STEP_MS + 120) * Motion.speedScale()}ms"`;
                    old = stoneSvg(anim.from.get(sq) ?? 3 - s, 'old');
                }
                const num = view.numbers ? `<span class="num n${s}" aria-hidden="true">${view.nums[sq]}</span>` : '';
                disc = `<span class="disc ${cls}" ${style}>${stoneSvg(s, 'new')}${old}${num}${last === sq ? '<span class="last"></span>' : ''}${marked.has(sq) ? '<span class="flipped"></span>' : ''}${view.shields?.includes(sq) ? '<span class="shield"></span>' : ''}</span>`;
            }
            const hint = hints.has(sq) ? `<span class="hint c${hintColor}"></span>` : '';
            const best = (hints.has(sq) && this.hintSq === sq) || turn?.best === sq ? ' recommended' : '';
            cells.push(`<button class="cell${hole ? ' hole' : ''}${best}"${place} data-sq="${sq}" aria-label="${sqName(sq, size)}${hole ? '（穴）' : ''}${turn?.best === sq ? '（こちらがよかったかもしれない手）' : ''}${visible ? `（${COLOR_NAME[s]}${view.numbers ? `・番号${view.nums[sq]}` : ''}）` : disc ? '（石）' : ''}">${disc}${hint}</button>`);
        }
        const lo = 200 / size;
        const hi = 100 - lo;
        const dots = [[lo, lo], [hi, lo], [lo, hi], [hi, hi]].map(([x, y]) => `<span style="left:${x}%;top:${y}%"></span>`).join('');
        $('#board').innerHTML = hex
            ? `<span class="hexgrid">${cells.join('')}</span>`
            : `${cells.join('')}<span class="dots" aria-hidden="true">${dots}</span>`;
        $('#board').classList.toggle('mine', hints.size > 0);
        this.anim = null;
    }

    // ---- 出来事の演出 ----

    playEvents(view, prev) {
        const fresh = view.events.filter(e => e.seq > this.lastSeq);
        // 待ったで最初まで戻すと events が空になるので 0 に戻す（オンラインは待ったがないので、前の番号を残す）
        this.lastSeq = view.events.at(-1)?.seq ?? (this.controller?.isOnline ? this.lastSeq : 0);
        if (!prev || !fresh.length) return;
        const move = [...fresh].reverse().find(e => e.type === 'move');
        // 音：終わったら勝ち負け、自分の手は石を返す音、CPU の手のあとは自分の番（2人で遊ぶときは、どちらの手も自分の手）
        const twoPlayers = this.hotseat(view);
        if (view.over && !prev.over) {
            music.play(view.winner === null ? 'notify' : twoPlayers || view.winner === view.you ? 'win' : 'lose');
            this.recordLocalResult(view);
        }
        else if (move && (twoPlayers || move.seat === view.you)) music.play('capture');
        else if (move) music.play(this.myTurn() ? 'turn' : 'notify');
        if (move && !reduceMotion()) {
            // 置いた石からの距離（縦横斜めの歩数）の順に裏返す
            const size = view.size ?? 8;
            const r0 = Math.floor(move.sq / size);
            const c0 = move.sq % size;
            const flips = new Map(move.flips.map(f => [f, Math.max(Math.abs(Math.floor(f / size) - r0), Math.abs(f % size - c0)) - 1]));
            this.anim = { sq: move.sq, flips, from: new Map(move.from ? move.flips.map((f, k) => [f, move.from[k]]) : []) };
            // 裏返しの連なりが終わるまで、CPU の手を待たせる
            const maxStep = flips.size ? Math.max(...flips.values()) : 0;
            Motion.hold(120 + maxStep * FLIP_STEP_MS + 360);
        }
        const pass = fresh.filter(e => e.type === 'pass').at(-1);
        if (pass && !view.over) this.toast(`${this.nameOf(pass.seat)}はパス`);
        const skip = fresh.filter(e => e.type === 'skip').at(-1);
        if (skip && !view.over) this.toast(`${this.nameOf(skip.seat)}は1回休み`);
    }

    // ---- ダイアログ ----

    showResult() {
        const v = this.view;
        if (!v || !v.over) return;
        this.resultShown = true;
        const twoPlayers = this.hotseat(v);
        const title = v.winner === null ? '引き分け'
            : twoPlayers ? `${COLOR_NAME[colorFor(v, v.winner)]}の勝ち`
                : v.coop ? (v.winner === 0 ? 'ふたりの勝ち' : 'ふたりの負け')
                : v.winner === v.you ? 'あなたの勝ち' : this.controller?.isOnline ? `${this.nameOf(v.winner)}の勝ち` : `${this.nameOf(v.winner)} の勝ち`;
        $('#result-title').textContent = title;
        const { black, white, red, empty } = v.counts;
        const bs = v.blackSeat ?? 0;
        $('#result-text').innerHTML = v.numbers
            ? `<span class="score">${stoneSvg(1)}${v.scores[bs]}点</span><span class="score">${stoneSvg(2)}${v.scores[1 - bs]}点</span><small>返した石の番号の合計</small>`
            : `<span class="score">${stoneSvg(1)}${black}</span><span class="score">${stoneSvg(2)}${white}</span>${v.three ? `<span class="score">${stoneSvg(4)}${red}</span>` : ''}${empty ? `<small>空き ${empty}（どちらも置けないので終わり）</small>` : ''}${v.misere ? '<small>ミゼール：少ない方が勝ち</small>' : ''}`;
        showRecordCopy($('#record-copy'), recordText(v, { level: this.controller?.game?.players.find(p => p.isCPU)?.cpuLevel }));
        $('#result').showModal();
    }

    // ---- ヒント ----

    // おすすめのマスに印を付ける（画面だけ。記録には入れず、自分が打ったら消す）
    showHint() {
        const command = this.myTurn() ? this.controller?.hint() : null;
        if (!command) return this.toast('いまはあなたの番ではありません');
        this.hintSq = command.sq;
        this.cardOn = Boolean(command.card);
        music.play('select');
        this.render();
        this.toast(`おすすめ：${command.card ? `特別な手「${CARDS[command.card].name}」で ` : ''}${sqName(command.sq, this.view.size ?? 8)}`);
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        // 盤（とヒントの印）を隠さないように、盤のすぐ上に出す。盤が見えていない画面では、CSS の場所のまま
        const board = $('#board').getBoundingClientRect();
        el.style.top = board.height ? `${Math.max(8, board.top - el.offsetHeight - 8)}px` : '';
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 1600);
    }
}

// 持ち時間の選択・対局の時計・時間切れの表示・遊び方は clock-ui.js
export default withClockUI(UI, { game: 'reversi', notify: () => music.play('notify') });
