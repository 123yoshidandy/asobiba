/**
 * 画面（タイトル・ゲーム・昇格・引き分けの提案・投了・終わり・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * - 自分の駒を押すと、動ける升が光る。光る升を押すと動かす。ポーンが最後の段に着くときは、成る駒を4つから選ぶ
 * - 直前の手の升に色を付け、チェックされたキングを赤く光らせる。動いた駒は元の升から滑らせて見せる（CPU の手も同じ）
 * - 上に相手、下に自分の帯を置き、取った駒と駒得を出す。下に棋譜（代数式表記）を出す
 * - 持ち時間があるときは、帯の右に残りの時間を出す。時計の数字だけを短い間隔で描き直す（残り10秒で色を変え、知らせの音を1回鳴らす）
 *   CPU 戦では、アプリが隠れている間は時計を止める。オンラインでは止めず、相手の時計が0になったらサーバーに確かめてもらう（ping）
 */

import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { normalizeLevel, decide, suggest, commandOf } from './cpu-player.js';
import Game, { REASONS, CLOCK_PRESETS, VARIANTS, GOALS, CHECKS_TO_WIN, ruleConflict, ruleTag } from './game.js';
import { createGameView, attacksFrom, previewBoard, duckSquares } from './game-view.js';
import { createReview, replayViews, paintReviewButtons, reviewStepOf } from './review-kit.js';
import { CHESS960_COUNT, HANDICAPS, chess960Rank, isHillSquare, sqOf } from './rules.js';
import { createTurningFeed } from './turning-feed.js';
import { judgeAt, turningInfo, describe, THRESHOLD } from './turning-judge.js';
import { revealedFrames } from './reveal.js';
import { createSeed } from './random.js';
import { paintClocks } from './clock-ui.js';
import { symbolsSvg, pieceSvg, duckSvg, PIECE_NAME, COLOR_NAME } from './art.js';
import { pic } from './help-pictures.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';
import { pgnText } from './notation.js';
import { showRecordCopy } from './record-copy.js';

mountLevelNote(globalThis.document?.querySelector?.('#cpu-level'));

const GAME = 'chess';
const TAP_GUARD_MS = 400;
const SETTINGS_KEY = 'chess.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const RESULT_DELAY_MS = 900;
const LEVEL_NAMES = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };
const PIECE_VALUE = { k: 0, q: 9, r: 5, b: 3, n: 3, p: 1 };
const FILES = 'abcdefgh';
// 引き分けの理由の説明（current は、引き分けになったときの手番）
const DRAW_WHY = {
    stalemate: current => `${COLOR_NAME[current]}は指せる手がなく、チェックもされていないので引き分けです`,
    repetition: () => '同じ局面が3回現れたので、引き分けです',
    fifty: () => '50手の間、ポーンが動かず駒も取られなかったので引き分けです',
    material: () => 'どちらもチェックメイトできる駒がないので引き分けです',
    quietSeries: () => '10手番の間、ポーンが動かず駒も取られなかったので引き分けです'
};
const KINGS_ONLY_WHY = '残った駒がキングだけなので引き分けです';
const ANTI_MATERIAL_WHY = '残ったビショップが別の色の升にいて、互いに取れないので引き分けです';
const CLOCK_TICK_MS = 100;
const DROP_ORDER = ['q', 'r', 'b', 'n', 'p'];
const CLOCK_OPTIONS = Object.entries(CLOCK_PRESETS).map(([value, preset]) => ({ value, label: preset.label }));
const HANDICAP_IDS = ['none', ...Object.keys(HANDICAPS)];
const handicapLabel = (id) => HANDICAPS[id]?.label ?? '平手';
// 駒を落とす側：CPU 戦は CPU か自分、2人で遊ぶときは白か黒
const GIVERS = ['cpu', 'you'];
const TWO_GIVERS = ['w', 'b'];

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const reduceMotion = () => !Motion.enabled(); // 速さが「なし」（動きを減らす設定を含む）
// 升の名前（e4）と、ビューの盤の添え字（0 が a8、63 が h1）
const indexOf = (name) => (8 - Number(name[1])) * 8 + FILES.indexOf(name[0]);
const nameOf = (index) => FILES[index % 8] + (8 - Math.floor(index / 8));
const colorOfCode = (code) => (code === code.toUpperCase() ? 0 : 1);

// 分かれ目の点数付けを Web Worker で行う（CPU と同じファイル。使えなければ、その場で計算する）
function createWorkerJudge() {
    let worker = null;
    let seq = 0;
    const pending = new Map();
    const local = (job) => {
        try {
            job.resolve(judgeAt(job.turning, job.ply));
        } catch (error) {
            job.reject(error);
        }
    };
    const start = () => {
        try {
            worker = new Worker(new URL('./cpu-worker.js', import.meta.url), { type: 'module' });
        } catch {
            return;
        }
        worker.addEventListener('message', (event) => {
            const { id, result, error } = event.data ?? {};
            const job = pending.get(id);
            if (!job) return;
            pending.delete(id);
            if (error) local(job);
            else job.resolve(result);
        });
        worker.addEventListener('error', (event) => {
            event.preventDefault?.();
            worker = null;
            const jobs = [...pending.values()];
            pending.clear();
            jobs.forEach(local);
        });
    };
    return (turning, ply) => new Promise((resolve, reject) => {
        const job = { turning, ply, resolve, reject };
        if (seq === 0) start();
        const id = ++seq;
        if (!worker) return void setTimeout(() => local(job), 30);
        pending.set(id, job);
        worker.postMessage({ id, turning, ply });
    });
}

// 設定のうち、組み合わせを確かめる項目
const rulesOf = ({ goal, fog, drops, handicap, variant }) => ({ goal, fog: fog === 'on', drops: drops === 'on', handicap, variant });

