/**
 * 画面（タイトル・対局・終わり・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * - 盤は1枚の SVG。押した位置から一番近い交点を求める
 * - マスが小さいとき（スマホの13路・19路）は、押すと仮に置き（線の十字で位置を示す）、もう一度押すか「ここに打つ」で打つ。
 *   指を動かすと仮の石も動く。マスが大きいとき（9路、PC）は、押した点にすぐ打つ。マウスでは、打つ前に薄い石で位置を示す
 * - 打てない点（コウ・自殺手）を押したら、わけを短く知らせる。コウで取り返せない点には、四角の印を付ける
 * - 終局のあとは、死に石を押して直す。地を小さな四角で示し、点を下に出す
 * - ファントム碁は、相手の石を出さない（ビューに入っていない）。打てなかった点には×を付け、わけと取られた数を知らせる。CPU 戦とオンラインだけ
 * - ペア碁は、帯に組の2人の名前を並べて次に打つ人に下線を引き、状態の行にも次の人を出す。CPU 戦は人1人と CPU 3人
 * - 一色碁は、打っている間だけどちらの石も黒で描く（死に石を決める段階・終局・見返しは本当の色）
 * - 持ち時間があるときは、対局者の帯の右に残りの時間を出す。時計の数字だけを短い間隔で描き直す（残り10秒で色を変え、知らせの音を1回鳴らす）
 *   秒読みに入ったら、今の秒読みの残りと、残りの回数（「0:28×3」）を出す
 *   CPU 戦では、アプリが隠れている間は時計を止める。オンラインでは止めず、相手の時計が0になったらサーバーに確かめてもらう（ping）
 */

import { SIZES, MAX_HANDICAP, COLOR_NAME, colorOf, sqName, tryMove } from './rules.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { normalizeLevel, LEVEL_NAMES, suggest } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { getServerUrl, GAME } from './online-config.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import Game, { resultText, marginText, PLAYERS, PAIR_PLAYERS, CLOCK_PRESETS, VARIANTS, CAPTURE_GOALS, CAPTURE_SIZE, TORUS_SIZES, PHANTOM_SIZE, variantOptions, refusalText } from './game.js';
import { createGameView, scoringGuide, confirmCancelled } from './game-view.js';
import { createReview, replayViews, paintReviewButtons, reviewStepOf, reviewLabel } from './review-kit.js';
import { paintClocks } from './clock-ui.js';
import { createLazyTurningView } from './turning-lazy.js';
import { toSgf, sgfFileName } from './sgf.js';
import * as Motion from './motion/motion.js';
import { symbolsSvg, stoneSvg, boardBaseSvg, boardExtent, pointXY, stoneAt, wrapStones, MARGIN, TORUS_PAD } from './art.js';
import { pic } from './help-pictures.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#cpu-level'));

const SETTINGS_KEY = 'go.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const RESULT_DELAY_MS = 700;
const DROP_MS = 180;      // 石を打つ動き（CSS の drop と合わせる）
const TAKEN_MS = 400;     // 取った石が消える動き（CSS の taken と合わせる）
const KOMI_OPTIONS = [0, 0.5, 5.5, 6.5, 7.5];
const CONFIRM_CELL_PX = 30;      // 交点の間がこれより狭いと、仮置きしてから打つ（指で押すとき）
const CONFIRM_CELL_PX_MOUSE = 18;
const CLOCK_TICK_MS = 100;
const CLOCK_OPTIONS = Object.entries(CLOCK_PRESETS).map(([value, preset]) => ({ value, label: preset.label }));

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const coarsePointer = () => window.matchMedia?.('(pointer: coarse)').matches;

// 2人で1台では相手の石を隠せないのでファントム碁は、4人で打つペア碁も、ふつう にする
const shownVariant = ({ mode, variant }) => ((variant === 'phantom' || variant === 'pair') && mode === 'two' ? 'normal' : variant);
// ペア碁で、組 side の次に打つ人
const upMember = (view, side) => view.pair.members[side][view.pair.up[side]];
// ファントム碁の相手の手は、点が分からない（sq が null）
const moveText = (last, size) => (last.sq === null ? 'どこか' : last.sq < 0 ? 'パス' : sqName(last.sq, size));
const komiText = (komi) => (komi === 0 ? 'なし' : marginText(komi));
const handicapText = (n) => (n === 0 ? 'なし' : `${n}子`);

