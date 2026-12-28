/**
 * 画面の描画と操作
 * ゲームはコントローラー（ローカル対戦 / オンライン対戦）から getView() で受け取ったビューだけを見て描画する
 */

import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { notifyBrokenSave, guardStart } from './safe-storage.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { getServerUrl, GAME } from './online-config.js';
import { hydrateGameView, spotTaken, collectNews, lossMessages, pointBreakdown } from './game-view.js';
import { attachOnlineExtras, cpuStepDelayFor, CPU_STEP_DELAY_MS } from './online-extras.js';
import { currentUser, recordResult } from './netplay/user-stats.js';
import { LOCAL_SELF_NAME } from './player-name.js';
import Game, {
    MIN_PLAYERS, MAX_PLAYERS, RESOURCES, RESOURCE_NAMES, COSTS, DEV_NAMES, PIECE_NAMES, hasCards, countCards, allRejected
} from './game.js';
import { geometryOf, harborAtVertices } from './board.js';
import { renderBoard, injectSymbols, resourceIcon, pieceIcon, vertexPips, PLAYER_COLORS } from './board-view.js';
import { runCpuStep, normalizeLevel } from './cpu-player.js';
import { unlockSound, playEffect, onSoundChange } from './sound.js';
import { music } from './music.js';
import { renderCoach } from './coach.js';
import { renderHelpPictures } from './help-pictures.js';
import { playAnimations } from './animator.js';
import * as Motion from './motion/motion.js';
import { cpuLevelSetting } from './cpu-levels.js';

const SETUP_KEY = 'katan.setup'; // 開始画面で選んだ人数・名前・CPU
const ASSIST_KEY = 'katan.assist'; // アシスト（おすすめの手・出やすさなど）の ON/OFF
const AUTO_REJECT_KEY = 'katan.autoReject'; // 求められた資源を持っていない交渉を、自動で断るか
const CPU_LEVEL_KEY = 'katan.cpuLevel'; // ローカル対戦の CPU の強さ（easy / normal / strong）
const TOAST_MS = 2500;
const AUTO_ROLL_DELAY_MS = 700;  // サイコロを振るしかないとき、自動で振るまでの間
const END_ARM_MS = 800;          // 「手番を終える」は、出た直後は効かない（同じ場所のボタンを押そうとした指で終わらないように）
const STAMP_MS = 2500;
const NEWS_ICONS = 3; // 相手の札に出す、したことの数（新しいものから）
// 結果の内訳の列（pointBreakdown の項目）
const POINT_COLUMNS = { settlement: '開拓地', city: '都市', longestRoad: '交易路', largestArmy: '騎士力', victoryPoint: 'カード' };
const SEA_POINT_COLUMNS = { island: '島', ...POINT_COLUMNS }; // 航海
const STAMPS = ['👍', '🙏', '😮', '😭', '🤝', '🎉']; // 対戦中に送れるスタンプ（サーバーの定義の stamps と同じ）
const TITLE_SEED = 20261020;     // タイトル画面の絵に使う盤面

const DEV_TEXTS = {
    knight: '盗賊を動かして、隣の人から1枚奪う',
    roadBuilding: '道を2本、無料で置く',
    yearOfPlenty: '好きな資源を2枚もらう',
    monopoly: '資源を1種類選び、全員からその資源を全部もらう',
    victoryPoint: '持っているだけで1点'
};

const $ = (id) => document.getElementById(id);

function element(tag, { className, text, onClick, disabled, title, label } = {}, children = []) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    if (title) node.title = title;
    if (label) node.setAttribute('aria-label', label);
    if (disabled) node.disabled = true;
    if (onClick) node.addEventListener('click', onClick);
    children.forEach(child => node.append(child));
    return node;
}

// 切り替えボタン（.segmented）の選択を描く
function selectSegment(group, value) {
    group.querySelectorAll('button').forEach(button => {
        const selected = (button.dataset.mode ?? button.dataset.count ?? button.dataset.level ?? button.dataset.length ?? button.dataset.map) === value;
        button.classList.toggle('selected', selected);
        button.setAttribute('aria-checked', String(selected));
    });
}

function loadSetup() {
    try {
        return JSON.parse(localStorage.getItem(SETUP_KEY) || 'null');
    } catch {
        return null;
    }
}

function saveSetup(setup) {
    try {
        localStorage.setItem(SETUP_KEY, JSON.stringify(setup));
    } catch {
        // 保存できなくても遊べる
    }
}

function loadCpuLevel() {
    try {
        const level = localStorage.getItem(CPU_LEVEL_KEY);
        return normalizeLevel(level);
    } catch {
        return 'normal';
    }
}

// ON/OFF の設定（初めは ON）
function loadSwitch(key) {
    try {
        return localStorage.getItem(key) !== 'off';
    } catch {
        return true;
    }
}

function saveSwitch(key, on) {
    try {
        localStorage.setItem(key, on ? 'on' : 'off');
    } catch {
        // 保存できなくても遊べる
    }
}

// 資源の組を小さな図柄で並べる（{ wood: 1, ore: 2 } → 🌲 ⛰⛰）
function cardsLine(cards) {
    const line = element('span', { className: 'cards-line' });
    RESOURCES.forEach(r => {
        for (let i = 0; i < (cards[r] ?? 0); i++) line.append(resourceIcon(r, 'mini-icon'));
    });
    return line;
}

const AUTO_RETRIES = 3; // オンラインで断られたあと、自動の操作を続けて予約し直す回数

export default class UI {
    constructor() {
        this.controller = null; // 遊んでいるゲームのコントローラー
        this.online = this.createOnline(); // オンライン対戦の入口とロビー（共通部品の NetplayLobby。対戦中のコントローラーは online.controller）
        this.localPlayers = null;
        this.mode = null;       // 建てる場所を選んでいるもの（road / settlement / city）
        this.lastView = null;
        this.draft = null;      // 盤面で押して、まだ決めていない場所 { kind, id, piece, key }
        this.news = new Map();  // ほかの人がしたこと（collectNews。自分が操作したら消す）
        this.resultFolded = false; // 結果の板を畳んで、盤面を見ている
        this.toastTimer = null;
        this.autoTimer = null;
        this.endShown = false;  // 手番終了のボタンが出ているか
        this.endArmedAt = 0;    // 手番終了のボタンが効きはじめる時刻（performance.now）
        this.endTimer = null;
        this.tradeTab = 'bank';
        this.bankChoice = { give: null, get: null };
        this.offer = { give: {}, get: {} };
        this.discardChoice = {};
        this.discardFor = null;    // 捨てるカードを選んでいる人と巡
        this.discardFolded = false; // 捨てる窓をしまって、盤面を見ている
        this.devChoice = null;  // 収穫・独占で選んでいる資源 { card, picks }
        this.devSince = 0;      // 発展カードの窓を開いたときのイベントの番号
        this.robberHex = null;  // 奪う相手を選んでいる盗賊の行き先
        this.assist = loadSwitch(ASSIST_KEY);
        this.autoReject = loadSwitch(AUTO_REJECT_KEY);
        this.cpuLevel = loadCpuLevel();
        this.autoRejectedTrade = null; // 自動で断った交渉の番号（同じ交渉に何度も送らない）
        injectSymbols();
        renderHelpPictures($('help-dialog'));
        this.renderHelpSamples();
        this.bindEvents();
        this.setupMotionSetting();
        this.renderTitleArt();
        this.renderSoundButtons();
        this.renderAssistButtons();
        $('open-online').classList.toggle('hidden', !this.online.available); // 配備先がなければ、公開したページでは出さない
    }

    // 動きの速さの設定（設定ダイアログ）。CSS の動きの長さは --motion-scale に合わせる
    setupMotionSetting() {
        const applyScale = () => document.documentElement.style.setProperty('--motion-scale', String(Motion.speedScale()));
        applyScale();
        Motion.onSpeedChange(applyScale);
    }

    // ===== 画面の切り替え =====

    showScreen(name) {
        ['setup', 'game'].forEach(screen => {
            $(screen === 'setup' ? 'screen-title' : 'screen-game').classList.toggle('hidden', screen !== name);
        });
        this.screen = name;
        if (name !== 'game') {
            this.closeDialogs();
            clearTimeout(this.autoTimer);
            this.endShown = false;
        }
    }

    showSetup() {
        const setup = loadSetup() ?? { count: 3, seats: [] };
        this.setPlayerCount(setup.count, setup.seats);
        this.setGameMode(setup.mode ?? 'classic');
        this.setLength(setup.length);
        this.setMap(setup.map);
        $('resume').classList.toggle('hidden', !peekSavedGame());
        $('start-local').classList.toggle('primary', $('resume').classList.contains('hidden')); // 途中の対局があるときは「続きから」が主
        this.showScreen('setup');
    }

    goHome() {
        if (this.controller?.isOnline) return this.online.confirmLeave(); // 確認してから部屋を出る（対戦中なら、自分の席は CPU が引き継ぐ）
        this.controller?.stop?.();
        this.controller = null;
        this.lastView = null;
        this.mode = null;
        this.draft = null;
        this.showSetup();
    }

    // ===== イベント =====

