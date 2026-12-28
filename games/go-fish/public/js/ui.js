/**
 * 画面（タイトル・ゲーム・結果・履歴・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態が付いている）
 * たずねる（ask）は、「たずねた」を見せてから、答え（もらった・ゴーフィッシュ・ブック）を見せる（answer）の2段で再生する
 * ほかの人の席は、自分の次の席から順に、上に左から並べる。真ん中に山札の池と吹き出し、下に自分の手札
 * 手札の数字を押して選び、相手の席か、下に出る相手の名前のボタンを押してたずねる
 */

import { MIN_PLAYERS, MAX_PLAYERS, rankOf, rankText } from './game.js';
import { LEVELS, normalizeLevel, suggest } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures } from './help-pictures.js';
import { symbolsSvg, cardHtml, backHtml, fishHtml } from './art.js';
import { fly, rectOf, reducedMotion } from './animator.js';
import * as Motion from './motion/motion.js';
import { notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'go-fish';
const SETTINGS_KEY = 'go-fish.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3'];
// 再生の間（ミリ秒）
const TAKEN_EXTRA_MS = 700;
const STEP_MS = { deal: 900, books: 1100, ask: 950, answer: 1250, bookAnswer: 1600, draw: 800, end: 500 };
const SHOWN_BOOKS = 6;          // 自分の欄に出すブックの数（ほかの人の席は、席の幅に合わせて絞る）
const POND_CARDS = 4;

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const clampCount = (value) => Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, Math.round(Number(value)) || 3));

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
        return { level: normalizeLevel(saved.level), count: clampCount(saved.count ?? 3) };
    } catch {
        return { level: 'normal', count: 3 };
    }
}

function saveSettings(settings) {
    try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch { /* 保存できない環境でも遊べるようにする */ }
}

// 出したブック（数字の札）。多いときは新しいほうから limit 個と、残りの数
const booksHtml = (books, fresh, seat, limit = SHOWN_BOOKS) => {
    if (books.length === 0) return '<span class="no-book">ブックなし</span>';
    const shown = books.slice(-limit).map(rank => `<span class="book ${fresh.has(`${seat}:${rank}`) ? 'pop' : ''}" aria-label="${rankText(rank)}のブック">${rankText(rank)}</span>`).join('');
    return (books.length > limit ? `<span class="book more">+${books.length - limit}</span>` : '') + shown;
};

