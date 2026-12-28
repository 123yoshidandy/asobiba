/**
 * ドミニオンのUIコントローラー
 * ゲームの状態を画面に表示し、ユーザー操作を処理する役割を持ちます
 */

import UIView from './ui-view.js';
import UIModal from './ui-modal.js';
import UIEventHandler, { purchaseBlockReason } from './ui-event-handler.js';
import { ALL_CARDS, CARD_SETS, LANDSCAPES, BOONS } from './card-data.js';

// ヒントを出した場面か（ログ・フェーズ・手札・残りの行動などが同じ間だけ、印を付け直す）
const hintKey = (view) => [view.logsFrom + view.logs.length, view.phase, view.me?.hand?.length, view.me?.actions, view.me?.buys, view.me?.coffers].join(':');
import { recordResult, outcomeFromWinners } from './netplay/user-stats.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { getServerUrl, GAME } from './online-config.js';
import { hydrateGameView, resultRank } from './game-view.js';
import { CARD_SETS_SETTING } from './card-set-info.js';
import { loadSavedGame } from './game-controller.js';
import { music } from './music.js';
import * as Motion from './motion/motion.js';
import { STALL_MESSAGE, cpuLevelSetting } from './cpu-levels.js';

// 表示設定はブラウザに保存し、次回以降も引き継ぐ
const SETTINGS_KEY = 'dominion.settings';
const DEFAULT_SETTINGS = {
    stackHand: false, // 手札の同じカードを重ねて表示する
    cardSets: Object.values(CARD_SETS).join('+'), // 王国カードを選ぶセットを + でつないだもの（'base+seaside' など）
    playerCount: 2,           // ローカル対戦の人数
    localPlayers: [],         // ローカル対戦の各席の { name, isCPU }
    balanced: false,          // 王国の札の偏りを抑える（役割の組から選ぶ）
    realtime: false,          // ローカル対戦をリアルタイムモードで遊ぶ（CPUが同時に番を進める。人間が1人のときだけ）
    cpuLevel: 'normal'        // ローカル対戦の CPU の強さ
};

class UIController {
    // CPUが1手進めるまでの待ち時間（ミリ秒）
    static CPU_STEP_DELAY_MS = 450;

    constructor(gameController) {
        this.localController = gameController; // ローカル対戦のコントローラー（オンラインから戻るときに使う）
        this.useController(gameController);
        this.settings = this.loadSettings();
        this.online = this.createOnline(); // オンライン対戦の入口とロビー（共通部品の NetplayLobby。対戦中のコントローラーは online.controller）
        
        // DOM要素の参照を保持
        this.elements = {
            gameStatus: document.getElementById('game-status'),
            turnStats: document.getElementById('turn-stats'),
            latestLog: document.getElementById('latest-log'),
            gameLog: document.getElementById('game-log'),
            supplyPiles: document.getElementById('supply-piles'),
            playersInfo: document.getElementById('players-info'),
            handCards: document.getElementById('hand-cards'),
            playedCards: document.getElementById('played-cards'),
            buyBar: document.getElementById('buy-bar'),
            endProgress: document.getElementById('end-progress'),
            deckPile: document.getElementById('deck-pile'),
            discardCards: document.getElementById('discard-cards'),
            logEntries: document.getElementById('log-entries'),
            endTurnBtn: document.getElementById('end-turn-btn'),
            actionButtons: document.getElementById('action-buttons'),
            gameModal: document.getElementById('game-modal'),
            modalTitle: document.getElementById('modal-title'),
            modalBody: document.getElementById('modal-body'),
            modalClose: document.querySelector('.close'),
            settingsBtn: document.getElementById('settings-btn'),
            homeBtn: document.getElementById('home-btn'),
            helpBtn: document.getElementById('help-btn')
        };
        
        // サブコンポーネントを初期化
        this.view = new UIView(this);
        this.modal = new UIModal(this);
        this.eventHandler = new UIEventHandler(this);
        
        this.picked = null; // サプライで選んでいる札 { kind, id, turn }
        this.elements.buyBar.addEventListener('click', (event) => {
            if (event.target.closest('[data-buy]')) this.buyPicked();
            else if (event.target.closest('[data-cancel]')) this.pick(null);
        });

        // UIの初期設定
        this.setupUI();
    }
    