    bindEvents() {
        // 最初の操作で音を鳴らせるようにする
        document.addEventListener('pointerdown', () => unlockSound(), { capture: true });
        // 入力欄以外の長押しでメニューを出さない
        document.addEventListener('contextmenu', (event) => {
            if (!event.target.closest('input')) event.preventDefault();
        });

        $('player-count').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-count]');
            if (button) this.setPlayerCount(button.dataset.count);
        });
        $('mode-select').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-mode]');
            if (button) this.setGameMode(button.dataset.mode);
        });
        $('length-select').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-length]');
            if (button) this.setLength(button.dataset.length);
        });
        $('map-select').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-map]');
            if (button) this.setMap(button.dataset.map);
        });
        guardStart($('start-local'), peekSavedGame, () => this.startLocal());
        $('resume').addEventListener('click', () => {
            const saved = loadSavedGame();
            if (!saved) {
                notifyBrokenSave();
                this.showSetup();
                return;
            }
            try {
                this.startLocal(saved.players, saved);
            } catch (error) {
                // 古い版の記録などで再現できないときは、消して開始画面に戻る
                console.warn(error);
                clearSavedGame();
                this.showSetup();
                this.toast('前回の続きを開けませんでした');
            }
        });
        $('open-online').addEventListener('click', () => this.online.open());

        $('open-help').addEventListener('click', () => this.openDialog('help-dialog'));
        $('help-button').addEventListener('click', () => this.openDialog('help-dialog'));
        // 遊び方はタブで切り替える（前に見ていたタブを開く）
        const showHelpTab = (tab) => {
            document.querySelectorAll('#help-dialog [data-help-tab]').forEach(b => b.classList.toggle('selected', b.dataset.helpTab === tab));
            document.querySelectorAll('#help-dialog [data-help-page]').forEach(p => p.classList.toggle('hidden', p.dataset.helpPage !== tab));
            document.querySelector('#help-dialog .help-body').scrollTop = 0;
        };
        document.querySelectorAll('#help-dialog [data-help-tab]').forEach(button => {
            button.addEventListener('click', () => showHelpTab(button.dataset.helpTab));
        });
        showHelpTab('basic');
        $('menu-button').addEventListener('click', () => this.goHome());
        // サウンドのボタン（.sound-toggle）は、music.js が押されたときに BGM と効果音をまとめて切り替える
        onSoundChange(() => {
            this.renderSoundButtons();
            this.renderSettings();
        });
        $('stamp-button').addEventListener('click', () => $('stamps').classList.toggle('hidden'));
        document.querySelectorAll('.assist-toggle').forEach(button => button.addEventListener('click', () => {
            this.setAssist(!this.assist);
            this.toast(`アシスト ${this.assist ? 'ON' : 'OFF'}`);
        }));

        // 設定
        document.querySelectorAll('.open-settings').forEach(button => button.addEventListener('click', () => {
            this.renderSettings();
            this.showModal($('settings-dialog'));
        }));
        $('set-assist').addEventListener('change', () => this.setAssist($('set-assist').checked));
        $('cpu-level').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-level]');
            if (!button) return;
            this.cpuLevel = button.dataset.level;
            try {
                localStorage.setItem(CPU_LEVEL_KEY, this.cpuLevel);
            } catch {
                // 保存できなくても遊べる
            }
            // ゲーム中に変えたら、次の CPU の手から効かせる
            if (this.controller instanceof LocalGameController) this.controller.level = this.cpuLevel;
            this.renderSettings();
        });
        $('set-auto-reject').addEventListener('change', () => {
            this.autoReject = $('set-auto-reject').checked;
            saveSwitch(AUTO_REJECT_KEY, this.autoReject);
            this.renderGame();
        });

        // ダイアログ：✕ と外側のタップで閉じる（手札を捨てるダイアログは閉じられない）
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.addEventListener('click', (event) => {
                if (event.target === dialog && dialog.id !== 'discard-dialog') dialog.close();
            });
            dialog.addEventListener('cancel', (event) => {
                if (dialog.id === 'discard-dialog') event.preventDefault();
            });
            dialog.addEventListener('close', () => this.renderGame());
        });
        document.querySelectorAll('.close-dialog').forEach(button => {
            button.addEventListener('click', () => button.closest('dialog').close());
        });

        // 手番の操作
        $('act-roll').addEventListener('click', () => this.send({ type: 'roll' }));
        ['road', 'ship', 'settlement', 'city'].forEach(piece => {
            $(`act-${piece}`).addEventListener('click', () => {
                const view = this.view();
                if (view && this.linkChoosing(view)) this.link = piece;
                else this.mode = this.mode === piece ? null : piece;
                this.draft = null;
                this.renderGame();
            });
        });
        $('act-cancel-dev')?.addEventListener('click', () => this.send({ type: 'cancelDev' }));
        $('act-dev').addEventListener('click', () => {
            this.devChoice = null;
            this.devSince = this.view().eventId; // これより後に買ったカードを、窓の中で知らせる
            this.openDialog('dev-dialog');
        });
        $('act-trade').addEventListener('click', () => {
            const hint = this.hint(this.view());
            this.bankChoice = hint?.type === 'bankTrade' ? { give: hint.give, get: hint.get } : { give: null, get: null };
            if (hint?.type === 'bankTrade') this.tradeTab = 'bank';
            this.offer = { give: {}, get: {} };
            this.openDialog('trade-dialog');
        });
        $('act-end').addEventListener('click', () => this.send({ type: 'endTurn' }));
        $('act-confirm').addEventListener('click', () => {
            // 捨てる窓をしまっている間は、同じ場所のボタンで開き直す
            if (this.discardFolded) {
                this.discardFolded = false;
                this.renderGame();
                return;
            }
            this.confirmDraft();
        });
        $('discard-peek').addEventListener('click', () => {
            this.discardFolded = true;
            $('discard-dialog').close();
        });

        // 交換
        document.querySelectorAll('#trade-dialog [data-tab]').forEach(button => {
            button.addEventListener('click', () => {
                this.tradeTab = button.dataset.tab;
                this.renderTradeDialog(this.view());
            });
        });
        $('bank-confirm').addEventListener('click', () => {
            const { give, get } = this.bankChoice;
            if (!give || !get) return;
            this.bankChoice = { give: null, get: null };
            this.send({ type: 'bankTrade', give, get });
        });
        $('offer-confirm').addEventListener('click', () => {
            const { give, get } = this.offer;
            if (this.send({ type: 'offerTrade', give, get })) $('trade-dialog').close();
        });

        // 手札を捨てる
        $('discard-confirm').addEventListener('click', () => {
            $('discard-confirm').disabled = true;
            this.send({ type: 'discard', cards: this.discardChoice });
        });

        $('discard-auto').addEventListener('click', () => {
            const hint = this.hint(this.view());
            if (hint?.type !== 'discard') return;
            this.discardChoice = { ...hint.cards };
            this.renderDiscardDialog(this.view());
        });

        // 発展カード
        $('dev-buy').addEventListener('click', () => this.send({ type: 'buyDevCard' }));
        $('dev-choose-confirm').addEventListener('click', () => {
            const choice = this.devChoice;
            if (!choice) return;
            const command = choice.card === 'yearOfPlenty'
                ? { type: 'playDev', card: 'yearOfPlenty', resources: RESOURCES.flatMap(r => Array(choice.picks[r] ?? 0).fill(r)) }
                : { type: 'playDev', card: 'monopoly', resource: RESOURCES.find(r => choice.picks[r]) };
            this.devChoice = null;
            if (this.send(command)) $('dev-dialog').close();
        });

        // 奪う相手
        $('victim-cancel').addEventListener('click', () => {
            this.robberHex = null;
            $('victim-dialog').close();
        });
    }

    // 表示は BGM か効果音のどちらかが ON なら ON（aria-pressed・checked は music.js が合わせる）
    renderSoundButtons() {
        const settings = music.getSettings();
        const on = settings.bgm || settings.effects;
        document.querySelectorAll('.sound-toggle').forEach(button => button.classList.toggle('off', !on));
    }

    setAssist(on) {
        this.assist = on;
        saveSwitch(ASSIST_KEY, on);
        this.renderAssistButtons();
        this.renderSettings();
        this.renderGame();
    }

    renderSettings() {
        $('set-assist').checked = this.assist;
        $('set-auto-reject').checked = this.autoReject;
        selectSegment($('cpu-level'), this.cpuLevel);
    }

    renderAssistButtons() {
        document.querySelectorAll('.assist-toggle').forEach(button => {
            button.classList.toggle('off', !this.assist);
            button.setAttribute('aria-pressed', String(this.assist));
        });
    }

    openDialog(id) {
        if (this.draft) {
            this.draft = null;
            this.renderGame();
        }
        const dialog = $(id);
        if (!dialog.open) this.showModal(dialog);
        this.renderDialogs(this.view());
    }

    // 開いたときに先頭のボタンへフォーカスが移って枠が出ないよう、ダイアログ自体にフォーカスする
    showModal(dialog) {
        dialog.showModal();
        dialog.focus();
    }

    closeDialogs() {
        document.querySelectorAll('dialog[open]').forEach(dialog => dialog.close());
    }

    // ===== 開始画面（ローカル対戦） =====

    // タイトル画面の絵：実際のゲームで、CPU が初期配置を済ませた盤面
    renderTitleArt() {
        const game = new Game([{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }, { name: 'C', isCPU: true }], { seed: TITLE_SEED });
        while (game.phase === 'setup') runCpuStep(game);
        renderBoard($('title-board'), game);
    }

    setPlayerCount(count, savedSeats = this.readSeats()) {
        this.playerCount = Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, Number(count) || 3));
        $('player-count').querySelectorAll('button').forEach(button => {
            const selected = Number(button.dataset.count) === this.playerCount;
            button.classList.toggle('selected', selected);
            button.setAttribute('aria-checked', String(selected));
        });
        this.renderSeats(savedSeats);
    }

    renderSeats(savedSeats = this.readSeats()) {
        const list = $('seat-list');
        list.replaceChildren();
        for (let i = 0; i < this.playerCount; i++) {
            const saved = savedSeats[i] ?? { name: i === 0 ? (currentUser() || LOCAL_SELF_NAME) : `CPU${i}`, isCPU: i !== 0 };
            const row = element('div', { className: 'seat' });
            const swatch = element('span', { className: 'swatch' });
            swatch.style.background = PLAYER_COLORS[i];
            const name = element('input');
            name.maxLength = 12;
            name.value = saved.name;
            name.dataset.role = 'name';
            const cpuLabel = element('label', { className: 'cpu-toggle' });
            const cpu = element('input');
            cpu.type = 'checkbox';
            cpu.checked = saved.isCPU;
            cpu.dataset.role = 'cpu';
            cpuLabel.append(cpu, 'CPU');
            row.append(swatch, name, cpuLabel);
            list.append(row);
        }
    }

    readSeats() {
        return [...$('seat-list').querySelectorAll('.seat')].map((row, i) => ({
            name: row.querySelector('[data-role=name]').value.trim() || `プレイヤー${i + 1}`,
            isCPU: row.querySelector('[data-role=cpu]').checked
        }));
    }

    // 開始画面のモード（classic / realtime）
    setGameMode(mode) {
        this.gameMode = mode === 'realtime' ? 'realtime' : 'classic';
        selectSegment($('mode-select'), this.gameMode);
    }

    // 開始画面の長さ（normal / short）
    setLength(length) {
        this.gameLength = length === 'short' ? 'short' : 'normal';
        selectSegment($('length-select'), this.gameLength);
    }

    // 開始画面の盤（basic / islands）
    setMap(map) {
        this.gameMap = map === 'islands' ? 'islands' : 'basic';
        selectSegment($('map-select'), this.gameMap);
    }

    // saved（途中のローカル対戦）を渡すと、記録から再現して続きから遊ぶ
    startLocal(players = null, saved = null) {
        if (!players) {
            players = this.readSeats();
            saveSetup({ count: players.length, seats: players, mode: this.gameMode, length: this.gameLength, map: this.gameMap });
            // リアルタイムは全員が同時に動くので、同じ端末では人間1人まで
            if (this.gameMode === 'realtime' && players.filter(p => !p.isCPU).length > 1) {
                this.toast('リアルタイムは、人間1人とCPUで遊ぶモードです（人間どうしはオンライン対戦で）');
                return;
            }
            this.localMode = this.gameMode;
            this.localShort = this.gameLength === 'short';
            this.localMap = this.gameMap;
        }
        if (saved) {
            this.localMode = saved.options.mode ?? 'classic';
            this.localShort = saved.options.short === true;
            this.localMap = saved.options.map ?? 'basic';
        }
        this.controller?.stop?.();
        this.localPlayers = players;
        this.lastView = null;
        this.autoRejectedTrade = null;
        this.mode = null;
        this.draft = null;
        this.news = new Map();
        this.controller = new LocalGameController(players, {
            onUpdate: () => this.renderGame(),
            onError: (message) => this.toast(message)
        }, { mode: this.localMode, short: this.localShort, map: this.localMap, saved, level: this.cpuLevel });
        $('stamp-button').classList.add('hidden');
        this.showScreen('game');
        this.renderGame();
    }

    // ===== オンライン対戦 =====

    // 入口とロビーは共通の画面（NetplayLobby）。ここでは、対戦が始まった・更新された・部屋を出た、の知らせを受けて盤面を出す
    createOnline() {
        return new NetplayLobby({
            title: 'KATAN',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: CPU_STEP_DELAY_MS,
            hydrate: hydrateGameView,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [{ key: 'mode', label: 'モード', options: [{ value: 'classic', label: '通常' }, { value: 'realtime', label: 'リアルタイム' }] }, { key: 'length', label: '長さ', options: [{ value: 'normal', label: 'ふつう' }, { value: 'short', label: '短い' }] }, { key: 'map', label: '盤', options: [{ value: 'basic', label: '基本' }, { value: 'islands', label: '航海' }] }, cpuLevelSetting()],
            onStart: (controller) => {
                // 新しい対戦：前の盤面の記憶を捨てて、盤面を出す（スタンプと、リアルタイムの初期配置の ping は対戦中のコントローラーに足す）
                if (this.controller !== controller) this.controller?.stop?.();
                this.controller = controller;
                this.lastView = null;
                this.mode = null;
                this.draft = null;
                this.news = new Map();
                attachOnlineExtras(controller, { onStamp: ({ seat, stamp }) => this.showStamp(seat, stamp) });
                this.renderStampButtons();
                $('stamp-button').classList.toggle('hidden', controller.net.isSpectator()); // 見ているだけの人には出さない
                $('stamps').classList.add('hidden');
                this.showScreen('game');
                this.renderGame();
            },
            onUpdate: () => this.renderGame(),
            onPending: () => this.renderGame(), // 操作を送ってから返事が届くまで、自分の番として扱わない
            onLobby: (lobby) => {
                const net = this.online.controller?.net;
                if (net) net.cpuStepDelayMs = cpuStepDelayFor(lobby.settings);
            },
            onError: (message) => this.onOnlineError(message),
            onExit: () => {
                this.controller = null;
                this.lastView = null;
                this.mode = null;
                this.draft = null;
                this.showSetup();
            }
        });
    }

    // 断られた操作は次のビューが届かないので、返事待ちの表示をここで戻す
    onOnlineError(message) {
        this.toast(message);
        const view = this.controller?.getView();
        if (!view) return;
        this.renderGame();
        // 描き直すと自動の操作が予約されるので、送り直せないときは取り消す
        if (this.mayRetryAuto(view)) return;
        clearTimeout(this.autoTimer);
        this.autoTimer = null;
    }

    // つながっていない間は送り直さない（戻ると状態が届いて予約される）。進まないまま続けて断られたら、回数でやめる
    mayRetryAuto(view) {
        if (!this.controller.net?.isReady()) return false;
        const mark = JSON.stringify([view.logs?.length, view.logs?.at(-1)]);
        if (this.autoMark !== mark) {
            this.autoMark = mark;
            this.autoFails = 0;
        }
        return ++this.autoFails <= AUTO_RETRIES;
    }

    renderStampButtons() {
        const row = $('stamps');
        if (row.childElementCount > 0) return;
        const stamps = this.controller?.isOnline ? STAMPS : [];
        stamps.forEach(stamp => row.append(element('button', {
            className: 'stamp', text: stamp,
            onClick: () => {
                this.controller?.net?.stamp(stamp);
                row.classList.add('hidden');
            }
        })));
    }

    showStamp(seat, stamp) {
        const row = document.querySelector(`#screen-game .player[data-seat="${seat}"]`);
        if (!row) return;
        const bubble = element('span', { className: 'stamp-bubble', text: stamp });
        row.append(bubble);
        setTimeout(() => bubble.remove(), STAMP_MS);
    }

    // ===== 操作 =====

    view() {
        const view = this.controller?.getView() ?? null;
        // 操作の返事を待つ間（オンライン）は、二重に操作しないよう自分の番として扱わない
        return view && this.controller.awaitingResponse ? { ...view, isMyTurn: false } : view;
    }

    // auto: 画面が代わりに送る操作（サイコロの自動振り）
    send(command, { auto = false } = {}) {
        unlockSound();
        this.draft = null;
        // 自分で操作したら、ほかの人の印を消す（聞かれて答えるだけの、捨てる・交渉の返事は除く）
        const me = this.view()?.me;
        if (me && !auto && command.type !== 'discard' && command.type !== 'respondTrade') this.news.delete(me.id);
        return this.controller?.send(command) ?? false;
    }

    // ===== ゲーム画面 =====

    renderGame() {
        if (this.screen !== 'game') return;
        const view = this.view();
        if (!view) return;
        const previous = this.lastView;

        // ローカル対戦で、操作する人間が替わったら知らせる
        if (previous && previous.me && view.me && previous.me.id !== view.me.id && this.controller instanceof LocalGameController) {
            this.toast(`${view.me.name}の操作です`);
        }
        // 建てる場所を選んでいる途中で、建てられなくなったらやめる
        if (this.mode && !this.canBuild(view, this.mode)) this.mode = null;
        this.dropStaleDraft(view);
        this.syncDiscard(view);
        if (previous && view.eventId > previous.eventId) {
            const fresh = view.events.filter(e => e.id > previous.eventId);
            collectNews(this.news, fresh, view.players.map(p => p.id));
            const lost = view.me && previous.me?.id === view.me.id
                ? lossMessages(fresh, view.me.id, id => view.players[id].name) : [];
            if (lost.length) this.toast(lost.join('、'));
        }

        this.renderBoardArea(view);
        this.renderPlayers(view);
        // アシストが ON の間は、作戦の欄（目標 → 必要 → だから）が案内を兼ねる
        // 交換の欄が出ている間は、作戦の欄も案内も隠し、その場所を交換の欄に譲る（下のボタンが押し出されないように）
        // リアルタイムモードで、全員が断ったほかの人の交渉は、もう出さない
        const trading = Boolean(view.trade) && !(view.realtime && view.trade.from !== view.me?.id && allRejected(view.trade, view.players));
        const coached = renderCoach($('coach'), view, { assist: this.assist && !trading, mode: this.mode });
        $('guide').classList.toggle('hidden', coached || trading);
        if (!coached && !trading) this.renderGuide(view);
        if (this.draft && !trading) this.renderDraftInfo(view, coached);
        this.renderTradeStatus(view);
        this.renderHand(view);
        this.renderActions(view);
        this.renderLog(view);
        this.renderDialogs(view);
        this.renderResult(view);
        this.playSounds(previous, view);
        if (previous && view.result && !previous.result) this.recordLocalResult(view);
        playAnimations(previous, view, { board: $('board'), fx: $('fx'), players: $('screen-game'), hand: $('hand'), dice: $('dice') });
        this.lastView = view;
        this.scheduleAutoRoll(view);
        this.scheduleAutoReject(view);
    }

    // 設定が ON なら、求められた資源を持っていない交渉は自動で断る（描画が終わってから送る）
    scheduleAutoReject(view) {
        const trade = view.trade;
        // 番号は対局ごとに振り直されるので、返事を待つ交渉がなくなったら忘れる
        if (!view.tradeWaiting) this.autoRejectedTrade = null;
        if (!this.autoReject || !view.tradeWaiting || hasCards(view.me.hand, trade.get)) return;
        const key = `${view.me.id}:${trade.id}`;
        if (this.autoRejectedTrade === key) return;
        this.autoRejectedTrade = key;
        setTimeout(() => {
            const current = this.view();
            if (current?.tradeWaiting && current.trade.id === trade.id && current.me.id === view.me.id) {
                this.send({ type: 'respondTrade', id: trade.id, accept: false });
            }
        }, 0);
    }

    // 捨てる人や巡が替わったら、選びかけと「盤面を見る」を戻す
    syncDiscard(view) {
        const key = view.discardCount > 0 ? `${view.me.id}:${view.turnNumber}` : null;
        if (key === this.discardFor) return;
        this.discardFor = key;
        this.discardChoice = {};
        this.discardFolded = false;
    }

    // 自分が今、手番の操作（建設・交換など）をできるか
    canAct(view) {
        return view.isMyTurn && view.phase === 'play' && !view.pending;
    }

    canBuild(view, piece) {
        if (!this.canAct(view) || !view.rolled || !view.options) return false;
        const me = view.me;
        if (me.pieces[piece] === 0 || !hasCards(me.hand, COSTS[piece])) return false;
        return this.spotsFor(view, piece).length > 0;
    }

    spotsFor(view, piece) {
        const options = view.options;
        if (!options) return [];
        return { road: options.roadSpots, ship: options.shipSpots ?? [], settlement: options.settlementSpots, city: options.citySpots }[piece];
    }

    // 航海の初期配置と街道建設は、道と船のどちらを置くかをボタンで選ぶ
    linkChoosing(view) {
        if (!view.board.sea || !view.isMyTurn || !view.options) return false;
        return view.phase === 'setup' ? view.setup.step === 'road' : view.pending?.type === 'roadBuilding';
    }

    canPickLink(view, piece) {
        return (piece === 'road' || piece === 'ship') && view.me.pieces[piece] > 0 && this.spotsFor(view, piece).length > 0;
    }

    // 今置くもの（road / ship）。選んでいなければおすすめ、置けなければもう一方
    currentLink(view) {
        if (!view.board.sea) return 'road';
        const hinted = this.hint(view)?.type === 'build' ? this.hint(view).piece : null;
        const want = this.link ?? (hinted === 'ship' ? 'ship' : 'road');
        if (this.canPickLink(view, want)) return want;
        return want === 'road' ? 'ship' : 'road';
    }

    // 盤面で選べる場所
    boardSpots(view) {
        if (!view.isMyTurn || !view.options) return {};
        if (view.phase === 'setup') {
            return view.setup.step === 'settlement' ? { vertices: view.options.settlementSpots } : { edges: this.spotsFor(view, this.currentLink(view)) };
        }
        if (view.pending?.type === 'robber') {
            return { hexes: geometryOf(view.board).hexes.map(h => h.id).filter(id => id !== view.robber && view.board.hexes[id].terrain !== 'sea') };
        }
        if (view.pending?.type === 'roadBuilding') return { edges: this.spotsFor(view, this.currentLink(view)) };
        if (!view.pending && this.mode) {
            const spots = this.spotsFor(view, this.mode);
            return this.mode === 'road' || this.mode === 'ship' ? { edges: spots } : { vertices: spots };
        }
        return {};
    }

    // アシスト：おすすめの手（アシストが OFF なら null）
    hint(view) {
        return (this.assist && view?.options?.suggestion?.command) || null;
    }

    // アシスト：盤面で★を付ける場所
    bestSpot(view) {
        const hint = this.hint(view);
        if (!hint || !view.isMyTurn) return {};
        if (hint.type === 'moveRobber') return { hex: hint.hex };
        if (hint.type !== 'build') return {};
        // 手番中は、おすすめと同じものを建てようとしているときだけ
        if (view.phase === 'play' && !view.pending && this.mode !== hint.piece) return {};
        if (hint.piece !== 'road' && hint.piece !== 'ship') return { vertex: hint.at };
        return this.linkChoosing(view) && this.currentLink(view) !== hint.piece ? {} : { edge: hint.at };
    }

    renderBoardArea(view) {
        const recent = this.recentPiece(this.lastView, view);
        const spots = this.boardSpots(view);
        const sum = view.dice ? view.dice[0] + view.dice[1] : null;
        renderBoard($('board'), view, {
            spots,
            recent,
            best: this.bestSpot(view),
            labels: this.assist ? Object.fromEntries((spots.vertices ?? []).map(v => [v, vertexPips(view.board, v)])) : null,
            rolled: this.assist && sum !== 7 ? sum : null,
            draft: this.draft && { ...this.draft, owner: view.me.id },
            marks: this.boardMarks(view),
            onVertex: (vertex) => this.tapSpot('vertex', vertex),
            onEdge: (edge) => this.tapSpot('edge', edge),
            onHex: (hex) => this.tapSpot('hex', hex)
        });
        this.renderDice(view);
    }

    // 自分の前の操作より後の、ほかの人の駒と盗賊
    boardMarks(view) {
        const news = this.news.get(view.me?.id);
        if (!news) return {};
        return { vertices: [...news.vertices], edges: [...news.edges], robber: news.robber ? view.robber : null };
    }

    // 前のビューから新しく置かれた建物と道（目立たせる）
    recentPiece(previous, view) {
        if (!previous) return {};
        const vertex = view.buildings.findIndex((b, i) => b && (!previous.buildings[i] || previous.buildings[i].type !== b.type));
        let edge = view.roads.findIndex((r, i) => r !== null && previous.roads[i] === null);
        if (edge < 0 && view.ships && previous.ships) edge = view.ships.findIndex((s, i) => s !== null && previous.ships[i] === null);
        return { vertex: vertex >= 0 ? vertex : null, edge: edge >= 0 ? edge : null };
    }

    // 盤面で今置こうとしているもの（settlement / road / city / robber）
    placingPiece(view) {
        if (view.phase === 'setup') return view.setup.step === 'road' && view.options ? this.currentLink(view) : view.setup.step;
        if (view.pending?.type === 'robber') return 'robber';
        if (view.pending?.type === 'roadBuilding') return this.currentLink(view);
        return this.mode;
    }

    // 下書きが続く条件。手番・初期配置の段階・置くものが変わったら別のもの
    draftKey(view) {
        return [view.me?.id, view.phase, view.turnNumber, view.pending?.type, this.placingPiece(view)].join(':');
    }

    spotAvailable(view, kind, id) {
        const spots = this.boardSpots(view);
        return Boolean({ vertex: spots.vertices, edge: spots.edges, hex: spots.hexes }[kind]?.includes(id));
    }

    // 1回目のタップは下書き（薄く置く）。同じ場所をもう一度押すと決まる
    tapSpot(kind, id) {
        const view = this.view();
        if (!view || !this.spotAvailable(view, kind, id)) return;
        if (this.draft?.kind === kind && this.draft.id === id) {
            this.confirmDraft();
            return;
        }
        this.draft = { kind, id, piece: this.placingPiece(view), key: this.draftKey(view) };
        this.renderGame();
    }

    confirmDraft() {
        const view = this.view();
        const draft = this.draft;
        if (!view || !draft) return;
        if (!this.spotAvailable(view, draft.kind, draft.id)) {
            this.renderGame();
            return;
        }
        this.draft = null;
        if (draft.kind === 'hex') {
            this.moveRobberTo(view, draft.id);
            this.renderGame();
            return;
        }
        this.mode = null;
        this.link = null;
        this.send({ type: 'build', piece: draft.piece, at: draft.id });
    }

    // 画面が更新されて置けなくなった下書きは消す。ほかの人に取られたときは知らせる
    dropStaleDraft(view) {
        const draft = this.draft;
        if (!draft) return;
        if (draft.key === this.draftKey(view) && this.spotAvailable(view, draft.kind, draft.id)) return;
        this.draft = null;
        if (draft.key.startsWith(`${view.me?.id}:`) && spotTaken(view, draft)) this.toast('ほかの人に先に建てられて、そこには置けなくなりました');
    }

    // 下書きの場所の説明。作戦の欄か案内の行に、高さを変えずに出す
    renderDraftInfo(view, coached) {
        const { kind, id, piece } = this.draft;
        const tile = (hexId) => {
            const { terrain, number } = view.board.hexes[hexId];
            const node = element('span', { className: 'draft-tile', title: RESOURCE_NAMES[terrain] ?? '砂漠' }, [resourceIcon(terrain, 'mini-icon')]);
            if (number) node.append(element('span', { className: `coach-num${number === 6 || number === 8 ? ' hot' : ''}`, text: String(number) }));
            return node;
        };
        let parts;
        if (kind === 'hex') {
            parts = ['盗賊を', tile(id), 'のタイルへ動かします。'];
        } else if (kind === 'edge') {
            parts = [`${PIECE_NAMES[piece]}をここに置きます。`];
        } else {
            parts = [`${PIECE_NAMES[piece]}の周り `, ...geometryOf(view.board).vertices[id].hexes.filter(h => view.board.hexes[h].terrain !== 'sea').map(tile)];
            const harbor = harborAtVertices(view.board)[id];
            if (harbor) parts.push(harbor === 'any' ? '港 3:1' : `${RESOURCE_NAMES[harbor]}の港 2:1`);
        }
        const info = element('span');
        info.append(...parts);
        const how = 'もう一度押すと決まります';
        if (coached) {
            $('coach').replaceChildren(element('p', { className: 'coach-text' }, [info, element('span', { className: 'coach-act', text: ` ${how}` })]));
        } else {
            $('guide').replaceChildren(info, kind === 'edge' ? how : '');
        }
    }

    moveRobberTo(view, hex) {
        const victims = this.robberVictims(view, hex);
        if (victims.length <= 1) {
            this.send({ type: 'moveRobber', hex, victim: victims[0] ?? null });
            return;
        }
        this.robberHex = hex;
        const list = $('victim-list');
        const hint = this.hint(view);
        list.replaceChildren(...victims.map(id => {
            const player = view.players[id];
            const recommended = hint?.type === 'moveRobber' && hint.hex === hex && hint.victim === id;
            const button = element('button', { className: recommended ? 'recommended' : '', onClick: () => {
                $('victim-dialog').close();
                this.robberHex = null;
                this.send({ type: 'moveRobber', hex, victim: id });
            } });
            const swatch = element('span', { className: 'swatch' });
            swatch.style.background = PLAYER_COLORS[id];
            button.append(swatch, `${player.name}（手札${player.cardCount}枚）`);
            return button;
        }));
        this.showModal($('victim-dialog'));
    }

    robberVictims(view, hex) {
        const owners = new Set(geometryOf(view.board).hexes[hex].vertices.map(v => view.buildings[v]?.owner).filter(o => o !== undefined));
        return [...owners].filter(o => o !== view.me.id && view.players[o].cardCount > 0).sort((a, b) => a - b);
    }

    renderDice(view) {
        const dice = $('dice');
        dice.replaceChildren();
        if (!view.dice) return;
        // サイコロは、振った人の色にする（最後のサイコロのイベントから。なければ手番の人）
        const roller = view.realtime && view.me ? view.me.id
            : [...(view.events ?? [])].reverse().find(e => e.type === 'roll')?.player ?? view.currentPlayerId;
        view.dice.forEach(value => {
            const die = element('span', { className: `die face-${value} owner-${roller}` });
            for (let i = 0; i < value; i++) die.append(element('i'));
            dice.append(die);
        });
        dice.classList.toggle('seven', view.dice[0] + view.dice[1] === 7);
    }

    // 相手は奥（#opponents）に、自分の次の手番の人から順に左から並べる。自分は手前（#me-row、手札の上）に1行で出す
    // 観戦（自分がいない）のときは、全員を奥に並べる
    renderPlayers(view) {
        const me = view.me;
        const count = view.players.length;
        const others = me
            ? Array.from({ length: count - 1 }, (_, i) => view.players[(me.id + 1 + i) % count])
            : view.players;
        const opponents = $('opponents');
        opponents.replaceChildren(...others.map(player => this.playerRow(view, player, { tile: true })));
        opponents.style.setProperty('--count', String(others.length));
        $('me-row').replaceChildren(...(me ? [this.playerRow(view, me)] : []));
        $('me-row').classList.toggle('hidden', !me);
    }

    // 遊び方の「画面」のタブ：ゲーム画面と同じ部品に例の値を入れて、見本を描く
    renderHelpSamples() {
        const players = [
            { id: 0, name: 'あなた', cardCount: 5, devCardCount: 1, knights: 1, roadLength: 6, points: 6 },
            { id: 1, name: 'CPU1', cardCount: 3, devCardCount: 0, knights: 3, roadLength: 4, points: 5 }
        ];
        // あなたが最長交易路、CPU1 が最大騎士力を持っている
        const view = { players, me: players[0], currentPlayerId: 0, phase: 'play', realtime: false, done: [], longestRoad: 0, largestArmy: 1 };
        const fill = (name, node) => document.querySelector(`#help-dialog [data-sample="${name}"]`).replaceChildren(node);
        fill('me', this.playerRow(view, players[0]));
        fill('tile', this.playerRow(view, players[1], { tile: true }));
        // 説明の欄（足りない資源の図柄は薄く、今することは青い太字）
        const icon = (r, lack = false) => {
            const node = resourceIcon(r, 'mini-icon');
            if (lack) node.classList.add('lack');
            return node;
        };
        const chip = (n) => element('span', { className: `coach-num${n === 6 || n === 8 ? ' hot' : ''}`, text: String(n) });
        fill('coach', element('div', { className: 'coach' }, [element('p', { className: 'coach-text' }, [
            element('span', { text: '開拓地を建てると1点増え、資源も増えます。' }),
            element('span', {}, [icon('wood'), icon('brick'), icon('sheep', true), icon('wheat', true), 'のうち、羊毛と小麦があと2枚足りません。']),
            element('span', { className: 'coach-act' }, [chip(5), chip(9), 'で出るので、手番を終えて待ちます', element('span', { className: 'coach-star', text: '★' })])
        ])]));
        // 建設のボタン（羊毛と小麦が足りない。★はおすすめ）
        const cost = cardsLine(COSTS.settlement);
        cost.classList.add('cost');
        [2, 3].forEach(i => cost.children[i].classList.add('lack'));
        const button = element('button', { className: 'recommended' }, [element('span', { className: 'label' }, [pieceIcon('settlement', 0), PIECE_NAMES.settlement]), cost]);
        button.type = 'button';
        button.tabIndex = -1;
        fill('button', element('div', { className: 'actions' }, [button]));
    }

    // プレイヤーの欄。tile：相手の札（1段目に名前と点数、その下に手札・発展・騎士・道）
    playerRow(view, player, { tile = false } = {}) {
        const row = element('div', { className: `player${tile ? ' tile' : ''}` });
        row.dataset.seat = player.id;
        // リアルタイムモードでは、まだ完了していない人を金色の枠にし、完了した人には「完了」を出す（初期配置は、まだ置いている人を金色の枠に）
        let acting = player.id === view.currentPlayerId;
        if (view.realtime) acting = !view.done[player.id];
        if (view.realtimeSetup) acting = view.setup.placing.includes(player.id);
        row.classList.toggle('current', acting && view.phase !== 'end');
        row.classList.toggle('finished', Boolean(view.realtime && view.done[player.id]));
        row.classList.toggle('me', player === view.me);
        const swatch = element('span', { className: 'swatch' });
        swatch.style.background = PLAYER_COLORS[player.id];
        const name = element('span', { className: 'name', text: player.name });
        // 手札・発展カードの枚数、使った騎士の数、一番長い道の長さ
        // 最大騎士力・最長交易路（それぞれ2点）を持っていれば、その欄を金色にする
        const stats = element('span', { className: 'stats' });
        // 項目名は、狭い札では1文字（短い名前）にする（CSS で切り替える）
        const SHORT = { cards: '札', devs: '発', knights: '騎', roads: '道' };
        const stat = (cls, label, value, title, award = false) => {
            const item = element('span', { className: `stat ${cls}${award ? ' award' : ''}`, title });
            const name = element('span', { className: 'stat-label' }, [element('span', { className: 'full', text: label }), element('span', { className: 'short', text: SHORT[cls] })]);
            item.append(name, element('span', { className: 'stat-value', text: String(value) }));
            stats.append(item);
        };
        stat('cards', '手札', player.cardCount, '手札の枚数');
        stat('devs', '発展', player.devCardCount, '発展カードの枚数');
        stat('knights', '騎士', player.knights, view.largestArmy === player.id ? '使った騎士の数（最大騎士力 2点）' : '使った騎士の数', view.largestArmy === player.id);
        stat('roads', '道', player.roadLength, view.longestRoad === player.id ? '一番長い道の長さ（最長交易路 2点）' : '一番長い道の長さ', view.longestRoad === player.id);
        const points = element('span', { className: 'points', text: view.winPoints < 10 ? `${player.points}/${view.winPoints}` : String(player.points), title: '勝利点' });
        if (tile) {
            // 札では色の印の代わりに、上の縁をその人の色にする（狭い札でも名前の幅を取れるように）
            row.style.setProperty('--player-color', PLAYER_COLORS[player.id]);
            const head = element('div', { className: 'tile-head' }, [name]);
            const acts = this.news.get(view.me?.id)?.acts.get(player.id);
            if (acts) head.append(this.newsIcons(player.id, acts));
            head.append(points);
            if (player.proxy) head.append(element('span', { className: 'badge muted', text: '代行' }));
            row.append(head, stats);
        } else {
            row.append(swatch, name, stats, points);
            if (player.proxy) row.append(element('span', { className: 'badge muted', text: '代行' }));
        }
        return row;
    }

    // 相手の札の、したことの小さな絵（道・開拓地・都市を建てた／奪った）
    newsIcons(owner, acts) {
        const OTHER = { steal: ['奪', '奪った'], monopoly: ['独', '独占した'] };
        const words = acts.map(what => OTHER[what]?.[1] ?? `${PIECE_NAMES[what]}を建てた`);
        return element('span', { className: 'news', title: words.join('、') }, acts.slice(-NEWS_ICONS).map(what => (
            OTHER[what] ? element('span', { className: 'news-steal', text: OTHER[what][0] }) : pieceIcon(what, owner, 'news-icon'))));
    }

    // 今すべきこと。なければ最新の出来事
    guideText(view) {
        const me = view.me;
        if (view.phase === 'end') return view.logs.at(-1) ?? '';
        if (!me && this.controller?.isOnline) return `観戦中。${view.logs.at(-1) ?? ''}`;
        if (view.discardCount > 0) return `手札を${view.discardCount}枚捨ててください`;
        if (view.pending?.type === 'discard') return '手札を捨てる人を待っています';
        if (view.tradeWaiting) return `${view.players[view.trade.from].name}からの交換の申し出です`;
        if (view.realtime && view.me && view.done[view.me.id]) {
            const left = view.done.filter(d => !d).length;
            return `ほかの人の完了を待っています（あと${left}人）`;
        }
        if (view.realtimeSetup && view.me && !view.setup.step) return `ほかの人が置き終わるのを待っています（あと${view.setup.placing.length}人）`;
        if (!view.isMyTurn) return view.logs.at(-1) ?? '';
        if (view.phase === 'setup') {
            if (view.setup.step === 'settlement') return '開拓地を置く場所を選んでください';
            return view.board.sea ? '開拓地から伸ばす道か船を選んでください' : '開拓地から伸ばす道を選んでください';
        }
        if (view.pending?.type === 'robber') return '盗賊を動かすタイルを選んでください';
        if (view.pending?.type === 'roadBuilding') return `${view.board.sea ? '道か船' : '道'}を置く場所を選んでください（あと${view.pending.remaining}本）`;
        if (this.mode) return `${PIECE_NAMES[this.mode]}を建てる場所を選んでください`;
        if (!view.rolled) return 'サイコロを振ってください';
        if (view.trade) return '交換の返事を待っています';
        return me ? (view.logs.at(-1) ?? '') : '';
    }

    renderGuide(view) {
        $('guide').textContent = this.guideText(view);
    }

    renderTradeStatus(view) {
        const box = $('trade-status');
        const trade = view.trade;
        const hidden = !trade || Boolean(view.realtime && trade.from !== view.me?.id && allRejected(trade, view.players));
        box.classList.toggle('hidden', hidden);
        if (hidden) return;
        box.replaceChildren();
        const from = view.players[trade.from];
        // 見ている人から見て「出す・渡す」と「もらう」を書く（自分がもらう側は緑）
        const deal = (label, cards, mine) => element('span', { className: `deal ${mine ? 'receive' : 'pay'}` }, [element('span', { className: 'deal-label', text: label }), cardsLine(cards)]);
        const offer = element('div', { className: 'offer' });
        // 観戦者には、持ちかけた人から見た「出す・もらう」を書く
        if (from === view.me || !view.me) offer.append(element('span', { className: 'who', text: from.name }), deal('出す', trade.give, false), deal('もらう', trade.get, true));
        else offer.append(element('span', { className: 'who', text: `${from.name}から` }), deal('もらう', trade.give, true), deal('渡す', trade.get, false));
        box.append(offer);

        if (from === view.me && allRejected(trade, view.players)) {
            const replies = element('div', { className: 'replies' }, [
                element('span', { className: 'reply', text: 'だれも受けませんでした' }),
                element('button', { className: 'small', text: '閉じる', onClick: () => this.send({ type: 'cancelTrade' }) })
            ]);
            box.append(replies);
        } else if (from === view.me) {
            const replies = element('div', { className: 'replies' });
            // 誰かが受けたら、その場で交換される
            view.players.filter(p => p !== from).forEach(player => {
                const response = trade.responses[player.id];
                replies.append(element('span', { className: 'reply', text: `${player.name}：${response === 'reject' ? '見送り' : '…'}` }));
            });
            replies.append(element('button', { className: 'small', text: '取り下げる', onClick: () => this.send({ type: 'cancelTrade' }) }));
            box.append(replies);
        } else if (view.me) {
            const replies = element('div', { className: 'replies' });
            if (view.tradeWaiting) {
                const canAccept = hasCards(view.me.hand, trade.get);
                const hint = this.hint(view);
                const mark = (accept) => (hint?.type === 'respondTrade' && hint.accept === accept ? ' recommended' : '');
                replies.append(element('button', { className: `small primary${mark(true)}`, text: canAccept ? '受ける' : '受ける（足りません）', disabled: !canAccept, onClick: () => this.send({ type: 'respondTrade', id: trade.id, accept: true }) }));
                replies.append(element('button', { className: `small${mark(false)}`, text: '断る', onClick: () => this.send({ type: 'respondTrade', id: trade.id, accept: false }) }));
            } else {
                const answer = hasCards(view.me.hand, trade.get) ? '断りました' : '持っていないので断りました';
                replies.append(element('span', { className: 'reply', text: answer }));
            }
            box.append(replies);
        }
    }

    renderHand(view) {
        const hand = $('hand');
        hand.replaceChildren();
        const me = view.me;
        if (!me) return;
        RESOURCES.forEach(r => {
            const count = me.hand[r];
            const card = element('div', { className: `res-card res-${r}${count === 0 ? ' empty' : ''}`, title: RESOURCE_NAMES[r] });
            card.append(resourceIcon(r), element('span', { className: 'count', text: String(count) }));
            hand.append(card);
        });
    }

    // ボタンの下に出す、必要な資源の図柄（アシストが ON なら、足りない資源の図柄を薄くする）
    costLine(costs, hand) {
        const cost = cardsLine(costs);
        cost.classList.add('cost');
        if (this.assist) {
            let index = 0;
            RESOURCES.forEach(r => {
                for (let i = 0; i < (costs[r] ?? 0); i++, index++) {
                    if (i >= hand[r]) cost.children[index].classList.add('lack');
                }
            });
        }
        return cost;
    }

    renderActions(view) {
        const me = view.me;
        const canAct = this.canAct(view);
        $('actions').classList.toggle('hidden', !me || view.phase === 'end');
        if (!me) return;
        $('act-roll').disabled = !(canAct && !view.rolled);
        if (view.realtime) {
            // サイコロは巡のはじめに自動で振るので出さない。完了したら、全員を待つ
            const finished = view.done[me.id];
            $('act-roll').classList.add('hidden');
            $('act-end').classList.remove('hidden');
            $('act-end').textContent = finished ? '待っています' : '完了';
        } else {
            $('act-roll').classList.toggle('hidden', view.rolled && view.isMyTurn);
            $('act-end').classList.toggle('hidden', !(view.rolled && view.isMyTurn));
            $('act-end').textContent = '手番を終える';
        }
        // 使うのをやめる：手番ボタンの場所に出す。下書きがあるときは、手番の場所を「ここに…」に譲り、交換の場所に詰める
        const cancellable = Boolean(view.options?.canCancelDev);
        $('act-cancel-dev')?.classList.toggle('hidden', !cancellable);
        $('act-trade').classList.toggle('hidden', cancellable && Boolean(this.draft));
        // 下書きがあるときや、捨てる窓をしまっている間は、サイコロ・手番終了の場所に、そのためのボタンを出す
        const confirm = $('act-confirm');
        const discarding = this.discardFolded && view.discardCount > 0;
        confirm.classList.toggle('hidden', !this.draft && !discarding);
        if (discarding) confirm.textContent = `手札を${view.discardCount}枚捨てる`;
        else confirm.textContent = this.draft?.kind === 'hex' ? 'ここに動かす' : 'ここに建てる';
        if (this.draft || discarding || cancellable) {
            $('act-roll').classList.add('hidden');
            $('act-end').classList.add('hidden');
        }
        const sea = Boolean(view.board.sea);
        $('actions').classList.toggle('sea', sea);
        $('act-ship').classList.toggle('hidden', !sea);
        const choosing = this.linkChoosing(view);
        (sea ? ['road', 'ship', 'settlement', 'city'] : ['road', 'settlement', 'city']).forEach(piece => {
            const button = $(`act-${piece}`);
            button.disabled = choosing ? !this.canPickLink(view, piece) : !this.canBuild(view, piece);
            button.classList.toggle('selected', choosing ? this.currentLink(view) === piece : this.mode === piece);
            // 資源があっても押せないときは、必要な資源の代わりに理由を出す
            let reason = null;
            if (me.pieces[piece] === 0) reason = '駒なし';
            else if (canAct && view.rolled && view.options && hasCards(me.hand, COSTS[piece]) && this.spotsFor(view, piece).length === 0) reason = '場所なし';
            button.replaceChildren(element('span', { className: 'label' }, [pieceIcon(piece, me.id), PIECE_NAMES[piece]]),
                reason ? element('span', { className: 'cost reason', text: reason }) : this.costLine(COSTS[piece], me.hand));
        });
        // 発展カード：買うことも使うこともできなければ暗くする
        const devButton = $('act-dev');
        const canBuyDev = canAct && view.rolled && view.devDeckCount > 0 && hasCards(me.hand, COSTS.devCard);
        const canPlayDev = canAct && view.options?.playableDevCards.length > 0;
        devButton.disabled = !(canBuyDev || canPlayDev);
        devButton.replaceChildren(element('span', { className: 'label', text: '発展カード' }), this.costLine(COSTS.devCard, me.hand));
        devButton.dataset.count = me.devCardCount > 0 ? String(me.devCardCount) : '';
        devButton.classList.toggle('ready', view.options?.playableDevCards.length > 0);
        $('act-trade').disabled = !(canAct && view.rolled);
        const armed = this.armEnd(view);
        $('act-end').disabled = !armed || !(canAct && view.rolled) || Boolean(view.realtime && view.done[me.id]);

        // アシスト：おすすめの操作のボタンに★
        const hint = this.mode ? null : this.hint(view);
        const hinted = hint && view.phase === 'play' && view.isMyTurn && !view.pending ? {
            build: `act-${hint.piece}`, bankTrade: 'act-trade', buyDevCard: 'act-dev', playDev: 'act-dev', endTurn: 'act-end'
        }[hint.type] : null;
        ['act-road', 'act-ship', 'act-settlement', 'act-city', 'act-dev', 'act-trade', 'act-end'].forEach(id => {
            $(id).classList.toggle('recommended', id === hinted && !$(id).disabled);
        });
    }

    // 手番終了のボタンが新しく出たら、少しの間は押せなくする。押せるなら true
    armEnd(view) {
        const shown = view.phase !== 'end' && !$('act-end').classList.contains('hidden');
        const now = performance.now();
        if (shown && !this.endShown) {
            this.endArmedAt = now + END_ARM_MS;
            clearTimeout(this.endTimer);
            this.endTimer = setTimeout(() => {
                const current = this.view();
                if (this.screen === 'game' && current) this.renderActions(current);
            }, END_ARM_MS + 20);
        }
        this.endShown = shown;
        return now >= this.endArmedAt;
    }

    renderLog(view) {
        const log = $('log');
        log.replaceChildren(...[...view.logs].reverse().slice(0, 40).map(text => element('li', { text })));
    }

    // ===== ダイアログ =====

    renderDialogs(view) {
        if (!view) return;
        // 手札を捨てる：必要なときは自動で開き、済んだら閉じる
        const discard = $('discard-dialog');
        if (view.discardCount > 0 && !this.discardFolded) {
            if (!discard.open) {
                this.closeDialogs();
                this.showModal(discard);
            }
            this.renderDiscardDialog(view);
        } else if (discard.open) {
            discard.close();
        }
        if ($('trade-dialog').open) {
            if (!(this.canAct(view) && view.rolled)) $('trade-dialog').close();
            else this.renderTradeDialog(view);
        }
        if ($('dev-dialog').open) {
            if (view.phase !== 'play' || !view.me) $('dev-dialog').close();
            else this.renderDevDialog(view);
        }
        if ($('victim-dialog').open && view.pending?.type !== 'robber') $('victim-dialog').close();
    }

    // 資源ごとの枚数を選ぶ欄（max: 資源ごとの上限、total: 全体の上限）
    // owned: 資源ごとの手持ちの枚数（渡すと、各資源の下に「手持ち n」を出す）/ left: 銀行の残り（同じく「残り n」）
    renderPicker(container, choice, { max, total = Infinity, owned = null, left = null, onChange }) {
        container.replaceChildren();
        const sum = countCards({ ...Object.fromEntries(RESOURCES.map(r => [r, 0])), ...choice });
        RESOURCES.forEach(r => {
            const count = choice[r] ?? 0;
            const cell = element('div', { className: 'pick' });
            // 1枚だけ選ぶ欄は、「−」を押さなくても、押した資源に入れ替える
            const single = total === 1;
            const plus = element('button', {
                className: `res-card res-${r}`, title: RESOURCE_NAMES[r], label: `${RESOURCE_NAMES[r]}を1枚足す（今${count}枚）`,
                disabled: count >= max(r) || (!single && sum >= total),
                onClick: () => {
                    if (single) RESOURCES.forEach(other => { choice[other] = 0; });
                    choice[r] = count + 1;
                    onChange();
                }
            });
            plus.append(resourceIcon(r), element('span', { className: 'count', text: String(count) }));
            const minus = element('button', {
                className: 'small minus', text: '−', label: `${RESOURCE_NAMES[r]}を1枚減らす`, disabled: count === 0,
                onClick: () => {
                    choice[r] = count - 1;
                    onChange();
                }
            });
            cell.append(plus);
            if (owned) cell.append(element('span', { className: 'owned', text: `手持ち ${owned(r)}` }));
            if (left) cell.append(element('span', { className: 'owned', text: `残り ${left(r)}` }));
            cell.append(minus);
            container.append(cell);
        });
    }

    renderDiscardDialog(view) {
        const required = view.discardCount;
        const chosen = countCards({ ...Object.fromEntries(RESOURCES.map(r => [r, 0])), ...this.discardChoice });
        $('discard-context').replaceChildren(...this.discardContext(view));
        $('discard-note').textContent = chosen < required ? `あと${required - chosen}枚選んでください` : `${required}枚を捨てます`;
        this.renderPicker($('discard-picker'), this.discardChoice, {
            max: (r) => view.me.hand[r], total: required, owned: (r) => view.me.hand[r],
            onChange: () => this.renderDiscardDialog(view)
        });
        $('discard-confirm').disabled = chosen !== required;
        $('discard-auto').classList.toggle('hidden', this.hint(view)?.type !== 'discard');
    }

    // 捨てる窓の上に出す、7 を出した人と、次に建てたいもの（アシストが ON のとき）
    discardContext(view) {
        const rollers = view.realtime
            ? view.players.filter(p => view.rolls[p.id]?.[0] + view.rolls[p.id]?.[1] === 7)
            : [view.players[view.currentPlayerId]];
        const names = rollers.map(p => (p === view.me || p.id === view.me.id ? 'あなた' : p.name));
        const parts = [element('span', { text: `${names.join('と')}が 7 を出しました` })];
        const goal = this.assist && view.options?.goal;
        if (goal) {
            const name = goal.piece === 'devCard' ? '発展カード' : PIECE_NAMES[goal.piece];
            parts.push(element('span', { className: 'discard-goal' }, [`目指すもの：${name}`, cardsLine(COSTS[goal.piece])]));
        }
        return parts;
    }

    renderTradeDialog(view) {
        if (!view?.me) return;
        document.querySelectorAll('#trade-dialog [data-tab]').forEach(button => {
            button.classList.toggle('selected', button.dataset.tab === this.tradeTab);
        });
        $('trade-bank').classList.toggle('hidden', this.tradeTab !== 'bank');
        $('trade-players').classList.toggle('hidden', this.tradeTab !== 'players');
        const me = view.me;

        // 銀行・港
        const ratios = view.options?.tradeRatios ?? {};
        const giveRow = $('bank-give');
        giveRow.replaceChildren(...RESOURCES.map(r => {
            const button = element('button', {
                className: `res-card res-${r}${this.bankChoice.give === r ? ' selected' : ''}`,
                label: `${RESOURCE_NAMES[r]} ${ratios[r]}:1`,
                disabled: me.hand[r] < ratios[r],
                onClick: () => {
                    this.bankChoice.give = r;
                    if (this.bankChoice.get === r) this.bankChoice.get = null;
                    this.renderTradeDialog(this.view());
                }
            });
            button.append(resourceIcon(r), element('span', { className: 'count', text: `${ratios[r]}:1` }));
            // 交渉の欄と同じく、下に手持ちの枚数を出す
            const cell = element('div', { className: 'pick' });
            cell.append(button, element('span', { className: 'owned', text: `手持ち ${me.hand[r]}` }));
            return cell;
        }));
        // もらう側の下には、銀行の残りの枚数を出す（0 の資源は押せない）
        const getRow = $('bank-get');
        getRow.replaceChildren(...RESOURCES.map(r => {
            const button = element('button', {
                className: `res-card res-${r}${this.bankChoice.get === r ? ' selected' : ''}`,
                label: RESOURCE_NAMES[r],
                disabled: r === this.bankChoice.give || view.bank[r] === 0,
                onClick: () => {
                    this.bankChoice.get = r;
                    this.renderTradeDialog(this.view());
                }
            });
            button.append(resourceIcon(r));
            return element('div', { className: 'pick' }, [button, element('span', { className: 'owned', text: `残り ${view.bank[r]}` })]);
        }));
        $('bank-confirm').disabled = !(this.bankChoice.give && this.bankChoice.get && me.hand[this.bankChoice.give] >= ratios[this.bankChoice.give]);

        // プレイヤーとの交渉
        const rerender = () => this.renderTradeDialog(this.view());
        // 同じ資源は、片方で選んだら、反対側では選べない
        this.renderPicker($('offer-give'), this.offer.give, { max: (r) => (this.offer.get[r] > 0 ? 0 : me.hand[r]), owned: (r) => me.hand[r], onChange: rerender });
        this.renderPicker($('offer-get'), this.offer.get, { max: (r) => (this.offer.give[r] > 0 ? 0 : 9), onChange: rerender });
        const sum = (cards) => Object.values(cards).reduce((a, b) => a + b, 0);
        const overlap = RESOURCES.some(r => this.offer.give[r] > 0 && this.offer.get[r] > 0);
        $('offer-confirm').disabled = !(sum(this.offer.give) > 0 && sum(this.offer.get) > 0 && !overlap);
    }

    renderDevDialog(view) {
        const me = view.me;
        const canAct = this.canAct(view);
        const buy = $('dev-buy');
        buy.disabled = !(canAct && view.rolled && view.devDeckCount > 0 && hasCards(me.hand, COSTS.devCard));
        if (!buy.querySelector('.cards-line')) {
            buy.replaceChildren('買う', cardsLine(COSTS.devCard));
        }
        const hint = this.hint(view);
        buy.classList.toggle('recommended', hint?.type === 'buyDevCard' && !buy.disabled);
        // 引いたカードは本人のビューのイベントにだけ入っている（窓が演出を隠すので、ここで知らせる）
        const drawn = view.events.findLast(e => e.type === 'buyDev' && e.player === me.id && e.card && e.id > this.devSince);
        const deck = $('dev-deck-count');
        deck.textContent = `山札 ${view.devDeckCount}枚${drawn ? `・${DEV_NAMES[drawn.card]}を引きました` : ''}`;
        deck.classList.toggle('drawn', Boolean(drawn));

        const list = $('dev-list');
        list.replaceChildren();
        const counts = {};
        const fresh = {};
        me.devCards.forEach(card => {
            counts[card.type] = (counts[card.type] ?? 0) + 1;
            if (card.turn >= view.turnNumber) fresh[card.type] = (fresh[card.type] ?? 0) + 1;
        });
        const playable = view.options?.playableDevCards ?? [];
        if (me.devCards.length === 0) list.append(element('p', { className: 'hint', text: '発展カードを持っていません' }));
        Object.keys(DEV_NAMES).filter(type => counts[type]).forEach(type => {
            const row = element('div', { className: 'dev-card' });
            const info = element('div', { className: 'dev-info' });
            const title = element('strong', { text: `${DEV_NAMES[type]} ×${counts[type]}` });
            info.append(title, element('span', { className: 'hint', text: DEV_TEXTS[type] + (fresh[type] && type !== 'victoryPoint' ? `（${fresh[type]}枚は次の手番から）` : '') }));
            row.append(info);
            if (type !== 'victoryPoint') {
                const recommended = hint?.type === 'playDev' && hint.card === type;
                row.append(element('button', {
                    className: `small primary${recommended ? ' recommended' : ''}`, text: '使う', disabled: !playable.includes(type),
                    onClick: () => this.playDev(type)
                }));
            }
            list.append(row);
        });

        // 収穫・独占で、資源を選ぶ
        const choose = $('dev-choose');
        choose.classList.toggle('hidden', !this.devChoice);
        if (this.devChoice) {
            const { card, picks } = this.devChoice;
            const total = card === 'yearOfPlenty' ? 2 : 1;
            const chosen = Object.values(picks).reduce((a, b) => a + b, 0);
            $('dev-choose-note').textContent = card === 'yearOfPlenty' ? 'もらう資源を2枚選んでください' : '独占する資源を選んでください';
            this.renderPicker($('dev-choose-row'), picks, {
                max: (r) => (card === 'yearOfPlenty' ? Math.min(2, view.bank[r]) : 1), total,
                left: card === 'yearOfPlenty' ? (r) => view.bank[r] : null,
                onChange: () => this.renderDevDialog(this.view())
            });
            $('dev-choose-confirm').disabled = chosen !== total;
        }
    }

    playDev(type) {
        if (type === 'yearOfPlenty' || type === 'monopoly') {
            // アシストが ON なら、おすすめの資源を選んでおく
            const hint = this.hint(this.view());
            const picks = {};
            if (hint?.type === 'playDev' && hint.card === type) {
                (hint.resources ?? [hint.resource]).forEach(r => { picks[r] = (picks[r] ?? 0) + 1; });
            }
            this.devChoice = { card: type, picks };
            this.renderDevDialog(this.view());
            $('dev-choose').scrollIntoView?.({ block: 'nearest' });
            return;
        }
        if (this.send({ type: 'playDev', card: type })) $('dev-dialog').close();
    }

    // ===== 結果 =====

    renderResult(view) {
        const box = $('result');
        const ended = view.phase === 'end' && view.result;
        box.classList.toggle('hidden', !ended);
        if (!ended) this.resultFolded = false;
        box.classList.toggle('folded', Boolean(ended) && this.resultFolded);
        if (!ended) return;
        box.replaceChildren();
        const fold = (folded) => {
            this.resultFolded = folded;
            this.renderResult(this.view());
        };
        if (this.resultFolded) {
            box.append(element('button', { className: 'primary', text: '結果を見る', onClick: () => fold(false) }));
            return;
        }
        const winner = view.players[view.result.winnerId];
        const panel = element('div', { className: 'result-panel' });
        panel.append(element('h2', { text: winner === view.me ? 'あなたの勝ち！' : `${winner.name}の勝ち` }));
        const columns = view.board.sea ? SEA_POINT_COLUMNS : POINT_COLUMNS;
        const table = element('table', { className: 'ranking' });
        const head = element('tr', {}, [element('th'), ...Object.values(columns).map(text => element('th', { text })), element('th', { text: '合計' })]);
        table.append(head);
        [...view.players].sort((a, b) => view.result.points[b.id] - view.result.points[a.id]).forEach(player => {
            const swatch = element('span', { className: 'swatch' });
            swatch.style.background = PLAYER_COLORS[player.id];
            const name = element('td', { className: 'name' }, [swatch, element('span', { text: player.name })]);
            const breakdown = pointBreakdown(view, player.id);
            table.append(element('tr', {}, [
                name,
                ...Object.keys(columns).map(key => element('td', { className: breakdown[key] ? '' : 'zero', text: String(breakdown[key]) })),
                element('td', { className: 'total', text: `${view.result.points[player.id]}点` })
            ]));
        });
        panel.append(table);

        const buttons = element('div', { className: 'buttons' });
        if (this.controller instanceof LocalGameController) {
            buttons.append(element('button', { className: 'primary', text: 'もう一度', onClick: () => this.startLocal(this.localPlayers) }));
        } else if (this.controller?.isOnline && view.me) { // 観戦者には「もう一度」を出さない
            // 対戦後は、ロビーに戻って、ホストの「ゲーム開始」で同じ顔ぶれで再戦する
            buttons.append(element('button', { className: 'primary', text: 'もう一度', onClick: () => this.online.rematch() }));
            if (!this.controller.isHost()) panel.append(element('p', { className: 'hint', text: 'ホストが「ゲーム開始」を押すと、同じメンバーで再戦します' }));
        }
        buttons.append(element('button', { text: '盤面を見る', onClick: () => fold(true) }));
        buttons.append(element('button', { text: 'ホーム', onClick: () => this.goHome() }));
        panel.append(buttons);
        box.append(panel);
    }

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id はシードから作る（同じ対戦を2回数えない）。1台で複数の人が交代で遊ぶ対戦は、誰の記録か分からないので送らない
    recordLocalResult(view) {
        const controller = this.controller;
        if (!(controller instanceof LocalGameController)) return;
        if (controller.game.players.filter(p => !p.isCPU).length !== 1 || !view.me) return;
        recordResult({
            game: 'katan',
            id: `katan-${controller.game.seed}`,
            outcome: view.result.winnerId === view.me.id ? 'win' : 'loss'
        });
    }

    // ===== 音・自動の操作 =====

    playSounds(previous, view) {
        if (!previous || previous.phase === undefined) return;
        if (view.result && !previous.result) {
            playEffect('win');
            return;
        }
        const rolledNow = view.dice && (!previous.dice || previous.turnNumber !== view.turnNumber || (previous.dice && !previous.rolled));
        if (rolledNow && view.rolled && !previous.rolled) {
            playEffect('dice');
            const sum = view.dice[0] + view.dice[1];
            if (sum === 7) playEffect('robber', { delay: 0.45 });
            else if (view.me && view.me.cardCount > (previous.me?.cardCount ?? 0)) playEffect('gain', { delay: 0.45 });
        }
        const count = (v) => v.buildings.filter(Boolean).length + v.buildings.filter(b => b?.type === 'city').length + v.roads.filter(r => r !== null).length + (v.ships?.filter(s => s !== null).length ?? 0);
        if (count(view) > count(previous)) playEffect('build');
        if (view.trade && !previous.trade) playEffect('card');
        // リアルタイムモードでは、完了したあとも自分の番のままなので、新しい巡で完了が外れたときに鳴らす
        const newRound = view.realtime && view.me && previous.done?.[view.me.id] && !view.done[view.me.id];
        if (((view.isMyTurn && !previous.isMyTurn) || newRound) && view.phase === 'play' && view.me?.id === previous.me?.id) playEffect('turn');
    }

    // サイコロを振るしかないときは、少し間を置いて自動で振る
    scheduleAutoRoll(view) {
        clearTimeout(this.autoTimer);
        const onlyRoll = (v) => v && this.canAct(v) && !v.rolled && (v.options?.playableDevCards.length ?? 0) === 0;
        if (!onlyRoll(view)) return;
        this.autoTimer = setTimeout(() => {
            const current = this.view();
            if (this.screen === 'game' && onlyRoll(current) && !document.querySelector('dialog[open]')) this.send({ type: 'roll' }, { auto: true });
        }, AUTO_ROLL_DELAY_MS);
    }

    toast(message) {
        const toast = $('toast');
        toast.textContent = message;
        toast.classList.remove('hidden');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => toast.classList.add('hidden'), TOAST_MS);
    }
}