// 重なった札の見える幅が 24px を割るときは、2段以上に分ける
const MIN_STEP = 24;
function splitFan(fan) {
    fan.querySelectorAll('.row-break').forEach(el => el.remove());
    fan.classList.remove('rows');
    const cards = [...fan.querySelectorAll('.card')];
    fan.style.setProperty('--n', cards.length);
    const width = fan.clientWidth;
    if (!width || !cards.length) return;
    const perRow = Math.max(1, Math.floor((width - cards[0].offsetWidth - 2) / MIN_STEP) + 1);
    if (cards.length <= perRow) return;
    const size = Math.ceil(cards.length / Math.ceil(cards.length / perRow));
    fan.classList.add('rows');
    fan.style.setProperty('--n', size);
    for (let i = size; i < cards.length; i += size) cards[i].before(Object.assign(document.createElement('span'), { className: 'row-break' }));
}

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.display = null;    // 画面に描いている状態（再生の途中ではビューより遅れている）
        this.queue = [];        // まだ再生していないイベント
        this.timer = null;
        this.lastSeq = 0;
        this.pick = null;       // 選んだ数字
        this.hint = null;
        this.say = '';          // 吹き出し
        this.asking = null;     // たずねている最中の { seat, target }
        this.fresh = new Set(); // 出したばかりのブック（'席:数字'）
        this.logLines = [];
        this.logSeen = 0;
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'ゴーフィッシュ',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 1100,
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
        $('#title-art').innerHTML = ['7S', '7H', '7D', '7C'].map((card, i) => cardHtml(card, { cls: `fan-${i}` })).join('')
            + fishHtml({ cls: 'f1' }) + fishHtml({ cls: 'f2', color: '#6fd0e8' });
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
        this.pick = null;
        this.say = '';
        this.asking = null;
        this.fresh = new Set();
        this.recent = [];
        this.queue = [];
        this.couldAct = false;
        this.logLines = [];
        this.logSeen = 0;
        this.view = this.controller.getView();
        this.collectLogs();
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        const events = this.view.events;
        if (events[0]?.type === 'deal' && events.every(e => e.type !== 'ask')) {
            // 始まったばかりなら、配るところから見せる
            this.lastSeq = events.at(-1).seq;
            this.display = this.withState(events[0]);
            this.queue = events.slice();
            this.render();
            this.pump();
        } else {
            this.lastSeq = events.at(-1)?.seq ?? 0; // 始めた時点までの出来事は再生しない
            this.recent = events.filter(e => e.type === 'ask').slice(-3).map(e => this.exchangeText(e));
            this.display = structuredClone(this.view);
            this.render();
            this.afterIdle();
        }
        if (!this.controller.isOnline) this.controller.scheduleCpu();
    }

    // オンライン対戦は、確かめてから部屋を出る（抜けた席は CPU が引き継ぐ）
    goHome() {
        if (this.controller?.isOnline) return this.online.confirmLeave();
        this.showTitle();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const cpus = CPU_NAMES.slice(0, this.settings.count - 1).map(name => ({ name, isCPU: true }));
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, ...cpus];
        this.startGame({ players, options: {}, level: this.settings.level });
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
        clearTimeout(this.timer);
        this.timer = null;
        this.queue = [];
        ['#result', '#log-dialog'].forEach(id => { if ($(id).open) $(id).close(); });
    }

    // ---- 固定の部品 ----

    bindStatic() {
        const choose = (id, key, parse = (v) => v) => $(id).addEventListener('click', (event) => {
            const button = event.target.closest('button[data-value]');
            if (!button) return;
            this.settings[key] = parse(button.dataset.value);
            saveSettings(this.settings);
            this.renderSetup();
        });
        choose('#level', 'level', normalizeLevel);
        choose('#count', 'count', clampCount);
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
        window.addEventListener('resize', () => splitFan($('#hand')));
        $('#hand').addEventListener('click', (event) => {
            const card = event.target.closest('.card[data-card]');
            if (card) this.choose(rankOf(card.dataset.card));
        });
        $('#seats').addEventListener('click', (event) => {
            const seat = event.target.closest('.seat.targetable');
            if (seat) this.ask(Number(seat.dataset.seat));
        });
        $('#actions').addEventListener('click', (event) => {
            if (event.target.closest('button[data-act="skip"]')) return this.skipToEnd();
            const button = event.target.closest('button[data-target]');
            if (button && !button.disabled) this.ask(Number(button.dataset.target));
        });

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
        const counts = Array.from({ length: MAX_PLAYERS - MIN_PLAYERS + 1 }, (_, i) => [MIN_PLAYERS + i, `${MIN_PLAYERS + i}人`]);
        segment('#count', counts, this.settings.count);
        segment('#level', Object.entries(LEVELS), this.settings.level);
    }

    // ---- 操作 ----

    idle() {
        return this.queue.length === 0 && this.timer === null && !this.stepping;
    }

    canAct() {
        const view = this.view;
        return !!view && this.idle() && view.phase === 'play' && view.you !== null && view.turn === view.you;
    }

    // 数字を選ぶ（選んだ数字をもう一度押すと、選びを外す）
    choose(rank) {
        if (!this.canAct()) return;
        music.play('select');
        this.pick = this.pick === rank ? null : rank;
        this.renderSeats();
        this.renderHand();
        this.renderActions();
    }

    ask(target) {
        if (!this.canAct() || this.pick === null) return;
        const rank = this.pick;
        this.pick = null;
        this.hint = null;
        this.controller?.send({ type: 'ask', target, rank });
    }

    // 手札も山札もなくなったあと、結果まで進む（端末内の対局だけ）
    skipToEnd() {
        if (!this.controller || this.controller.isOnline || this.controller.fast || this.view.phase === 'end') return;
        music.play('select');
        this.controller.skipToEnd();
        this.queue = [];
        this.say = '';
        this.recent = [];
        clearTimeout(this.timer);
        this.pump();
    }

    // ---- 再生 ----

    onUpdate() {
        if (!this.controller) return;
        this.view = this.controller.getView();
        // 結果の窓が出る前に戻っても残るように、終局を受け取った時点で記録する
        this.recordLocalResult(this.view);
        this.collectLogs();
        const fresh = this.view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = this.view.events.at(-1)?.seq ?? this.lastSeq;
        if (this.controller.fast) {
            // 結果まで進めているあいだは、再生せずに今の様子だけを描く
            this.queue = [];
            this.say = '';
            this.recent = [];
            clearTimeout(this.timer);
            this.pump();
            return;
        }
        this.queue.push(...fresh);
        if (this.timer === null) this.pump();
    }

    // ログは、届いた分を足していく（オンラインでは、前に届いた分は送られてこない）
    collectLogs() {
        const view = this.view;
        const added = Math.min(view.logCount - this.logSeen, view.logs.length);
        if (added > 0) this.logLines.push(...view.logs.slice(-added));
        this.logSeen = view.logCount;
    }

    // イベントを1つ再生し、間を置いて次へ。なくなったらビューにそろえる
    pump() {
        this.timer = null;
        if (!this.controller) return;
        if (this.queue.length === 0) {
            this.asking = null;
            this.display = structuredClone(this.view);
            this.render();
            this.afterIdle();
            return;
        }
        const event = this.queue.shift();
        let delay;
        this.stepping = true; // 描いているあいだは、操作を受け付けない見た目にする
        try {
            delay = this.step(event);
        } finally {
            this.stepping = false;
        }
        const wait = delay;
        if (wait === 0) return this.pump();
        Motion.read(delay);
        this.timer = setTimeout(() => this.pump(), wait);
    }

    // イベントが起きた直後の、画面に出す状態（手札は、見る人の分だけ）
    withState(event) {
        return { ...structuredClone(event.state), you: this.view.you, hand: [...(event.hand ?? [])] };
    }

    nameOf(seat) {
        return escapeHtml(this.view.players[seat].name);
    }

    // イベントを display に当てて描く。次までの間（ミリ秒）を返す
    step(event) {
        this.playSound(event);
        switch (event.type) {
        case 'deal':
            this.display = this.withState(event);
            this.say = '札を配りました';
            this.render();
            return STEP_MS.deal;
        case 'books':
            return this.stepBooks(event);
        case 'ask': return this.stepAsk(event);
        case 'answer': return this.stepAnswer(event);
        case 'refill':
        case 'auto': return this.stepDraw(event);
        case 'end':
            this.display = this.withState(event);
            this.asking = null;
            this.say = '';
            this.render();
            return STEP_MS.end;
        default:
            return 0;
        }
    }

    markFresh(books) {
        this.fresh = new Set(books.map(({ seat, rank }) => `${seat}:${rank}`));
    }

    bookText(books) {
        return books.map(({ seat, rank }) => `<b>${this.nameOf(seat)}</b>が「<b>${rankText(rank)}</b>」のブック！`).join(' ');
    }

    // 配られた手札にそろっていたブック
    stepBooks(event) {
        this.display = this.withState(event);
        this.markFresh(event.books);
        this.say = `最初からそろっていた。${this.bookText(event.books)}`;
        this.render();
        return STEP_MS.books;
    }

    // たずねる：まず「たずねた」を見せる。答えは、次のイベント（answer）で見せる
    stepAsk(event) {
        this.pick = null;
        this.asking = { seat: event.seat, target: event.target };
        this.say = `<b>${this.nameOf(event.seat)}</b>が<b>${this.nameOf(event.target)}</b>に「<b>${rankText(event.rank)}</b>」をください`;
        this.queue.unshift({ type: 'answer', event, state: event.state, hand: event.hand });
        this.renderSeats();
        this.renderMe();
        this.renderPond();
        return STEP_MS.ask;
    }

    // 文に入れる名前（長い名前は省略記号で縮める）
    shortName(seat) {
        return seat === this.view.you ? '<b>あなた</b>' : `<b class="nm">${this.nameOf(seat)}</b>`;
    }

    // 直前のやりとりの1行（全員に見えていることだけ）
    exchangeText({ seat, target, rank, given }) {
        const count = Array.isArray(given) ? given.length : 0;
        return `${this.shortName(seat)}→${this.shortName(target)}「${rankText(rank)}」${count > 0 ? `${count}枚` : 'なし'}`;
    }

    // 答え：もらった（札が相手から飛ぶ）・ゴーフィッシュ（山札から飛ぶ）。ブックが出たら、そのことも見せる
    stepAnswer({ event, state, hand }) {
        const you = this.view.you;
        const { seat, target, rank, given, drew, drawn, lucky, books } = event;
        const toEl = this.seatEl(seat);
        if (given.length > 0) {
            const from = rectOf(this.seatEl(target));
            const to = rectOf(toEl);
            given.slice(0, 4).forEach((card, i) => fly(cardHtml(card), from, to, { delay: i * 70, size: { width: 36, height: 50 } }));
        } else if (drew) {
            const from = rectOf($('#pond .pond-cards'));
            fly(drawn ? cardHtml(drawn) : backHtml(), from, rectOf(toEl), { size: { width: 36, height: 50 } });
        }
        this.display = { ...structuredClone(state), you, hand: [...(hand ?? [])] };
        this.asking = { seat, target };
        this.markFresh(books);
        const asker = this.shortName(seat);
        const card = `「<b>${rankText(rank)}</b>」`;
        const again = books.length > 0 ? '' : 'もう一度！';
        let text;
        if (given.length > 0) {
            text = target === you ? `あなたの${card}${given.length}枚が${asker}へ` : `${asker}が${this.shortName(target)}から${card}を${given.length}枚もらった！${again}`;
        } else if (!drew) text = `${asker}はゴーフィッシュ！でも山札がない`;
        else if (lucky) text = `${asker}はゴーフィッシュ！${card}を引き当てた！${again}`;
        // 引いた札の数字は、引いた本人の画面にだけ出す
        else text = `${asker}はゴーフィッシュ！山札から${seat === you && drawn ? `「<b>${rankText(rankOf(drawn))}</b>」を` : '1枚'}引いた`;
        if (books.length > 0) text += ` ${this.bookText(books)}`;
        this.recent = [...this.recent, this.exchangeText(event)].slice(-3);
        this.say = text;
        this.render();
        this.bump(toEl);
        const taken = target === you && given.length > 0 ? TAKEN_EXTRA_MS : 0; // 取られた札は、少し長く見せる
        return (books.length > 0 ? STEP_MS.bookAnswer : STEP_MS.answer) + taken;
    }

    // 手札がないとき・聞ける相手がいないときに、山札から1枚引く
    stepDraw(event) {
        const { seat, card, books, type } = event;
        const toEl = this.seatEl(seat);
        fly(card ? cardHtml(card) : backHtml(), rectOf($('#pond .pond-cards')), rectOf(toEl), { size: { width: 36, height: 50 } });
        this.display = this.withState(event);
        this.asking = null;
        this.markFresh(books);
        const name = `<b>${this.nameOf(seat)}</b>`;
        this.say = (type === 'refill' ? `${name}は手札がないので、山札から1枚引く` : `${name}は聞ける相手がいないので、山札から1枚引く`)
            + (books.length > 0 ? ` ${this.bookText(books)}` : '');
        this.render();
        return STEP_MS.draw;
    }

    // 出来事の音。ブックは自分なら gain、ほかの人なら notify
    playSound(event) {
        const you = this.view.you;
        switch (event.type) {
        case 'deal': return music.play('shuffle');
        case 'books': return music.play('gain');
        case 'ask': return music.play(event.seat === you ? 'select' : 'notify');
        case 'answer': {
            const e = event.event;
            if (e.books.length > 0) return music.play(e.books.some(b => b.seat === you) ? 'gain' : 'notify');
            if (e.given.length > 0) return music.play(e.seat === you ? 'gain' : e.target === you ? 'pay' : 'notify');
            return music.play(e.seat === you ? 'draw' : 'notify');
        }
        case 'refill':
        case 'auto': return music.play(event.seat === you ? 'draw' : 'notify');
        case 'end':
            if (you === null) return music.play('notify');
            return music.play(event.winners.includes(you) ? 'win' : 'lose');
        }
    }

    // ---- ヒント ----

    showHint() {
        if (!this.canAct() || this.controller?.isOnline) return;
        const command = suggest(this.controller.game, this.view.you);
        if (!command) return;
        music.play('select');
        this.hint = command;
        this.pick = command.rank;
        this.renderSeats();
        this.renderHand();
        this.renderActions();
    }

    // おすすめの数字の札と、相手の席・ボタンに .recommended を付ける。選び直したら消す
    markHint() {
        const can = this.canAct();
        $('#hint').hidden = Boolean(this.controller?.isOnline); // ヒントはローカル対戦だけ
        $('#hint').disabled = !can;
        document.querySelectorAll('.recommended').forEach(el => el.classList.remove('recommended'));
        const hint = this.hint;
        if (!hint || this.controller?.isOnline || !can) {
            if (!can) this.hint = null;
            return;
        }
        document.querySelectorAll('#hand .card').forEach(el => { if (rankOf(el.dataset.card) === hint.rank) el.classList.add('recommended'); });
        if (this.pick === hint.rank) {
            $(`.seat[data-seat="${hint.target}"]`)?.classList.add('recommended');
            $(`#actions button[data-target="${hint.target}"]`)?.classList.add('recommended');
        }
    }

    // ---- 動き ----

    // 席の要素（自分は自分の欄）
    seatEl(seat) {
        return seat === this.view.you ? $('#me') : $(`.seat[data-seat="${seat}"]`);
    }

    bump(el) {
        if (!el || reducedMotion()) return;
        el.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.07)', offset: 0.4 }, { transform: 'scale(1)' }], { duration: Motion.ms(320), delay: Motion.ms(200) });
    }

    // 再生が終わったあと：選んでいた数字を、今できることに合わせる。終わっていれば結果を出す
    afterIdle() {
        const view = this.view;
        if (!this.canAct() || (this.pick !== null && !view.hand.some(card => rankOf(card) === this.pick))) this.pick = null;
        this.render();
        // 自分の番になったら知らせる
        const can = this.canAct();
        if (can && !this.couldAct) music.play('turn', { delay: 0.15 });
        this.couldAct = can;
        if (view.phase === 'end' && !$('#result').open) this.showResult();
    }

    // ---- 描く ----

    render() {
        if (!this.display) return;
        $('#mode-info').textContent = this.display.phase === 'end' ? '終わり' : `ブック ${this.display.bookTotal}/13`;
        this.renderSeats();
        this.renderPond();
        this.renderMe();
        this.renderHand();
        this.renderActions();
    }

    renderSeats() {
        const d = this.display;
        if (!d) return;
        const you = this.view.you;
        const count = d.players.length;
        const first = you === null ? 0 : you + 1;
        const others = Array.from({ length: count - (you === null ? 0 : 1) }, (_, i) => d.players[(first + i) % count]);
        const targetable = this.canAct() && this.pick !== null;
        const limit = others.length >= 3 ? 3 : 4;   // 席の幅に収まる数
        $('#seats').innerHTML = others.map(p => {
            const active = d.phase === 'play' && d.turn === p.id;
            const win = d.phase === 'end' && d.winners.includes(p.id);
            const asked = this.asking && (this.asking.seat === p.id || this.asking.target === p.id);
            const can = targetable && p.count > 0;
            return `<div class="seat ${active ? 'active' : ''} ${win ? 'win' : ''} ${asked ? 'asked' : ''} ${can ? 'targetable' : ''}" data-seat="${p.id}" ${can ? 'role="button"' : ''}>
                <div class="s-head"><span class="s-name">${escapeHtml(p.name)}</span>${active && !this.canAct() ? '<span class="thinking" aria-label="考えています"><i></i><i></i><i></i></span>' : ''}</div>
                <div class="s-info"><span class="mini-back" aria-hidden="true"></span><span class="count"><b>${p.count}</b>枚</span>${win ? '<span class="place">勝ち</span>' : ''}</div>
                <div class="books">${booksHtml(p.books, this.fresh, p.id, limit)}</div>
            </div>`;
        }).join('');
        this.markHint();
    }

    // 山札の池（伏せた札を数枚重ねて、残りの枚数を出す）と、吹き出し
    renderPond() {
        const d = this.display;
        if (!d) return;
        const backs = Array.from({ length: Math.min(POND_CARDS, d.pondCount) }, () => backHtml()).join('');
        $('#pond').innerHTML = `${fishHtml({ cls: 'f1' })}${fishHtml({ cls: 'f2', color: '#6fd0e8' })}`
            + (d.pondCount > 0 ? `<span class="pond-cards">${backs}</span>` : '<span class="pond-empty">なし</span>')
            + `<span class="pond-label">山札 <b>${d.pondCount}</b>枚</span>`;
        $('#say').innerHTML = this.say ? `<span>${this.say}</span>` : '';
        // 一番新しいやりとりは上の吹き出しに出ているので、その前の2件
        const older = this.asking ? this.recent.slice(0, -1) : this.recent;
        $('#recent').innerHTML = older.slice(-2).map(line => `<span>${line}</span>`).join('');
    }

    renderMe() {
        const d = this.display;
        const you = this.view.you;
        if (you === null) {
            $('#me').className = 'me';
            $('#me').innerHTML = '<span class="me-name">観戦しています</span>';
            return;
        }
        const me = d.players[you];
        const win = d.phase === 'end' && d.winners.includes(you);
        const asked = this.asking && (this.asking.seat === you || this.asking.target === you);
        $('#me').className = `me ${d.phase === 'play' && d.turn === you ? 'active' : ''} ${win ? 'win' : ''} ${asked ? 'asked' : ''}`;
        $('#me').innerHTML = `<span class="me-name">${escapeHtml(me.name)}</span><span class="books">${booksHtml(me.books, this.fresh, you)}</span><span class="s-info"><span class="count">手元 <b>${me.count}</b>枚</span>${win ? '<span class="place">勝ち</span>' : ''}</span>`;
    }

    renderHand() {
        const d = this.display;
        if (!d) return;
        const hand = this.view.you === null ? [] : d.hand;
        const fan = $('#hand');
        const scrolled = fan.scrollTop; // 段に分けて送っていたときは、描き直しても位置を保つ
        fan.innerHTML = hand.map(card => cardHtml(card, { cls: this.pick === rankOf(card) ? 'picked' : '', attrs: 'role="button"' })).join('')
            || (this.view.you === null ? '' : '<p class="hand-note">手元に札はありません</p>');
        splitFan(fan);
        fan.scrollTop = scrolled;
        this.markHint();
    }

    // 終局して結果の窓を閉じたあと（盤を見る）は、操作の欄に「結果」と「もう一度」を出す。出したら true
    renderEndActions() {
        const view = this.view;
        if (!view || view.phase !== 'end') {
            this.lookedAt = null;
            return false;
        }
        if (!this.lookedAt || this.lookedAt !== this.controller) return false;
        const again = view.you === null ? '' : '<button type="button" class="btn primary small" data-end="again">もう一度</button>';
        $('#actions').innerHTML = `<span class="end-actions"><button type="button" class="btn secondary small" data-end="result">結果</button>${again}</span>`;
        return true;
    }

    renderActions() {
        if (this.renderEndActions()) return;
        const view = this.view;
        const d = this.display;
        if (!view || !d) return;
        const you = view.you;
        let html = '';
        // 手札も山札もなければ、もう札は来ない
        const out = view.phase === 'play' && you !== null && d.phase === 'play' && d.pondCount === 0 && d.players[you].count === 0;
        if (out && !this.controller.isOnline) {
            html = this.controller.fast
                ? '<span class="act-label muted">結果まで進めています…</span>'
                : '<span class="act-label muted">手札と山札がありません</span><button class="btn primary small" data-act="skip">結果まで進む</button>';
        } else if (out) {
            html = '<span class="act-label muted">手札と山札がないので、終わるまで見ています</span>';
        } else if (view.phase === 'play' && you !== null) {
            if (this.canAct()) {
                if (this.pick === null) {
                    html = '<span class="act-label">たずねる数字を選んでください</span>';
                } else {
                    const targets = d.players.filter(p => p.id !== you && p.count > 0);
                    const label = `「${rankText(this.pick)}」を`;
                    html = `<span class="act-label">${label}</span>` + targets.map(p =>
                        `<button class="btn primary small" data-target="${p.id}"><span class="bn">${escapeHtml(p.name)}</span>に${targets.length === 1 ? 'たずねる' : ''}</button>`).join('');
                }
            } else {
                html = `<span class="act-label muted">${d.turn === null ? '' : d.turn === you ? 'あなたの番' : `${escapeHtml(d.players[d.turn].name)}の番`}</span>`;
            }
        }
        $('#actions').innerHTML = html;
        this.markHint();
    }

    // ---- ダイアログ ----

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id はシードから作る（同じ対戦を2回数えない）
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || !view || view.phase !== 'end' || view.you === null) return;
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
        const players = view.players;
        const won = you !== null && view.winners.includes(you);
        $('#result-title').textContent = you === null ? '結果' : view.winners.length > 1 && view.winners.length === view.players.length ? '引き分け' : won ? (view.winners.length > 1 ? '同点で1位' : '勝ち！') : '負け';
        $('#result-note').textContent = '13個のブックが出そろいました。ブックがいちばん多い人の勝ちです';
        const order = [...players].sort((a, b) => b.books.length - a.books.length || a.id - b.id);
        let place = 0;
        $('#result-list').innerHTML = order.map((p, i) => {
            if (i === 0 || p.books.length !== order[i - 1].books.length) place = i + 1;
            const win = view.winners.includes(p.id);
            return `<li class="${win ? 'best' : ''} ${p.id === you ? 'mine' : ''}">
                <span class="r-place">${place}位</span>
                <span class="r-name">${escapeHtml(p.name)}</span>
                <span class="r-count"><b>${p.books.length}</b>ブック</span>${p.books.length ? `<span class="r-books">${p.books.map(rankText).join('・')}</span>` : ''}</li>`;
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
