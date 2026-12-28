/**
 * 画面（タイトル・ゲーム・終わり・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * - 動かせる駒が光る。駒を押すと行き先が光り、行き先を押すと動く。連続ジャンプは、着く先を順に押す
 * - 取れるときは必ず取る。取れる駒だけが光り、ほかの駒を押すと理由を知らせる
 * - 駒は斜めに跳んで動き、取られた駒は跳び越えられたところで消える。CPU の手も同じ動きで見せる
 * - 自分の駒が下になるように、盤を向きに合わせる（白で遊ぶときは盤を回す）
 */

import { SIZE, SIZES, WHITE, colorOf, squareName, samePath, pathName } from './rules.js';
import { createSeed } from './random.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import Game from './game.js';
import { createGameView } from './game-view.js';
import { createReview, replayViews, paintReviewButtons, reviewStepOf, reviewLabel } from './review-kit.js';
import { createTurningPoints, framesOf } from './turning-points.js';
import { judge, describe, THRESHOLD } from './turning-judge.js';
import { normalizeLevel } from './cpu-player.js';
import { symbolsSvg, pieceSvg, COLOR_NAME, PIECE_NAME } from './art.js';
import { pic } from './help-pictures.js';
import { music } from './music.js';
import { bindDrawOffer, paintDrawOffer, drawStatus, announceDrawOffer } from './draw-offer-ui.js';
import { pdnText } from './notation.js';
import { showRecordCopy } from './record-copy.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { getServerUrl } from './online-config.js';
import { recordResult, currentUser } from './netplay/user-stats.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';
import { withClockUI, clockSetting } from './clock-ui.js';
import { FISCHER_PRESETS } from './clock-kit.js';

mountLevelNote(globalThis.document?.querySelector?.('#cpu-level'));

const GAME = 'checkers';

const SETTINGS_KEY = 'checkers.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const RESULT_DELAY_MS = 1000;
const STEP_MS = 260;      // 1跳びの長さ
const DRAW_WARN_PLIES = 20;   // 取る手が出ないまま、引き分けまで残りがこの手数以下なら知らせる
const RULE_OPTIONS = [{ value: 'standard', label: 'ふつう' }, { value: 'misere', label: '逆ルール' }];
const KING_OPTIONS = [{ value: 'step', label: '1マス' }, { value: 'flying', label: 'とんで来る王' }];
const SIZE_OPTIONS = SIZES.map(n => ({ value: String(n), label: `${n}×${n}` }));

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const reduceMotion = () => !Motion.enabled(); // 速さが「なし」（動きを減らす設定を含む）

