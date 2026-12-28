/**
 * 画面（タイトル・ゲーム・結果・履歴・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 全員が出し終えると、ビューの history に開いたラウンドが1つ増える。画面はそれを見つけて、伏せた札を表へ返して見せる
 * 返している間（REVEAL_MS）は、次の札を出せない。終わったら、次の賞品と手札を見せる
 */

import { MIN_PLAYERS, MAX_PLAYERS, ROUNDS, labelOf } from './game.js';
import { LEVELS, normalizeLevel, suggest } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures } from './help-pictures.js';
import { symbolsSvg, cardHtml, backHtml, numberStripHtml } from './art.js';
import * as Motion from './motion/motion.js';
import { notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'goofspiel';
const SETTINGS_KEY = 'goofspiel.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3'];
const REVEAL_MS = 2300;         // 札を開いてから、次の札を出せるようになるまでの間
const RESULT_DELAY_MS = 600;    // 最後の開きが終わってから、結果を出すまでの間

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const normalizeCount = (value) => {
    const n = Number(value);
    return Number.isInteger(n) && n >= MIN_PLAYERS && n <= MAX_PLAYERS ? n : 2;
};

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
        return { count: normalizeCount(saved.count), level: normalizeLevel(saved.level) };
    } catch {
        return { count: 2, level: 'normal' };
    }
}

