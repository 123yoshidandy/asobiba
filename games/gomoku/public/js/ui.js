/**
 * 画面（タイトル・対局・終わり・棋譜・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * - 盤は1枚の SVG。押した位置から一番近い交点を求める
 * - マスが小さいとき（スマホの15路）は、押すと仮に置き（線の十字で位置を示す）、もう一度押すか「ここに打つ」で打つ。
 *   指を動かすと仮の石も動く。マスが大きいとき（10路、PC）は、押した点にすぐ打つ。マウスでは、打つ前に薄い石で位置を示す
 * - 直前の手に金の輪、五連には金の線を引く
 * - 遊び方（ふつう・消える石）はタイトル画面とロビーで選ぶ（ルールが変わるので記録に入る）。消える石では、次に消える石を薄くして点線の輪で示す
 * - 目隠し：石を描かず、直前の手の点だけを金の四角で示す（前の版の「目隠し」）。終わったら石を見せる。表示だけの設定で、オンラインでも使える
 * - 持ち時間があるときは、対局者の帯の右に残りの時間を出す。時計の数字だけを短い間隔で描き直す（残り10秒で色を変え、知らせの音を1回鳴らす）
 *   CPU 戦では、アプリが隠れている間は時計を止める。オンラインでは止めず、相手の時計が0になったらサーバーに確かめてもらう（ping）
 * - CPU 戦が終わったら、ログインしている人の記録に結果を送る（オンラインはサーバーが記録する）
 */

import { SIZES, COLOR_NAME, sqName, HOLE, FIELDS, landingPoint, FOUL_NAME } from './rules.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { normalizeLevel, suggest } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl, GAME } from './online-config.js';
import Game, { resultText, PLAYERS, TRIO_PLAYERS, CLOCK_PRESETS, VARIANTS, VANISH_LIMIT, VANISH_MAX_MOVES, renjuConflict, orderConflict, ROLE_NAME } from './game.js';
import { ORDER_SIZE } from './order.js';
import { createSeed } from './random.js';
import { createGameView, blockedReason } from './game-view.js';
import { createReview, replayViews, paintReviewButtons, reviewStepOf, reviewLabel } from './review-kit.js';
import { createTurningView } from './turning-feed.js';
import { paintClocks } from './clock-ui.js';
import * as Motion from './motion/motion.js';
import { symbolsSvg, stoneSvg, boardBaseSvg, boardExtent, pointXY, stoneAt, MARGIN } from './art.js';
import { pic } from './help-pictures.js';
import { CARDS, CARD_FROM, cardCommand, cardTargets, previewBoard } from './special.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';
import { recordText } from './notation.js';
import { showRecordCopy } from './record-copy.js';

mountLevelNote(globalThis.document?.querySelector?.('#cpu-level'));

const SETTINGS_KEY = 'gomoku.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const RESULT_DELAY_MS = 900;
const DROP_MS = 180;      // 石を打つ動き（CSS の drop と合わせる）
const CONFIRM_CELL_PX = 30;      // 交点の間がこれより狭いと、仮置きしてから打つ（指で押すとき）
const CONFIRM_CELL_PX_MOUSE = 18;
const CLOCK_TICK_MS = 100;
const CLOCK_OPTIONS = Object.entries(CLOCK_PRESETS).map(([value, preset]) => ({ value, label: preset.label }));
const SWAP_OPTIONS = [{ value: 'off', label: 'なし' }, { value: 'on', label: 'あり' }];
const VARIANT_OPTIONS = Object.entries(VARIANTS).map(([value, v]) => ({ value, label: v.label }));
// 結果などに添える遊び方の名前（ふつうは添えない）
const variantSuffix = (variant) => (variant && variant !== 'standard' ? `・${VARIANTS[variant].name}` : '');

// 盤の形の名前（ふつうは添えない）
const fieldSuffix = (field) => (field && field !== 'plain' ? `・${FIELDS[field].name}` : '');
const trioSuffix = (view) => (view.trio ? '・3人' : '');
// 3人のときに、2人の決まりで選べないものを、始めるときの値に置き換える（保存した選びは変えず、2人に戻すと元どおり）
function effectiveSettings(settings) {
    if (!settings.trio) {
        const variant = (settings.variant === 'special' && specialBlockers(settings).length)
            || (settings.variant === 'renju' && renjuConflict(settings))
            || (settings.variant === 'order' && orderConflict({ ...settings, coop: settings.mode === 'coop' })) ? 'standard' : settings.variant;
        return { ...settings, variant, color: settings.color === 3 ? 0 : settings.color };
    }
    return { ...settings, mode: settings.mode === 'coop' ? 'cpu' : settings.mode, variant: ['misere', 'special', 'renju', 'caro', 'order'].includes(settings.variant) ? 'standard' : settings.variant, swap: false, clock: 'none' };
}

// 特別な手と一緒に選べないもの（選んでいれば名前を返す）
const specialBlockers = ({ mode, swap, field, blind, trio }) => [
    trio && '3人', mode === 'coop' && '協力', swap && 'スワップ', field === 'gravity' && '重力の盤', blind && '目隠し'
].filter(Boolean);

// 端がつながる盤の印：盤の外へ続く点線
function wrapMarks(size) {
    const ext = boardExtent(size);
    const end = MARGIN + size - 1;
    let d = '';
    for (let i = 0; i < size; i++) {
        const v = MARGIN + i;
        d += `M0 ${v}H${MARGIN}M${end} ${v}H${ext}M${v} 0V${MARGIN}M${v} ${end}V${ext}`;
    }
    return `<path class="wrap-lines" d="${d}" stroke-width="0.07" stroke-dasharray="0.16 0.12"/>`;
}

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const coarsePointer = () => window.matchMedia?.('(pointer: coarse)').matches;