    // UIの初期設定
    setupUI() {
        // モーダルを閉じるイベントを設定
        // 選択待ちの画面には×を出さない（答えるまで閉じられない）ので、ここでは閉じるだけ
        this.elements.modalClose.addEventListener('click', () => {
            this.modal.handleCloseButton();
        });

        // 上部バーの直近のログは、読める幅がないとき（低い横画面で数字が多いときなど）は隠す
        // visibility で隠すので大きさは変わらず、ほかの部品を押し出さない
        new ResizeObserver(([entry]) => {
            this.elements.latestLog.classList.toggle('too-narrow', entry.contentRect.width < 100);
        }).observe(this.elements.latestLog);

        // ホームに戻る（すぐにタイトル画面へ）・遊び方を見る（閉じたらゲーム画面と選択を出し直す）
        this.elements.homeBtn.addEventListener('click', () => this.goHome());
        this.elements.helpBtn.addEventListener('click', () => {
            this.modal.showHelp({ onClose: () => this.restoreGameScreen() });
        });
        document.getElementById('hint').addEventListener('click', () => this.showHint());
        
        // 設定ボタンのイベントを設定
        this.elements.settingsBtn.addEventListener('click', () => {
            this.modal.showSettings();
        });
        
        // ゲーム終了ボタンのイベントを設定
        this.elements.endTurnBtn.addEventListener('click', () => {
            this.eventHandler.handleEndTurn();
        });

        // スクロールボタンのセットアップ
        this.eventHandler.setupScrollToBottomButton();
        
        // 広い画面ではログを最初から開いておく（スマホでは折りたたむ）
        if (window.matchMedia('(min-width: 900px)').matches) {
            this.elements.gameLog.open = true;
        }
    }
    
    // 保存された設定を読み込む（保存できない環境では初期値を使う）
    loadSettings() {
        try {
            return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') };
        } catch {
            return { ...DEFAULT_SETTINGS };
        }
    }
    