function loadSettings(key = SETTINGS_KEY) {
    const defaults = { mode: 'cpu', level: 'normal', color: 1, size: SIZE, rule: 'standard', king: 'step', opening: 'standard' };
    try {
        const saved = loadJson(key, {});
        return {
            mode: ['cpu', 'two'].includes(saved.mode) ? saved.mode : defaults.mode,
            level: normalizeLevel(saved.level ?? defaults.level),
            color: [1, 2].includes(saved.color) ? saved.color : defaults.color,
            size: SIZES.includes(saved.size) ? saved.size : defaults.size,
            rule: ['standard', 'misere'].includes(saved.rule) ? saved.rule : defaults.rule,
            king: saved.king === 'flying' ? 'flying' : defaults.king,
            opening: saved.opening === 'random' ? 'random' : defaults.opening
        };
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
        this.hintPath = null;   // ヒントのおすすめの手（path）
        this.sel = null;        // 選んでいる手の途中（元のマスから、ここまで押した着地点の並び）
        this.view = null;
        this.lastSeq = 0;
        this.review = createReview({ fields: ['board', 'current', 'lastMove', 'ply', 'counts'] });
        this.anim = null;       // 動かした駒の演出 { path, captured, promote }
        this.resultTimer = null;
        this.resultShown = false;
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
            title: 'チェッカー',
            game: 'checkers',
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 700,
            minPlayers: 2,
            maxPlayers: 2,
            // 部屋の設定：盤の大きさ（8×8・10×10）とルール（ふつう・逆ルール）。文字で持つ
            settings: [
                { key: 'size', label: '盤の大きさ', options: SIZE_OPTIONS },
                { key: 'rule', label: 'ルール', options: RULE_OPTIONS },
                { key: 'king', label: '王の動き', options: KING_OPTIONS },
                { key: 'opening', label: '出だし', options: [{ value: 'standard', label: 'ふつう' }, { value: 'random', label: 'ランダム' }] },
                clockSetting(FISCHER_PRESETS),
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
        if (this.hintPath !== null) {
            this.hintPath = null;
            let now = true;
            this.controller.requestHint?.((command) => {
                this.hintPath = command?.path ?? null;
                if (!now) this.render();
            });
            now = false;
        }
        this.render();
    }

    onControllerError(message) {
        this.shown = null;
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
        this.hintPath = null;
        this.sel = null;
        this.shown = null;
        this.resultTimer?.();
        this.resultTimer = null;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        this.view = null;
        this.review.reset();
        this.turning.reset();
        this.turnFrames = null;
        this.anim = null;
        this.resultShown = false;
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.lastSeq = this.controller.getView().events.at(-1)?.seq ?? 0;
        this.render();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { mode, level, color, size, rule, king, opening } = this.settings;
        const players = mode === 'two'
            ? [{ name: '赤', isCPU: false }, { name: '白', isCPU: false }]
            : [{ name: currentUser() || 'あなた', isCPU: false }, { name: 'CPU', isCPU: true, cpuLevel: level }];
        if (mode === 'cpu' && color === 2) players.reverse();
        // 既定（8×8・ふつう）のときは、設定を記録に入れない（従来の記録と同じ）
        this.startGame({ players, options: { startedAt: Date.now(), ...(size !== SIZE ? { size } : {}), ...(rule === 'misere' ? { misere: true } : {}), ...(king === 'flying' ? { flying: true } : {}), ...(opening === 'random' ? { opening, seed: createSeed() } : {}) } });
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
        this.turning.reset();
        this.turnFrames = null;
        this.review.reset();
        this.controller?.stop();
        this.controller = null;
        this.hintPath = null;
        this.sel = null;
        this.shown = null;
        this.resultTimer?.();
        this.resultTimer = null;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
    }

    bindStatic() {
        $('#screen-game').addEventListener('click', (event) => {
            const delta = reviewStepOf(event);
            if (delta) this.stepReview(delta);
        });
        const pick = (selector, key, parse = (v) => v) => $(selector).addEventListener('click', (event) => {
            const button = event.target.closest('button[data-value]');
            if (!button) return;
            this.settings[key] = parse(button.dataset.value);
            saveSettings(this.settings);
            this.renderSetup();
        });
        pick('#mode', 'mode');
        pick('#cpu-level', 'level');
        pick('#color', 'color', Number);
        pick('#size', 'size', Number);
        pick('#rule', 'rule');
        $('#king-flying').addEventListener('click', () => {
            this.settings.king = this.settings.king === 'flying' ? 'step' : 'flying';
            saveSettings(this.settings);
            this.renderSetup();
        });
        $('#opening-random').addEventListener('click', () => {
            this.settings.opening = this.settings.opening === 'random' ? 'standard' : 'random';
            saveSettings(this.settings);
            this.renderSetup();
        });
        guardStart($('#start'), peekSavedGame, () => this.newGame());
        $('#resume').addEventListener('click', () => {
            const saved = loadSavedGame();
            if (saved) this.startGame(saved);
            else {
                notifyBrokenSave();
                this.showTitle();
            }
        });
        $('#again').addEventListener('click', () => {
            if (this.controller?.isOnline) {
                $('#result').close();
                this.online.rematch(); // ロビーを出し、ホストの「もう一度」で再戦する
                return;
            }
            this.playAgain();
        });
        $('#online-button').addEventListener('click', () => this.online.open());
        $('#result-board').addEventListener('click', () => $('#result').close());
        // 盤の画面の「もう一度」は、結果の窓のボタンと同じ処理
        $('#again-board').addEventListener('click', () => $('#again').click());
        $('#result-open').addEventListener('click', () => this.showResult());
        // オンライン対戦は、確かめてから部屋を出る（自分で出たら負け）
        $('#home').addEventListener('click', () => (this.controller?.isOnline ? this.online.confirmLeave() : this.showTitle()));
        $('#undo').addEventListener('click', () => this.undo());
        bindDrawOffer(this);
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        $('#hint').addEventListener('click', () => this.showHint());
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => dialog.close()));
            // 窓の中の余白では閉じない。外側（背景）を押したときだけ閉じる
            // 引き分けの提案は、外を押しても閉じない（答えるまで待つ）
            if (dialog.id !== 'draw-offer') dialog.addEventListener('click', event => {
                if (event.target !== dialog) return;
                const box = dialog.getBoundingClientRect();
                if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.close();
            });
        });
        $('#board').addEventListener('click', (event) => {
            const cell = event.target.closest('[data-sq]');
            if (cell) this.onCell(Number(cell.dataset.sq));
        });
    }

    // ---- 操作 ----

    myTurn() {
        const v = this.view;
        return !!v && !v.over && v.myTurn;
    }

    // いま押せる手（選んでいる途中なら、その続きの手だけ）
    candidates() {
        if (!this.myTurn()) return [];
        const sel = this.sel;
        return sel ? this.view.moves.filter(m => sel.every((sq, i) => m.path[i] === sq)) : this.view.moves;
    }

    onCell(sq) {
        if (!this.myTurn()) return;
        const view = this.view;
        const moves = view.moves;
        const starts = new Set(moves.map(m => m.path[0]));
        const sel = this.sel;
        if (sel) {
            const next = this.candidates().filter(m => m.path[sel.length] === sq);
            if (next.length) {
                this.hintPath = null;
                const path = [...sel, sq];
                const done = moves.find(m => samePath(m.path, path));
                if (done) {
                    // 途中まで画面で進めた跳びは、動きを続きから見せる
                    this.shown = sel.length > 1 ? [...sel] : null;
                    this.sel = null;
                    this.controller?.send({ type: 'move', path });
                } else {
                    this.sel = path;
                    music.play('select');
                    this.render();
                }
                return;
            }
            if (sel.length === 1 && starts.has(sq) && sq !== sel[0]) {
                // 別の動かせる駒に選び直す
                this.sel = [sq];
                music.play('select');
                this.render();
                return;
            }
            // 連続して跳ぶ途中は、行き先でない所を押しても残す。選んでいる駒（元のマスか今のマス）を押すと選びなおす
            if (sel.length > 1 && sq !== sel[0] && sq !== sel.at(-1)) {
                music.play('error');
                this.toast('光っているマスへ跳びます（駒を押すと選びなおせます）');
                return;
            }
            // 選びなおす（同じ駒をもう一度押す・何もない所を押す）
            this.sel = null;
            music.play('cancel');
            this.render();
            return;
        }
        if (starts.has(sq)) {
            this.sel = [sq];
            music.play('select');
            this.render();
            return;
        }
        music.play('error');
        const mine = colorOf(view.you, view.redSeat ?? 0);
        const own = this.hotseat(view) ? colorOf(view.current, view.redSeat ?? 0) : mine;
        const piece = view.board[sq];
        if (piece && ((piece === 1 || piece === 3) === (own === 1))) {
            this.toast(moves.some(m => m.caps.length) ? 'ほかの駒で取れます（光っている駒）' : 'その駒は、動ける先がふさがっています');
        }
    }

    undo() {
        if (!this.controller?.undo()) return;
        music.play('cancel');
        this.sel = null;
        this.resultTimer?.();
        this.resultTimer = null;
        $('#result').close();
    }

    // ---- タイトル・遊び方 ----

    renderSetup() {
        const { mode, level, color, size, rule } = this.settings;
        const mark = (selector, value) => document.querySelectorAll(`${selector} button`).forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === String(value))));
        mark('#mode', mode);
        mark('#cpu-level', level);
        mark('#color', color);
        mark('#size', size);
        mark('#rule', rule);
        $('#king-flying').setAttribute('aria-checked', String(this.settings.king === 'flying'));
        $('#opening-random').setAttribute('aria-checked', String(this.settings.opening === 'random'));
        document.querySelectorAll('.cpu-only').forEach(el => el.classList.toggle('off', mode !== 'cpu'));
    }

    // 盤の一部（4×4）を切り取った絵。赤が白を跳び越える場面で、動かせる駒を光らせ、行き先に印を付ける
    renderTitleArt() {
        const rows = ['...H', '..w.', '.r..', 'r...'];
        $('#title-art').innerHTML = rows.flatMap((row, r) => row.split('').map((ch, c) => {
            const dark = (r + c) % 2 === 1;
            const inner = ch === 'w' ? `<span class="piece">${pieceSvg(2)}</span>` : ch === 'r' ? `<span class="piece ${r === 2 ? 'movable' : ''}">${pieceSvg(1)}</span>`
                : ch === 'H' ? '<span class="dest jump"></span>' : '';
            return `<span class="cell ${dark ? 'dark' : 'light'}">${inner}</span>`;
        })).join('');
    }

    renderHelp() {
        $('#help-body').innerHTML = `
            <h3>目的</h3>
            <p>8×8 の盤の暗いマスで、赤と白が12個ずつの駒を動かします。相手の駒を全部取るか、相手が動かせなくなったら勝ちです。赤が先手です。盤の大きさとルールは、タイトル画面で選べます（下の「盤の大きさ」「逆ルール」）。</p>
            <h3>動き方</h3>
            <p>駒は暗いマスの上だけを、斜め前の空きマスへ1つずつ進みます。後ろへは戻れません。</p>
            ${pic('step')}
            <h3>取り方</h3>
            <p>斜め隣に相手の駒があり、その向こうが空いていれば、跳び越えて取れます（取った駒は盤から外します）。取れるときは、必ず取らなければなりません。取れる手が複数あれば、どれを選んでもかまいません。</p>
            ${pic('jump')}
            ${pic('must')}
            <p>跳んだ先から、続けて取れるなら、続けて跳びます。途中でやめることはできません。</p>
            ${pic('multi')}
            <h3>キング</h3>
            <p>駒が相手の側の端の段に着くと、キング（冠の駒）になります。キングは斜めの前にも後ろにも動け、取れます。</p>
            ${pic('king')}
            ${pic('kingmove')}
            <h3>終わり方</h3>
            <p>相手の駒を全部取るか、相手が動かせなくなったら勝ちです。取る手もふつうの駒の手も40手ずつ出ないとき、同じ局面が3回出たときは、引き分けです。</p>
            <p>上の帯の旗で<b>投了</b>できます。自分の番には、丸に二本線のボタンで<b>引き分けを提案</b>できます。相手が「受ける」と引き分け、「断る」と対局が続きます（答えるまで手は指せません）。断られたら、自分が10手指すまで次の提案はできません。CPU は、序盤でなく、形勢が互角か CPU が不利なら受けます。</p>
            <h3>盤の大きさ</h3>
            <p>タイトル画面で、8×8（ふつう）と 10×10 を選べます。10×10 は、国際ルールの盤の大きさで、駒は20個ずつ（奥の4段）です。動き方や取り方は同じで、盤が広く、駒が多いぶん、長い勝負になります。</p>
            <p>国際ルールの、ふつうの駒が後ろへ取る決まりはありません。何マスも飛ぶキングは、下の「とんで来る王」で選べます。</p>
            <h3>とんで来る王</h3>
            <p>タイトル画面の<b>とんで来る王</b>（オンラインはロビーの「王の動き」）を選ぶと、キングが斜めの空きマスを何マスでも進めます。離れた相手の駒も、その先が空いていれば跳び越えて取れ、先の空きマスのどこへでも降りられます。降りた所から続けて取れるなら、続けて跳びます。盤の大きさや逆ルールと組み合わせられます。</p>
            ${pic('flying')}
            <h3>逆ルール</h3>
            <p>タイトル画面で「逆ルール」を選ぶと、勝ち負けが逆になります（ギブアウェイ）。<strong>自分の駒を取られ尽くした側、または動かせなくなった側が勝ち</strong>です。動き方、取るときは必ず取ること、連続ジャンプ、キングは、ふつうのルールと同じです。</p>
            <p>相手に取らせたいので、わざと駒を差し出します。取れるときは必ず取る決まりを使って、相手に駒を取らせて数を減らしましょう。キングは動きやすく、駒を失いにくいので、逆ルールでは重荷になります。</p>
            <h3>ランダムな出だし</h3>
            <p>タイトル画面の<b>出だしランダム</b>（オンラインはロビーの「出だし」）で、最初の配置から数手（8×8 は4手、10×10 は6手）を無作為に進めた局面から始めます。大会の「3手くじ」と同じ考え方で、駒の数は同じ、赤の番から始まり、すぐに取れる駒はありません。</p>
            <h3>操作</h3>
            <p>動かせる駒が光ります。駒を押すと行き先が光るので、行き先を押すと動きます。連続ジャンプは、着く先を順に押します。もう一度同じ駒を押すと、選びなおせます。右上の矢印で1手戻せます（待った。CPU 戦では、あなたの手とそのあとの CPU の手を戻します）。白で遊ぶときは、盤が回り、自分の駒が手前になります。</p>
            <p>終局のあとは、対局者の欄の両側の ‹ ›で、手順を1手ずつ見返せます（オンラインで途中からつないだときは、つないだ所から）。見返している間は、下の欄の ◆ が、形勢が大きく動いた「分かれ目」です。「次の分かれ目へ」で飛ぶと、ほかによさそうだった手を盤に示します（読みは CPU と同じで、正しいとはかぎりません）。</p>
            <p>終局の窓の「棋譜をコピー」で、PDN の形の棋譜を写せます（8×8 のふつうのルールと、ランダムな出だしだけ）。</p>
            <h3>CPU の強さ</h3>
            <p>やさしい・ふつう・つよいの3つ。強いほど先の手まで読みます。ふつうは、ときどき見落とします。電球のボタンで、おすすめの手を見られます。</p>`;
    }

    // ---- ゲーム画面 ----

    render() {
        if (!this.controller) return;
        const view = this.controller.getView();
        const prev = this.view;
        this.view = view;
        this.review.record(view);
        // 手番が移った・動かせる手が変わったときは、選びかけの手を捨てる
        if (!this.myTurn() || (this.sel && !this.candidates().length)) this.sel = null;
        this.playEvents(view, prev);
        this.renderPlayers(view);
        this.renderBoard(view);
        $('#undo').disabled = !view.canUndo;
        // ヒントと「一手戻す」はローカル対戦だけ
        $('#undo').hidden = Boolean(this.controller.isOnline);
        paintDrawOffer(this, view);
        $('#hint').hidden = Boolean(this.controller.isOnline) || view.over;
        // 終局のあとは、使えなくなるヒントの代わりに「もう一度」「結果」を出す（結果を閉じて盤を見ても戻れる）
        $('#again-board').hidden = !view.over || Boolean(this.controller.lobby?.spectator);
        $('#result-open').hidden = !view.over;
        if (!view.over) this.resultShown = false;
        if (view.over && !$('#result').open && !this.resultTimer && !this.resultShown) {
            this.resultTimer = Motion.afterIdle(() => {
                this.resultTimer = null;
                this.showResult();
            }, RESULT_DELAY_MS);
        }
        // 終局のあとの見返し
        const review = this.review.status(view, !this.controller.isOnline);
        paintReviewButtons($('#screen-game'), review);
        this.updateTurning(view, review);
        if (review?.reviewing) $('#rule-badge').textContent = reviewLabel(review);
    }

    // 「続きから」の対局の、はじめの方の局面を作り直す（端末の中の対局だけ）
    reviewFill() {
        const controller = this.controller;
        return controller.isOnline ? null : () => replayViews(Game, controller.game.persist(), game => createGameView(game, null));
    }

    // 見返している間だけ、分かれ目の欄を出して調べる
    updateTurning(view, review) {
        if (!view.over) {
            this.turnFrames = null;
            return this.turning.reset();
        }
        if (!review?.reviewing) return this.turning.hide();
        this.turnFrames ??= framesOf(this.review, view, this.reviewFill());
        const at = Math.max(0, this.turnFrames.findIndex(frame => frame.ply === review.ply));
        return this.turning.show({ load: () => this.turnFrames, at });
    }

    // 分かれ目の局面（index 番目）へ移る
    jumpReview(index) {
        const frame = this.turnFrames?.[index];
        if (!frame || !this.view?.over) return;
        const fill = this.reviewFill();
        this.review.step(-1e9, fill);
        for (let i = 0; i < index; i++) this.review.step(1);
        this.stepReview(0);
    }

    // delta 手進む（負なら戻る）。盤などの表示だけを変え、音や演出は出し直さない
    stepReview(delta) {
        const controller = this.controller;
        if (!controller || !this.view?.over) return;
        this.review.step(delta, this.reviewFill());
        // 見返し始めたら、結果の窓はあとから出さない
        this.resultTimer?.();
        this.resultTimer = null;
        this.resultShown = true;
        this.hintPath = null;
        this.render();
    }

    // 席の呼び名（CPU 戦は「あなた」「CPU」、2人で遊ぶときは「赤」「白」）
    nameOf(seat) {
        return this.view.players[seat].name;
    }

    renderPlayers(view) {
        view = this.review.apply(view);   // 見返しの間は、過去の局面
        const redSeat = view.redSeat ?? 0;
        // 名前は CPU 戦（あなた／CPU）とオンライン対戦のときに出す。同じ端末で2人で遊ぶときは駒の色で分かる
        const named = view.players.some(p => p.isCPU) || Boolean(this.controller?.isOnline);
        $('#players').innerHTML = [0, 1].map(seat => {
            const color = colorOf(seat, redSeat);
            const left = color === 1 ? view.counts.red : view.counts.white;
            const kings = color === 1 ? view.counts.redKings : view.counts.whiteKings;
            const active = !view.over && view.current === seat;
            const thinking = active && view.players[seat].isCPU;
            const won = view.over && view.winner === seat;
            const name = named ? `<span class="name">${escapeHtml(this.nameOf(seat))}</span>` : '';
            const crown = kings ? `<span class="kings" title="キング">♛${kings}</span>` : '';
            return `<div class="player ${active ? 'active' : ''} ${thinking ? 'thinking' : ''} ${won ? 'won' : ''}" data-seat="${seat}">
                ${pieceSvg(color)}<span class="count">${left}</span>${crown}${name}</div>`;
        }).join('');
    }

    // 盤を回すか：自分が白のとき（自分の駒を手前にする）。2人で1台のときと観戦は、赤が手前のまま
    flipped(view) {
        return !this.hotseat(view) && view.you !== null && view.you !== undefined && colorOf(view.you, view.redSeat ?? 0) === WHITE;
    }

    renderBoard(view) {
        view = this.review.apply(view);   // 見返しの間は、過去の局面
        const mine = this.myTurn();
        const sel = this.sel;
        const candidates = this.candidates();
        const starts = new Set(mine ? view.moves.map(m => m.path[0]) : []);
        // 選んでいる途中の、次に押せるマス（取る手なら jump）
        const dests = new Map();
        if (sel) candidates.forEach(m => {
            const next = m.path[sel.length];
            if (next !== undefined) dests.set(next, Boolean(dests.get(next)) || m.caps.length > 0);
        });
        const passed = new Set(sel ? sel.slice(1) : []);
        const hintPath = this.hintPath;
        const hints = new Set(mine && hintPath ? [hintPath[0], hintPath[sel?.length ?? 1] ?? hintPath.at(-1)] : []);
        // 分かれ目の手の前の局面では、一番の手（元と先）を盤に示す
        const turn = view.over ? this.turning.markAt(view.ply) : null;
        if (turn) [turn.best.path[0], turn.best.path.at(-1)].forEach(sq => hints.add(sq));
        const anim = this.anim;
        const last = view.lastMove ? new Set([view.lastMove.path[0], view.lastMove.path.at(-1)]) : new Set();
        const ghosts = new Map(anim ? anim.captured.map((c, k) => [c.sq, { piece: c.piece, k }]) : []);
        // 連続して跳ぶ途中は、駒を今のマスに描き、跳び越えた駒を薄くする（まだ盤は変わっていない）
        const jumping = sel && sel.length > 1 && candidates.length ? { from: sel[0], to: sel.at(-1), over: new Set(candidates[0].caps.slice(0, sel.length - 1)) } : null;
        const took = new Set(view.lastMove?.caps ?? []);
        const flip = this.flipped(view);
        const size = view.size ?? SIZE;
        const order = Array.from({ length: size * size }, (_, i) => (flip ? size * size - 1 - i : i));
        const cells = order.map(sq => {
            const r = Math.floor(sq / size);
            const c = sq % size;
            if ((r + c) % 2 === 0) return '<span class="cell light"></span>';
            const p = !jumping ? view.board[sq] : sq === jumping.to ? view.board[jumping.from] : sq === jumping.from ? 0 : view.board[sq];
            const cls = ['cell', 'dark'];
            if (took.has(sq) && !p) cls.push('took');
            if (last.has(sq)) cls.push('last');
            if (sel?.[0] === sq) cls.push('sel');
            if (passed.has(sq)) cls.push('passed');
            if (hints.has(sq)) cls.push('recommended');
            let inner = '';
            const ghost = ghosts.get(sq);
            if (p) {
                const pc = ['piece'];
                if (!sel && starts.has(sq)) pc.push('movable');
                else if (sel && sel.length === 1 && starts.has(sq) && sel[0] !== sq) pc.push('movable');
                if (jumping ? sq === jumping.to : sel?.[0] === sq) pc.push('picked');
                if (jumping?.over.has(sq)) pc.push('taken');
                if (anim && sq === anim.path.at(-1)) {
                    pc.push('moving');
                    if (anim.promote) pc.push('crowned');
                }
                inner += `<span class="${pc.join(' ')}">${pieceSvg(p)}</span>`;
            } else if (ghost) {
                inner += `<span class="piece ghost" style="--delay:${(ghost.k + 0.55) * STEP_MS * Motion.speedScale()}ms">${pieceSvg(ghost.piece)}</span>`;
            }
            if (dests.has(sq)) inner += `<span class="dest ${dests.get(sq) ? 'jump' : 'step'}"></span>`;
            return `<button type="button" class="${cls.join(' ')}" data-sq="${sq}" aria-label="${squareName(sq, size)}${p ? `（${PIECE_NAME[p]}）` : ''}${turn && hints.has(sq) ? '（こちらがよかったかもしれない手）' : ''}">${inner}</button>`;
        });
        const board = $('#board');
        board.innerHTML = cells.join('');
        board.style.setProperty('--n', String(size));
        board.classList.toggle('mine', mine);
        // 引き分けが近いときは、ルールの表示の代わりに知らせる（古い版のサーバーのビューには、項目がない）
        const warn = view.over ? null
            : drawStatus(this, view) ? ['引き分けの提案', '返事を待つ']
            : view.repeats >= 2 ? ['同じ局面2回目', '3回で引き分け']
                : view.quietLeft <= DRAW_WARN_PLIES ? ['引き分けまで', `あと${view.quietLeft}手`] : null;
        $('#rule-badge').classList.toggle('warn', Boolean(warn));
        $('#rule-badge').innerHTML = (warn ?? [size !== SIZE ? `${size}×${size}` : '', view.misere ? '逆ルール' : '', view.flying ? 'とんで来る王' : '', view.opening ? 'ランダムな出だし' : '']).filter(Boolean).map(t => `<span>${t}</span>`).join('');
        this.anim = null;
        if (anim) this.animateMove(anim, flip);
    }

    // 動かした駒を、元のマスから着くマスまで、跳んだ順に動かす
    animateMove(anim, flip) {
        const board = $('#board');
        const el = board.querySelector('.piece.moving');
        if (!el?.animate) return;
        const rect = (sq) => board.querySelector(`[data-sq="${sq}"]`).getBoundingClientRect();
        const dest = rect(anim.path.at(-1));
        const frames = anim.path.map(sq => {
            const r = rect(sq);
            return { transform: `translate(${r.left - dest.left}px, ${r.top - dest.top}px)` };
        });
        el.animate(frames, { duration: STEP_MS * (anim.path.length - 1) * Motion.speedScale(), easing: 'ease-in-out' });
    }

    // ---- 出来事の演出 ----

    playEvents(view, prev) {
        const fresh = view.events.filter(e => e.seq > this.lastSeq);
        // 待ったで最初まで戻すと events が空になるので 0 に戻す（オンラインは待ったがないので、前の番号を残す）
        this.lastSeq = view.events.at(-1)?.seq ?? (this.controller?.isOnline ? this.lastSeq : 0);
        if (!prev || !fresh.length) return;
        if (announceDrawOffer(this, view, fresh)) music.play('notify');
        const move = [...fresh].reverse().find(e => e.type === 'move');
        // 音：終わったら勝ち負け、自分の手は動かす（取ったら取る）音、CPU の手のあとは自分の番（2人で遊ぶときは、どちらの手も自分の手）
        const twoPlayers = this.hotseat(view);
        if (view.over && !prev.over) {
            music.play(view.winner === null ? 'notify' : twoPlayers || view.winner === view.you ? 'win' : 'lose');
            this.recordLocalResult(view);
        }
        else if (move && (twoPlayers || move.seat === view.you)) music.play(move.captured.length ? 'capture' : 'place');
        else if (move) music.play(this.myTurn() ? 'turn' : 'notify');
        const shown = this.shown;
        this.shown = null;
        if (move && !reduceMotion()) {
            const skip = shown && shown.every((sq, i) => move.path[i] === sq) ? shown.length - 1 : 0;
            const path = move.path.slice(skip);
            this.anim = { path, captured: move.captured.slice(skip), promote: move.promote };
            // 駒が跳び終わるまで、CPU の手を待たせる
            Motion.hold(STEP_MS * (path.length - 1) + 300);
        }
    }

    // ---- ダイアログ ----

    showResult() {
        const v = this.view;
        if (!v || !v.over) return;
        this.resultShown = true;
        const twoPlayers = this.hotseat(v);
        const title = v.winner === null ? '引き分け'
            : twoPlayers ? `${COLOR_NAME[colorOf(v.winner, v.redSeat ?? 0)]}の勝ち`
                : v.winner === v.you ? 'あなたの勝ち' : this.controller?.isOnline ? `${this.nameOf(v.winner)}の勝ち` : 'CPU の勝ち';
        $('#result-title').textContent = title;
        const { red, white } = v.counts;
        $('#result-text').innerHTML = `<span class="score">${pieceSvg(1)}${red}</span><span class="score">${pieceSvg(2)}${white}</span><small>${escapeHtml(this.endText(v))}</small>`;
        showRecordCopy($('#record-copy'), pdnText(v, { level: this.controller?.game?.players.find(p => p.isCPU)?.cpuLevel }));
        $('#result').showModal();
    }

    // 終わった理由。だれの駒がどうなったかを主語にする（自分は「あなた」、2人で1台は色）
    endText(v) {
        if (v.endReason === 'quiet') return '40手ずつ動いても、取る手が出ませんでした';
        if (v.endReason === 'repeat') return '同じ局面が3回出ました';
        if (v.endReason === 'agreement') return '合意で引き分けにしました';
        if (v.endReason === 'resign') {
            const loser = 1 - v.winner;
            return `${this.hotseat(v) ? COLOR_NAME[colorOf(loser, v.redSeat ?? 0)] : loser === v.you ? 'あなた' : this.nameOf(loser)}が投了しました`;
        }
        if (!['wiped', 'blocked'].includes(v.endReason) || v.winner === null) return '';
        const who = (seat) => (this.hotseat(v) ? COLOR_NAME[colorOf(seat, v.redSeat ?? 0)] : seat === v.you ? 'あなた' : this.nameOf(seat));
        // 逆ルールは、駒がなくなった・動かせなくなった側（勝った側）が主語
        const subject = who(v.misere ? v.winner : 1 - v.winner);
        const text = v.endReason === 'wiped' ? `${subject}の駒が全部なくなりました` : `${subject}は動かせる駒がなくなりました`;
        return v.misere ? `${text}（逆ルール：その側の勝ち）` : text;
    }

    // ---- ヒント ----

    // おすすめの手に印を付ける（画面だけ。記録には入れず、自分が打ったら消す）
    showHint() {
        if (!this.myTurn()) return this.toast('いまはあなたの番ではありません');
        this.controller?.requestHint?.((command) => this.applyHint(command));
    }

    // 裏で読んだおすすめの手を出す
    applyHint(command) {
        if (!command) return this.toast('いまはあなたの番ではありません');
        this.hintPath = command.path;
        music.play('select');
        this.render();
        this.toast(`おすすめ：${pathName(command.path, this.view.moves.find(m => samePath(m.path, command.path))?.caps ?? [], this.view.size ?? SIZE)}`);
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
export default withClockUI(UI, { game: 'checkers', notify: () => music.play('notify') });