function loadSettings(key = SETTINGS_KEY) {
    const defaults = { mode: 'cpu', size: 9, level: 'normal', color: 1, handicap: 0, komi: 6.5, clock: 'none', variant: 'normal', goal: 3 };
    try {
        const saved = loadJson(key, {});
        const size = SIZES.includes(saved.size) ? saved.size : defaults.size;
        const handicap = Number.isInteger(saved.handicap) && saved.handicap !== 1 && saved.handicap >= 0 && saved.handicap <= MAX_HANDICAP[size] ? saved.handicap : 0;
        return {
            mode: ['cpu', 'two'].includes(saved.mode) ? saved.mode : defaults.mode,
            size,
            level: normalizeLevel(saved.level ?? defaults.level),
            color: [1, 2].includes(saved.color) ? saved.color : defaults.color,
            handicap,
            komi: KOMI_OPTIONS.includes(saved.komi) ? saved.komi : defaults.komi,
            clock: Object.hasOwn(CLOCK_PRESETS, saved.clock) ? saved.clock : defaults.clock,
            variant: ['normal', 'onecolor', 'capture', 'double', 'torus', 'phantom', 'pair'].includes(saved.variant) ? saved.variant : defaults.variant,
            goal: CAPTURE_GOALS.includes(saved.goal) ? saved.goal : defaults.goal
        };
    } catch {
        return defaults;
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.lastSeq = 0;
        this.review = createReview({ fields: ['board', 'lastMove', 'moveNumber', 'prisoners', 'owner', 'score', 'dead', 'recent', 'placed'], plyOf: view => view.moveNumber });
        // 分かれ目（終局のあとの見返し）
        this.turning = createLazyTurningView({
            review: this.review,
            root: () => $('#screen-game'),
            fill: () => this.reviewFill(),
            step: (delta) => this.stepReview(delta),
            render: () => this.render()
        }, { onError: () => this.toast('分かれ目を読み込めませんでした。ページを開き直してください') });
        this.anim = null;          // 打った石と取った石の演出 { sq, captured, color }
        this.pending = null;       // 仮に置いた点
        this.hover = null;         // マウスの下の点
        this.press = null;         // 押している間の { sq, pointerId, hadPending }
        this.confirmMode = false;
        this.cancelResult = null;
        this.resultShown = false;
        this.clockTimer = null;
        this.lowWarned = null;    // 残り10秒の音を鳴らした手番（同じ手番では1回だけ）
        this.lastFlagPing = 0;
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: '囲碁',
            game: 'go',
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 500,
            minPlayers: PLAYERS,
            maxPlayers: PLAYERS,
            settings: [
                { key: 'size', label: '盤の大きさ', options: [{ value: '9', label: '9路' }, { value: '13', label: '13路' }, { value: '19', label: '19路' }] },
                { key: 'variant', label: '遊び方', options: Object.entries(VARIANTS).map(([value, v]) => ({ value, label: v.label })) },
                { key: 'clock', label: '持ち時間', options: CLOCK_OPTIONS },
                cpuLevelSetting()
            ],
            onStart: (controller) => this.beginGame(controller),
            onUpdate: () => this.render(),
            onError: (message) => {
                music.play('error');
                this.toast(message);
            },
            onExit: () => {
                this.controller = null;
                this.showTitle();
            }
        });
        // ロビーの人数の表示と「CPU を追加」は、部屋の設定に合わせる（4人はペア碁だけ。サーバーの maxPlayersFor と同じ）
        Object.defineProperty(this.online, 'maxPlayers', {
            get: () => (this.online.controller?.lobby?.settings?.variant === 'pair' ? PAIR_PLAYERS : PLAYERS)
        });
        $('#symbols').innerHTML = symbolsSvg();
        this.bindStatic();
        this.bindBoard();
        this.renderTitleArt();
        this.renderHelp();
        new ResizeObserver(() => { if (this.view) this.renderBoard(); }).observe($('#board'));
        // アプリが隠れている間は、CPU 戦の時計を止める（オンラインのコントローラーの pause・resume は何もしない）
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) this.controller?.pause?.();
            else this.controller?.resume?.();
        });
        // 窓が見えたまま操作がほかに移ったときは、持ち時間を使い、人がいる対局だけ止める（持ち時間なしや CPU どうしは進める）
        window.addEventListener('blur', () => {
            const game = this.controller?.game;
            if (game && (game.clockSeat?.() ?? null) !== null && game.players.some(p => !p.isCPU)) this.controller.pause?.();
        });
        window.addEventListener('focus', () => { if (!document.hidden) this.controller?.resume?.(); });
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
                onUpdate: () => this.render(),
                onError: (message) => {
                    music.play('error');
                    this.toast(message);
                }
            });
        } catch (error) {
            console.error(error);
            clearSavedGame();
            this.showTitle();
            return;
        }
        this.beginGame(controller);
    }

    // ローカル対戦とオンライン対戦で同じ：前の対戦の表示を消して、コントローラーのビューを描く
    beginGame(controller) {
        if (this.controller !== controller) this.stopGame();
        else document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        this.hint = null;
        this.view = null;
        this.review.reset();
        this.turning.reset();
        this.anim = null;
        this.pending = null;
        this.hover = null;
        this.resultShown = false;
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.lastSeq = this.controller.getView().events.at(-1)?.seq ?? 0;
        this.render();
        if (!this.controller.isOnline) this.controller.scheduleCpu();
        if (document.hidden) this.controller.pause?.();
        clearInterval(this.clockTimer);
        this.clockTimer = setInterval(() => this.updateClocks(), CLOCK_TICK_MS);
    }

    // オンライン対戦は、確かめてから部屋を出る（自分で出たら負け）
    goHome() {
        if (this.controller?.isOnline) return this.online.confirmLeave();
        this.showTitle();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { mode, level, color, size, handicap, komi, goal } = this.settings;
        const variant = shownVariant(this.settings);
        const pair = variant === 'pair';
        const clock = pair ? null : CLOCK_PRESETS[this.settings.clock]?.clock ?? null;
        const players = mode === 'two'
            ? [{ name: '黒', isCPU: false }, { name: '白', isCPU: false }]
            : [{ name: currentUser() || 'あなた', isCPU: false }, { name: 'CPU', isCPU: true, cpuLevel: level }];
        if (mode === 'cpu' && color === 2) players.reverse();
        if (pair) {
            // 席は 黒1・白1・黒2・白2 の順。自分は黒か白の1人目、味方は2人先
            const me = color === 2 ? 1 : 0;
            let other = 0;
            players.splice(0, players.length, ...[0, 1, 2, 3].map(seat => seat === me
                ? { name: currentUser() || 'あなた', isCPU: false }
                : { name: seat % 2 === me ? 'CPU味方' : `CPU${++other}`, isCPU: true, cpuLevel: level }));
        }
        const rule = variantOptions(variant === 'capture' ? `capture${goal}` : variant);
        const options = { size, handicap, komi, ...rule };
        if (rule.torus && !TORUS_SIZES.includes(options.size)) options.size = TORUS_SIZES.at(-1);
        this.startGame({ players, options: clock ? { ...options, clock } : options });
    }

    // 結果の「もう一度」：終わった対局を始めたときの設定で始める（タイトルの選びは変えない）
    playAgain() {
        if (!loadStartSettings(START_KEY)) return this.newGame();
        const chosen = this.settings;
        this.settings = { ...chosen, ...loadSettings(START_KEY) };
        try {
            this.newGame();
        } finally {
            this.settings = chosen;
        }
    }

    stopGame() {
        this.controller?.stop();
        this.controller = null;
        this.review.reset();
        this.turning.reset();
        clearInterval(this.clockTimer);
        this.clockTimer = null;
        this.cancelResult?.();
        this.cancelResult = null;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
    }

    bindStatic() {
        const pick = (selector, key, parse = (v) => v) => $(selector).addEventListener('click', (event) => {
            const button = event.target.closest('button[data-value]');
            if (!button) return;
            this.settings[key] = parse(button.dataset.value);
            if (key === 'size') this.settings.handicap = Math.min(this.settings.handicap, MAX_HANDICAP[this.settings.size]);
            saveSettings(this.settings);
            this.renderSetup();
        });
        pick('#mode', 'mode');
        pick('#size', 'size', Number);
        pick('#cpu-level', 'level');
        pick('#color', 'color', Number);
        pick('#clock', 'clock');
        pick('#variant', 'variant');
        pick('#goal', 'goal', Number);
        $('#handicap').addEventListener('click', (event) => {
            const step = Number(event.target.closest('button[data-step]')?.dataset.step ?? 0);
            if (!step) return;
            const list = [0, ...Array.from({ length: MAX_HANDICAP[this.settings.size] - 1 }, (_, i) => i + 2)];
            const i = Math.max(0, Math.min(list.length - 1, list.indexOf(this.settings.handicap) + step));
            const before = this.settings.handicap;
            this.settings.handicap = list[i];
            // 置き碁のコミはふつう半目。置き石を付けたり外したりしたら、決まりの値に合わせる
            if (before === 0 && list[i] > 0 && this.settings.komi === 6.5) this.settings.komi = 0.5;
            if (before > 0 && list[i] === 0 && this.settings.komi === 0.5) this.settings.komi = 6.5;
            saveSettings(this.settings);
            this.renderSetup();
        });
        $('#komi').addEventListener('click', (event) => {
            const step = Number(event.target.closest('button[data-step]')?.dataset.step ?? 0);
            if (!step) return;
            const i = Math.max(0, Math.min(KOMI_OPTIONS.length - 1, KOMI_OPTIONS.indexOf(this.settings.komi) + step));
            this.settings.komi = KOMI_OPTIONS[i];
            saveSettings(this.settings);
            this.renderSetup();
        });
        guardStart($('#start'), peekSavedGame, () => this.newGame());
        $('#online-button').addEventListener('click', () => this.online.open());
        $('#resume').addEventListener('click', () => {
            const saved = loadSavedGame();
            if (saved) this.startGame(saved);
            else {
                notifyBrokenSave();
                this.showTitle();
            }
        });
        $('#again').addEventListener('click', () => {
            if (!this.controller?.isOnline) return this.playAgain();
            $('#result').close();
            this.online.rematch(); // ロビーを出し、ホストの「もう一度」で再戦する
        });
        $('#again-end').addEventListener('click', () => (this.controller?.isOnline ? this.online.rematch() : this.playAgain()));
        $('#show-result').addEventListener('click', () => this.showResult());
        $('#result-board').addEventListener('click', () => $('#result').close());
        $('#result-sgf').addEventListener('click', () => this.saveSgf());
        $('#home').addEventListener('click', () => this.goHome());
        $('#undo').addEventListener('click', () => this.undo());
        $('#hint').addEventListener('click', () => this.showHint());
        $('#sgf').addEventListener('click', () => this.saveSgf());
        $('#resign').addEventListener('click', () => {
            // 2人で1台のときは、手番の側の投了になるので、どちらかを出す
            $('#resign-title').textContent = !this.controller?.isOnline && this.view?.twoPlayers ? `${COLOR_NAME[this.view.toPlay]}が投了しますか？` : '投了しますか？';
            $('#resign-confirm').showModal();
        });
        $('#resign-yes').addEventListener('click', () => {
            $('#resign-confirm').close();
            this.controller?.send({ type: 'resign' });
        });
        $('#pass').addEventListener('click', () => {
            this.pending = null;
            this.controller?.send({ type: 'pass' });
        });
        $('#place').addEventListener('click', () => {
            if (this.pending !== null) this.place(this.pending);
        });
        $('#resume-play').addEventListener('click', () => this.controller?.send({ type: 'resume' }));
        $('#confirm').addEventListener('click', () => this.controller?.send({ type: 'confirm' }));
        $('#screen-game').addEventListener('click', (event) => {
            const delta = reviewStepOf(event);
            if (delta) this.stepReview(delta);
        });
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => dialog.close()));
            // 窓の中の余白では閉じない。外側（背景）を押したときだけ閉じる
            dialog.addEventListener('click', event => {
                if (event.target !== dialog) return;
                const box = dialog.getBoundingClientRect();
                if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.close();
            });
        });
    }

    // ---- 盤の操作 ----

    // 画面の座標から、一番近い交点（盤の外なら null）
    pointAt(event) {
        const v = this.view;
        if (!v) return null;
        const rect = $('#board').getBoundingClientRect();
        const pad = v.options.torus ? TORUS_PAD : 0;
        const ext = boardExtent(v.size) + pad * 2;
        const x = (event.clientX - rect.left) / rect.width * ext - MARGIN - pad;
        const y = (event.clientY - rect.top) / rect.height * ext - MARGIN - pad;
        const c = Math.round(x);
        const r = Math.round(y);
        if (c < -pad || r < -pad || c >= v.size + pad || r >= v.size + pad || Math.abs(x - c) > 0.62 || Math.abs(y - r) > 0.62) return null;
        // 端つながりの盤の外側を押したら、つながっている反対の点
        const wrap = (i) => (i + v.size) % v.size;
        return wrap(r) * v.size + wrap(c);
    }

    canPlay() {
        const v = this.view;
        return !!v && v.phase === 'play' && v.myTurn && !v.thinking;
    }

    bindBoard() {
        const board = $('#board');
        board.addEventListener('pointerdown', (event) => {
            const v = this.view;
            if (!v || event.button > 0) return;
            const sq = this.pointAt(event);
            if (v.phase === 'scoring') {
                this.press = { sq, pointerId: event.pointerId, scoring: true };
                return;
            }
            if (!this.canPlay()) return;
            this.press = { sq, pointerId: event.pointerId, hadPending: this.pending, moved: false };
            try { board.setPointerCapture(event.pointerId); } catch { /* 取れなくても動く */ }
            if (this.confirmMode && sq !== null && v.board[sq] === 0 && sq !== this.pending) {
                music.play('select');
                this.pending = sq;
                this.renderBoard();
            }
        });
        board.addEventListener('pointermove', (event) => {
            const v = this.view;
            if (!v) return;
            const sq = this.pointAt(event);
            const press = this.press;
            if (press && press.pointerId === event.pointerId && !press.scoring) {
                if (sq !== press.sq) press.moved = true;
                if (this.confirmMode && sq !== null && v.board[sq] === 0 && sq !== this.pending) {
                    this.pending = sq;
                    this.renderBoard();
                }
                return;
            }
            if (event.pointerType === 'mouse') {
                const hover = this.canPlay() && sq !== null && v.board[sq] === 0 ? sq : null;
                if (hover !== this.hover) {
                    this.hover = hover;
                    this.renderBoard();
                }
            }
        });
        board.addEventListener('pointerleave', () => {
            if (this.hover !== null) {
                this.hover = null;
                this.renderBoard();
            }
        });
        const end = (event, cancelled) => {
            const press = this.press;
            if (!press || press.pointerId !== event.pointerId) return;
            this.press = null;
            const sq = this.pointAt(event);
            if (cancelled || sq === null) return;
            if (press.scoring) {
                if (sq === press.sq) this.toggleDead(sq);
                return;
            }
            if (this.confirmMode) {
                // 仮に置いた点を、動かさずにもう一度押したら打つ
                if (!press.moved && press.hadPending === sq && sq === press.sq) this.place(sq);
                return;
            }
            if (sq === press.sq) this.place(sq);
        };
        board.addEventListener('pointerup', (event) => end(event, false));
        board.addEventListener('pointercancel', (event) => end(event, true));
    }

    place(sq) {
        const v = this.view;
        if (!this.canPlay() || sq === null) return;
        // ファントム碁は見えない石があるので、手元では石のある点と、打てないと分かった点だけを断る
        const res = v.options.phantom ? { ok: !v.board[sq] && !v.refused?.includes(sq) }
            : tryMove(v.board, v.size, sq, v.toPlay, v.ko, v.options.torus);
        if (!res.ok) {
            music.play('error');
            if (res.reason === 'ko') this.toast('コウなので、すぐには取り返せません');
            else if (res.reason === 'suicide') this.toast('自殺手は打てません');
            this.pending = null;
            this.renderBoard();
            return;
        }
        this.pending = null;
        this.hover = null;
        this.controller?.send({ type: 'move', sq });
    }

    toggleDead(sq) {
        const v = this.view;
        if (!v || v.phase !== 'scoring' || !v.board[sq]) return;
        this.controller?.send({ type: 'mark', sq, dead: !v.dead.includes(sq) });
    }

    undo() {
        if (!this.controller?.undo()) return;
        music.play('cancel');
        this.pending = null;
        this.cancelResult?.();
        this.cancelResult = null;
        $('#result').close();
    }

    saveSgf() {
        const game = this.controller?.game;
        if (!game) return;
        const date = new Date().toLocaleDateString('sv-SE');
        const blob = new Blob([toSgf(game, { date })], { type: 'application/x-go-sgf' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = sgfFileName(game);
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    // ---- タイトル・遊び方 ----

    renderSetup() {
        const { mode, size, level, color, handicap, komi, clock, goal } = this.settings;
        const variant = shownVariant(this.settings);
        const phantom = variant === 'phantom';
        const capture = variant === 'capture';
        const torus = variant === 'torus';
        const shownSize = phantom ? PHANTOM_SIZE : torus && !TORUS_SIZES.includes(size) ? TORUS_SIZES.at(-1) : size;
        if (!$('#clock').children.length) {
            $('#clock').innerHTML = CLOCK_OPTIONS.map(o => `<button type="button" role="radio" data-value="${o.value}">${o.label}</button>`).join('');
        }
        const mark = (selector, value) => document.querySelectorAll(`${selector} button`).forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === String(value))));
        mark('#mode', mode);
        mark('#size', shownSize);
        // 端つながりは 13路まで・置き石なし。選べないわけを盤の大きさの下に出す
        document.querySelector('#size [data-value="19"]').disabled = torus || phantom;
        document.querySelector('#size [data-value="13"]').disabled = phantom;
        document.querySelector('#variant [data-value="phantom"]').disabled = mode === 'two';
        document.querySelector('#variant [data-value="pair"]').disabled = mode === 'two';
        $('#two-note').hidden = mode !== 'two';
        $('#pair-note').hidden = variant !== 'pair';
        document.querySelectorAll('#clock button').forEach(b => { b.disabled = variant === 'pair'; });
        $('#phantom-note').hidden = !phantom;
        $('#torus-note').hidden = !torus;
        mark('#cpu-level', level);
        mark('#color', color);
        mark('#clock', variant === 'pair' ? 'none' : clock);
        mark('#variant', variant);
        mark('#goal', goal);
        // 石取りは 9路・置き石とコミなし。盤の大きさの場所に、取る数を出す
        $('#size').hidden = capture;
        $('#goal').hidden = !capture;
        document.querySelectorAll('.steppers').forEach(el => el.classList.toggle('off', capture));
        document.querySelectorAll('.cpu-only').forEach(el => el.classList.toggle('off', mode !== 'cpu'));
        $('#handicap .value').textContent = handicapText(torus || phantom ? 0 : handicap);
        $('#handicap [data-step="-1"]').disabled = torus || phantom || handicap === 0;
        $('#handicap [data-step="1"]').disabled = torus || phantom || handicap >= MAX_HANDICAP[size];
        $('#komi .value').textContent = komiText(komi);
        $('#komi [data-step="-1"]').disabled = komi === KOMI_OPTIONS[0];
        $('#komi [data-step="1"]').disabled = komi === KOMI_OPTIONS.at(-1);
    }

    // 9路の盤に、序盤の石をいくつか置いた絵
    renderTitleArt() {
        const size = 9;
        const ext = boardExtent(size);
        const stones = [[20, 1], [60, 2], [24, 1], [56, 2], [40, 1], [42, 2], [31, 1], [50, 2], [49, 1]];
        const art = $('#title-art');
        art.setAttribute('viewBox', `0 0 ${ext} ${ext}`);
        art.innerHTML = boardBaseSvg(size) + stones.map(([sq, c]) => stoneAt(sq, size, c)).join('')
            + `<circle cx="${pointXY(49, size)[0]}" cy="${pointXY(49, size)[1]}" r="0.2" class="last" fill="none" stroke="#e0533d" stroke-width="0.07"/>`;
    }

    renderHelp() {
        $('#help-body').innerHTML = `
            <h3 data-tab="目的">目的</h3>
            <p>黒と白が交互に、盤の線の交わる点に石を1つずつ打ちます。石で囲んだ「地」と、取った石（アゲハマ）の多い方が勝ちです。黒が先に打ち、後から打つ白にはコミ（ふつう6目半）を足します。</p>
            <h3 data-tab="ルール">取る</h3>
            <p>縦横でつながった相手の石のまわりを、すべて自分の石でふさぐと、その石を取れます。</p>
            ${pic('capture')}
            <p>まわりがすべてふさがれる点には打てません（自殺手）。ただし、打つことで相手の石を取れるなら打てます。</p>
            ${pic('suicide')}
            <h3 data-tab="ルール">コウ</h3>
            <p>1子を取り合う形で、取られた直後にすぐ取り返すと同じ形に戻ってしまう点には、ほかに1手打つまで打てません。打てない点には赤い四角が付きます。</p>
            ${pic('ko')}
            <h3 data-tab="ルール">終わり方</h3>
            <p>打つ手がなくなったらパスします。2人が続けてパスしたら終局です。CPU が死に石（取られるしかない石）を見込みで決めるので、違っていたら石を押して直し、確定します。続けたいときは「対局再開」。</p>
            <p>点は 地＋アゲハマ（相手の死に石を含む）。白にはコミを足します。投了（旗のボタン）もできます。</p>
            ${pic('score')}
            <h3 data-tab="変わった遊び方">一色碁</h3>
            <p>どちらの石も同じ黒で見えます。どれが自分の石かは、手順を覚えておきます。ルールは同じです。死に石を決めるとき・終局・見返しでは、本当の色が出ます。</p>
            <h3 data-tab="変わった遊び方">石取り</h3>
            <p>先に決めた数（1子・3子・5子）の相手の石を取ったら勝ちです。盤は ${CAPTURE_SIZE}路で、置き石とコミはありません。</p>
            <p>2人が続けてパスしたら、死に石や地は数えず、取った数の多いほうの勝ちです。同じなら引き分けです。</p>
            <h3 data-tab="変わった遊び方">2手ずつ</h3>
            <p>1手番に石を2つずつ打ちます。先に打つ側の最初の手番だけは1つです（置き碁では、白の最初の手番が1つ）。</p>
            <p>手番の途中で「パス」を押すと、残りを打たずに相手の番になります。2人が手番をまるごと続けてパスしたら終局です。コウは、相手の次の1子にだけ効きます。</p>
            <p><b>ペア碁</b>は4人で、2人1組です。黒の1人目 → 白の1人目 → 黒の2人目 → 白の2人目の順に1手ずつ打ちます（パスも1回の番）。相談はしません。帯の下線と下の「次：」が、次に打つ人です。CPU 戦では、あなたと CPU の味方が、CPU 2人の組と打ちます。死に石は組ごとに確定し、投了は組の負けです。ほかの変わった遊び方・持ち時間とは組み合わせません（置き石とコミは選べます）。</p>
            ${pic('pair')}
            <p><b>端つながり</b>（9路・13路）は、盤の上の端と下の端、左の端と右の端がつながっています。隅も辺もないので、どの石のまわりも4点です。点線の内側が本当の盤で、外側の薄い部分は反対の端の続きです（薄いところを押しても打てます）。置き石はありません。</p>
            <p><b>ファントム碁</b>（9路。CPU 戦とオンライン）は、相手の石が見えません。相手の石がある点や、自殺手・コウになる点を押すと、審判がわけを知らせ、番は移らないので打ち直します（分かった石は盤に出て、打てない点には×が付きます。相手には知らされません）。</p>
            <p>石が取られたときは、取られた点と数が2人に分かります。2人が続けてパスすると盤を全部見せて、死に石を確かめます（対局再開はできません）。待った・置き石はありません。</p>
            <h3 data-tab="詰碁">詰碁</h3>
            <p>タイトル画面の「詰碁」から遊びます。黒を打って、壁に囲まれた中の死活を解く問題です。「黒先で取る」は白の石を取れる形（白が生きられない形）に、「黒先で生きる」は黒の石が取られない形にします。外側の壁の石は生きていて、取れません。</p>
            <p>最初の手の正解は1つだけです。あとの手は、結果が変わらない手ならどれでも正解です。白は、黒が受けなければならない手で応じます。黒がもう打たなくても決まった形になれば正解です。</p>
            <p>セキは、石が取られないので生きとして数えます。コウの取り合いで答えが変わる問題はありません。「1手戻す」でやり直し、「ヒント」は打つ点を示し、「答え」は決まるまで打って見せます（答えを見た回は、解けた印が付きません）。</p>
            <h3 data-tab="操作">操作</h3>
            <p>点を押すと打ちます。盤が小さく表示されるとき（スマホの13路・19路）は、押すと仮に置かれ、指を動かすと位置を直せます。もう一度押すか「ここに打つ」で打ちます。</p>
            <p>上のボタン：待った（1手戻す。CPU 戦では CPU の手もいっしょに戻します）・棋譜の保存（SGF）・投了・ヒント（電球。おすすめの手を示す）・遊び方。</p>
            <p>終局のあとは、下のボタンの両側の ‹ › で、手順を1手ずつ見返せます（オンラインで途中からつないだときは、つないだ所から）。9路では、見返している間に分かれ目の手も示します。</p>
            <h3 data-tab="操作">持ち時間</h3>
            <p>タイトル画面（オンラインはロビー）で選べます。<strong>切れ負け</strong>（3分・5分・10分）は、持ち時間を使い切ると負けです。<strong>5分+30秒×3</strong>・<strong>10分+30秒×3</strong>は秒読みつきで、持ち時間を使い切ったあとは1手30秒以内に打ちます。30秒を超えると秒読みが1回減り、3回とも使い切ると負けです（「0:28×3」は、今の秒読みの残りと残りの回数）。</p>
            <p>時計は、手番の人の分が減ります。死に石を決めている間は止まります。残り10秒で時計が赤くなり、音で知らせます。CPU 戦では、アプリを閉じている間は時計が止まります（オンラインでは止まりません）。</p>
            <h3 data-tab="設定">置き碁</h3>
            <p>置き石を付けると、黒が先に星へ石を置き、白から打ちます。置き碁のコミはふつう半目です。</p>
            <h3 data-tab="設定">CPU の強さ</h3>
            <p>やさしい・ふつう・つよい の3つ。強いほど多くの手を試して考えます（19路のつよいは、スマホで数秒かかります）。</p>`;
    }

    // ---- 対局の画面 ----

    render() {
        if (!this.controller) return;
        const view = this.controller.getView();
        const prev = this.view;
        this.view = view;
        if (view.phase !== 'play' || !view.myTurn) {
            this.pending = null;
            this.hover = null;
        }
        if (this.pending !== null && view.board[this.pending] !== 0) this.pending = null;
        this.playEvents(view, prev);
        if (prev && !prev.over && view.over) this.recordLocalResult(view);
        // ファントム碁の打つ段階は見えない石があるので、端末の中の対局では積まない（終局のあとに全部を作り直す）
        if (!view.options.phantom || view.phase !== 'play' || this.controller.isOnline) this.review.record(view);
        this.renderPlayers(this.review.apply(view));
        this.renderBoard();
        paintReviewButtons($('#screen-game'), this.reviewStatus());
        this.renderActions(view);
        this.turning.update(view, this.reviewStatus());
        const hiddenColor = this.oneColorNow();
        $('#move-number').textContent = view.moveNumber ? `${view.moveNumber}手` : '';
        const online = Boolean(this.controller?.isOnline);
        $('#resume-play').hidden = Boolean(view.options.phantom);
        // 待った・棋譜の保存・ヒントはローカル対戦だけ（オンラインのコントローラーはゲームの中身を持たない）
        ['#undo', '#sgf', '#hint', '#result-sgf'].forEach(sel => { $(sel).hidden = online; });
        if (hiddenColor) $('#sgf').hidden = true;   // 棋譜には本当の色が書かれる
        if (view.options.phantom) {
            $('#undo').hidden = true;
            if (!view.over) $('#sgf').hidden = true;   // 棋譜には相手の打った点が書かれる
        }
        $('#undo').disabled = !view.canUndo;
        $('#resign').disabled = view.over;
        if (!view.over) this.resultShown = false;
        if (view.over && !$('#result').open && !this.cancelResult && !this.resultShown) {
            this.cancelResult = Motion.afterIdle(() => {
                this.cancelResult = null;
                this.showResult();
            }, RESULT_DELAY_MS);
        }
    }

    // CPU 戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id は対局を始めた時刻（保存に持たせる。続きからでも同じ）から作る。持碁は引き分け
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || !view.result) return;
        if (view.players.filter(p => !p.isCPU).length !== 1) return;
        const winner = view.result.winner;
        const winners = winner === null || winner === undefined ? [0, 1] : [winner];
        recordResult({ game: GAME, id: `${GAME}-${controller.matchId}`, outcome: outcomeFromWinners(winners, view.you, view.players.length) });
    }

    // 終局のあとの見返しの状態（対局中・見返すものがないときは null）
    reviewStatus() {
        return this.view && this.review.status(this.view, !this.controller?.isOnline);
    }

    nameOf(seat) {
        return this.view.players[seat].name;
    }

    renderPlayers(view) {
        const online = Boolean(this.controller?.isOnline);
        const named = online || view.players.some(p => p.isCPU);
        $('#players').classList.toggle('timed', Boolean(view.clock));
        $('#players').innerHTML =[0, 1].map(seat => {
            const color = colorOf(seat);
            const active = !view.over && (view.phase === 'play' ? view.current === seat : !view.agreed[seat]);
            const thinking = view.phase === 'play' && active && (view.pair ? upMember(view, seat).isCPU : view.players[seat].isCPU);
            const won = view.over && view.winner === seat;
            const name = named ? this.nameOf(seat) : COLOR_NAME[color];
            // 時計を出すときは帯が狭いので、コミは省く（タイトル画面と結果に出る）
            // 自分の欄は「あなた」を先に出し、帯に収まるようコミは省く
            const mine = online && view.you === seat;
            const goal = view.options.capture;
            const count = goal ? `取った数 ${view.prisoners[color]}/${goal}` : `アゲハマ ${view.prisoners[color]}`;
            const sub = `${mine ? 'あなた・' : ''}${count}${color === 2 && !goal && !view.clock && !mine ? `・コミ ${view.options.komi}` : ''}`;
            const clock = view.clock ? `<span class="clock" data-clock-seat="${seat}"></span>` : '';
            return `<div class="player ${active ? 'active' : ''} ${thinking ? 'thinking' : ''} ${won ? 'won' : ''}" data-seat="${seat}">
                ${stoneSvg(color)}<span class="who"><span class="name">${view.pair ? this.pairNames(view, seat) : escapeHtml(name)}</span><span class="sub">${sub}</span></span>${clock}</div>`;
        }).join('');
        this.updateClocks();
    }

    // ペア碁の帯の名前：打つ順に2人。次に打つ人に下線
    pairNames(view, side) {
        return view.pair.members[side].map((member, i) => {
            const name = escapeHtml(member.name);
            return !view.over && view.phase === 'play' && i === view.pair.up[side] ? `<span class="up">${name}</span>` : name;
        }).join('・');
    }

    // ---- 持ち時間 ----

    // 時計の数字だけを描き直す。手番の時計は、手番が始まった時刻からの経過を引いて出す
    updateClocks() {
        const v = this.view;
        paintClocks(v, this.controller, this, () => music.play('notify'), v?.moveNumber);
    }

    // 一色碁で、石の色を隠している間か（打つ段階だけ。見返しは終局のあとなので本当の色）
    oneColorNow() {
        return Boolean(this.view?.options.oneColor) && this.view.phase === 'play';
    }

    renderBoard() {
        const v = this.view && this.review.apply(this.view);   // 見返しの間は、過去の局面
        if (!v) return;
        const size = v.size;
        const svg = $('#board');
        const torus = Boolean(v.options.torus);
        const pad = torus ? TORUS_PAD : 0;
        const ext = boardExtent(size);
        const cellPx = svg.getBoundingClientRect().width / (ext + pad * 2);
        this.confirmMode = cellPx > 0 && cellPx < (coarsePointer() ? CONFIRM_CELL_PX : CONFIRM_CELL_PX_MOUSE);
        if (!this.confirmMode) this.pending = null;
        const anim = this.anim;
        this.anim = null;
        const oneColor = this.oneColorNow();
        const shown = (c) => (oneColor ? 1 : c);
        const dead = new Set(v.dead);
        const parts = [this.baseCache?.size === size && this.baseCache.torus === torus ? this.baseCache.svg : this.cacheBase(size, torus)];
        // 地（死に石を決める段階と、数えて終わったあと）
        if (v.owner) {
            const s = 0.34;
            v.owner.forEach((o, sq) => {
                if (!o) return;
                const [x, y] = pointXY(sq, size);
                parts.push(`<rect class="terr-${o}" x="${(x - s / 2).toFixed(2)}" y="${(y - s / 2).toFixed(2)}" width="${s}" height="${s}" stroke-width="0.03"/>`);
            });
        }
        v.board.forEach((c, sq) => {
            if (!c) return;
            const cls = [dead.has(sq) ? 'dead' : '', anim?.sq === sq ? 'drop' : ''].join(' ').trim();
            parts.push(stoneAt(sq, size, shown(c), cls));
            if (torus) parts.push(wrapStones(sq, size, shown(c)));
        });
        if (v.owner) {
            v.dead.forEach(sq => {
                if (!v.board[sq]) return;
                const [x, y] = pointXY(sq, size);
                const d = 0.2;
                parts.push(`<path class="dead-x" d="M${x - d} ${y - d}L${x + d} ${y + d}M${x + d} ${y - d}L${x - d} ${y + d}" stroke-width="0.08"/>`);
            });
        }
        // 取られた石が消えていく
        if (anim?.captured.length) anim.captured.forEach(sq => parts.push(stoneAt(sq, size, shown(anim.capturedColor), 'taken')));
        // 直前の手
        // 2手ずつは、最後に打った手番の石を両方とも示す
        const marks = v.recent ?? [v.lastMove?.sq ?? -1];
        if (!v.owner) marks.forEach(sq => {
            if (sq < 0 || !v.board[sq]) return;
            const [x, y] = pointXY(sq, size);
            parts.push(`<circle class="last" cx="${x}" cy="${y}" r="0.2" stroke-width="0.07"/>`);
        });
        // コウで今は打てない点
        if (v.phase === 'play' && v.ko >= 0) {
            const [x, y] = pointXY(v.ko, size);
            parts.push(`<rect class="ko" x="${x - 0.22}" y="${y - 0.22}" width="0.44" height="0.44" stroke-width="0.07"/>`);
        }
        // ファントム碁：この手番に打てないと分かった点
        if (v.phase === 'play') (v.refused ?? []).forEach(sq => {
            if (v.board[sq]) return;
            const [x, y] = pointXY(sq, size);
            parts.push(`<path class="refused" d="M${x - 0.18} ${y - 0.18}l0.36 0.36m0 -0.36l-0.36 0.36" stroke-width="0.08"/>`);
        });
        // 仮に置いた石と十字の線／マウスの下の薄い石
        if (this.pending !== null) {
            const [x, y] = pointXY(this.pending, size);
            const end = MARGIN + size - 1;
            parts.push(`<path class="cross" d="M${MARGIN} ${y}H${end}M${x} ${MARGIN}V${end}" stroke-width="0.06"/>`);
            parts.push(stoneAt(this.pending, size, shown(v.toPlay), 'ghost'));
        } else if (this.hover !== null && v.board[this.hover] === 0) {
            parts.push(stoneAt(this.hover, size, shown(v.toPlay), 'ghost hover'));
        }
        // 分かれ目の手の前の局面では、よさそうな手を盤に示す
        const turn = this.view.over ? this.turning.markAt(v.moveNumber) : null;
        const hint = turn ? { type: 'move', sq: turn.to } : this.currentHint();
        if (hint?.type === 'move') {
            const [x, y] = pointXY(hint.sq, size);
            parts.push(`<circle class="recommended" cx="${x}" cy="${y}" r="0.44" stroke-width="0.1"/>`);
        }
        svg.setAttribute('viewBox', `${-pad} ${-pad} ${ext + pad * 2} ${ext + pad * 2}`);
        svg.innerHTML = parts.join('');
        svg.classList.toggle('mine', this.canPlay() || v.phase === 'scoring');
        this.renderStatus();
        $('#place').hidden = !this.confirmMode || v.phase !== 'play';
        $('#place').disabled = this.pending === null || !this.canPlay();
    }

    cacheBase(size, torus) {
        this.baseCache = { size, torus, svg: boardBaseSvg(size, torus) };
        return this.baseCache.svg;
    }

    renderStatus() {
        const v = this.review.apply(this.view);
        const el = $('#status');
        const review = this.reviewStatus();
        if (review?.reviewing) {
            const last = v.lastMove;
            el.innerHTML = `<span>${reviewLabel(review)}</span>${last ? `<span class="side">${stoneSvg(colorOf(last.seat))}<b>${moveText(last, v.size)}</b></span>` : ''}`;
            return;
        }
        if (v.phase === 'scoring' || (v.over && v.score)) {
            const s = v.score;
            const head = v.over ? escapeHtml(resultText({ result: v.result })) : scoringGuide(v);
            el.innerHTML = `<span>${head}</span><span class="side">${stoneSvg(1)}<b>${s.black.total}</b></span><span class="side">${stoneSvg(2)}<b>${s.white.total}</b></span>`;
            return;
        }
        if (v.over) {
            el.textContent = resultText({ result: v.result });
            return;
        }
        if (this.pending !== null) {
            el.innerHTML = `<span class="side">${stoneSvg(v.toPlay)}<b>${sqName(this.pending, v.size)}</b></span>`;
            return;
        }
        const last = v.lastMove;
        // ペア碁：次に打つ人
        const next = v.pair ? `<span class="next-name">次：${v.myTurn ? 'あなた' : escapeHtml(upMember(v, v.current).name)}</span>` : '';
        if (!last) {
            if (v.pair && !v.options.handicap) {
                el.innerHTML = next;
                return;
            }
            el.textContent = v.options.handicap ? `置き石 ${v.options.handicap}子` : v.turn ? '最初の手番は1子' : v.options.phantom ? '相手の石は見えません' : '';
            return;
        }
        const color = colorOf(last.seat);
        const what = moveText(last, v.size);
        // パスが1回続いているときは、もう1回で終局になることを添える
        const passNote = v.passes === 1 ? '<span>続けてパスすると終局</span>' : '';
        const leftNote = v.turn?.used ? `<span>${COLOR_NAME[v.toPlay]}はあと${v.turn.left}子</span>` : '';
        el.innerHTML = `<span class="side">${stoneSvg(color)}<b>${what}</b>${last.captured.length ? `<span>${last.captured.length}子取り</span>` : ''}</span>${leftNote}${passNote}${next}`;
    }

    renderActions(view) {
        $('#actions-play').hidden = view.phase !== 'play';
        $('#actions-scoring').hidden = view.phase !== 'scoring';
        $('#actions-end').hidden = !view.over;
        $('#pass').disabled = !this.canPlay();
        $('#pass').classList.toggle('recommended', this.currentHint()?.type === 'pass');
        $('#hint').disabled = !this.canPlay();
        const humanSeats = view.players.filter(p => !p.isCPU).map(p => p.id);
        // オンラインは、自分が確定したら、相手を待つ間は押せない
        const agreed = this.controller?.isOnline ? view.agreed[view.you] : humanSeats.every(s => view.agreed[s]);
        $('#confirm').disabled = view.phase !== 'scoring' || Boolean(agreed);
    }

    // ---- 出来事の演出 ----

    playEvents(view, prev) {
        const fresh = view.events.filter(e => e.seq > this.lastSeq);
        // 待ったで最初まで戻すと events が空になるので 0 に戻す（オンラインは待ったがないので、前の番号を残す）
        this.lastSeq = view.events.at(-1)?.seq ?? (this.controller?.isOnline ? this.lastSeq : 0);
        if (!prev || !fresh.length) return;
        this.playSound(view, prev, fresh);
        const move = fresh.filter(e => e.type === 'move').at(-1);
        if (move && Motion.enabled()) {
            this.anim = { sq: move.sq, captured: move.captured, capturedColor: 3 - colorOf(move.seat) };
            Motion.hold(move.captured.length ? TAKEN_MS : DROP_MS);
        }
        const pass = fresh.filter(e => e.type === 'pass').at(-1);
        // CPU 戦では、CPU のパスだけを知らせる（自分のパスは分かっている）
        const cpuGame = view.players.some(p => p.isCPU);
        if (view.pair) {
            if (pass && view.phase === 'play') this.toast(`${pass.name}はパス`);
        } else if (pass && view.phase === 'play' && (!cpuGame || view.players[pass.seat].isCPU)) this.toast(`${cpuGame ? this.nameOf(pass.seat) : COLOR_NAME[colorOf(pass.seat)]}はパス`);
        if (view.options.phantom) this.phantomNotice(view, fresh);
        const resume = fresh.find(e => e.type === 'resume');
        if (resume) this.toast('対局再開');
        if (confirmCancelled(prev, view)) this.toast('死に石が変わりました。もう一度確定してください');
    }

    // ファントム碁の審判の知らせ：打てなかったわけと、取った・取られた数
    phantomNotice(view, fresh) {
        const bump = fresh.filter(e => e.type === 'bump' && e.seat === view.you).at(-1);
        if (bump) return this.toast(refusalText(bump.reason));
        const taken = fresh.filter(e => e.type === 'move' && e.captured.length).at(-1);
        if (taken && view.phase === 'play') this.toast(taken.seat === view.you ? `相手の石を${taken.captured.length}子取りました` : `${taken.captured.length}子取られました`);
    }

    // 1つの更新に1つの音。人の手は置く・取る、CPU の手のあとに自分の番になったら turn
    playSound(view, prev, fresh) {
        if (view.over && !prev.over) {
            const winner = view.result?.winner;
            const cpuGame = view.players.some(p => p.isCPU);
            if (winner === null || winner === undefined) return music.play('notify');
            return music.play((!cpuGame && !this.controller?.isOnline) || winner === view.you ? 'win' : 'lose');
        }
        if (fresh.some(e => e.type === 'bump' && e.seat === view.you)) return music.play('error');
        const last = fresh.filter(e => e.type === 'move' || e.type === 'pass').at(-1);
        if (last && view.players[last.seat]?.isCPU) return music.play(view.myTurn ? 'turn' : 'notify');
        if (last?.type === 'move') return music.play(last.captured?.length ? 'capture' : 'place');
        if (last) return music.play('notify');
        music.play('select');
    }

    // ---- ヒント ----

    // おすすめの印は読み上げに伝わらないので、文でも知らせる（画面には出さない）
    sayHint(text) {
        const el = $('#hint-say');
        el.textContent = `おすすめ：${text}`;
        clearTimeout(this.sayTimer);
        this.sayTimer = setTimeout(() => { el.textContent = ''; }, 4000);
    }

    showHint() {
        if (!this.canPlay() || this.controller?.isOnline) return;
        const command = suggest(this.controller.game, this.controller.game.actors()[0]);
        if (!command) return;
        music.play('select');
        this.hint = { at: this.controller.game.commands.length, command };
        if (command.type === 'move' && this.confirmMode) this.pending = command.sq;
        if (command.type === 'move') this.sayHint(sqName(command.sq, this.view.size));
        if (command.type === 'pass') this.toast('おすすめ：パス');
        this.renderBoard();
        this.renderActions(this.view);
    }

    // 今のおすすめの手（盤面が進んだら消す）
    currentHint() {
        if (this.hint && (this.controller?.isOnline || this.hint.at !== this.controller?.game.commands.length || !this.canPlay())) this.hint = null;
        return this.hint?.command ?? null;
    }

    // ---- 終局のあとの見返し ----

    // delta 手進む（負なら戻る）。盤などの表示だけを変え、音や演出は出し直さない
    stepReview(delta) {
        const controller = this.controller;
        if (!controller || !this.view?.over) return;
        this.review.step(delta, this.reviewFill());
        // 見返し始めたら、結果の窓はあとから出さない
        this.cancelResult?.();
        this.cancelResult = null;
        this.resultShown = true;
        this.render();
    }

    // 「続きから」の対局の、はじめの方の局面を作り直す（端末の中の対局だけ）
    reviewFill() {
        const controller = this.controller;
        return !controller || controller.isOnline ? null : () => replayViews(Game, controller.game.persist(), game => createGameView(game, null, { reveal: true }));
    }

    // ---- ダイアログ ----

    showResult() {
        const v = this.view;
        if (!v || !v.over) return;
        this.resultShown = true;
        const r = v.result;
        const online = Boolean(this.controller?.isOnline);
        const twoPlayers = !online && v.players.every(p => !p.isCPU);
        const title = r.winner === null ? (r.reason === 'passes' ? '引き分け' : '持碁')
            // 観戦の人（you がない）には、どちらの組でもないので組の名前を出す
            : v.pair ? (v.you === null ? `${this.nameOf(r.winner)}の勝ち` : r.winner === v.you ? 'あなたの組の勝ち' : '相手の組の勝ち')
            : twoPlayers ? `${COLOR_NAME[colorOf(r.winner)]}の勝ち`
                : r.winner === v.you ? 'あなたの勝ち' : `${online ? this.nameOf(r.winner) : 'CPU '}の勝ち`;
        $('#result-title').textContent = title;
        $('#result-sub').textContent = resultText({ result: r });
        if (r.score) {
            const { black, white } = r.score;
            const cell = (text, cls = 'v') => `<span class="${cls}">${text}</span>`;
            $('#result-score').innerHTML = [
                '<span></span>', cell('地', 'h'), cell('アゲハマ', 'h'), cell('コミ', 'h'), cell('計', 'h'),
                stoneSvg(1), cell(black.territory), cell(black.prisoners), cell('-'), cell(black.total, 'v total'),
                stoneSvg(2), cell(white.territory), cell(white.prisoners), cell(white.komi), cell(white.total, 'v total')
            ].join('');
            $('#result-score').hidden = false;
        } else {
            $('#result-score').hidden = true;
        }
        $('#result').showModal();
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