    // 設定を変更して保存し、ゲーム中なら画面に反映する
    updateSettings(changes) {
        this.settings = { ...this.settings, ...changes };
        
        try {
            localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings));
        } catch {
            // 保存できなくても、このセッション中は設定が有効
        }
        
        if (this.gameController.getView()) {
            this.updateGameView();
        }
    }

    // 画面に出すビュー。オンラインで操作の返事を待つ間は、二重に操作しないよう自分の手番として扱わない
    currentView() {
        const view = this.gameController.getView();
        return view && this.gameController.awaitingResponse ? { ...view, isMyTurn: false } : view;
    }
    
    // ゲームの初期化画面を表示
    showGameSetup() {
        this.modal.showGameSetup();
    }
    
    // 同じ顔ぶれと設定で、もう一度始める（配るカードは新しくする）
    playAgain() {
        const { players, options } = this.gameController.setup;
        const { seed, rules, ...rest } = options;
        this.resetForNewGame();
        this.gameController.initGame(players, rest);
        this.modal.closeModal();
        this.updateGameView();
    }

    // 閉じた結果の画面を、もう一度出す
    reopenResult() {
        this.isResultShown = false;
        const view = this.currentView();
        if (view) this.syncResult(view);
    }

    // ゲーム開始処理
    startGame() {
        this.eventHandler.startGame();
    }

    // 保存したローカル対戦を、記録から再現して続ける
    resumeGame() {
        const saved = loadSavedGame();
        this.useController(this.localController);
        this.resetForNewGame();
        if (!saved || !this.localController.resumeGame(saved)) {
            this.showGameSetup();
            this.showToast('続きを読み込めませんでした');
            return;
        }
        this.modal.closeModal();
        this.updateGameView();
    }
    
    // 画面が使うコントローラー（ローカル対戦／オンライン対戦）を切り替える
    useController(controller) {
        this.gameController = controller;
        controller.setUIController?.(this);
    }
    
    isOnline() {
        return Boolean(this.gameController.isOnline);
    }
    
    // ===== オンライン対戦 =====

    // 入口とロビーは共通の画面（NetplayLobby）。ここでは、対戦が始まった・更新された・部屋を出た、の知らせを受けて盤面を出す
    createOnline() {
        return new NetplayLobby({
            title: 'ドミニオン',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: UIController.CPU_STEP_DELAY_MS, // CPUの手はローカル対戦と同じ間隔で順に見せる
            hydrate: hydrateGameView,
            minPlayers: 2,
            maxPlayers: 4,
            settings: [
                CARD_SETS_SETTING,
                { key: 'balanced', label: '王国の札', options: [{ value: false, label: 'ランダム' }, { value: true, label: '偏りなし' }] },
                cpuLevelSetting(),
                { key: 'realtime', label: '進め方', options: [{ value: false, label: '順番' }, { value: true, label: 'リアルタイム' }] }
            ],
            onStart: (controller) => {
                // 新しい対戦：前の表示を片付けて、タイトルなどの画面を閉じ、盤面を出す
                this.cpuTimer?.();
                this.cpuTimer = null;
                this.useController(controller);
                this.resetForNewGame();
                this.modal.closeModal();
                this.updateGameView();
            },
            onUpdate: () => this.updateGameView(),
            onLobby: (lobby) => {
                // リアルタイムモードでは、CPUの手を待たせると自分の操作の結果が後ろに並んで遅れるので、すぐ見せる
                const net = this.online.controller?.net;
                if (net) net.cpuStepDelayMs = lobby.settings?.realtime ? 0 : UIController.CPU_STEP_DELAY_MS;
            },
            onError: (message) => {
                // 答えた選択が受け付けられなかったときは、次に届く状態で選択を出し直す
                this.shownPromptId = null;
                // 混み合いなどで状態が届かずに断られると、返事待ちのままになるので、ここでも解く
                this.eventHandler.clearPendingActions();
                this.showToast(message);
            },
            onExit: () => {
                this.cpuTimer?.();
                this.cpuTimer = null;
                this.useController(this.localController);
                this.resetForNewGame();
                this.showGameSetup();
            }
        });
    }

    // ゲームをやめてホーム（タイトル画面）に戻る。オンライン対戦なら部屋を出る
    goHome() {
        if (this.isOnline()) {
            this.online.confirmLeave();
            return;
        }
        this.cpuTimer?.();
        this.cpuTimer = null;
        this.gameController.quit();
        this.resetForNewGame();
        this.showGameSetup();
    }

    // 遊び方などを閉じて、ゲーム画面に戻る。選択待ちや結果の画面があれば出し直す
    restoreGameScreen() {
        this.modal.closeModal();
        this.shownPromptId = null;
        this.isResultShown = false;
        if (this.gameController.getView()) {
            this.updateGameView();
        } else {
            this.showGameSetup();
        }
    }
    
    // ヒント：CPU が選ぶ操作に印を付ける（ローカル対戦だけ）
    showHint() {
        if (this.isOnline()) return this.showToast('オンライン対戦では、おすすめは出せません');
        const view = this.gameController.getView?.();
        const command = this.gameController.hint?.();
        if (!view || !command) return this.showToast('自分の番になったら、おすすめを出せます');
        this.hint = { key: hintKey(view), command };
        this.markHint(view);
        const name = (id) => ALL_CARDS[id.toUpperCase()]?.name ?? id;
        const text = {
            play: () => `「${view.me.hand[command.cardIndex]?.name ?? 'カード'}」を使う`,
            playShadow: () => '影のカードを使う',
            villager: () => '村人を使う',
            buyPhase: () => '購入へ進む',
            coffers: () => `財源を${command.amount}使う`,
            buy: () => `「${name(command.cardId)}」を買う`,
            buyLandscape: () => '光るイベントを買う',
            night: () => '夜へ進む',
            endTurn: () => 'ターンを終える',
            answer: () => (typeof command.answer === 'boolean' ? (command.answer ? '「はい」と答える' : '「いいえ」と答える') : '選択肢から選ぶ')
        }[command.type]?.() ?? '光るところを押す';
        this.showToast(`おすすめ：${text}`);
    }

    markHint(view) {
        const h = this.hint;
        if (!h || h.key !== hintKey(view)) return;
        const c = h.command;
        const mark = (el) => el?.classList.add('recommended');
        if (c.type === 'play') {
            const id = view.me.hand[c.cardIndex]?.id;
            mark([...document.querySelectorAll('#hand-cards [data-card-index]')].find(el => view.me.hand[Number(el.dataset.cardIndex)]?.id === id));
        }
        if (c.type === 'playShadow') mark(document.querySelector(`[data-shadow-id="${c.cardId}"]`));
        if (c.type === 'buy') mark(document.querySelector(`#supply-piles [data-card-id="${c.cardId}"]`));
        if (c.type === 'buyLandscape') mark(document.querySelector(`[data-landscape-id="${c.landscapeId}"]`));
        const buttons = { buyPhase: 'buy-phase-btn', coffers: 'coffers-btn', villager: 'villager-btn', night: 'night-btn', endTurn: 'end-turn-btn' };
        if (buttons[c.type]) mark(document.getElementById(buttons[c.type]));
    }

    // 画面の下に短いお知らせを出す
    showToast(message) {
        let toast = document.getElementById('toast');
        if (!toast) {
            toast = document.createElement('div');
            toast.id = 'toast';
            toast.className = 'toast';
            document.body.appendChild(toast);
        }
        toast.textContent = message;
        toast.classList.add('visible');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => toast.classList.remove('visible'), 3000);
    }
    
    // 新しいゲームを始める前に、前のゲームの表示を片付ける
    resetForNewGame() {
        this.view.reset();
        this.view.clearLog();
        this.renderedLogCount = 0;
        this.shownPromptId = null;
        this.hint = null; // 前の対局のヒントの印を残さない
        this.isResultShown = false;
        this.soundView = null;
        this.picked = null;
        this.elements.buyBar.hidden = true;
        this.modal?.dropPeek();
    }
    
    // ゲーム画面を更新（ゲームの状態が変わるたびに呼ばれる）
    updateGameView() {
        const view = this.currentView();
        if (!view) return;
        
        // 同じ顔ぶれでもう一度始めたときは、前のゲームの結果の画面を閉じる
        if (this.modal.kind === 'result' && !view.result) {
            this.modal.closeModal();
        }
        
        this.eventHandler.clearPendingActions();
        this.playSounds(this.soundView, view);
        this.soundView = view;
        this.view.updateGameView(view);
        this.markHint(view);
        this.renderBuyBar(view);
        this.syncLogs(view);
        if (!view.prompt || view.prompt.waiting) this.modal.dropPeek();
        this.syncPrompt(view);
        this.syncResult(view);
        this.eventHandler.endTurnIfNoBuysLeft(view);

        this.scheduleCpuStep();
    }
    
    // 効果音：前の表示と比べて、1回の更新に1つだけ鳴らす
    // 終局は1位なら勝ち（同点は知らせ）・それ以外は負け。自分の番になったら自分の番の音。
    // 自分の番の間は、山札を切り直したら切る音、買ったら得る音、カードを出したら置く音、引いたら引く音。
    // 相手の番は、相手が買ったときと、自分に選択待ちが来たときだけ知らせる（CPU が出すカードごとには鳴らさない）
    playSounds(prev, view) {
        if (!prev || prev.viewerId !== view.viewerId) return;
        if (view.result && !prev.result) {
            if (view.viewerId === null) return music.play('win'); // 観戦
            const [first, second] = view.result;
            const mine = view.result.find(entry => entry.playerId === view.viewerId);
            if (!mine || resultRank(view.result, mine) !== 1) return music.play('lose');
            return music.play(second && resultRank(view.result, second) === 1 ? 'notify' : 'win');
        }
        if (view.isMyTurn && !prev.isMyTurn) return music.play('turn');
        const before = prev.players.find(p => p.id === view.viewerId);
        const me = view.players.find(p => p.id === view.viewerId);
        if (view.isMyTurn && before && me) {
            if (me.deckCount > before.deckCount && me.discardCount < before.discardCount) return music.play('shuffle');
            if (me.buys < before.buys) return music.play('gain');
            if (me.playArea.length > before.playArea.length) return music.play('place');
            if (me.handCount > before.handCount) music.play('draw');
            return;
        }
        if (view.prompt && !view.prompt.waiting && view.prompt.id !== prev.prompt?.id) return music.play('notify');
        const current = view.players.find(p => p.id === view.currentPlayerId);
        const was = prev.players.find(p => p.id === view.currentPlayerId);
        if (current && was && current.id !== view.viewerId && current.buys < was.buys) music.play('notify');
    }

    // まだ表示していないログを追加する
    // view.logs は、最後のログ（通し番号 logCount - 1）までの続きの一覧（オンラインでは共通部品が届いた分をためている）
    // 総数のない古いサーバーのビューは、ためた一覧を先頭（0番）からとみなす
    syncLogs(view) {
        const end = view.logCount ?? view.logs.length;
        const skip = Math.max(0, this.renderedLogCount - (end - view.logs.length));
        view.logs.slice(skip).forEach(message => this.view.addLogEntry(message));
        this.renderedLogCount = Math.max(this.renderedLogCount, end);
    }
    
    // 自分が答える選択待ちがあれば、まだ出していないものだけ表示する
    syncPrompt(view) {
        const prompt = view.prompt;
        if (!prompt || prompt.waiting || prompt.id === this.shownPromptId) return;
        this.shownPromptId = prompt.id;
        this.modal.showPrompt(prompt, view);
    }
    
    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id は始めた時刻から作る（同じ対戦を2回数えない。始めた時刻は保存に持たせる）
    recordLocalResult(view) {
        const controller = this.gameController;
        if (this.isOnline() || !view.result || !controller.setup) return;
        if (view.players.filter(player => !player.isCPU).length !== 1) return;
        const id = `${GAME}-${controller.setup.options.seed}`;
        if (this.recordedId === id) return;
        this.recordedId = id;
        const winners = view.result.filter(entry => resultRank(view.result, entry) === 1).map(entry => entry.playerId);
        const human = view.players.find(player => !player.isCPU);
        recordResult({ game: GAME, id, outcome: outcomeFromWinners(winners, human.id, view.players.length) });
    }

    // ゲームが終わったら結果を1回だけ表示する
    syncResult(view) {
        if (!view.result || this.isResultShown) return;
        this.isResultShown = true;
        this.recordLocalResult(view);
        this.modal.showGameResults(view.result, {
            online: this.isOnline(),
            isHost: this.isOnline() && this.gameController.isHost(),
            watching: view.viewerId === null
        });
    }

    // CPUにやることがあれば、カードの動きが終わってから、ログを追えるよう少し間を置いて1手進める
    // （cpuTimer には予約を取り消す関数が入る）
    scheduleCpuStep() {
        if (this.cpuTimer || !this.gameController.hasCpuWork?.()) return;

        this.cpuTimer = Motion.afterIdle(() => {
            this.cpuTimer = null;
            if (this.gameController.runCpuStep()) this.showToast(STALL_MESSAGE);
            // 画面が更新されない手でも止まらないよう、次の手を予約し直す
            this.scheduleCpuStep();
        }, this.gameController.cpuStepDelayMs?.() ?? UIController.CPU_STEP_DELAY_MS);
    }
    
    // カードプレイ処理
    handleCardPlay(cardIndex) {
        this.eventHandler.handleCardPlay(cardIndex);
    }

    // 影（旭日）：山札の影のカードをプレイする
    handleShadowPlay(cardId) {
        this.eventHandler.handleShadowPlay(cardId);
    }
    
    // 購入フェーズへの移行処理
    handleEnterBuyPhase() {
        this.eventHandler.handleEnterBuyPhase();
    }
    
    // サプライのカードの説明を表示する（長押し時）
    showSupplyCardDetail(cardId) {
        const view = this.currentView();
        if (!view) return;
        
        // 中身の混ざった山は、一番上のカードの説明を出す
        const card = ALL_CARDS[(view.pileTops?.[cardId] ?? cardId).toUpperCase()];
        this.modal.showCardDetail(card, {
            count: view.supply[cardId] ?? view.nonSupply?.[cardId] ?? 0,
            cost: view.costs?.[cardId]
        });
    }
    
    // 手札・場札のカードの説明を表示する（長押し時）
    showCardDetail(card) {
        this.modal.showCardDetail(card);
    }
    
    // サプライのカードのタップ：1回目で選び（説明と「買う」）、選んだままもう一度押すと買う
    handleCardPurchase(cardId) {
        this.pickOrBuy('card', cardId);
    }
    
    pickOrBuy(kind, id) {
        if (this.picked?.kind === kind && this.picked.id === id) return this.buyPicked();
        music.play('select');
        this.pick({ kind, id });
    }

    pick(target) {
        const view = this.currentView();
        this.picked = target && view ? { ...target, turn: view.currentPlayerId } : null;
        if (view) this.renderBuyBar(view);
    }

    // 選んだまま残すので、同じ札を続けて買うときは1回押すだけ
    buyPicked() {
        const view = this.currentView();
        if (!view || !this.picked) return;
        const reason = purchaseBlockReason(view, this.picked);
        if (reason) {
            music.play('error');
            this.showToast(reason);
            return;
        }
        if (this.picked.kind === 'card') this.eventHandler.handleCardPurchase(this.picked.id);
        else this.eventHandler.handleLandscapePurchase(this.picked.id);
    }

    // 選んでいる札の帯。手番が替わったら消す
    renderBuyBar(view) {
        const bar = this.elements.buyBar;
        if (this.picked && (view.result || this.picked.turn !== view.currentPlayerId)) this.picked = null;
        document.querySelectorAll('#supply-piles .selected').forEach(el => el.classList.remove('selected'));
        bar.hidden = !this.picked;
        if (!this.picked) return;
        const { kind, id } = this.picked;
        document.querySelector(kind === 'card' ? `#supply-piles [data-card-id="${id}"]` : `#supply-piles [data-landscape-id="${id}"]`)?.classList.add('selected');
        const data = kind === 'card' ? ALL_CARDS[(view.pileTops?.[id] ?? id).toUpperCase()] : LANDSCAPES[id.toUpperCase()];
        if (!data) return;
        const cost = kind === 'card' ? view.costs?.[id] ?? data.cost : view.landscapes.find(item => item.id === id)?.cost;
        const reason = purchaseBlockReason(view, this.picked);
        const description = String(data.description ?? '').replace(/<[^>]*>/g, ' ');
        bar.innerHTML = `
            <span class="buy-bar-text">
                <span class="buy-bar-name">${data.name}　コスト${cost}</span>
                <span class="buy-bar-note ${reason ? 'blocked' : ''}">${reason ?? description}</span>
            </span>
            <button type="button" class="buy-bar-buy" data-buy ${reason ? 'disabled' : ''}>買う</button>
            <button type="button" class="buy-bar-close" data-cancel aria-label="やめる">×</button>`;
    }
    
    // 財源を1つ使う
    handleLandscapePurchase(landscapeId) {
        this.pickOrBuy('landscape', landscapeId);
    }

    // イベントなどの説明を表示する
    showLandscapeDetail(landscapeId) {
        this.modal.showLandscapeDetail(LANDSCAPES[landscapeId.toUpperCase()]);
    }

    // 祝福の説明を表示する（ドルイド）
    showBoonDetail(boonId) {
        this.modal.showLandscapeDetail({ ...BOONS[boonId.toUpperCase()], kind: 'boon' });
    }

    // 村人を1人使う
    handleUseVillager() {
        this.eventHandler.handleUseVillager();
    }

    // 夜フェイズに移る
    handleEnterNightPhase() {
        this.eventHandler.handleEnterNightPhase();
    }

    handleUseCoffers() {
        this.eventHandler.handleUseCoffers();
    }
}

export default UIController;