function loadSettings(key = SETTINGS_KEY) {
    const defaults = { mode: 'cpu', level: 'normal', color: 'w', clock: 'none', variant: 'standard', handicap: 'none', giver: 'cpu', twoGiver: 'w', goal: 'standard', fog: 'off', drops: 'off' };
    try {
        const saved = loadJson(key, {});
        const settings = {
            mode: ['cpu', 'two'].includes(saved.mode) ? saved.mode : defaults.mode,
            level: normalizeLevel(saved.level ?? defaults.level),
            color: ['w', 'b'].includes(saved.color) ? saved.color : defaults.color,
            clock: Object.hasOwn(CLOCK_PRESETS, saved.clock) ? saved.clock : defaults.clock,
            variant: Object.hasOwn(VARIANTS, saved.variant) ? saved.variant : defaults.variant,
            handicap: HANDICAP_IDS.includes(saved.handicap) ? saved.handicap : defaults.handicap,
            giver: GIVERS.includes(saved.giver) ? saved.giver : defaults.giver,
            twoGiver: TWO_GIVERS.includes(saved.twoGiver) ? saved.twoGiver : defaults.twoGiver,
            goal: Object.hasOwn(GOALS, saved.goal) ? saved.goal : defaults.goal,
            fog: saved.fog === 'on' ? 'on' : 'off',
            drops: saved.drops === 'on' ? 'on' : 'off'
        };
        // 一緒に選べない組み合わせが残っていたら、足した決まりを外す
        if (ruleConflict(rulesOf(settings))) Object.assign(settings, { fog: 'off', drops: 'off', handicap: 'none' });
        if (ruleConflict(rulesOf(settings))) settings.goal = 'standard';
        return settings;
    } catch {
        return defaults;
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

// CPU を Web Worker で考えさせる。Worker が使えない・壊れたときは、その場で計算する
function createWorkerDecider() {
    let worker = null;
    try {
        worker = new Worker(new URL('./cpu-worker.js', import.meta.url), { type: 'module' });
    } catch {
        worker = null;
    }
    let seq = 0;
    const pending = new Map();
    const fallback = (job) => {
        try {
            job.resolve(decide(job.view, job.level));
        } catch (error) {
            job.reject(error);
        }
    };
    if (worker) {
        worker.addEventListener('message', (event) => {
            const { id, command, error } = event.data ?? {};
            const job = pending.get(id);
            if (!job) return;
            pending.delete(id);
            if (error) fallback(job);
            else job.resolve(command);
        });
        worker.addEventListener('error', (event) => {
            event.preventDefault?.();
            worker = null;
            const jobs = [...pending.values()];
            pending.clear();
            jobs.forEach(fallback);
        });
    }
    return (view, level) => new Promise((resolve, reject) => {
        const job = { view, level, resolve, reject };
        if (!worker) {
            // 考え中の表示を描いてから計算する
            setTimeout(() => fallback(job), 30);
            return;
        }
        const id = ++seq;
        pending.set(id, job);
        worker.postMessage({ id, view, level });
    });
}

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.lastSeq = 0;
        // 分かれ目（終局のあとの見返し）
        const judgeInWorker = createWorkerJudge();
        this.feed = createTurningFeed((ply) => judgeInWorker(turningInfo(this.view), ply));
        this.turning = null;   // 分かれ目の欄。終局のあと見返すときに読む（loadTurning）
        this.review = createReview({ fields: ['board', 'lastMove', 'check', 'captured', 'ply', 'checks', 'visible', 'pockets', 'duck'] });
        this.selected = null;     // 選んでいる駒の升（'e2'）
        this.flipped = false;     // 黒を下にして描く
        this.anim = null;         // 動いた駒の演出
        this.pendingPromo = null; // 成る駒を選んでいる手 { from, to }
        this.resultTimer = null;
        this.resultShown = false;
        this.decider = createWorkerDecider();
        this.clockTimer = null;
        this.lowWarned = null;    // 残り10秒の音を鳴らした手番（同じ手番では1回だけ）
        this.lastFlagPing = 0;
        $('#symbols').innerHTML = symbolsSvg();
        this.bindStatic();
        // 動きの速さ：CSS の動きの長さに倍率を掛け、「なし」なら動かさない
        const applyScale = () => document.documentElement.style.setProperty('--motion-scale', String(Motion.speedScale()));
        applyScale();
        Motion.onSpeedChange(applyScale);
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'チェス',
            game: 'chess',
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 600,
            minPlayers: 2,
            maxPlayers: 2,
            settings: [
                { key: 'clock', label: '持ち時間', options: CLOCK_OPTIONS },
                { key: 'variant', label: '遊び方', options: Object.entries(VARIANTS).map(([value, v]) => ({ value, label: v.label })) },
                { key: 'army', label: 'ポーンの大軍（白）を持つ側', options: [{ value: 'random', label: 'ランダム' }, { value: 'host', label: 'ホスト' }, { value: 'guest', label: '相手' }] },
                { key: 'handicap', label: '駒落ち（負けが勝ちとは選べない）', options: HANDICAP_IDS.map(value => ({ value, label: handicapLabel(value) })) },
                { key: 'giver', label: '駒を落とす側', options: [{ value: 'host', label: 'ホスト（白）' }, { value: 'guest', label: '相手（黒）' }] },
                { key: 'goal', label: '勝ち方', options: Object.entries(GOALS).map(([value, g]) => ({ value, label: g.label })) },
                { key: 'fog', label: '霧（王手3回・持ち駒・負けが勝ち・爆発とは選べない）', options: [{ value: 'off', label: 'なし' }, { value: 'on', label: '霧' }] },
                { key: 'drops', label: '取った駒を打てる（霧・負けが勝ち・爆発とは選べない）', options: [{ value: 'off', label: 'なし' }, { value: 'on', label: '打てる' }] },
                cpuLevelSetting()
            ],
            onStart: (controller) => this.begin(controller),
            onUpdate: () => this.render(),
            onError: (message) => {
                music.play('error');
                this.toast(message);
            },
            onExit: () => this.showTitle()
        });
        this.renderTitleArt();
        this.renderHelp();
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
            }, { decider: this.decider });
        } catch (error) {
            console.error(error);
            clearSavedGame();
            this.showTitle();
            return;
        }
        this.begin(controller);
    }

    // ローカル対戦とオンライン対戦で同じ：前の対戦の表示を消して、コントローラーのビューを描く
    begin(controller) {
        if (this.controller !== controller) this.stopGame();
        // オンラインの再戦は同じコントローラーで始まるので、前の結果の窓をここで閉じる
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        this.view = null;
        this.review.reset();
        this.resetTurning();
        this.anim = null;
        this.selected = null;
        this.hint = null;
        this.peek = null;
        this.repetitionTold = false;
        this.revealed = false;
        this.handoffSeat = null;    // 霧の2人対戦で、盤を見せている側
        this.resultShown = false;
        // CPU 戦で黒を持つときは、黒を下にする（オンライン対戦は、自分の席の色を下にする）
        const humans = controller.isOnline ? [controller.getView().you] : controller.humanSeats;
        this.flipped = humans.length === 1 && humans[0] === 1;
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.lastSeq = this.controller.getView().events.at(-1)?.seq ?? 0;
        this.render();
        if (!controller.isOnline) controller.scheduleCpu();
        if (document.hidden) controller.pause?.();
        clearInterval(this.clockTimer);
        this.clockTimer = setInterval(() => this.updateClocks(), CLOCK_TICK_MS);
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { mode, level, color, handicap, giver, twoGiver } = this.settings;
        const clock = CLOCK_PRESETS[this.settings.clock]?.clock ?? null;
        const players = mode === 'two'
            ? [{ name: '白', isCPU: false }, { name: '黒', isCPU: false }]
            : [{ name: currentUser() || 'あなた', isCPU: false }, { name: 'CPU', isCPU: true, cpuLevel: level }];
        if (mode === 'cpu' && color === 'b') players.reverse();
        // チェス960 は、並びの番号（0〜959）をくじで決めて記録に入れる
        const variant = this.settings.variant === 'chess960' ? { variant: 'chess960', startPos: createSeed() % CHESS960_COUNT }
            : this.settings.variant !== 'standard' ? { variant: this.settings.variant } : {};
        // 駒を落とす席（0：白）。CPU 戦は、選んだ側の色の席
        const handicapSeat = mode === 'two'
            ? TWO_GIVERS.indexOf(twoGiver)
            : players.findIndex(p => p.isCPU === (giver === 'cpu'));
        const odds = handicap === 'none' ? {} : { handicap, handicapSeat };
        const rules = {
            ...(this.settings.goal !== 'standard' ? { goal: this.settings.goal } : {}),
            ...(this.settings.fog === 'on' ? { fog: true } : {}),
            ...(this.settings.drops === 'on' ? { drops: true } : {})
        };
        this.startGame({ players, options: { ...(clock ? { clock } : {}), ...variant, ...odds, ...rules, startedAt: Date.now() } });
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
        this.review.reset();
        this.resetTurning();
        this.recordFinished();
        this.controller?.stop();
        this.controller = null;
        clearInterval(this.clockTimer);
        this.clockTimer = null;
        this.resultTimer?.();
        this.resultTimer = null;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
    }

    bindStatic() {
        window.addEventListener('pagehide', () => this.recordFinished());
        const pick = (selector, key) => $(selector).addEventListener('click', (event) => {
            const button = event.target.closest('button[data-value]');
            if (!button || this.explainBlocked(button)) return;
            this.settings[key] = button.dataset.value;
            saveSettings(this.settings);
            this.renderSetup();
        });
        pick('#mode', 'mode');
        pick('#cpu-level', 'level');
        pick('#color', 'color');
        pick('#clock', 'clock');
        pick('#variant', 'variant');
        pick('#giver', 'giver');
        pick('#two-giver', 'twoGiver');
        pick('#goal', 'goal');
        pick('#fog', 'fog');
        pick('#drops', 'drops');
        // 持ち駒を押すと、打てる升が光る
        $('.play-area').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-drop]');
            if (button) this.onPocket(Number(button.dataset.seat), button.dataset.drop);
        });
        $('#handoff-ok').addEventListener('click', (event) => {
            // 指した直後の2回目の押しで、相手の盤を見せない（キーボードは detail が 0）
            if (event.detail > 0 && performance.now() - this.coveredAt < TAP_GUARD_MS) return;
            $('#handoff').close();
            this.handoffSeat = this.view?.you ?? null;
            this.render();
        });
        $('#handoff-home').addEventListener('click', () => this.showTitle());
        $('#handoff').addEventListener('cancel', event => event.preventDefault());
        $('#handicap').addEventListener('click', (event) => {
            const step = Number(event.target.closest('button[data-step]')?.dataset.step ?? 0);
            if (!step || this.explainBlocked(event.target.closest('button'))) return;
            const i = Math.max(0, Math.min(HANDICAP_IDS.length - 1, HANDICAP_IDS.indexOf(this.settings.handicap) + step));
            this.settings.handicap = HANDICAP_IDS[i];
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
            document.querySelectorAll('dialog[open]').forEach(d => d.close());
            this.online.rematch(); // ロビーを出し、ホストの「もう一度」で再戦する
        });
        $('#result-board').addEventListener('click', () => $('#result').close());
        // 盤の画面の「もう一度」は、結果の窓のボタンと同じ処理
        $('#again-board').addEventListener('click', () => $('#again').click());
        $('#result-open').addEventListener('click', () => this.showResult());
        $('#home').addEventListener('click', () => (this.controller?.isOnline ? this.online.confirmLeave() : this.showTitle())); // オンラインは確かめてから部屋を出る
        $('#undo').addEventListener('click', () => this.undo());
        $('#screen-game').addEventListener('click', (event) => {
            const delta = reviewStepOf(event);
            if (delta) this.stepReview(delta);
        });
        $('#flip').addEventListener('click', () => {
            this.flipped = !this.flipped;
            this.render();
        });
        $('#offer-draw').addEventListener('click', () => this.offerDraw());
        $('#hint').addEventListener('click', () => this.showHint());
        $('#resign').addEventListener('click', () => {
            if (this.view && !this.view.over) $('#confirm-resign').showModal();
        });
        $('#resign-yes').addEventListener('click', () => {
            $('#confirm-resign').close();
            this.controller?.send({ type: 'resign' });
        });
        $('#draw-accept').addEventListener('click', () => this.answerDraw(true));
        $('#draw-decline').addEventListener('click', () => this.answerDraw(false));
        $('#promo-choices').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-promo]');
            if (!button || !this.pendingPromo) return;
            const { from, to } = this.pendingPromo;
            this.pendingPromo = null;
            $('#promo').close();
            this.sendMove(from, to, button.dataset.promo);
        });
        $('#promo').addEventListener('close', () => { this.pendingPromo = null; });
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => dialog.close()));
            // 引き分けの提案は、外を押しても閉じない（答えるまで待つ）
            // 窓の中の余白では閉じない。外側（背景）を押したときだけ閉じる
            if (dialog.id !== 'draw-offer' && dialog.id !== 'handoff') dialog.addEventListener('click', event => {
                if (event.target !== dialog) return;
                const box = dialog.getBoundingClientRect();
                if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.close();
            });
        });
        $('#draw-offer').addEventListener('cancel', event => event.preventDefault());
        $('#board').addEventListener('click', (event) => {
            const cell = event.target.closest('[data-sq]');
            if (cell) this.onCell(cell.dataset.sq);
        });
    }

    // ---- 操作 ----

    // ヒント：CPU（ふつう）が選ぶ手の駒を選び、動かす先の升を光らせる
    showHint() {
        const v = this.view;
        const command = v && !v.over && v.myTurn ? suggest(v) : null;
        if (!command) return this.toast('自分の番になったら、おすすめを出せます');
        if (command.type !== 'move' && command.type !== 'drop') return this.toast(command.type === 'acceptDraw' ? 'おすすめ：引き分けを受ける' : 'おすすめ：引き分けを断る');
        this.selected = command.type === 'drop' ? `${command.piece}@` : command.from;
        this.hint = { ply: v.ply, to: command.to, duck: command.duck };
        this.pendingDuck = null;
        this.renderBoard(v);
        this.toast(command.type === 'drop' ? `おすすめ：${PIECE_NAME[command.piece]}を ${command.to} に打つ` : `おすすめ：${command.from} → ${command.to}${command.duck ? `、アヒルは ${command.duck}` : ''}`, command.duck ? 3000 : undefined);
    }

    canMove() {
        const v = this.view;
        return !!v && !v.over && v.moving && !v.thinking;
    }

    movesFrom(sq) {
        return this.view.moves.filter(m => m.from === sq);
    }

    // 駒の利きを見るだけの表示（もう一度押すか、駒のない升で消える）
    togglePeek(sq) {
        const board = this.shown.board;
        const had = !!this.peek;
        this.peek = !board[indexOf(sq)] || this.peek?.sq === sq ? null : { sq, key: board.join() };
        if (this.peek) music.play('select');
        else if (had) music.play('cancel');
        this.renderBoard(this.shown);
    }

    onCell(sq) {
        if (!this.view) return;
        // 自分の番でないとき（相手の手番・終局のあとの見返し）は、利きを見るだけ
        if (!this.canMove()) return this.togglePeek(sq);
        if (this.pendingDuck) return this.onDuckCell(sq);
        const code = this.view.board[indexOf(sq)];
        const own = code && colorOfCode(code) === this.view.current;
        if (this.selected) {
            const targets = this.movesFrom(this.selected).filter(m => m.to === sq);
            if (targets.length) {
                if (targets.some(m => m.promo)) this.askPromotion(this.selected, sq);
                else this.sendMove(this.selected, sq);
                return;
            }
        }
        if (code && !own) {
            this.selected = null;
            return this.togglePeek(sq);
        }
        this.peek = null;
        if (own && sq !== this.selected) {
            this.selected = sq;
            if (!this.movesFrom(sq).length) {
                music.play('error');
                this.toast(this.view.check ? 'チェックを外す手を指してください' : this.view.mustCapture ? '取れる手があるときは、必ず取ります' : 'その駒は動かせません');
            } else music.play('select');
        } else {
            if (this.selected) music.play('cancel');
            this.selected = null;
        }
        this.renderBoard(this.view);
    }

    onPocket(seat, letter) {
        if (!this.canMove() || seat !== this.view.current) return;
        const from = `${letter}@`;
        this.peek = null;
        if (this.selected === from) {
            this.selected = null;
            music.play('cancel');
        } else {
            this.selected = from;
            if (this.movesFrom(from).length) music.play('select');
            else {
                music.play('error');
                this.toast(this.view.check ? 'チェックを外す手を指してください' : 'その駒は打てません');
            }
        }
        this.renderBoard(this.view);
    }

    // ダックチェス：駒を置く升を決めたら、アヒルの升を選んでから送る（王を取る手はそのまま送る）
    onDuckCell(sq) {
        const { from, to, promo, squares } = this.pendingDuck;
        if (squares.includes(sq)) return this.sendMove(from, to, promo, sq);
        if (sq === to || sq === from) {
            this.pendingDuck = null;
            music.play('cancel');
            this.render();
            return;
        }
        music.play('error');
        this.toast('アヒルは、今と違う空いた升へ置きます');
    }

    sendMove(from, to, promo = null, duck = null) {
        this.selected = null;
        const takesKing = (this.view.board[indexOf(to)] || '').toLowerCase() === 'k';
        if (this.view.variant === 'duck' && !duck && !takesKing) {
            this.pendingDuck = { from, to, promo, ply: this.view.ply, squares: duckSquares(this.view, from, to, promo) };
            music.play('select');
            this.render();
            return;
        }
        this.pendingDuck = null;
        const command = commandOf({ from, to, promo, duck });
        if (!this.controller?.send(command)) this.renderBoard(this.view);
    }

    askPromotion(from, to) {
        this.pendingPromo = { from, to };
        const color = this.view.current === 0 ? 'Q' : 'q';
        const codes = ['q', 'r', 'b', 'n', 'k'].filter(c => this.view.moves.some(m => m.from === from && m.to === to && m.promo === c));
        $('#promo-choices').innerHTML = codes.map(c => {
            const code = color === 'Q' ? c.toUpperCase() : c;
            return `<button type="button" data-promo="${c}" aria-label="${PIECE_NAME[c]}">${pieceSvg(code)}<span>${PIECE_NAME[c]}</span></button>`;
        }).join('');
        $('#promo').showModal();
    }

    offerDraw() {
        const v = this.view;
        if (!v || v.over) return;
        if (!v.canOfferDraw) {
            this.toast(v.moving ? 'この手番では、もう提案しました' : '自分の番に提案できます');
            return;
        }
        if (this.controller?.send({ type: 'offerDraw' }) && !v.twoPlayers) this.toast('引き分けを提案しました');
    }

    answerDraw(accept) {
        $('#draw-offer').close();
        this.controller?.send({ type: accept ? 'acceptDraw' : 'declineDraw' });
    }

    undo() {
        if (!this.controller?.undo()) return;
        music.play('cancel');
        this.selected = null;
        this.hint = null;    // 手数で照らすので、残すと、戻して別の手順で同じ手数になったときに前のおすすめが光る
        this.resultTimer?.();
        this.resultTimer = null;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
    }

    // ---- タイトル・遊び方 ----

    // 今の選びと一緒にできないボタンを押したら、理由を出して true を返す
    explainBlocked(button) {
        if (button.getAttribute('aria-disabled') !== 'true') return false;
        this.toast(button.dataset.reason, 3500);
        return true;
    }

    renderSetup() {
        const { mode, level, color, clock, variant, handicap, giver, twoGiver, goal, fog, drops } = this.settings;
        if (!$('#clock').children.length) {
            $('#clock').innerHTML = CLOCK_OPTIONS.map(o => `<button type="button" role="radio" data-value="${o.value}">${o.label}</button>`).join('');
        }
        const mark = (selector, value) => document.querySelectorAll(`${selector} button`).forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === String(value))));
        mark('#mode', mode);
        mark('#cpu-level', level);
        mark('#color', color);
        mark('#clock', clock);
        mark('#variant', variant);
        mark('#giver', giver);
        mark('#two-giver', twoGiver);
        const index = HANDICAP_IDS.indexOf(handicap);
        $('#handicap .value').textContent = handicapLabel(handicap);
        $('#handicap [data-step="-1"]').disabled = index === 0;
        $('#handicap [data-step="1"]').disabled = index === HANDICAP_IDS.length - 1;
        $('#giver').hidden = handicap === 'none' || mode !== 'cpu';
        $('#two-giver').hidden = handicap === 'none' || mode !== 'two';
        mark('#goal', goal);
        mark('#fog', fog);
        mark('#drops', drops);
        // 今の選びと一緒にできないものは薄くする。理由は、そのボタンを押すと出す（並べると長くて読めない）
        let blocked = false;
        const rules = rulesOf(this.settings);
        const mute = (button, reason) => {
            button.setAttribute('aria-disabled', String(!!reason));
            button.dataset.reason = reason;
            if (reason) blocked = true;
        };
        const block = (selector, patch) => document.querySelectorAll(`${selector} button`).forEach(button => mute(button, ruleConflict({ ...rules, ...patch(button.dataset.value) })));
        block('#variant', value => ({ variant: value }));
        block('#goal', value => ({ goal: value }));
        block('#fog', value => ({ fog: value === 'on' }));
        block('#drops', value => ({ drops: value === 'on' }));
        const noHandicap = handicap === 'none' && (goal === 'anti' || variant === 'horde' || variant === 'racing');
        mute($('#handicap [data-step="1"]'), noHandicap ? ruleConflict({ ...rules, handicap: 'knight' }) : '');
        const notes = [VARIANTS[variant].desc];
        if (GOALS[goal].desc) notes.push(GOALS[goal].desc);
        if (fog === 'on') notes.push('霧：駒が届くマスだけ見え、王を取ったら勝ち');
        if (drops === 'on') notes.push('持ち駒：取った駒は、自分の番に空いた升へ打てる');
        if (blocked) notes.push('薄い項目は一緒に選べません（押すと理由が出ます）');
        $('#variant-desc').textContent = notes.join('。');
        document.querySelectorAll('.cpu-only').forEach(el => el.classList.toggle('off', mode !== 'cpu'));
    }

    // 盤の一角を切り取った絵
    renderTitleArt() {
        const art = ['', 'n', '', 'k', 'p', '', 'Q', '', '', 'B', '', '', 'R', '', '', 'K'];
        $('#title-art').innerHTML = art.map((code, i) => {
            const dark = (Math.floor(i / 4) + i) % 2 === 1;
            return `<span class="cell ${dark ? 'dark' : 'light'}">${code ? pieceSvg(code) : ''}</span>`;
        }).join('');
    }

    renderHelp() {
        const p = (code) => `<span class="help-piece">${pieceSvg(code)}</span>`;
        $('#help-body').innerHTML = `
            <h3 data-tab="目的">目的</h3>
            <p>相手のキングを、どこへ逃げても取られる形（<strong>チェックメイト</strong>）にした方が勝ちです。白が先手で、交互に1手ずつ指します。</p>
            ${pic('mate')}
            <h3 data-tab="駒">駒の動き</h3>
            <ul class="help-pieces">
                <li>${p('K')}<span><strong>キング</strong>：まわり1マス。取られる升へは動けません</span></li>
                <li>${p('Q')}<span><strong>クイーン</strong>：縦・横・斜めにどこまでも</span></li>
                <li>${p('R')}<span><strong>ルーク</strong>：縦・横にどこまでも</span></li>
                <li>${p('B')}<span><strong>ビショップ</strong>：斜めにどこまでも</span></li>
                <li>${p('N')}<span><strong>ナイト</strong>：縦横に2マス進んで横に1マス（L字）。駒を飛び越えます</span></li>
                <li>${p('P')}<span><strong>ポーン</strong>：前に1マス（最初だけ2マスも可）。取るときは斜め前に1マス</span></li>
            </ul>
            <p>相手の駒がいる升へ動くと、その駒を取ります。駒を飛び越えられるのはナイトだけです。</p>
            ${pic('knight')}
            ${pic('pawn')}
            <h3 data-tab="特別ルール">特別な手</h3>
            <p><strong>キャスリング</strong>：キングを2マス横へ動かし、その側のルークをキングの反対側へ移します。キングとそのルークがまだ動いておらず、間に駒がなく、キングがチェックされておらず、キングが通る升と着く升が攻撃されていないときだけできます。キングを2マス動かすと指せます。</p>
            ${pic('castle')}
            <p><strong>アンパッサン</strong>：相手のポーンが2マス進んで自分のポーンの真横に来たら、その直後の1手だけ、通り過ぎた升へ斜めに進んで取れます。</p>
            ${pic('passant')}
            <p><strong>プロモーション</strong>：ポーンが最後の段に着いたら、クイーン・ルーク・ビショップ・ナイトのどれかに必ず成ります。</p>
            ${pic('promote')}
            <h3 data-tab="特別ルール">遊び方：チェス960</h3>
            <p>タイトル画面（オンラインはロビー）で選べます。1段目の駒の並びが、<strong>960通り</strong>の中からくじで決まります（黒は白と鏡写し）。2つのビショップは別の色の升に、キングは2つのルークの間に置かれます。ポーンの並びと、駒の動き・勝ち負けはふつうのチェスと同じです。定跡を覚えていても役に立たないので、最初の1手から自分で考える勝負です。</p>
            <p><strong>キャスリング</strong>：決まりはふつうと同じで、終わるとキングは g 列（短い側）か c 列（長い側）、ルークはその内側（f 列か d 列）に来ます。キングを選んで、<strong>キャスリングするルークの升</strong>を押すと指せます（キングの行き先の升が、ほかの手と紛れなければ、その升でも指せます）。キングかルークが動かないこともあります。棋譜の欄の最初に、並びの番号が出ます。CPU とも遊べます。</p>
            <h3 data-tab="特別ルール">遊び方：小さい盤</h3>
            <p>短い時間で遊べる盤です。どちらも、<strong>キャスリングと、ポーンの2マス進み（アンパッサン）はありません</strong>。<strong>5×5</strong>の1段目は a 列から、ルーク・ナイト・ビショップ・クイーン・キング。<strong>6×6</strong>はルーク・ナイト・クイーン・キング・ナイト・ルークで、ビショップがありません。</p>
            <p>ポーンは、いちばん奥の段に着いたら必ず成ります（6×6 はビショップにはなれません）。持ち駒のポーンは、いちばん下と奥の段に打てません。引き分けの決まりは、ふつうと同じです（ステイルメイト・同じ局面が3回・50手・駒不足・合意）。勝ち方の「王を中央へ」は、中央の4マスがないので選べません。</p>
            <p><strong>2手指し（マルセイユ）</strong>：1回の手番で<strong>2回</strong>指します（同じ駒を2回動かしてもかまいません）。白の最初の手番だけは1回です。<strong>1回目で王手をかけたら</strong>、そこで相手の番になります。王手をされたら、1回目で逃れます。どちらの手でも、自分のキングを攻撃される形にはできません。アンパッサンは、相手が直前の手番で2マス進めたポーンを、自分の手番の<strong>1回目</strong>にだけ取れます。2回目に指せる手がなければ引き分け（ステイルメイト）です。勝ち方・霧・持ち駒は一緒に選べません。</p>
            <p><strong>プログレッシブ</strong>：指す数が手番ごとに増えます（白1手、黒2手、白3手、黒4手…）。<strong>王手をかけたら</strong>、残りの手があってもそこで相手の番になります。王手をされたら、<strong>1手目で</strong>逃れます（逃れられなければ詰み）。どの手でも、自分のキングを攻撃される形にはできません。アンパッサンは、相手が直前の手番で2マス進めて残っているポーンを、手番の<strong>1手目</strong>にだけ取れます。手番の途中で指せる手がなくなったら引き分け（ステイルメイト）です。10手番続けて駒を取らずポーンも動かなければ引き分けです（50手と同一局面の決まりはありません）。勝ち方・霧・持ち駒は一緒に選べません。帯に、この手番の残りの手数が出ます。</p>
            ${pic('progressive')}
            <p><strong>ダックチェス</strong>：駒を指したら、同じ手番で<strong>アヒル</strong>を別の空いた升へ動かします（駒の行き先を押したあと、アヒルの升を押します。動かした駒をもう一度押すと指し直せます）。アヒルの升には進めず、通り抜けることもできません（ナイトは飛び越えます）。王手はなく、<strong>相手のキングを取ったら勝ち</strong>です。指せる手が1つもなくなった人は勝ちです。引き分けは、キングだけが残る・同じ局面が3回・50手・合意。勝ち方は「ふつう」か「王を中央へ」で、駒落ちも選べます。</p>
            <h3 data-tab="特別ルール">駒落ち</h3>
            <p>強さに差があるときは、片方の駒を1つ外して始められます。CPU の強さとは別に選べます。<strong>ナイト落ち</strong>（b 列のナイト）・<strong>ルーク落ち</strong>（a 列のルーク。その側へのキャスリングはできません）・<strong>クイーン落ち</strong>の順に、外される側が不利になります。</p>
            <p>CPU 戦では CPU とあなたのどちらが落とすか、2人で遊ぶときは白と黒のどちらが落とすかを選びます。先に指すのは、いつもどおり白です。オンラインでは、ホストがロビーで選びます。</p>
            <h3 data-tab="特別ルール">チェックと引き分け</h3>
            <p>キングが攻撃されている状態をチェックといい、すぐに外さなければなりません。指せる手がなく、チェックもされていないときは<strong>ステイルメイト</strong>で引き分けです。</p>
            <p>ほかに、同じ局面が3回現れたとき、50手ずつポーンを動かさず駒も取らなかったとき、どちらもメイトできない駒しか残っていないとき（キング同士など）、引き分けの提案を受けたときも引き分けです。投了するとその場で負けです。</p>
            <h3 data-tab="変わり種">勝ち方</h3>
            <p>タイトル画面（オンラインはロビー）の「勝ち方」で選べます。<strong>王手3回</strong>は、相手に王手を3回かけても勝ちです（帯に残りの回数が出ます）。<strong>王を中央へ</strong>は、自分のキングが中央の4つの升（d4・e4・d5・e5）に着いても勝ちです。チェックメイトは、どちらでも勝ちです。引き分けになる駒不足は、王手3回はキング同士だけ、王を中央へはありません。</p>
            <h3 data-tab="変わり種">霧</h3>
            <p>見えるのは、<strong>自分の駒がいる升と、自分の駒が動ける・取れる升だけ</strong>です。ほかの升は霧に隠れます。王手や詰みの知らせはなく、<strong>相手のキングを取ったら勝ち</strong>です。キングを取られる手も指せるので、気をつけてください（キャスリングも、攻撃されていてもできます）。相手の手は棋譜に「？」と出て、終局のあとに盤と棋譜が全部見えます。</p>
            <p>霧では、待ったと王手3回は使えません。2人で1台を使うときは、交代のたびに盤を隠すので、端末を渡してから押してください。観戦する人には、対局中は駒が見えません。CPU も、見えた駒と、最後に見た場所だけを頼りに考えます。</p>
            <h3 data-tab="変わり種">負けたほうが勝ち</h3>
            <p>「勝ち方」の<strong>負けが勝ち</strong>を選びます。<strong>取れる手があるときは、必ず取ります</strong>（取る駒がオレンジの枠、取られる駒が赤い枠で出ます）。自分の番に、<strong>駒がすべてなくなっているか、動けなくなっていれば勝ち</strong>です。</p>
            <p>キングはふつうの駒で、王手も詰みもなく、キャスリングはできません。ポーンはキングにも成れます。チェス960 とは一緒に遊べますが、霧・持ち駒・駒落ちとは一緒にできません。</p>
            <h3 data-tab="変わり種">爆発（アトミック）</h3>
            <p>「勝ち方」の<strong>爆発</strong>を選びます。駒を取ると爆発し、<strong>取った駒・取られた駒と、まわり8升の駒</strong>が盤から消えます（<strong>まわりのポーンは残ります</strong>）。<strong>相手のキングを爆発させたら勝ち</strong>です。チェックメイトでも勝ちです。</p>
            <p>自分のキングが消える手は指せないので、キングは駒を取れません。キングどうしが隣り合っている間は、取れば両方消えるので、王手になりません。チェス960・小さい盤・駒落ちとは一緒に遊べますが、霧・持ち駒・大軍とは一緒にできません。引き分けになる駒不足は、キング同士だけです。</p>
            <h3 data-tab="変わり種">ポーンの大軍</h3>
            <p>「遊び方」の<strong>大軍</strong>を選ぶと、白はキングと<strong>32個のポーン</strong>（2〜5段目）、黒はふつうの軍で始めます。先に指すのは大軍の白です。CPU 戦と2人で遊ぶときは「手番」で、オンラインはロビーで、大軍を持つ側を選びます。大軍のキングはキャスリングできません。駒の動きと勝ち負けはふつうのチェスと同じです。勝ち方・霧・持ち駒・駒落ちは一緒に選べません。</p>
            <p><strong>王の競走</strong>：「遊び方」で選びます。ポーンはなく、両軍とも下の2段に並びます（白は右、黒は左）。<strong>自分のキングを先に8段目（印のついた段）へ運んだら勝ち</strong>です。<strong>王手をかける手も、キングが取られる升へ動く手も指せない</strong>ので、詰みはありません。白が着いた直後の番に黒も着いたら<strong>引き分け</strong>です。指せる手がない・同じ局面が3回・50手・合意でも引き分けです。勝ち方・霧・持ち駒・駒落ちは一緒に選べません。</p>
            ${pic('race')}
            <h3 data-tab="変わり種">取った駒を打てる</h3>
            <p>取った駒は自分の<strong>持ち駒</strong>になり、自分の番に、動かす代わりに空いた升へ打てます。帯の持ち駒を押すと、打てる升が光ります。<strong>ポーンは1段目と8段目に打てません</strong>。成った駒は、取るとポーンに戻ります。打って王手やチェックメイトにしてもかまいません。</p>
            <p>棋譜では「N@f3」（ナイトを f3 に打つ）のように書きます。駒がなくならないので、駒不足の引き分けはありません。王手3回・王を中央へ・チェス960・駒落ちと一緒に遊べます。霧とは一緒にできません。</p>
            <h3 data-tab="詰めチェス">詰めチェス</h3>
            <p>タイトル画面の「詰めチェス」から遊びます。白を指して、決められた手数以内に黒のキングをチェックメイトする問題です。<strong>1手・2手・3手詰め</strong>があり、解けた問題には印が付きます。</p>
            <p>最初の手の正解は1つだけです。黒は、詰むまでがいちばん長くなる手で応じます。詰まなくなる手を指したら「1手戻す」でやり直せます。「ヒント」は次に動かす駒を光らせ、もう一度押すと行き先も光らせます。「答え」は詰みまで指して見せます（答えを見た回は、解けた印が付きません）。</p>
            <h3 data-tab="操作">操作</h3>
            <p>自分の駒を押すと動ける升が光ります。光る升を押すと動かします。相手の駒を押すと（相手の番はどの駒でも）、その駒の利きが紫で出ます。上のボタンは左から、ホーム・盤の向きを変える・待った（CPU 戦では自分の手と CPU の手をまとめて戻す）・引き分けの提案・投了・遊び方です。電球のボタンを押すと、おすすめの手の駒を選び、動かす先の升を光らせます。</p>
            <p>終局のあとは、棋譜の欄の両端の ‹ › で、手順を1手ずつ見返せます（オンラインで途中からつないだときは、つないだ所から）。見返している間は、評価が大きく動いた手（分かれ目）を ◆ で示し、その局面では一番の手を盤に出します。霧の対局でも、終局のあとに調べます。</p>
            <p>結果の窓の「棋譜をコピー」で、指した手順を PGN の文字でコピーできます（ふつうとチェス960。駒落ちも可。霧・持ち駒・ほかの勝ち方と遊び方には出ません）。</p>
            <h3 data-tab="操作">持ち時間</h3>
            <p>タイトル画面（オンラインはロビー）で選べます。<strong>切れ負け</strong>（3分・5分・10分）は、持ち時間を使い切ると負けです。<strong>3分+2秒</strong>・<strong>5分+5秒</strong>は、1手指すたびに2秒・5秒が足されます（フィッシャー方式）。</p>
            <p>時計は、手番の人（引き分けの提案中は答える人）の分が減ります。残り10秒で時計が赤くなり、音で知らせます。時間切れでも、ふつうのチェスでは、相手の駒がキングだけ（かキングと小駒1つ）でメイトできないときは引き分けです（王を中央へ・負けが勝ち・持ち駒・王の競走は、相手の勝ちです）。CPU 戦では、アプリを閉じている間は時計が止まります（オンラインでは止まりません）。</p>
            <h3 data-tab="操作">CPU の強さ</h3>
            <p>やさしい・ふつう・つよい の3つ。強いほど先の手まで読みます。ふつうは、ときどき見落とします。引き分けの提案は、CPU が形勢を読んで受けるか決めます。</p>`;
    }

    // ---- 終局のあとの見返し ----

    // delta 手進む（負なら戻る）。盤などの表示だけを変え、音や演出は出し直さない
    stepReview(delta) {
        const controller = this.controller;
        if (!controller || !this.view?.over) return;
        this.review.step(delta, this.reviewFill());
        // 見返し始めたら、結果の窓はあとから出さない
        this.resultTimer?.();
        this.resultTimer = null;
        this.resultShown = true;
        this.hint = null;
        this.recordFinished();   // 結果の窓を出さないので、ここで記録する
        this.render();
    }

    loadTurning() {
        this.turningLoad ??= import('./turning-points.js').then(({ createTurningPoints, framesOf }) => {
            this.framesOf = framesOf;
            this.turning = createTurningPoints({
                root: () => $('#screen-game'),
                judge: this.feed.judge,
                schedule: this.feed.schedule,
                cancel: this.feed.cancel,
                threshold: THRESHOLD,
                describe: (mark, position) => describe(mark, position, COLOR_NAME),
                jump: (index) => this.jumpReview(index),
                onDone: () => this.render()
            });
            this.render();
        }).catch((error) => {
            console.error(error);
            this.toast('分かれ目を読み込めませんでした。ページを開き直してください');
        });
    }

    // 見返している間だけ、分かれ目の欄を出して調べる（霧の対局も、終局のあとだけ）
    updateTurning(view, review) {
        if (!view.over) return this.resetTurning();
        if (!review?.reviewing) return this.turning?.hide();
        if (!this.turning) return this.loadTurning();
        this.turnFrames ??= this.framesOf(this.review, view, this.reviewFill());
        const at = Math.max(0, this.turnFrames.findIndex(frame => frame.ply === review.ply));
        return this.turning.show({ load: () => this.feed.use(this.turnFrames), at });
    }

    resetTurning() {
        this.turnFrames = null;
        this.turning?.reset();
        this.feed.reset();
    }

    // 分かれ目の局面（index 番目）へ移る
    jumpReview(index) {
        if (!this.turnFrames?.[index] || !this.view?.over) return;
        const fill = this.reviewFill();
        this.review.step(-1e9, fill);
        for (let i = 0; i < index; i++) this.review.step(1);
        this.stepReview(0);
    }

    // 「続きから」の対局の、はじめの方の局面を作り直す（端末の中の対局だけ）
    reviewFill() {
        const controller = this.controller;
        return controller.isOnline ? null : () => replayViews(Game, controller.game.persist(), game => createGameView(game, null));
    }

    // ---- ゲーム画面 ----

    render() {
        if (!this.controller) return;
        const view = this.controller.getView();
        const prev = this.view;
        this.view = view;
        // 霧の対局が終わったら、隠れていた局面を見返せるように作り直す
        if (view.fog && view.over && !this.revealed) {
            this.revealed = true;
            this.review.reset();
            revealedFrames(view).forEach(frame => this.review.record(frame));
        }
        // ヒントと待ったはローカル対戦だけ
        $('#hint').hidden = Boolean(this.controller.isOnline) || view.over;
        // 終局のあとは、使えなくなるヒントの代わりに「もう一度」「結果」を出す（結果を閉じて盤を見ても戻れる）
        $('#again-board').hidden = !view.over || Boolean(this.controller.lobby?.spectator);
        $('#result-open').hidden = !view.over;
        $('#undo').hidden = Boolean(this.controller.isOnline);
        if (!view.moving || (this.selected && !view.moves.some(m => m.from === this.selected))) this.selected = null;
        // 待った・終局などで手番が変わったら、アヒルを置く途中の手は捨てる
        if (this.pendingDuck && (this.pendingDuck.ply !== view.ply || !view.moving || view.over)) this.pendingDuck = null;
        this.playEvents(view, prev);
        this.review.record(view);
        const shown = this.review.apply(view);   // 見返しの間は、過去の局面
        const review = this.review.status(view, !this.controller.isOnline);
        this.renderSides(shown);
        // 霧の2人対戦：番が替わったら、端末を渡すまで盤を隠す
        const cover = view.fog && !view.over && view.twoPlayers && view.you !== this.handoffSeat;
        this.renderBoard(cover ? { ...shown, board: shown.board.map(() => ''), visible: [], moves: [], lastMove: null, lost: null } : shown);
        if (cover && !$('#handoff').open) {
            $('#draw-offer').close();
            $('#handoff-text').textContent = `${COLOR_NAME[view.you]}の番です。端末を渡してから、押してください。`;
            $('#handoff').showModal();
            this.coveredAt = performance.now();
        } else if (!cover && $('#handoff').open) {
            $('#handoff').close();
        }
        // 受け渡しの間は、指し手の欄も伏せる
        this.renderMoves(cover ? { ...view, sans: view.sans.map(() => '？') } : view, review);
        paintReviewButtons($('#screen-game'), review);
        this.updateTurning(view, review);
        $('#undo').disabled = !view.canUndo;
        $('#offer-draw').disabled = view.over || view.thinking || !view.canOfferDraw;
        $('#resign').disabled = view.over;
        $('#resign').hidden = view.over; // 終局のあとは、帯の場所を「結果」に譲る
        $('#offer-draw').hidden = view.over;
        // 2人で遊ぶとき、引き分けの提案に答える
        const answering = !cover && !view.over && view.drawOffer !== null && view.myTurn;
        if (answering && !$('#draw-offer').open) {
            $('#draw-offer-text').textContent = `${COLOR_NAME[view.drawOffer]}が引き分けを提案しています。`;
            $('#draw-offer').showModal();
        } else if (!answering && $('#draw-offer').open) {
            $('#draw-offer').close();
        }
        // 次に同じ局面になると引き分け、を対局に1回だけ知らせる（古いサーバーのビューには repetition がない）
        if (!view.over && view.repetition === 2 && !this.repetitionTold) {
            this.repetitionTold = true;
            this.toast('同じ局面が2回目です。もう1回で引き分けになります', 3200);
        }
        // 2手指し：1回目を指したあと、もう1回指せることを知らせる
        if (view.secondMove && view.moving && !view.over && this.secondTold !== view.ply) {
            this.secondTold = view.ply;
            this.toast(view.progressive ? `あと${view.movesLeft}回指せます` : 'もう1回指せます');
        }
        if (!view.over) this.resultShown = false;
        if (view.over && !$('#result').open && !this.resultTimer && !this.resultShown) {
            this.resultTimer = Motion.afterIdle(() => {
                this.resultTimer = null;
                this.showResult();
            }, RESULT_DELAY_MS);
        }
    }

    bottomSeat() {
        return this.flipped ? 1 : 0;
    }

    // 席の呼び名（CPU 戦は「あなた」「CPU（強さ）」、2人で遊ぶときは「白」「黒」）
    seatLabel(view, seat) {
        const p = view.players[seat];
        if (p.isCPU) return `CPU（${LEVEL_NAMES[normalizeLevel(p.cpuLevel)]}）`;
        if (this.controller?.isOnline) return seat === view.you ? 'あなた' : p.name;
        return view.players.some(q => q.isCPU) ? p.name : COLOR_NAME[seat];
    }

    renderSides(view) {
        const material = [0, 1].map(seat => view.captured[seat].reduce((s, c) => s + PIECE_VALUE[c], 0));
        // 駒落ちで最初からない駒の分は、相手の駒得に入れる
        if (view.handicap) material[1 - view.handicapSeat] += PIECE_VALUE[HANDICAPS[view.handicap].piece.toLowerCase()];
        const side = (seat) => {
            const active = !view.over && view.actor === seat;
            const thinking = active && view.players[seat].isCPU;
            const won = view.over && view.winner === seat;
            // 取った駒（相手の色）を、価値の高い順に
            const caps = [...view.captured[seat]].sort((a, b) => PIECE_VALUE[b] - PIECE_VALUE[a])
                .map(c => pieceSvg(seat === 0 ? c : c.toUpperCase(), 'cap')).join('');
            // 持ち駒の遊び方は、駒得の代わりに持ち駒を出す
            const lead = view.drops || view.goal === 'anti' || view.variant === 'horde' ? 0 : material[seat] - material[1 - seat];
            const usable = this.controller && this.canMove() && view.current === seat;
            const pocket = view.drops ? DROP_ORDER.filter(c => view.pockets[seat][c]).map(c => `<button type="button" class="pocket-piece" data-seat="${seat}" data-drop="${c}" aria-label="持ち駒の${PIECE_NAME[c]} ${view.pockets[seat][c]}個"${usable ? '' : ' disabled'}>${pieceSvg(seat === 0 ? c.toUpperCase() : c)}<span>${view.pockets[seat][c]}</span></button>`).join('') : '';
            const king = pieceSvg(seat === 0 ? 'K' : 'k', 'who');
            // 王手3回は、あと何回で勝ちかを出す
            const checks = view.goal === 'threecheck' ? `<span class="checks-left" title="王手の残り">王手あと${CHECKS_TO_WIN - view.checks[seat]}</span>` : '';
            // プログレッシブは、この手番の残りの手数を出す
            const series = view.progressive && active ? `<span class="checks-left">あと${view.movesLeft}手</span>` : '';
            const clock = view.clock ? `<span class="clock" data-clock-seat="${seat}"></span>` : '';
            return `<div class="side ${active ? 'active' : ''} ${thinking ? 'thinking' : ''} ${won ? 'won' : ''}" data-seat="${seat}">
                ${king}<span class="name">${escapeHtml(this.seatLabel(view, seat))}</span>
                ${view.drops ? `<span class="pocket" aria-label="持ち駒">${pocket}</span>` : `<span class="caps">${caps}</span>`}${lead > 0 ? `<span class="lead">+${lead}</span>` : ''}${checks}${series}${clock}</div>`;
        };
        const bottom = this.bottomSeat();
        $('.play-area').classList.toggle('has-pockets', !!view.drops);
        $('#side-top').innerHTML = side(1 - bottom);
        $('#side-bottom').innerHTML = side(bottom);
        this.updateClocks();
    }

    // ---- 持ち時間 ----

    // 時計の数字だけを描き直す。手番の時計は、手番が始まった時刻からの経過を引いて出す
    updateClocks() {
        const v = this.view;
        paintClocks(v, this.controller, this, () => music.play('notify'), v?.ply);
    }

    // 画面の上から i 段目・左から j 列目の升の名前
    squareAt(row, col, size = 8) {
        return this.flipped ? FILES[size - 1 - col] + (row + 1) : FILES[col] + (size - row);
    }

    // 升の画面上の位置（行, 列）
    displayPos(name, size = 8) {
        const file = FILES.indexOf(name[0]);
        const rank = Number(name[1]);
        return this.flipped ? [rank - 1, size - 1 - file] : [size - rank, file];
    }

    renderBoard(source) {
        // アヒルを置く途中は、駒を動かしたあとの盤を見せる
        const pending = this.pendingDuck?.ply === source.ply && !source.over ? this.pendingDuck : null;
        const view = pending ? { ...source, board: previewBoard(source.board, pending.from, pending.to, pending.promo), moves: [], lastMove: { from: pending.from, to: pending.to } } : source;
        const targets = new Map();
        if (this.selected && this.canMove()) {
            this.movesFrom(this.selected).forEach(m => targets.set(m.to, true));
        }
        if (pending) pending.squares.forEach(sq => targets.set(sq, true));
        const movable = new Set(this.canMove() ? view.moves.map(m => m.from) : []);
        const last = view.lastMove;
        const prev = view.prevMove;   // 2手指し：同じ手番の1つ前の手
        const anim = this.anim;
        const slides = new Map();
        if (anim) {
            slides.set(anim.to, anim.from);
            if (anim.rookTo) slides.set(anim.rookTo, anim.rookFrom);
        }
        this.shown = source;
        // 分かれ目の手の前の局面では、一番の手を盤に示す
        const turn = this.view?.over ? this.turning?.markAt(view.ply) : null;
        const peek = this.peek?.key === view.board.join() ? this.peek.sq : null;
        const threats = new Set(peek === null ? [] : attacksFrom(view.board, indexOf(peek), view.duck ? indexOf(view.duck) : -1).map(nameOf));
        const visible = view.visible ? new Set(view.visible) : null;
        // 負けたほうが勝ち：取らなければならないときは、取れる駒と取られる駒に印を付ける
        const forced = view.mustCapture && this.canMove() ? view.moves : [];
        const must = new Set(forced.map(m => m.from));
        const victims = new Set(forced.map(m => m.to));
        const size = view.size ?? 8;   // 古いサーバーのビューには size がない
        const blasted = new Set((last?.exploded ?? []).map(gone => gone.at)); // 爆発で駒が消えた升
        const cells = [];
        for (let row = 0; row < size; row++) {
            for (let col = 0; col < size; col++) {
                const sq = this.squareAt(row, col, size);
                const code = view.board[indexOf(sq)];
                const dark = (row + col) % 2 === 1;
                const cls = ['cell', dark ? 'dark' : 'light'];
                if ((last && (last.from === sq || last.to === sq)) || (prev && (prev.from === sq || prev.to === sq))) cls.push('last');
                if (sq === this.selected) cls.push('selected');
                if (this.hint?.ply === view.ply && (this.hint.to === sq && !pending || pending && this.hint.duck === sq)) cls.push('recommended');
                if (turn && (turn.from === sq || turn.to === sq || turn.duck === sq)) cls.push('recommended');
                if (view.check === sq) cls.push('check');
                if (blasted.has(sq)) cls.push('blast');
                if (movable.has(sq)) cls.push('movable');
                if (must.has(sq)) cls.push('must');
                if (victims.has(sq)) cls.push('victim');
                if (threats.has(sq)) cls.push('threat');
                if (sq === peek) cls.push('peek');
                const hidden = visible !== null && !visible.has(indexOf(sq));
                if (hidden) cls.push('fog');
                if ((view.goal === 'hill' && isHillSquare(sqOf(sq))) || (view.variant === 'racing' && sq[1] === '8')) cls.push('hill');
                if (view.lost?.at === sq) cls.push('lost');
                let piece = '';
                if (code) {
                    const from = slides.get(sq);
                    let style = '';
                    let pcls = '';
                    if (from) {
                        const [r0, c0] = this.displayPos(from, size);
                        style = ` style="--dx:${c0 - col};--dy:${r0 - row}"`;
                        pcls = 'slide';
                    }
                    piece = `<span class="pc ${pcls}"${style}>${pieceSvg(code)}</span>`;
                }
                if (view.duck === sq && !pending) piece = `<span class="pc">${duckSvg()}</span>`;
                // 取れる升は輪、空いた升は点（アンパッサンは空いた升でも取る手なので輪）
                const takes = pending ? false : code || (this.selected && !this.selected.endsWith('@') && view.board[indexOf(this.selected)].toLowerCase() === 'p' && this.selected[0] !== sq[0]);
                const hint = targets.has(sq) ? `<span class="${takes ? 'ring' : 'dot'}"></span>` : '';
                const coordFile = row === size - 1 ? `<span class="coord file">${sq[0]}</span>` : '';
                const coordRank = col === 0 ? `<span class="coord rank">${sq[1]}</span>` : '';
                const label = view.duck === sq && !pending ? `${sq}（アヒル）` : code ? `${sq}（${COLOR_NAME[colorOfCode(code)]}の${PIECE_NAME[code.toLowerCase()]}）` : hidden ? `${sq}（霧）` : sq;
                cells.push(`<button class="${cls.join(' ')}" data-sq="${sq}" aria-label="${label}">${coordFile}${coordRank}${piece}${hint}</button>`);
            }
        }
        $('#board').innerHTML = cells.join('');
        $('#board').style.gridTemplateColumns = $('#board').style.gridTemplateRows = `repeat(${size}, 1fr)`;
        document.querySelectorAll('button[data-drop]').forEach(button => {
            button.classList.toggle('chosen', this.selected === `${button.dataset.drop}@` && Number(button.dataset.seat) === view.current);
        });
        $('#board').classList.toggle('mine', this.canMove());
        this.anim = null;
    }

    renderMoves(view, review) {
        const tag = ruleTag(view);
        $('#rule-tag').hidden = !tag;
        $('#rule-tag').textContent = tag;
        const el = $('#moves');
        if (this.pendingDuck && !review?.reviewing) {
            el.innerHTML = '<span class="moves-empty">アヒルの升を選ぶ（動かした駒で指し直し）</span>';
            return;
        }
        if (!view.sans.length) {
            el.innerHTML = view.variant === 'chess960' ? `<span class="moves-empty">チェス960・No.${view.startPos}（${chess960Rank(view.startPos)}）</span>` : '<span class="moves-empty">棋譜</span>';
            return;
        }
        // 開始の局面が黒番なら、1手目は「1... 」から
        const blackFirst = view.startFen.split(' ')[1] === 'b';
        const parts = [];
        view.sans.forEach((san, i) => {
            // 2手指しは、手番ごとに番号を付ける（1手目と2手目は続けて並べる）
            const ply = view.turns ? view.turns[i] : i + (blackFirst ? 1 : 0);
            if (i === 0 || (view.turns ? view.turns[i] !== view.turns[i - 1] : ply % 2 === 0)) parts.push(`<span class="no">${Math.floor(ply / 2) + 1}.${ply % 2 ? '..' : ''}</span>`);
            parts.push(`<span class="san ${i === (review?.reviewing ? review.ply : view.sans.length) - 1 ? 'now' : ''}">${escapeHtml(san)}</span>`);
        });
        el.innerHTML = parts.join('');
        if (!review?.reviewing) {
            el.scrollLeft = el.scrollWidth;
            return;
        }
        // 見返している手を、欄の真ん中に出す
        const now = el.querySelector('.now');
        el.scrollLeft = now ? el.scrollLeft + now.getBoundingClientRect().left - el.getBoundingClientRect().left - el.clientWidth / 2 : 0;
    }

    // ---- 出来事の演出 ----

    // 効果音：新しいできごとを見て、1回の更新に1つだけ鳴らす
    // 自分の手（2人で遊ぶときは両方の手）は置く音、取ったら取る音。CPU の手のあとは自分の番の音。
    // 終局は引き分けなら知らせ、2人で遊ぶときは勝ちの音、CPU 戦は勝ち・負け
    playSounds(view, fresh) {
        const end = fresh.find(e => e.type === 'end');
        if (end) {
            if (end.winner === null) return music.play('notify');
            return music.play(view.twoPlayers || end.winner === view.you ? 'win' : 'lose');
        }
        const move = fresh.filter(e => e.type === 'move').at(-1);
        if (move) {
            if (view.twoPlayers || move.seat === view.you) return music.play(move.captured ? 'capture' : 'place');
            return music.play(view.myTurn ? 'turn' : 'notify');
        }
        if (fresh.some(e => (e.type === 'drawOffer' || e.type === 'drawDeclined') && e.seat !== view.you)) music.play('notify');
    }

    playEvents(view, prev) {
        const fresh = view.events.filter(e => e.seq > this.lastSeq);
        // 待ったで最初まで戻すと events が空になるので 0 に戻す（オンラインは待ったがないので、前の番号を残す）
        this.lastSeq = view.events.at(-1)?.seq ?? (this.controller?.isOnline ? this.lastSeq : 0);
        if (!prev || !fresh.length) return;
        this.playSounds(view, fresh);
        const move = [...fresh].reverse().find(e => e.type === 'move');
        if (move?.from && !reduceMotion()) {
            this.anim = { from: move.from, to: move.to, rookFrom: move.rookFrom, rookTo: move.rookTo };
            Motion.hold(200); // 駒の滑る動き（CSS）が終わるまで CPU を待たせる
        }
        // 霧：自分の駒が取られたことは知らせる
        if (view.fog && !view.over && view.lost && move && move.seat !== view.you) this.toast(`${view.lost.at} の${PIECE_NAME[view.lost.piece]}が取られました`, 2200);
        const declined = fresh.filter(e => e.type === 'drawDeclined').at(-1);
        if (declined && !view.over) this.toast(`${this.seatLabel(view, declined.seat)}は引き分けを断りました`);
        else if (move?.check && !view.over) this.toast('チェック');
        else if (view.mustCapture && view.moving && !prev.mustCapture) this.toast('取れる手があるので、必ず取ります');
    }

    // ---- ダイアログ ----

    // 勝敗は結果の窓で記録する（終局の直後は待ったで取り消せる）。窓が出る前に離れるときは、ここで記録する
    recordFinished() {
        if (this.view?.over) this.recordLocalResult(this.view);
    }

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id は始めた時刻から作る（同じ対戦を2回数えない。始めた時刻は保存に持たせる）
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || !view?.over || !view.result) return;
        if (controller.humanSeats.length !== 1) return;
        const startedAt = controller.game.options.startedAt;
        if (!startedAt) return;
        const id = `${GAME}-${startedAt}`;
        if (this.recordedId === id) return;
        this.recordedId = id;
        const { winner } = view.result;
        const outcome = winner === null ? 'draw' : winner === controller.humanSeats[0] ? 'win' : 'loss';
        recordResult({ game: GAME, id, outcome });
    }

    showResult() {
        this.recordLocalResult(this.view);
        const v = this.view;
        if (!v || !v.over || !v.result) return;
        this.resultShown = true;
        const { winner, reason } = v.result;
        const title = winner === null ? '引き分け'
            : v.twoPlayers ? `${COLOR_NAME[winner]}の勝ち`
                : winner === v.you ? 'あなたの勝ち' : `${this.seatLabel(v, winner)}の勝ち`;
        $('#result-title').textContent = title;
        const moves = v.turns ? Math.floor((v.turns.at(-1) ?? -2) / 2) + 1 : Math.ceil(v.sans.length / 2);
        const variant = (v.variant === 'chess960' ? `・チェス960（No.${v.startPos}）` : v.variant && v.variant !== 'standard' ? `・${VARIANTS[v.variant].name}` : '')
            + (v.goal && v.goal !== 'standard' ? `・${GOALS[v.goal].name}` : '') + (v.fog ? '・霧' : '') + (v.drops ? '・持ち駒' : '');
        const odds = v.handicap ? `・${COLOR_NAME[v.handicapSeat]}の${handicapLabel(v.handicap)}` : '';
        $('#result-text').textContent = `${REASONS[reason]}${reason === 'resign' && winner !== null ? `（${this.seatLabel(v, 1 - winner)}）` : ''}・${moves}手${variant}${odds}`;
        $('#result-why').textContent = v.fog && reason === 'stalemate' ? '指せる手がないので引き分けです' : (v.variant === 'duck' && reason === 'material' ? KINGS_ONLY_WHY : v.goal === 'anti' && reason === 'material' ? ANTI_MATERIAL_WHY : DRAW_WHY[reason]?.(v.current) ?? '');
        showRecordCopy($('#record-copy'), pgnText(v, { level: this.controller?.game?.players.find(p => p.isCPU)?.cpuLevel }));
        $('#result').showModal();
    }

    toast(message, ms = 1400) {
        const el = $('#toast');
        el.textContent = message;
        // 盤（とヒントの印）を隠さないように、盤のすぐ上に出す。盤が見えていない画面では、CSS の場所のまま
        const board = $('#board').getBoundingClientRect();
        el.style.top = board.height ? `${Math.max(8, board.top - el.offsetHeight - 8)}px` : '';
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), ms);
    }
}