function loadSettings(key = SETTINGS_KEY) {
    const defaults = { mode: 'cpu', size: 15, level: 'normal', color: 1, blind: false, clock: 'none', variant: 'standard', swap: false, field: 'plain', trio: false };
    try {
        const saved = loadJson(key, {});
        return {
            mode: ['cpu', 'two', 'coop'].includes(saved.mode) ? saved.mode : defaults.mode,
            size: SIZES.includes(saved.size) ? saved.size : defaults.size,
            level: normalizeLevel(saved.level ?? defaults.level),
            color: [0, 1, 2, 3].includes(saved.color) ? saved.color : defaults.color,
            trio: saved.trio === true,
            blind: typeof saved.blind === 'boolean' ? saved.blind : defaults.blind,
            clock: Object.hasOwn(CLOCK_PRESETS, saved.clock) ? saved.clock : defaults.clock,
            variant: Object.hasOwn(VARIANTS, saved.variant) ? saved.variant : defaults.variant,
            field: Object.hasOwn(FIELDS, saved.field) && !(saved.field === 'gravity' && saved.variant === 'vanish') ? saved.field : defaults.field,
            swap: typeof saved.swap === 'boolean' ? saved.swap : defaults.swap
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
        this.review = createReview({ fields: ['board', 'lastMove', 'moveNumber', 'colors', 'vanishNext', 'result', 'swapped', 'special'], plyOf: view => view.moveNumber });
        // 分かれ目（終局のあとの見返し）
        this.turning = createTurningView({
            review: this.review,
            root: () => $('#screen-game'),
            fill: () => this.reviewFill(),
            step: (delta) => this.stepReview(delta),
            render: () => this.render()
        });
        this.anim = null;          // 置いた石の演出 { sq }
        this.pending = null;       // 仮に置いた点
        this.card = null;          // 特別な手を選んでいる途中 { picks }
        this.symbol = 1;           // 秩序と混沌で、次に置く石の色
        this.hover = null;         // マウスの下の点
        this.press = null;         // 押している間の { sq, pointerId, hadPending, moved }
        this.confirmMode = false;
        this.cancelResult = null;
        this.resultShown = false;
        this.clockTimer = null;
        this.lowWarned = null;    // 残り10秒の音を鳴らした手番（同じ手番では1回だけ）
        this.lastFlagPing = 0;
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: '五目並べ',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 500,
            minPlayers: PLAYERS,
            maxPlayers: TRIO_PLAYERS,
            settings: [
                { key: 'count', label: '人数（3人は、協力・逆ルール・スワップ・持ち時間なし）', options: [{ value: '2', label: '2人' }, { value: '3', label: '3人' }] },
                { key: 'team', label: '対戦の形', options: [{ value: 'versus', label: 'ふたりで対戦' }, { value: 'coop', label: '協力して CPU と' }] },
                { key: 'first', label: '協力の先手', options: [{ value: 'random', label: 'おまかせ' }, { value: 'team', label: 'ふたり' }, { value: 'cpu', label: 'CPU' }] },
                { key: 'size', label: '盤の大きさ', options: [{ value: '15', label: '15路' }, { value: '10', label: '10路' }] },
                { key: 'clock', label: '持ち時間', options: CLOCK_OPTIONS },
                { key: 'variant', label: '遊び方', options: VARIANT_OPTIONS },
                { key: 'field', label: '盤の形', options: Object.entries(FIELDS).map(([value, f]) => ({ value, label: f.label })) },
                { key: 'swap', label: 'スワップ', options: SWAP_OPTIONS },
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
        // ロビーの人数の表示と「CPU を追加」は、部屋の設定に合わせる（サーバーの maxPlayersFor と同じ）
        Object.defineProperty(this.online, 'maxPlayers', {
            get: () => {
                const settings = this.online.controller?.lobby?.settings ?? {};
                return settings.count === '3' ? TRIO_PLAYERS : PLAYERS;
            }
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
        this.card = null;
        this.symbol = 1;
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

    // オンライン対戦は、確かめてから部屋を出る（対戦では、自分で出たら負け）
    goHome() {
        if (this.controller?.isOnline) return this.online.confirmLeave();
        this.showTitle();
    }

    // 新しい対局。シードは黒の席を決めるのと、記録の名前に使う。「おまかせ」はシードで先手を決める
    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const settings = effectiveSettings(this.settings);
        const { mode, level, color, size, trio } = settings;
        const clock = CLOCK_PRESETS[settings.clock]?.clock ?? null;
        const seed = createSeed();
        const cpu = { name: 'CPU', isCPU: true, cpuLevel: level };
        const order = settings.variant === 'order';
        const players = mode === 'two'
            ? (order ? ['秩序', '混沌'] : ['黒', '白']).map(name => ({ name, isCPU: false }))
            : mode === 'coop'
                ? [{ name: currentUser() || 'ひとりめ', isCPU: false }, { name: 'ふたりめ', isCPU: false }, cpu]
                : [{ name: currentUser() || 'あなた', isCPU: false }, cpu];
        if (trio) players.splice(0, players.length, ...(mode === 'two'
            ? [{ name: '黒', isCPU: false }, { name: '白', isCPU: false }, { name: '赤', isCPU: false }]
            : [{ name: currentUser() || 'あなた', isCPU: false }, { ...cpu, name: 'CPU1' }, { ...cpu, name: 'CPU2' }]));
        const variant = settings.variant;
        const options = { size: order ? ORDER_SIZE : size, seed, ...(clock ? { clock } : {}), ...(variant !== 'standard' ? { variant } : {}), ...(settings.field !== 'plain' ? { field: settings.field } : {}), ...(settings.swap ? { swap: true } : {}), ...(trio ? { trio: true } : {}) };
        if (mode === 'coop') options.coop = true;
        if (mode === 'two') options.black = 0;
        else if (color === 1) options.black = 0;
        else if (color === 2) options.black = trio ? 2 : 1;     // 自分（席0）が白になる黒の席
        else if (color === 3) options.black = 1;                // 赤（3番手）
        this.startGame({ players, options });
    }

    // 結果の「もう一度」：終わった対局を始めたときの設定で始める（タイトルの選びは変えない）
    playAgain() {
        if (!loadStartSettings(START_KEY)) return this.newGame();
        const chosen = this.settings;
        this.settings = { ...chosen, ...loadSettings(START_KEY), blind: chosen.blind };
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
            saveSettings(this.settings);
            music.play('select');
            this.renderSetup();
        });
        pick('#mode', 'mode');
        pick('#count', 'trio', (v) => v === '3');
        pick('#size', 'size', Number);
        pick('#cpu-level', 'level');
        pick('#color', 'color', Number);
        const toggle = (selector, key) => $(selector).addEventListener('click', (event) => {
            if (!event.target.closest('button')) return;
            this.settings[key] = !this.settings[key];
            saveSettings(this.settings);
            music.play('select');
            this.renderSetup();
        });
        toggle('#blind', 'blind');
        pick('#clock', 'clock');
        pick('#variant', 'variant');
        pick('#field', 'field');
        toggle('#swap', 'swap');
        $('#swap-now').addEventListener('click', () => this.swapNow());
        $('#stone-pick').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-value]');
            if (!button) return;
            this.symbol = Number(button.dataset.value);
            music.play('select');
            this.renderBoard();
        });
        $('#card-use').addEventListener('click', () => this.toggleCard());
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
        $('#home').addEventListener('click', () => this.goHome());
        $('#undo').addEventListener('click', () => this.undo());
        $('#hint').addEventListener('click', () => this.showHint());
        $('#open-log').addEventListener('click', () => {
            this.renderLog();
            $('#log-dialog').showModal();
        });
        $('#blind-toggle').addEventListener('click', () => {
            this.settings.blind = !this.settings.blind;
            saveSettings(this.settings);
            music.play('select');
            this.renderBoard();
        });
        $('#resign').addEventListener('click', () => {
            // 2人で1台のときは、手番の側の投了になるので、どちらかを出す
            $('#resign-title').textContent = !this.controller?.isOnline && this.view?.twoPlayers ? `${this.roleOrColor(this.view.toPlay)}が投了しますか？` : '投了しますか？';
            $('#resign-confirm').showModal();
        });
        $('#resign-yes').addEventListener('click', () => {
            $('#resign-confirm').close();
            this.controller?.send({ type: 'resign' });
        });
        $('#place').addEventListener('click', () => {
            if (this.pending !== null) this.place(this.pending);
        });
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
        const ext = boardExtent(v.size);
        const x = (event.clientX - rect.left) / rect.width * ext - MARGIN;
        const y = (event.clientY - rect.top) / rect.height * ext - MARGIN;
        const c = Math.round(x);
        const r = Math.round(y);
        if (c < 0 || r < 0 || c >= v.size || r >= v.size || Math.abs(x - c) > 0.62 || Math.abs(y - r) > 0.62) return null;
        // 重力：列のどこを押しても、落ちる点を指す
        if (v.field === 'gravity') return landingPoint(v.board, v.size, c) ?? r * v.size + c;
        return r * v.size + c;
    }

    canPlay() {
        const v = this.view;
        return !!v && v.phase === 'play' && v.myTurn && !v.thinking;
    }

    // 目隠しで、石を見せないか（終わったら見せる）
    hidden() {
        // 特別な手は、取る石・動かす石を選ぶので、石を隠さない
        return this.settings.blind && !this.view?.over && !this.view?.special;
    }

    // 仮置き・影を出せる点（穴はいつも見えるので出さない。目隠しでは、石のある点にも出す）
    canAim(sq) {
        if (this.card) return this.cardPoints().includes(sq);
        const c = this.view.board[sq];
        // 連珠の禁じ手の点には仮置きしない（目隠しでは、打つときに知らせる）
        return (c === 0 && (this.hidden() || !this.view.forbidden?.some(f => f.sq === sq))) || (this.hidden() && c !== HOLE);
    }

    bindBoard() {
        const board = $('#board');
        board.addEventListener('pointerdown', (event) => {
            const v = this.view;
            if (!v || event.button > 0 || !this.canPlay()) return;
            const sq = this.pointAt(event);
            this.press = { sq, pointerId: event.pointerId, hadPending: this.pending, moved: false };
            try { board.setPointerCapture(event.pointerId); } catch { /* 取れなくても動く */ }
            // 目隠しでは、石のある点にも仮置きできる（どこに石があるかは見えないので、打つときに知らせる）
            if (this.confirmMode && sq !== null && this.canAim(sq) && sq !== this.pending) {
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
            if (press && press.pointerId === event.pointerId) {
                if (sq !== press.sq) press.moved = true;
                if (this.confirmMode && sq !== null && this.canAim(sq) && sq !== this.pending) {
                    this.pending = sq;
                    this.renderBoard();
                }
                return;
            }
            if (event.pointerType === 'mouse') {
                const hover = this.canPlay() && sq !== null && this.canAim(sq) ? sq : null;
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
            if (this.confirmMode) {
                // 仮に置けない点を押したら、わけを知らせる（仮に置いた石は残す）
                if (!this.canAim(sq)) {
                    if (sq === press.sq && this.canPlay()) this.refuse(sq);
                    return;
                }
                // 仮に置いた点を、動かさずにもう一度押したら打つ
                if (!press.moved && press.hadPending === sq && sq === press.sq) this.place(sq);
                return;
            }
            if (sq === press.sq) this.place(sq);
        };
        board.addEventListener('pointerup', (event) => end(event, false));
        board.addEventListener('pointercancel', (event) => end(event, true));
    }

    refuse(sq) {
        music.play('error');
        this.toast(this.card ? `そこは選べません（${this.cardStep()}）` : blockedReason(this.view, sq));
    }

    // ---- 特別な手 ----

    myCard() {
        return this.view.special.cards[this.view.current];
    }

    cardStep() {
        return CARDS[this.myCard()].steps[this.card.picks.length];
    }

    cardPoints() {
        const v = this.view;
        return cardTargets(v.board, v.size, v.toPlay, this.myCard(), this.card.picks, { wrap: v.field === 'torus' });
    }

    toggleCard() {
        if (!this.canPlay() || !this.view.special?.usable) return;
        this.card = this.card ? null : { picks: [] };
        this.pending = null;
        this.hover = null;
        this.hint = null;
        music.play(this.card ? 'select' : 'cancel');
        if (this.card) this.toast(CARDS[this.myCard()].desc);
        this.renderBoard();
    }

    pickCard(sq) {
        this.pending = null;
        this.hover = null;
        if (!this.cardPoints().includes(sq)) {
            this.refuse(sq);
            this.renderBoard();
            return;
        }
        const card = this.myCard();
        this.card.picks.push(sq);
        if (this.card.picks.length < CARDS[card].steps.length) {
            music.play('select');
            this.renderBoard();
            return;
        }
        const command = cardCommand(card, this.card.picks);
        this.card = null;
        this.controller?.send(command);
    }

    place(sq) {
        const v = this.view;
        if (!this.canPlay() || sq === null) return;
        if (this.card) return this.pickCard(sq);
        if (v.board[sq] !== 0 || v.forbidden?.some(f => f.sq === sq)) {
            this.refuse(sq);
            this.pending = null;
            this.renderBoard();
            return;
        }
        this.pending = null;
        this.hover = null;
        this.controller?.send(v.variant === 'order' ? { type: 'move', sq, stone: this.symbol } : { type: 'move', sq });
    }

    // 色の呼び方（秩序と混沌では、席の色は役の名前）
    roleOrColor(color) {
        return this.view.variant === 'order' ? ROLE_NAME[color] : COLOR_NAME[color];
    }

    // 次に置く石の色
    stoneToPlace(view) {
        return view.variant === 'order' ? this.symbol : view.toPlay;
    }

    // 色を入れ替える（スワップ）
    swapNow() {
        if (!this.canPlay() || !this.view.canSwap) return;
        this.pending = null;
        this.hint = null;
        this.controller?.send({ type: 'swap' });
    }

    undo() {
        if (!this.controller?.undo()) return;
        music.play('cancel');
        this.pending = null;
        this.card = null;
        this.cancelResult?.();
        this.cancelResult = null;
        $('#result').close();
    }

    // ---- タイトル・遊び方 ----

    renderSetup() {
        const effective = effectiveSettings(this.settings);
        const { mode, size, level, color, blind, clock, variant, swap, trio } = effective;
        if (!$('#clock').children.length) {
            $('#clock').innerHTML = CLOCK_OPTIONS.map(o => `<button type="button" role="radio" data-value="${o.value}">${o.label}</button>`).join('');
        }
        const mark = (selector, value) => document.querySelectorAll(`${selector} button`).forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === String(value))));
        mark('#mode', mode);
        mark('#count', trio ? 3 : 2);
        mark('#size', size);
        mark('#cpu-level', level);
        mark('#color', color);
        $('#blind button').setAttribute('aria-checked', String(blind));
        mark('#clock', clock);
        mark('#variant', variant);
        $('#swap button').setAttribute('aria-checked', String(swap));
        const { field } = effective;
        mark('#field', field);
        // 3人で使えない決まりは選べないようにして、理由を出す
        const off = (selector) => document.querySelectorAll(selector).forEach(b => { b.disabled = trio; });
        off('#mode button[data-value="coop"], #variant button[data-value="misere"], #variant button[data-value="caro"], #swap button, #clock button');
        // 連珠は15路のふつうの盤の2人だけ。選べないときは理由を出し、選んでいる間はほかを押せなくする
        const renju = variant === 'renju';
        const renjuWhy = renjuConflict(effective);
        document.querySelector('#variant button[data-value="renju"]').disabled = !renju && Boolean(renjuWhy);
        document.querySelector('#size button[data-value="10"]').disabled = renju;
        document.querySelectorAll('#field button:not([data-value="plain"])').forEach(b => { b.disabled = renju; });
        const renjuNote = $('#renju-note');
        renjuNote.hidden = !renju && !renjuWhy;
        renjuNote.textContent = renju ? '連珠は15路・ふつうの盤・2人の決まりです' : `「連珠」は選べません：${renjuWhy}`;
        $('#trio-note').hidden = !trio;
        document.querySelector('#color button[data-value="3"]').hidden = !trio;
        document.querySelector('#mode button[data-value="two"]').textContent = trio ? '3人で対戦' : '2人で対戦';
        // 重力と消える石は組み合わせない
        document.querySelector('#variant button[data-value="vanish"]').disabled = field === 'gravity';
        document.querySelector('#field button[data-value="gravity"]').disabled = variant === 'vanish' || variant === 'special';
        // 特別な手と一緒に選べないものは、押せなくして理由を出す
        const special = variant === 'special';
        const blockers = specialBlockers(effective);
        document.querySelector('#variant button[data-value="special"]').disabled = !special && blockers.length > 0;
        if (special) document.querySelectorAll('#mode button[data-value="coop"], #count button[data-value="3"], #swap button, #blind button').forEach(b => { b.disabled = true; });
        else {
            document.querySelectorAll('#count button[data-value="3"], #blind button').forEach(b => { b.disabled = renju && b.closest('#count') !== null; });
            if (!trio) document.querySelectorAll('#mode button[data-value="coop"], #swap button').forEach(b => { b.disabled = false; });
        }
        const note = $('#special-note');
        note.hidden = !special && !blockers.length;
        note.textContent = special
            ? '特別な手では、3人・協力・スワップ・重力・目隠しは使えません（札は1人1枚で、石が見えて浮かないことが必要なため）'
            : `「特別な手」は、${blockers.join('・')}を外すと選べます`;
        // 秩序と混沌：6×6 のふつうの盤の2人だけ。色は役になる
        const order = variant === 'order';
        const orderWhy = orderConflict({ ...effective, coop: mode === 'coop' });
        document.querySelector('#variant button[data-value="order"]').disabled = !order && Boolean(orderWhy);
        document.querySelector('#size button[data-value="15"]').disabled = order;
        if (order) document.querySelectorAll('#size button, #field button:not([data-value="plain"]), #mode button[data-value="coop"], #count button[data-value="3"], #swap button').forEach(b => { b.disabled = true; });
        const orderNote = $('#order-note');
        orderNote.hidden = !order && !orderWhy;
        orderNote.textContent = order ? '秩序と混沌は、6×6・ふつうの盤・2人の決まりです' : `「秩序と混沌」は選べません：${orderWhy}`;
        for (const [value, plain, role] of [[1, '黒（先手）', '秩序（先手）'], [2, '白', '混沌（後手）']]) {
            const button = document.querySelector(`#color button[data-value="${value}"]`);
            button.querySelector('.color-label').textContent = order ? role : plain;
            button.querySelector('.stone').style.display = order ? 'none' : '';
        }
        $('#variant-desc').textContent = [VARIANTS[variant].desc, FIELDS[field].desc].filter(Boolean).join('。');
        document.querySelectorAll('.cpu-only').forEach(el => el.classList.toggle('off', mode === 'two'));
    }

    // 9路ほどの盤の一角に、黒が斜めに4つ並べ、白が止めにかかる絵
    renderTitleArt() {
        const size = 9;
        const ext = boardExtent(size);
        const at = (r, c) => r * size + c;
        const stones = [[at(2, 2), 1], [at(3, 3), 1], [at(4, 4), 1], [at(5, 5), 1], [at(6, 6), 2], [at(3, 5), 2], [at(4, 3), 2], [at(5, 4), 1], [at(2, 6), 2]];
        const art = $('#title-art');
        const [x, y] = pointXY(at(1, 1), size);
        art.setAttribute('viewBox', `0 0 ${ext} ${ext}`);
        art.innerHTML = boardBaseSvg(size) + stones.map(([sq, c]) => stoneAt(sq, size, c)).join('')
            + `<circle cx="${x}" cy="${y}" r="0.42" fill="none" stroke="#ffd257" stroke-width="0.09" stroke-dasharray="0.18 0.12"/>`;
    }

    renderHelp() {
        $('#help-body').innerHTML = `
            <h3>目的</h3>
            <p>黒と白が交互に、盤の線の交わる点に石を1つずつ置きます。縦・横・斜めのどれかに、自分の石を<strong>5つ以上</strong>並べたら勝ちです。黒が先に置きます。</p>
            ${pic('win')}
            <p>置いた石は動かさず、取ることもありません。6つ以上（長連）でも勝ちです。禁じ手はありません（自由ルール）。盤が埋まったら引き分け。投了（旗のボタン）もできます。</p>
            <h3>こつ</h3>
            <p>両端の空いた3つ（<strong>活三</strong>）は、次に両端の空いた4つ（止められない四）になります。相手の活三は、すぐ端を止めましょう。四と三、三と三を同時に作ると、相手は止めきれません。</p>
            ${pic('three')}
            ${pic('block')}
            ${pic('double')}
            <h3>操作</h3>
            <p>点を押すと置きます。盤が小さく表示されるとき（スマホの15路）は、押すと仮に置かれ、指を動かすと位置を直せます。もう一度押すか「ここに打つ」で置きます。直前の手には金の輪が付きます。</p>
            <p>上のボタン：待った（1手戻す。CPU 戦では CPU の手もいっしょに戻します）・棋譜・目隠し・投了・ヒント（おすすめの手を黄色の輪で示す）・サウンド・遊び方。</p>
            <p>終局のあとは、下のボタンの両側の ‹ › で、手順を1手ずつ見返せます（オンラインで途中からつないだときは、つないだ所から）。見返している間は、勝ち負けを分けた手（分かれ目）も示します（変わった遊び方の一部を除く）。</p>
            <p>結果の窓の「棋譜をコピー」で、打った点の並びを文字でコピーできます（ふつう・連珠・カロ・逆ルールの、ふつうの盤の2人の対局）。</p>
            <h3 data-tab="3人">3人で打つ</h3>
            <p>タイトル画面の「人数」（オンラインはロビー）で「3人」を選ぶと、<strong>黒・白・赤</strong>（赤は白い輪の印つき）の3色で、黒 → 白 → 赤 の順に置きます。<strong>最初に5つ以上並べた人の勝ち</strong>です。盤が埋まったら引き分けです。</p>
            <p>すぐ次の人があと1手で勝てるとき、止められるのは自分だけのことがあります。<strong>止めなくても、反則にはならず、何も起きません</strong>（そのまま次の人の番になります）。</p>
            <p>CPU との対局は、あなたと CPU 2人です。「3人で対戦」は、1台を回して打ちます。ふたりで協力・逆ルール・スワップ・持ち時間・投了は2人の決まりなので使えません（消える石・盤の形・目隠しは使えます）。オンラインは部屋に3人（CPU も可）そろえて始め、抜けた人の席は CPU が引き継いで、残りで続けます。</p>
            <h3>盤の形</h3>
            <p>タイトル画面（オンラインはロビー）で、盤の形を選べます。<b>端がつながる</b>は、上と下、左と右の端がつながり、並びは端をまたいで数えます（盤のまわりの点線が目印）。<b>重力</b>は、列のどこを押しても、石がいちばん下の空きに落ちます（消える石とは組み合わせません）。<b>穴あき</b>は、黒い四角の穴に石を置けず、並びもそこで切れます。穴は対局ごとに点対称に開きます。</p>
            <h3>目隠し</h3>
            <p>石を見せずに、どこに置いたかを覚えて打ちます。直前の手の点だけが金の四角で示されます。石のある点に置こうとすると知らせます。終わると石が見えます。タイトル画面と、対局中の目のボタンで切り替えられます。</p>
            <h3 data-tab="消える石">遊び方：消える石</h3>
            <p>タイトル画面（オンラインはロビー）で「消える石」を選ぶと、盤に置ける自分の石が<strong>${VANISH_LIMIT}つまで</strong>になります。${VANISH_LIMIT + 1}つ目を置くと、自分の<strong>いちばん古い石が消えて</strong>から置かれます。消えた石は並びに数えません。</p>
            <p>次に消える石は薄く、点線の輪で示します（相手の分も）。その点には置けません。古い石で止めた相手の三・四は、やがて息を吹き返します。盤は埋まらないので、${VANISH_MAX_MOVES}手で引き分けです。CPU とも遊べます。</p>
            ${pic('vanish')}
            <h3 data-tab="逆ルール">遊び方：逆ルール</h3>
            <p>タイトル画面（オンラインはロビー）で「逆ルール」を選ぶと、<strong>5つ以上並べた人の負け</strong>になります（相手の勝ち）。盤が埋まったら引き分けです。</p>
            <p>5つになる点には置きたくないので、自分の石を長く並べないように置きます。相手が置けば五連になる点は、自分だけが置ける「予備の手」です。置ける点がなくなった人が、最後に五連を作らされます。逆ルールのときは、禁じ手の設定はありません（もともと禁じ手はなく、6つ以上も負けです）。CPU とも遊べます。</p>
            <h3 data-tab="特別な手">遊び方：特別な手</h3>
            <p>タイトル画面（オンラインはロビー）で「特別な手」を選ぶと、始まるときに<strong>札が1人1枚</strong>配られます。札は名前の下に出て、相手にも見えます。<strong>1局に1度だけ</strong>、自分の番に下の「特別な手」を押して使います（${CARD_FROM + 1}手目から）。使わなければ、ふつうの五目並べです。</p>
            <ul>${Object.values(CARDS).map(c => `<li><strong>${c.name}</strong>：${c.desc}</li>`).join('')}</ul>
            <p>札を使う番に置いた石・動かした石では、<strong>四（次に五になる形）を作れません</strong>。活三は合わせて1つまでです（使ってすぐ勝ちが決まらないように）。「取り除く」は、取り除いた点にはその番は置けません。「石を動かす」は、動かした元の点には置けません。</p>
            <p>3人・協力・スワップ・重力の盤・目隠しとは一緒に選べません。待ったは、札を使った番もまるごと戻します。</p>
            <h3 data-tab="連珠">遊び方：連珠</h3>
            <p>タイトル画面（オンラインはロビー）で「連珠」を選ぶと、先手の有利を抑えるため、<strong>黒にだけ禁じ手</strong>があります。黒の番には、打てない点に<strong>✕</strong>が出ます。</p>
            ${pic('renju')}
            <p><strong>三々</strong>（活三が同時に2つ）・<strong>四々</strong>（四が同時に2つ）・<strong>長連</strong>（6つ以上）が禁じ手です。ちょうど5つになる手は、禁じ手の形があっても打てて勝ちです。次の手が禁じ手で打てない三は、三と数えません。白に禁じ手はなく、6つ以上でも勝ちです。白は、黒が禁じ手の点でしか止められない形を作れば勝てます。15路のふつうの盤の2人で遊びます。</p>
            <h3 data-tab="カロ">遊び方：カロ</h3>
            <p>タイトル画面（オンラインはロビー）で「カロ」を選びます。ベトナムで親しまれている五目並べです。<strong>5つ並べても、両端を相手の石で止められていたら勝ちになりません</strong>（黒も白も同じ）。片端だけが止められた五と、<strong>6つ以上の並び</strong>は勝ちです。盤の端や穴は、止めた数に入れません。</p>
            ${pic('caro')}
            <p>相手の四は、片側を止めておけば、もう片側に先の石があるだけで勝ちを防げることがあります。CPU とも遊べます。禁じ手はありません。3人では使えません。</p>
            <h3 data-tab="秩序と混沌">遊び方：秩序と混沌</h3>
            <p>タイトル画面（オンラインはロビー）で「秩序と混沌」を選びます。<strong>6×6</strong>の盤で、2人は役が違います。<strong>秩序</strong>（先手）も<strong>混沌</strong>（後手）も、番が来たら<strong>黒か白の好きな石</strong>を1つ置きます（盤の下で色を選びます）。</p>
            <p>縦・横・斜めのどれかに、<strong>同じ色が5つ以上</strong>並んだら秩序の勝ちです（混沌が置いた石で並んでも秩序の勝ち）。五つが並ぶ場所がどこにもなくなったら、混沌の勝ちです（盤が埋まる前でも終わります）。引き分けはありません。</p>
            ${pic('order')}
            <p>3人・協力・スワップ・盤の形とは一緒に選べません。持ち時間・目隠し・待った・ヒントは使えます。分かれ目は調べません。CPU とも遊べます。</p>
            <h3 data-tab="スワップ">スワップ</h3>
            <p>タイトル画面で「スワップ」を入れる（オンラインはロビーで「あり」を選ぶ）と、黒（先手）の最初の1手のあとに、白は<strong>そのまま打つか、「色を入れ替える」</strong>かを選べます。</p>
            <p>入れ替えると、盤の石はそのままで、2人の色だけが入れ替わります。最初の黒の石を持つ人が黒になり、最初に打った人が白になって、次に打ちます。先手が中央に打つと有利すぎるので、先手は強すぎない最初の1手を打つことになります。「入れ替える」は最初の1手のあと1回だけです。3人・特別な手・秩序と混沌とは一緒に選べません。</p>
            <p>CPU は、後手のとき最初の黒の石が中央に近ければ入れ替えます。先手のときは、中央を避けて打ちます。</p>
            <h3>持ち時間</h3>
            <p>タイトル画面（オンラインはロビー）で選べます。<strong>3分・5分・10分</strong>は切れ負けで、使い切ると負けです。<strong>3分+2秒・5分+5秒</strong>は、1手置くたびに2秒・5秒が足されます。</p>
            <p>時計は手番の人の分が減ります。残り10秒で時計が赤くなり、音で知らせます。CPU 戦では、アプリを閉じている間は時計が止まります（オンラインでは止まりません）。</p>
            <h3 data-tab="協力">協力（ふたりで CPU と）</h3>
            <p>タイトル画面で「2人で協力」（オンラインはロビーの「協力して CPU と」）を選ぶと、ふたりが同じ色の石を<strong>交互に</strong>打ち、CPU と戦います（ひとりめ → CPU → ふたりめ → CPU …）。勝ち負けはふたりいっしょです。</p>
            <p>どちらの番かは、盤の上の名前の下と、盤の下に出ます。相談は声でどうぞ。先手・後手と CPU の強さは、CPU との対局と同じように選べます（オンラインは、CPU の強さをロビーで、先手を「協力の先手」で選びます）。</p>
            <p>オンラインで片方が部屋を出ると、その人の代わりを CPU が続けます。</p>
            <h3>CPU の強さ</h3>
            <p>やさしい：ほとんどの手は、空いている点から適当に打ちます（相手の四も自分の五も、よく見落とします）。ふつう：四の連続で勝てる筋と3手先まで読みますが、ときどき見落とします。つよい：長い四の連続と6手先まで読み、相手の勝ち筋を残しません。「おまかせ」では、先手（黒）をくじで決めます。</p>`;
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
        if (this.pending !== null && view.board[this.pending] !== 0 && !this.hidden()) this.pending = null;
        this.playEvents(view, prev);
        this.review.record(view);
        this.renderPlayers(this.review.apply(view));
        this.renderBoard();
        paintReviewButtons($('#screen-game'), this.reviewStatus());
        this.renderActions(view);
        this.turning.update(view, this.reviewStatus());
        const online = Boolean(this.controller?.isOnline);
        // 待った・ヒントはローカル対戦だけ（オンラインのコントローラーはゲームの中身を持たない）
        ['#undo', '#hint'].forEach(sel => { $(sel).hidden = online; });
        $('#undo').disabled = !view.canUndo;
        $('#resign').disabled = view.over;
        $('#resign').hidden = Boolean(view.trio);
        if ($('#log-dialog').open) this.renderLog();
        if (!view.over) this.resultShown = false;
        if (view.over && prev && !prev.over) this.recordLocalResult(view);
        if (view.over && !$('#result').open && !this.cancelResult && !this.resultShown) {
            this.cancelResult = Motion.afterIdle(() => {
                this.cancelResult = null;
                this.showResult();
            }, RESULT_DELAY_MS);
        }
    }

    // CPU 戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id はシードから作る（同じ対局を2回数えない。待ったで戻して打ち直しても1回）
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || !view.result) return;
        const humans = view.players.filter(p => !p.isCPU);
        if (humans.length !== 1) return;
        const total = view.players.length;
        const winners = view.winner === null ? view.players.map(p => p.id) : [view.winner];
        recordResult({ game: GAME, id: `${GAME}-${controller.game.options.seed}`, outcome: outcomeFromWinners(winners, view.you, total) });
    }

    // 終局のあとの見返しの状態（対局中・見返すものがないときは null）
    reviewStatus() {
        return this.view && this.review.status(this.view, !this.controller?.isOnline);
    }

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
        const online = Boolean(this.controller?.isOnline);
        const named = online || view.players.some(p => p.isCPU);
        $('#players').classList.toggle('timed', Boolean(view.clock));
        $('#players').classList.toggle('trio', Boolean(view.trio));
        // 打つ順（黒・白・赤）に、左から出す
        const seats = view.colors.map((_, seat) => seat).sort((a, b) => view.colors[a] - view.colors[b]);
        const order = view.variant === 'order';
        $('#players').innerHTML = seats.map(seat => {
            const color = view.colors[seat];
            const active = !view.over && view.current === seat;
            const thinking = active && view.players[seat].isCPU;
            const won = view.over && view.winner === seat;
            const name = named ? this.nameOf(seat) : order ? ROLE_NAME[color] : COLOR_NAME[color];
            const turnName = active ? this.turnName(view) : null;
            const mine = online && !view.coop && view.you === seat;
            const card = view.special ? (view.special.used[seat] ? '札は使用済み' : `札：${CARDS[view.special.cards[seat]].name}`) : '';
            const sub = order ? `${mine ? 'あなた・' : ''}${ROLE_NAME[color]}（${color === 1 ? '5つ並べる' : '防ぐ'}）` : turnName ? `${turnName}の番` : `${mine ? 'あなた・' : ''}${view.trio ? `${color === 1 ? 1 : color === 2 ? 2 : 3}番手` : color === 1 ? '先手' : '後手'}${card ? `・${card}` : ''}`;
            const clock = view.clock ? `<span class="clock" data-clock-seat="${seat}"></span>` : '';
            return `<div class="player ${active ? 'active' : ''} ${thinking ? 'thinking' : ''} ${won ? 'won' : ''}" data-seat="${seat}">
                ${order ? '' : stoneSvg(color)}<span class="who"><span class="name">${escapeHtml(name)}</span><span class="sub">${escapeHtml(sub)}</span></span>${clock}</div>`;
        }).join('');
        this.updateClocks();
    }

    // ---- 持ち時間 ----

    // 時計の数字だけを描き直す。手番の時計は、手番が始まった時刻からの経過を引いて出す
    updateClocks() {
        const v = this.view;
        paintClocks(v, this.controller, this, () => music.play('notify'), v?.moveNumber);
    }

    renderBoard() {
        const v = this.view && this.review.apply(this.view);   // 見返しの間は、過去の局面
        if (!v) return;
        const size = v.size;
        const svg = $('#board');
        const ext = boardExtent(size);
        const cellPx = svg.getBoundingClientRect().width / ext;
        this.confirmMode = cellPx > 0 && cellPx < (coarsePointer() ? CONFIRM_CELL_PX : CONFIRM_CELL_PX_MOUSE);
        if (!this.confirmMode) this.pending = null;
        const anim = this.anim;
        this.anim = null;
        const blind = this.hidden();
        $('#blind-toggle').setAttribute('aria-pressed', String(this.settings.blind));
        $('#blind-toggle').hidden = Boolean(v.special);
        if (this.card && !(this.canPlay() && this.view.special?.usable)) this.card = null;
        // 特別な手を選んでいる途中は、下書きの盤を見せる
        const board = this.card ? previewBoard(v.board, v.toPlay, this.myCard(), this.card.picks) : v.board;
        const parts = [this.baseCache?.size === size ? this.baseCache.svg : this.cacheBase(size)];
        const last = v.lastMove?.sq ?? -1;
        if (v.field === 'torus') parts.push(wrapMarks(size));
        v.board.forEach((c, sq) => {
            if (c !== HOLE) return;
            const [x, y] = pointXY(sq, size);
            parts.push(`<rect class="hole" x="${x - 0.4}" y="${y - 0.4}" width="0.8" height="0.8" rx="0.16"/>`);
        });
        const fading = blind || v.over ? [] : (v.vanishNext ?? []).filter(sq => sq !== null);
        if (!blind) {
            board.forEach((c, sq) => {
                if (c && c !== HOLE) parts.push(stoneAt(sq, size, c, [anim?.sq === sq ? 'drop' : '', fading.includes(sq) ? 'fading' : ''].join(' ').trim()));
            });
            fading.forEach(sq => {
                const [x, y] = pointXY(sq, size);
                parts.push(`<circle class="fading-ring" cx="${x}" cy="${y}" r="0.46" stroke-width="0.05" stroke-dasharray="0.12 0.1"/>`);
            });
            // 消えた石が薄れていく
            (anim?.gone ?? []).forEach(({ sq, color }) => { if (!v.board[sq]) parts.push(stoneAt(sq, size, color, 'vanish-out')); });
            if (last >= 0 && !v.result?.line) {
                for (const sq of v.lastMove.placed ?? [last]) {
                    const [x, y] = pointXY(sq, size);
                    if (board[sq]) parts.push(`<circle class="last" cx="${x}" cy="${y}" r="0.2" stroke-width="0.07"/>`);
                }
            }
            // 札で石がなくなった点
            const removed = v.lastMove?.removed;
            if (removed !== null && removed !== undefined && !board[removed]) {
                const [x, y] = pointXY(removed, size);
                parts.push(`<path class="removed-mark" d="M${x - 0.2} ${y - 0.2}l.4 .4M${x + 0.2} ${y - 0.2}l-.4 .4" stroke-width="0.09"/>`);
            }
            // 取り除く石・動かす石の候補
            if (this.card && this.card.picks.length === 0 && this.myCard() !== 'double') {
                for (const sq of this.cardPoints()) {
                    const [x, y] = pointXY(sq, size);
                    parts.push(`<circle class="card-target" cx="${x}" cy="${y}" r="0.46" stroke-width="0.07" stroke-dasharray="0.14 0.1"/>`);
                }
            }
        } else if (last >= 0) {
            // 目隠し：直前の手の点だけ
            const [x, y] = pointXY(last, size);
            parts.push(`<rect class="blind-last" x="${x - 0.36}" y="${y - 0.36}" width="0.72" height="0.72" rx="0.1" stroke-width="0.05"/>`);
        }
        // 五連
        const line = v.result?.line;
        if (line?.length) {
            line.forEach(sq => {
                const [x, y] = pointXY(sq, size);
                parts.push(`<circle class="win-stone" cx="${x}" cy="${y}" r="0.44" stroke-width="0.07"/>`);
            });
            // 隣り合う点だけを線で結ぶ（端をまたぐところは切る）
            for (let i = 1; i < line.length; i++) {
                const [x1, y1] = pointXY(line[i - 1], size);
                const [x2, y2] = pointXY(line[i], size);
                if (Math.abs(x1 - x2) <= 1 && Math.abs(y1 - y2) <= 1) parts.push(`<line class="win-line" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke-width="0.14"/>`);
            }
        }
        // 連珠：黒の手番の禁じ手の点（✕の形で示す）
        if (!blind && !v.over) {
            for (const { sq, type } of v.forbidden ?? []) {
                const [x, y] = pointXY(sq, size);
                parts.push(`<path class="foul-mark" d="M${x - 0.22} ${y - 0.22}l.44 .44M${x + 0.22} ${y - 0.22}l-.44 .44" stroke-width="0.11"><title>${sqName(sq, size)}は禁じ手（${FOUL_NAME[type]}）</title></path>`);
            }
        }
        // 仮に置いた石と十字の線／マウスの下の薄い石
        if (this.pending !== null) {
            const [x, y] = pointXY(this.pending, size);
            const end = MARGIN + size - 1;
            parts.push(`<path class="cross" d="M${MARGIN} ${y}H${end}M${x} ${MARGIN}V${end}" stroke-width="0.06"/>`);
            parts.push(stoneAt(this.pending, size, this.stoneToPlace(v), 'ghost'));
        } else if (this.hover !== null && (blind || board[this.hover] === 0)) {
            parts.push(stoneAt(this.hover, size, this.stoneToPlace(v), 'ghost hover'));
        }
        // 分かれ目の手の前の局面では、よさそうな手を盤に示す
        const turn = this.view.over ? this.turning.markAt(v.moveNumber) : null;
        const hint = turn ? { sq: turn.to } : this.currentHint();
        if (!this.card) {
            for (const sq of [hint?.sq, hint?.sq2, hint?.from, hint?.to]) {
                if (sq === undefined) continue;
                const [x, y] = pointXY(sq, size);
                parts.push(`<circle class="recommended" cx="${x}" cy="${y}" r="0.44" stroke-width="0.1"/>`);
            }
        }
        svg.setAttribute('viewBox', `0 0 ${ext} ${ext}`);
        svg.innerHTML = parts.join('');
        svg.classList.toggle('mine', this.canPlay());
        this.renderStatus();
        $('#swap-now').hidden = !(v.canSwap && this.canPlay());
        $('#stone-pick').hidden = v.variant !== 'order' || this.view.over;
        document.querySelectorAll('#stone-pick button').forEach(b => {
            b.setAttribute('aria-checked', String(Number(b.dataset.value) === this.symbol));
            b.disabled = !this.canPlay();
        });
        $('#place').hidden = !this.confirmMode || v.over;
        $('#place').disabled = this.pending === null || !this.canPlay();
        $('#place').textContent = this.card ? 'ここにする' : 'ここに打つ';
        const usable = Boolean(v.special?.usable) && this.canPlay();
        $('#card-use').hidden = !usable;
        if (usable) $('#card-use').textContent = this.card ? '札をやめる' : `特別な手：${CARDS[this.myCard()].name}`;
    }

    cacheBase(size) {
        this.baseCache = { size, svg: boardBaseSvg(size) };
        return this.baseCache.svg;
    }

    renderStatus() {
        const v = this.review.apply(this.view);
        const el = $('#status');
        const review = this.reviewStatus();
        if (review?.reviewing) {
            const last = v.lastMove;
            el.innerHTML = `<span>${reviewLabel(review)}</span>${last ? `<span class="side">${stoneSvg(v.variant === 'order' ? v.board[last.sq] : v.colors[last.seat])}<b>${sqName(last.sq, v.size)}</b></span>` : ''}`;
            return;
        }
        if (v.over) {
            el.textContent = `${resultText({ result: v.result })}・${v.moveNumber}手${variantSuffix(v.variant)}${fieldSuffix(v.field)}${trioSuffix(v)}`;
            return;
        }
        if (this.card) {
            el.textContent = this.pending === null ? this.cardStep() : `${this.cardStep()}：${sqName(this.pending, v.size)}`;
            return;
        }
        if (this.pending !== null) {
            el.innerHTML = `<span class="side">${stoneSvg(this.stoneToPlace(v))}<b>${sqName(this.pending, v.size)}</b></span>`;
            return;
        }
        const last = v.lastMove;
        const turnName = this.turnName(v);
        if (!last && v.variant === 'order') {
            el.textContent = v.myTurn ? '黒か白を選んで置きます' : '';
            return;
        }
        if (!last) {
            el.textContent = turnName ? `${turnName}の番です（黒から置きます）` : v.myTurn ? '黒から置きます' : '';
            return;
        }
        if (v.canSwap && v.myTurn) {
            el.textContent = turnName ? `${turnName}の番：打つか、色を入れ替えます` : '打つか、「色を入れ替える」を選べます';
            return;
        }
        el.innerHTML = `${turnName ? `<span class="turn-name">${escapeHtml(turnName)}の番</span>` : ''}${v.variant && v.variant !== 'standard' ? `<span>${VARIANTS[v.variant].name}</span>` : ''}${v.field && v.field !== 'plain' ? `<span>${FIELDS[v.field].name}</span>` : ''}${v.swapped ? '<span>入れ替え済み</span>' : ''}${v.forbidden?.length && !this.hidden() ? '<span>✕は禁じ手</span>' : ''}<span>${v.moveNumber}手</span><span class="side">${stoneSvg(v.variant === 'order' ? v.board[last.sq] : v.colors[last.seat])}<b>${sqName(last.sq, v.size)}</b></span>${this.hidden() ? '<span>目隠し</span>' : ''}`;
    }

    renderActions(view) {
        $('#actions-play').hidden = view.over;
        $('#actions-end').hidden = !view.over;
        $('#hint').disabled = !this.canPlay();
    }

    // 棋譜：置いた順に、色と座標
    renderLog() {
        const v = this.view;
        if (!v) return;
        const firstColor = 1;   // 黒から打つ
        const review = this.reviewStatus();
        const now = review?.reviewing ? review.ply : null;   // 見返している手に印を付ける
        const items = [];
        (v.special ? [] : v.history).forEach((sq, i) => {
            const color = v.marks?.[i] ?? (v.trio ? [1, 2, 4][i % 3] : i % 2 === 0 ? firstColor : 3 - firstColor);
            items.push(`<li${now === i + 1 ? ' class="now"' : ''}><span class="n">${i + 1}</span>${stoneSvg(color)}${sqName(sq, v.size)}</li>`);
            if (v.swapAt === i + 1) items.push('<li class="swap"><span class="n">⇄</span>色を入れ替え</li>');
        });
        // 特別な手の対局は、札の使い方も含めて出す
        (v.special?.kifu ?? []).forEach((k, i) => {
            items.push(`<li${now === i + 1 ? ' class="now"' : ''}><span class="n">${i + 1}</span>${stoneSvg(k.color)}${escapeHtml(k.text ?? sqName(k.sq, v.size))}</li>`);
        });
        $('#log').innerHTML = items.join('') || '';
        const dialog = $('#log-dialog');
        dialog.querySelector('.log-empty')?.remove();
        dialog.querySelector('.log-result')?.remove();
        if (!items.length) $('#log').insertAdjacentHTML('afterend', '<p class="log-empty">まだ置いていません</p>');
        if (v.over) $('#log').insertAdjacentHTML('afterend', `<p class="log-result">${escapeHtml(resultText({ result: v.result }))}</p>`);
    }

    // ---- 出来事の演出 ----

    playEvents(view, prev) {
        const fresh = view.events.filter(e => e.seq > this.lastSeq);
        // 待ったで最初まで戻すと events が空になるので 0 に戻す（オンラインは待ったがないので、前の番号を残す）
        this.lastSeq = view.events.at(-1)?.seq ?? (this.controller?.isOnline ? this.lastSeq : 0);
        if (!prev || !fresh.length) return;
        this.playSound(view, prev, fresh);
        const move = fresh.filter(e => e.type === 'move').at(-1);
        const gone = fresh.filter(e => e.type === 'vanish').map(e => ({ sq: e.sq, color: view.colors[e.seat] }));
        if (move && Motion.enabled()) this.anim = { sq: move.sq, gone };
            Motion.hold(DROP_MS);
    }

    // 1つの更新に1つの音。人の手は置く、CPU・相手の手のあとに自分の番になったら turn
    playSound(view, prev, fresh) {
        if (view.over && !prev.over) {
            const winner = view.result?.winner;
            const cpuGame = view.players.some(p => p.isCPU);
            if (winner === null || winner === undefined) return music.play('notify');
            return music.play((!cpuGame && !this.controller?.isOnline) || winner === view.you ? 'win' : 'lose');
        }
        const last = fresh.filter(e => e.type === 'move').at(-1);
        if (!last) {
            if (fresh.some(e => e.type === 'swap')) {
                this.toast('色を入れ替えました');
                music.play('select');
            }
            return;
        }
        const mine = view.twoPlayers || last.seat === view.you;
        if (mine) return music.play('place');
        music.play(view.myTurn ? 'turn' : 'notify');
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
        const command = suggest(this.controller.game, this.view.coop?.you ?? this.view.you);
        if (!command) return;
        music.play('select');
        if (command.type === 'swap') this.toast('色を入れ替えるのがおすすめです');
        if (command.type === 'card') this.toast(`特別な手「${CARDS[command.card].name}」がおすすめです`);
        this.card = null;
        this.hint = { at: this.controller.game.commands.length, command };
        if (command.type === 'move' && this.confirmMode) this.pending = command.sq;
        if (command.stone) {
            this.symbol = command.stone;
            this.toast(`おすすめは、${COLOR_NAME[command.stone]}を置く手です`);
        }
        const points = [command.from ?? command.sq, command.to ?? command.sq2].filter(sq => sq !== undefined && sq !== null);
        if (points.length) this.sayHint((command.stone ? `${COLOR_NAME[command.stone]}を` : '') + points.map(sq => sqName(sq, this.view.size)).join(command.from === undefined ? 'と' : 'から'));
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
        return !controller || controller.isOnline ? null : () => replayViews(Game, controller.game.persist(), game => createGameView(game, null));
    }

    // ---- ダイアログ ----

    showResult() {
        const v = this.view;
        if (!v || !v.over) return;
        this.resultShown = true;
        const r = v.result;
        const twoPlayers = v.players.every(p => !p.isCPU) && !this.controller?.isOnline;
        const title = r.winner === null ? '引き分け'
            : v.coop ? (r.winner === 0 ? 'ふたりの勝ち' : 'ふたりの負け')
            : twoPlayers ? `${r.role ?? COLOR_NAME[r.color]}の勝ち`
                : r.winner === v.you ? 'あなたの勝ち' : `${this.nameOf(r.winner)}の勝ち`;
        $('#result-title').textContent = title;
        $('#result-sub').textContent = `${resultText({ result: r })}・${v.moveNumber}手${variantSuffix(v.variant)}${fieldSuffix(v.field)}${trioSuffix(v)}`;
        showRecordCopy($('#record-copy'), recordText(v, { level: this.controller?.game?.players.find(p => p.isCPU)?.cpuLevel }));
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