function saveSettings(settings) {
    try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch { /* 保存できない環境でも遊べるようにする */ }
}

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.shownRounds = 0;   // 画面に見せた、開いたラウンドの数
        this.reveal = null;     // 開いている最中のラウンドの記録
        this.selected = null;   // 手札から選んだ札（まだ出していない）
        this.hint = null;
        this.timer = null;      // 結果を出すまでの待ち
        this.revealTimer = null;
        this.couldBid = false;
        this.recordedId = null;
        this.logLines = [];
        this.logSeen = 0;
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'ゴフスピール',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 900,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [
                { key: 'cpuLevel', label: 'CPU の強さ', options: Object.entries(LEVELS).map(([value, label]) => ({ value, label })) }
            ],
            onStart: (controller) => this.beginGame(controller),
            onUpdate: () => this.onUpdate(),
            onError: (message) => {
                music.play('error');
                this.toast(message);
            },
            onExit: () => {
                this.controller = null;
                this.showTitle();
            }
        });
        $('#symbols').innerHTML = symbolsSvg();
        this.bindStatic();
        $('#title-art').innerHTML = [[11, 0], [13, 1], [7, 2], [4, 3], [1, 0]].map(([v, seat], i) => cardHtml(v, { seat, cls: `fan-${i}` })).join('');
        renderHelpPictures($('#help'));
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
                onUpdate: () => this.onUpdate(),
                onError: (message) => {
                    music.play('error');
                    this.toast(message);
                }
            });
        } catch (error) {
            // 保存が壊れていたら消して、タイトルに戻る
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
        this.selected = null;
        this.reveal = null;
        this.couldBid = false;
        this.logLines = [];
        this.logSeen = 0;
        this.view = this.controller.getView();
        // 始めた時点までに開いたラウンドは、動かさずに見せる
        this.shownRounds = this.view.history.length;
        this.collectLogs();
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.render();
        this.afterRender();
        if (!this.controller.isOnline) this.controller.scheduleCpu();
    }

    // オンライン対戦は、確かめてから部屋を出る（抜けた席は CPU が引き継ぐ）
    goHome() {
        if (this.controller?.isOnline) return this.online.confirmLeave();
        this.showTitle();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { count, level } = this.settings;
        const me = currentUser() || 'あなた';
        const players = [{ name: me, isCPU: false }, ...CPU_NAMES.slice(0, count - 1).map(name => ({ name, isCPU: true }))];
        this.startGame({ players, options: { cpuLevel: level }, level });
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
        this.clearTimers();
        this.reveal = null;
        ['#result', '#log-dialog'].forEach(id => { if ($(id).open) $(id).close(); });
    }

    clearTimers() {
        clearTimeout(this.timer);
        clearTimeout(this.revealTimer);
        this.timer = null;
        this.revealTimer = null;
    }

    // ---- 固定の部品 ----

    bindStatic() {
        const choose = (id, key, parse) => $(id).addEventListener('click', (event) => {
            const button = event.target.closest('button[data-value]');
            if (!button) return;
            this.settings[key] = parse(button.dataset.value);
            saveSettings(this.settings);
            this.renderSetup();
        });
        choose('#count', 'count', normalizeCount);
        choose('#level', 'level', normalizeLevel);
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
        // 結果の窓は、閉じても（盤を見る・Esc・戻る）、操作の欄から開き直せる
        $('#result-look').addEventListener('click', () => $('#result').close());
        $('#result').addEventListener('close', () => {
            const view = this.view;
            if ($('#result').open || !view || view.phase !== 'end') return;
            this.lookedAt = this.controller;
            this.renderEndActions();
        });
        $('#actions').addEventListener('click', (event) => {
            const act = event.target.closest('[data-end]')?.dataset.end;
            if (act === 'result') $('#result').showModal();
            if (act === 'again') $('#again').click();
        });
        $('#result-home').addEventListener('click', () => (this.controller?.isOnline ? this.online.leave() : this.showTitle()));
        $('#home').addEventListener('click', () => this.goHome());
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        $('#open-log').addEventListener('click', () => {
            $('#log').innerHTML = this.logLines.map(line => `<li>${escapeHtml(line)}</li>`).join('');
            $('#log-dialog').showModal();
            $('#log').scrollTop = $('#log').scrollHeight;
        });

        // ダイアログは外側のタップと「閉じる」で閉じる（結果は、外側では閉じない）
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelector('.close')?.addEventListener('click', () => dialog.close());
            if (dialog.id === 'result') {
                dialog.addEventListener('cancel', event => event.preventDefault());
                return;
            }
            dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
        });

        $('#hint').addEventListener('click', () => this.showHint());
        $('#hand').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-card]');
            if (button && !button.disabled) this.select(Number(button.dataset.card));
        });
        $('#play').addEventListener('click', () => this.play());

        // 長押しでメニューが出ないようにする
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    renderSetup() {
        const segment = (id, options, current) => {
            $(id).innerHTML = options.map(([value, label]) =>
                `<button data-value="${value}" ${id === '#level' ? `data-level="${value}"` : ''} role="radio" aria-checked="${String(value) === String(current)}" class="${String(value) === String(current) ? 'on' : ''}">${label}</button>`).join('');
        };
        const { count, level } = this.settings;
        segment('#count', [[2, '2人'], [3, '3人'], [4, '4人']], count);
        segment('#level', Object.entries(LEVELS), level);
    }

    // ---- 操作 ----

    canBid() {
        const view = this.view;
        return !!view && !this.reveal && view.you !== null && view.phase === 'play' && view.yourBid === null;
    }

    select(card) {
        if (!this.canBid() || !this.view.players[this.view.you].hand.includes(card)) return;
        music.play('select');
        this.selected = this.selected === card ? null : card;
        this.renderHand();
        this.renderActions();
    }

    play() {
        if (!this.canBid() || this.selected === null) return;
        const card = this.selected;
        this.selected = null;
        this.hint = null;
        music.play('place');
        this.controller?.send({ type: 'bid', card });
    }

    // ---- 更新 ----

    onUpdate() {
        if (!this.controller) return;
        this.view = this.controller.getView();
        // 結果の窓が出る前に戻っても残るように、終局を受け取った時点で記録する
        this.recordLocalResult(this.view);
        this.collectLogs();
        if (this.reveal) return;     // 開いている間に届いた分は、開き終わってから見せる
        this.sync();
    }

    // 新しく開いたラウンドがあれば、返して見せる。なければそのまま描く
    sync() {
        const history = this.view.history;
        const fresh = history.length > this.shownRounds;
        if (fresh) {
            this.reveal = history[history.length - 1];
            this.shownRounds = history.length;
            this.selected = null;
            this.playSound(this.reveal);
            clearTimeout(this.revealTimer);
            this.revealTimer = setTimeout(() => {
                this.reveal = null;
                if (!this.controller) return;
                this.view = this.controller.getView();
                this.sync();
            }, REVEAL_MS);
        }
        // 選んでいた札を、出し終わった・もう手札にないときは外す
        if (this.selected !== null && !(this.view.you !== null && this.view.players[this.view.you].hand.includes(this.selected))) this.selected = null;
        this.render(fresh);
        this.afterRender();
    }

    // ログは、届いた分を足していく（オンラインでは、前に届いた分は送られてこない）
    collectLogs() {
        const view = this.view;
        const added = Math.min(view.logCount - this.logSeen, view.logs.length);
        if (added > 0) this.logLines.push(...view.logs.slice(-added));
        this.logSeen = view.logCount;
    }

    // 開いたときの音：めくる音のあとに、勝ち・負け・持ち越しの音
    playSound(record) {
        music.play('draw');
        if (record.winner === null) return music.play('notify', { delay: 0.5 });
        music.play(record.winner === this.view.you ? 'gain' : 'pay', { delay: 0.5 });
    }

    // 描いたあと：札を出せるようになったら知らせ、終わっていれば結果を出す
    afterRender() {
        if (this.reveal) return;
        const view = this.view;
        const can = this.canBid();
        if (can && !this.couldBid && view.round > 0) music.play('turn', { delay: 0.2 });
        this.couldBid = can;
        if (view.phase === 'end' && !this.timer && !$('#result').open) {
            this.timer = setTimeout(() => {
                this.timer = null;
                if (this.view?.phase === 'end') this.showResult();
            }, RESULT_DELAY_MS);
        }
    }

    // ---- ヒント ----

    showHint() {
        if (!this.canBid() || this.controller?.isOnline) return;
        const command = suggest(this.controller.game, this.view.you);
        if (!command) return;
        music.play('select');
        this.hint = { round: this.view.round, card: command.card };
        this.markHint();
    }

    // おすすめの札に .recommended を付ける。出したら消す
    markHint() {
        const can = this.canBid();
        $('#hint').hidden = Boolean(this.controller?.isOnline); // ヒントはローカルだけ
        $('#hint').disabled = !can;
        document.querySelectorAll('.recommended').forEach(el => el.classList.remove('recommended'));
        const hint = this.hint;
        if (!hint || !can || hint.round !== this.view.round) {
            this.hint = null;
            return;
        }
        $(`#hand [data-card="${hint.card}"]`)?.classList.add('recommended');
    }

    // ---- 描く ----

    render(reveal = false) {
        if (!this.view) return;
        const view = this.view;
        $('#mode-info').textContent = `ラウンド ${Math.min(ROUNDS, (this.reveal ? this.reveal.round : view.round) + 1)}/${ROUNDS}`;
        this.renderPlayers();
        this.renderStage(reveal);
        this.renderHand();
        this.renderActions();
    }

    // 開いている最中は、まだ開く前の手札・得点で見せる（手札と得点は、開いた時点で変わっているため）
    shown() {
        const view = this.view;
        const rec = this.reveal;
        return view.players.map(p => ({
            ...p,
            hand: rec ? [...p.hand, rec.bids[p.id]].sort((a, b) => a - b) : p.hand,
            score: rec && rec.winner === p.id ? p.score - rec.gained : p.score
        }));
    }

    // 上の欄：全員の名前・得点・持っている札（強さの並びで。出した札は消える）
    renderPlayers() {
        const view = this.view;
        const you = view.you;
        $('#players').className = `players n${view.players.length}`;
        $('#players').innerHTML = this.shown().map(p => {
            const waiting = view.phase === 'play' && !this.reveal && p.decided;
            return `<div class="prow ${p.id === you ? 'mine' : ''} ${waiting ? 'decided' : ''}" data-seat="${p.id}">
                <span class="p-state" aria-label="${waiting ? '出した' : ''}">${waiting ? '✓' : ''}</span>
                <span class="p-name">${escapeHtml(p.name)}</span>
                <span class="p-score"><b>${p.score}</b>点</span>
                ${numberStripHtml(p.hand, { label: `${escapeHtml(p.name)}の手札`, mini: true })}
            </div>`;
        }).join('');
    }

    // 場：賞品の札、いま賭ける点、全員が伏せた札
    renderStage(reveal) {
        const view = this.view;
        const rec = this.reveal ?? (view.phase === 'end' ? view.history.at(-1) : null);
        const prize = rec ? rec.prize : view.prize;
        const stake = rec ? rec.stake : view.stake;
        const pot = stake - prize;
        $('#slot-prize').innerHTML = `${prize === null ? '' : cardHtml(prize, { cls: 'big' })}
            <span class="slot-name">賞品 <b>${stake}</b>点${pot > 0 ? `<span class="carry">持ち越し +${pot}</span>` : ''}</span>`;
        $('#prize-strip').innerHTML = numberStripHtml(view.unseen, { label: 'まだ出ていない賞品', mark: this.reveal ? null : view.prize, mini: true });
        $('#bids').className = `bids n${view.players.length}`;
        $('#bids').innerHTML = view.players.map(p => {
            const name = `<span class="slot-name ${p.id === view.you ? 'you' : ''}">${escapeHtml(p.name)}</span>`;
            let body;
            if (rec) {
                const cls = rec.winner === null ? 'tie' : rec.winner === p.id ? 'win' : 'lose';
                body = cardHtml(rec.bids[p.id], { seat: p.id, cls: `bid ${cls}` });
            } else if (p.id === view.you && view.yourBid !== null) {
                body = cardHtml(view.yourBid, { seat: p.id, cls: 'bid mine' });
            } else if (p.decided) {
                body = backHtml({ cls: 'bid' });
            } else {
                body = '<div class="slot-empty"></div>';
            }
            return `<div class="bslot" data-seat="${p.id}">${body}${name}</div>`;
        }).join('');
        if (this.reveal && reveal) {
            document.querySelectorAll('#bids .card.bid').forEach((el, i) => this.flipIn(el, i * 160));
        }
        $('#verdict').innerHTML = this.verdictHtml(rec);
    }

    // 伏せた札を、裏から表へ返して見せる
    flipIn(el, delay = 0) {
        const back = document.createElement('div');
        back.className = 'card back bid';
        el.replaceWith(back);
        const flip = () => Motion.flipCard(back, { onHalf: () => back.replaceWith(el) });
        if (delay > 0) setTimeout(() => { if (back.isConnected) flip(); }, delay);
        else flip();
    }

    verdictHtml(rec) {
        const view = this.view;
        const who = (seat) => (seat === view.you ? '<b class="you">あなた</b>' : `<b>${escapeHtml(view.players[seat].name)}</b>`);
        if (rec && (this.reveal || view.phase === 'end')) {
            if (rec.winner === null) return `<span class="tie">いちばん大きい札が重なりました。賞品 <b>${rec.stake}</b>点は持ち越し</span>`;
            return `<span class="ok">${who(rec.winner)}が <b>${rec.gained}</b>点を獲得${rec.stake > rec.prize ? '（持ち越し込み）' : ''}</span>`;
        }
        if (view.you === null) return '<span class="muted">観戦中です</span>';
        if (view.yourBid !== null) return '<span class="muted">ほかの人が出すのを待っています</span>';
        return `<span class="muted">${this.selected === null ? '賞品に出す札を選んでください' : '「〜を出す」を押すと、伏せて出します'}</span>`;
    }

    // 手札：1〜13を並べて、持っている札だけ選べる
    renderHand() {
        const view = this.view;
        if (view.you === null) {
            $('#hand').innerHTML = '';
            return;
        }
        const have = new Set(view.players[view.you].hand);
        const can = this.canBid();
        $('#hand').innerHTML = Array.from({ length: ROUNDS }, (_, i) => i + 1).map(v => {
            const owned = have.has(v) && !(this.reveal && this.reveal.bids[view.you] === v);
            const cls = [!owned && !(v === view.yourBid) ? 'used' : '', v === view.yourBid ? 'played' : '', v === this.selected ? 'selected' : ''].join(' ');
            return `<button type="button" class="hbtn ${cls}" data-card="${v}" ${can && owned ? '' : 'disabled'} aria-pressed="${v === this.selected}" aria-label="${labelOf(v)}${v === view.yourBid ? '（出した）' : ''}">${cardHtml(v, { seat: view.you })}</button>`;
        }).join('');
        this.markHint();
    }

    // 終局して結果の窓を閉じたあと（盤を見る）は、操作の欄に「結果」と「もう一度」を出す。出したら true
    // 「出す」(#play) は消さずに、隣の #end-actions に出し分ける（次の対局でも使うため）
    renderEndActions() {
        const view = this.view;
        const box = $('#end-actions');
        if (view?.phase !== 'end') this.lookedAt = null;
        const show = Boolean(view?.phase === 'end' && this.lookedAt && this.lookedAt === this.controller);
        box.hidden = !show;
        if (!show) {
            box.innerHTML = '';
            return false;
        }
        $('#play').hidden = true;
        const again = view.you === null ? '' : '<button type="button" class="btn primary small" data-end="again">もう一度</button>';
        box.innerHTML = `<button type="button" class="btn secondary small" data-end="result">結果</button>${again}`;
        return true;
    }

    renderActions() {
        if (this.renderEndActions()) return;
        const can = this.canBid();
        const button = $('#play');
        button.disabled = !(can && this.selected !== null);
        button.textContent = this.selected === null ? '札を選んでください' : `「${labelOf(this.selected)}」を出す`;
        button.hidden = this.view.phase === 'end' || this.view.you === null;
    }

    // ---- ダイアログ ----

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id はシードから作る（同じ対戦を2回数えない）
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || !view || view.phase !== 'end') return;
        const id = `${GAME}-${controller.game.options.seed}`;
        if (this.recordedId === id) return;
        this.recordedId = id;
        recordResult({ game: GAME, id, outcome: outcomeFromWinners(view.winners, view.you, view.players.length) });
    }

    showResult() {
        if (this.lookedAt && this.lookedAt === this.controller) return; // 盤を見ている間は、出し直さない
        const view = this.view;
        this.recordLocalResult(view);
        if ($('#result').open) return;
        const you = view.you;
        const draw = view.winners.length > 1;
        const won = you !== null && view.winners.includes(you);
        music.play(you === null || draw ? 'notify' : won ? 'win' : 'lose');
        const names = view.winners.map(id => escapeHtml(view.players[id].name)).join('・');
        let title = draw ? `引き分け（${names}）` : `${names}の勝ち`;
        if (you !== null) title = draw && won ? (view.winners.length === view.players.length ? '引き分け' : '同点で1位') : won ? '勝ちました！' : '負けました';
        $('#result-title').innerHTML = title;
        const lost = view.pot > 0 ? `持ち越しの ${view.pot}点は、だれにも入りませんでした` : '合計の91点を取り合いました';
        $('#result-note').textContent = lost;
        $('#result-list').innerHTML = view.places.map(({ id, place }) => {
            const p = view.players[id];
            return `<li class="turns ${view.winners.includes(id) ? 'winner' : ''} ${id === you ? 'mine' : ''}">
                <span class="r-place">${place}位</span><span class="r-name">${escapeHtml(p.name)}</span>
                <span class="r-count"><b>${p.score}</b>点</span>
                <span class="r-sub">賞品を取った回数 ${p.wins}回</span></li>`;
        }).join('');
        $('#result').showModal();
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
    }
}
