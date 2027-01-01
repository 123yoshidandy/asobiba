/**
 * ビデオポーカーの画面
 *
 * 手札は5枚の要素を作り置きし、局面（game.js）に合わせて表と裏・中身を替える（めくる動きは Motion.flipCard）
 * 操作はすべて play() から game.js の applyCommand に通す。途中経過は、操作のたびに端末へ保存する
 */

import {
    createGame, applyCommand, replay, payout, maxBetFor, normalizeBet, normalizeRounds, normalizePaytable,
    cardOf, handsFor, paytableLabel, DEUCES, HAND_NAMES, HAND_SIZE, MAX_BET, START_CREDITS, DAILY_ROUNDS, DOUBLE_LIMIT
} from './game.js';
import { bestHolds, holdText } from './hint.js';
import { jstDateKey, dateLabel, dailyOptions, dailyResultId, dailyStatus } from './daily.js';
import { normalizeStats, freeRow, recordGame, recordDaily, recordHint, dailyStreak, formatDelta } from './stats.js';
import { load, save, saveResume } from './storage.js';
import { symbolsSvg, createCardElement, setCard, cardHtml, cardName, shortName } from './art.js';
import { renderHelpPictures } from './help-pictures.js';
import { music } from './music.js';
import { createSeed } from './random.js';
import * as Motion from './motion/motion.js';
import { recordResult } from './netplay/user-stats.js';

const GAME = 'video-poker';
const FLIP_MS = 260;
const REVEAL_MS = 1100; // ダブルアップで、2枚を見せておく時間
const CONFIRM_GUARD_MS = 450; // 二度押しの確かめで、続けざまの2回目を受け付けない間
const CONFIRM_MS = 4000; // 確かめの表示を戻すまで
const SETTLE_GUARD_MS = 450; // 配る・引き換え・受け取りの直後に、指やマウスの押しを受け付けない間（同じ位置のボタンの役目が変わる）

const $ = (id) => document.getElementById(id);
const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));

// 自由に遊んだ対局の「もう一度」は、始めたときの設定で始める（タイトルの選びは変えない）
function startSame(ui) {
    const used = load('start');
    if (!used) return ui.startFree();
    const chosen = ui.settings;
    ui.settings = { ...chosen, rounds: normalizeRounds(used.rounds), paytable: normalizePaytable(used.paytable), double: used.double === true };
    try {
        return ui.startFree();
    } finally {
        ui.settings = chosen;
    }
}

export default class UI {
    constructor() {
        this.els = {
            title: $('screen-title'), game: $('screen-game'), board: $('board'), hand: $('hand'),
            rounds: $('rounds'), paytable: $('paytable'), doubleOption: $('double-option'),
            start: $('start'), resume: $('resume'), daily: $('daily'), dailyNote: $('daily-note'), record: $('record'),
            modeLabel: $('mode-label'), credits: $('credits'),
            payView: $('paytable-view'), message: $('message'), bet: $('bet'),
            hint: $('hint'), main: $('main'), mainText: $('main-text'), collect: $('collect'), menu: $('menu'),
            doublePanel: $('double-panel'), doubleText: $('double-text'), picks: [...document.querySelectorAll('.double-pick')],
            menuDialog: $('menu-dialog'), log: $('log'), newGame: $('new-game'),
            result: $('result'), resultTitle: $('result-title'), resultSub: $('result-sub'), resultList: $('result-list'), resultHands: $('result-hands'), resultBest: $('result-best'), again: $('again'),
            help: $('help'), toast: $('toast')
        };
        this.settings = this.loadSettings();
        this.stats = normalizeStats(load('stats'));
        this.game = null;
        this.session = null; // { mode, opts, hints, done, online（オンラインの対戦中か） }
        this.race = null; // オンラインの対戦の進め方（solo-race-kit の SoloRaceSession。online.js が渡す）
        this.onlineLeave = null; // オンラインの対戦中の「ホーム」（online.js が決める。確認してから部屋を出る）
        this.faces = new Array(HAND_SIZE).fill(null); // 手札の位置ごとの、見せている札（null は裏向き）
        this.hinted = null; // 光らせている、残す札の位置
        this.holds = null; // 残すと決めた札の位置（配ってから引き換えるまで）
        this.reveal = null; // ダブルアップで見せている2枚：{ cards, pick, result }
        this.locked = false; // ダブルアップの結果を見せている間は、操作を受けない
        this.message = '';
        this.hintText = '';
        this.armed = null; // 2回押しの確かめを待っているボタン
        this.settledUntil = 0; // この時刻まで、指やマウスで「配る」「引き換える」「受け取る」を押せない

        $('symbols').innerHTML = symbolsSvg();
        $('title-art').innerHTML = [cardOf(0, 12), cardOf(0, 11), cardOf(0, 10), cardOf(0, 9), cardOf(0, 8)].map((card, i) => cardHtml(card, { cls: `fan-${i}` })).join('');
        renderHelpPictures(document);
        this.buildHand();
        this.bind();
        this.renderPayView();
    }

    loadSettings() {
        const raw = load('settings');
        return {
            rounds: normalizeRounds(raw?.rounds),
            paytable: normalizePaytable(raw?.paytable),
            double: raw?.double === true,
            bet: Math.min(MAX_BET, Math.max(1, Math.floor(Number(raw?.bet)) || MAX_BET))
        };
    }

    // ---- 手札 ----

    buildHand() {
        const { hand, board } = this.els;
        this.cardEls = Array.from({ length: HAND_SIZE }, (_, i) => {
            const cell = document.createElement('div');
            cell.className = 'hand-cell';
            const el = createCardElement();
            el.dataset.index = String(i);
            const badge = document.createElement('span');
            badge.className = 'hold-badge';
            badge.textContent = 'ホールド';
            cell.append(el, badge);
            hand.append(cell);
            return el;
        });
        this.cellEls = this.cardEls.map(el => el.parentElement);
        // 札の大きさは、場の幅と高さから決める
        new ResizeObserver(() => this.measure()).observe(board);
    }

    measure() {
        const { board } = this.els;
        const W = board.clientWidth - 8; // 左右に、光る縁の分の余白
        const H = board.clientHeight;
        if (W <= 0 || !H) return;
        const gap = W < 430 ? 5 : 8;
        let cw = Math.min(84, Math.floor((W - gap * (HAND_SIZE - 1)) / HAND_SIZE));
        let ch = Math.round(cw * 1.42);
        const maxCh = H - 30; // ホールドの札を載せる分
        if (ch > maxCh) {
            ch = Math.max(40, maxCh);
            cw = Math.round(ch / 1.42);
        }
        board.style.setProperty('--cw', `${cw}px`);
        board.style.setProperty('--ch', `${ch}px`);
        board.style.setProperty('--gap', `${gap}px`);
    }

    // 位置 i の札を card（null は裏向き）に替える（動きがあれば、めくりながら）
    setSlot(i, card, { delay = 0, instant = false } = {}) {
        if (this.faces[i] === card) return;
        const el = this.cardEls[i];
        this.faces[i] = card;
        const apply = () => {
            if (this.faces[i] === null) {
                el.classList.add('down');
                el.removeAttribute('aria-label');
                return;
            }
            setCard(el, this.faces[i]);
            el.classList.remove('down');
        };
        if (instant || !Motion.enabled()) apply();
        else Motion.flipCard(el.firstElementChild, { duration: FLIP_MS, delay, onHalf: apply });
    }

    // ---- 画面の切り替え ----

    showTitle() {
        this.persist();
        this.cancelResult?.();
        this.closeDialogs();
        this.els.game.hidden = true;
        this.els.title.hidden = false;
        this.refreshTitle();
    }

    showGame() {
        this.disarm();
        this.els.title.hidden = true;
        this.els.game.hidden = false;
        this.measure();
    }

    refreshTitle() {
        this.disarm();
        const { rounds, paytable, doubleOption, resume, record, dailyNote } = this.els;
        const s = this.settings;
        rounds.querySelectorAll('button').forEach(b => b.setAttribute('aria-checked', String(Number(b.dataset.rounds) === s.rounds)));
        paytable.querySelectorAll('button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.paytable === s.paytable)));
        doubleOption.setAttribute('aria-checked', String(s.double));
        resume.hidden = !this.freeSave();
        this.els.start.className = resume.hidden ? 'btn primary' : 'btn secondary'; // 途中の対局があるときは「続きから」が主
        const row = freeRow(this.stats, s.rounds, s.paytable === DEUCES);
        const parts = [];
        if (row.played) {
            parts.push(`${s.paytable === DEUCES ? '2ワイルド・' : ''}${s.rounds}回：${row.played}回遊んで${row.won}勝${row.bestCredits !== null ? `・最高 ${row.bestCredits}` : ''}`);
            if (row.bestPayout) parts.push(`1回の最高の配当 ${row.bestPayout}`);
        }
        if (this.stats.hints) parts.push(`ヒントを使った回数 ${this.stats.hints}`);
        record.textContent = parts.join(' ／ ');
        const key = jstDateKey();
        const { status, entry } = dailyStatus(load('daily'), key);
        dailyNote.textContent = status === 'done' ? `${dateLabel(key)}・${entry.done.credits}` : status === 'playing' ? `${dateLabel(key)}・途中` : dateLabel(key);
    }

    // ---- 始める ----

    freeSave() {
        const raw = load('save');
        if (!raw || typeof raw !== 'object' || !Number.isInteger(raw.seed) || !Array.isArray(raw.commands)) return null;
        return raw;
    }

    // 消すと失われる、途中の対局があるか（まだ配っていない対局は数えない）
    hasUnfinished() {
        return Boolean(this.freeSave()?.commands.length);
    }

    // needed のときは、2回押して run する（二度押しの勢いの2回目は無視する。キーボードは detail が 0 なので待たせない）
    confirmTwice(button, event, needed, label, run) {
        if (needed && this.armed?.button !== button) {
            this.disarm();
            this.armed = { button, html: button.innerHTML, guardUntil: performance.now() + CONFIRM_GUARD_MS, timer: setTimeout(() => this.disarm(), CONFIRM_MS) };
            button.textContent = label;
            return;
        }
        if (needed && event.detail > 0 && performance.now() < this.armed.guardUntil) return;
        this.disarm();
        run();
    }

    disarm() {
        const armed = this.armed;
        if (!armed) return;
        clearTimeout(armed.timer);
        armed.button.innerHTML = armed.html;
        this.armed = null;
    }

    // 成績はほかのタブも同じ鍵に書くので、足す直前に読み直して、この1局の分だけを足す
    freshStats() {
        if (!this.unsaved) this.stats = normalizeStats(load('stats'));
        return this.stats;
    }

    // 書けなかった端末では、次からは読み直さずに、画面に持っている値へ足していく
    keepStats() {
        save('stats', this.stats);
        this.unsaved = JSON.stringify(load('stats')) !== JSON.stringify(this.stats);
    }

    // 上がらずにやめた（1回でも配っていれば、負けとして数える）
    abandonFreeSave() {
        const raw = this.freeSave();
        if (!raw) return;
        saveResume('save', null);
        if (!raw.commands.length) return;
        const wild = raw.paytable === DEUCES;
        this.freshStats();
        recordGame(this.stats, raw.rounds, { won: false, wild });
        this.keepStats();
        recordResult({ game: GAME, id: `${GAME}-${raw.seed}-${normalizeRounds(raw.rounds)}${wild ? '-deuces' : ''}`, outcome: 'loss' });
    }

    startFree() {
        save('start', this.settings);
        // オンラインの対戦中は、1人用のゲームに切り替えない（対戦の札に戻れなくなる）
        if (this.isOnline) return;
        this.closeDialogs();
        this.cancelResult?.();
        this.abandonFreeSave();
        const { rounds, paytable, double } = this.settings;
        this.showGame();
        this.begin({ mode: 'free', opts: { seed: createSeed(), rounds, paytable, double }, hints: 0 }, []);
    }

    resumeFree() {
        const raw = this.freeSave();
        if (!raw) return this.refreshTitle();
        this.showGame();
        this.begin({
            mode: 'free',
            opts: { seed: raw.seed, rounds: normalizeRounds(raw.rounds), paytable: normalizePaytable(raw.paytable), double: raw.double === true },
            hints: Number(raw.hints) || 0
        }, raw.commands);
    }

    // オンライン：配られたシードの配札を出す（記録・続きからの保存には数えない。記録は race が送る）
    beginOnline(game, race) {
        this.cancelResult?.();
        this.closeDialogs();
        this.race = race;
        this.game = game;
        this.session = { mode: 'online', opts: null, hints: 0, done: game.phase === 'over', online: true };
        this.locked = false;
        this.reveal = null;
        this.holds = game.phase === 'hold' ? new Set() : null;
        this.clearHint();
        this.faces.fill(undefined);
        this.message = '';
        this.showGame();
        this.renderPayView();
        this.render({ instant: true });
    }

    // オンラインの部屋を出た
    endOnline() {
        this.race = null;
        this.game = null;
        this.session = null;
        this.showTitle();
    }

    get isOnline() {
        return this.session?.online === true;
    }

    startDaily() {
        const key = jstDateKey();
        const { status, entry } = dailyStatus(load('daily'), key);
        if (status === 'done') return this.showResult({ daily: key, credits: entry.done.credits, hints: entry.done.hints ?? 0, hands: null, best: {} });
        this.persist();
        this.showGame();
        this.begin({ mode: 'daily', dailyKey: key, opts: dailyOptions(key), hints: status === 'playing' ? Number(entry.hints) || 0 : 0 }, status === 'playing' ? entry.commands : []);
    }

    begin(session, commands) {
        let game;
        try {
            game = replay({ ...session.opts, commands });
        } catch {
            // 保存が壊れていたら、同じ配札の最初から
            game = createGame(session.opts);
        }
        this.session = { ...session, done: false };
        this.game = game;
        this.locked = false;
        this.reveal = null;
        this.holds = game.phase === 'hold' ? new Set() : null;
        this.clearHint();
        this.faces.fill(undefined);
        this.message = '';
        this.renderPayView();
        this.render({ instant: true });
        // 終わった局面のまま保存が残っていたら、ここで結果を付ける
        if (game.phase === 'over') this.finish();
        else this.persist();
    }

    // ---- 描画 ----

    renderPayView() {
        const game = this.game;
        const paytable = game?.paytable ?? this.settings.paytable;
        const bet = game ? (game.phase === 'ready' ? this.currentBet() : game.bet || this.currentBet()) : this.currentBet();
        const head = `<div class="pay-row pay-head"><span class="pay-name">役</span>${[1, 2, 3, 4, 5].map(b => `<span class="pay-cell${b === bet ? ' on' : ''}">${b}</span>`).join('')}</div>`;
        const rows = handsFor(paytable).filter(id => id !== 'none').map(id => `<div class="pay-row" data-hand="${id}"><span class="pay-name">${HAND_NAMES[id]}</span>${[1, 2, 3, 4, 5].map(b => `<span class="pay-cell${b === bet ? ' on' : ''}">${payout(id, b, paytable)}</span>`).join('')}</div>`).join('');
        this.els.payView.innerHTML = head + rows;
        this.markPayRow();
    }

    // 今の役の行を光らせる
    markPayRow() {
        const game = this.game;
        const active = game && game.result && game.phase !== 'hold' ? game.result.hand : null;
        this.els.payView.querySelectorAll('.pay-row[data-hand]').forEach(row => row.classList.toggle('hit', row.dataset.hand === active));
    }

    currentBet() {
        const game = this.game;
        if (!game) return this.settings.bet;
        if (game.phase === 'hold' || game.phase === 'win') return game.bet;
        return game.phase === 'over' ? game.bet || this.settings.bet : normalizeBet(game, this.settings.bet);
    }

    render({ instant = false } = {}) {
        const game = this.game;
        if (!game) return;
        const { credits, bet, main, mainText, collect, hint, doublePanel } = this.els;
        const phase = game.phase;
        credits.textContent = String(game.credits);
        this.els.modeLabel.textContent = this.modeLabelText();

        // 手札：配る前は裏、引き換えを終えたら表のまま
        const showFaces = phase === 'hold' || phase === 'win' || (phase === 'ready' && game.cards.length === HAND_SIZE && game.hand > 0) || (phase === 'over' && game.cards.length === HAND_SIZE);
        this.cardEls.forEach((el, i) => {
            const card = showFaces ? game.cards[i] : null;
            this.setSlot(i, card, { delay: instant ? 0 : i * 70, instant });
            const held = phase === 'hold' ? Boolean(this.holds?.has(i)) : game.held.includes(i) && (phase === 'win' || phase === 'ready' || phase === 'over');
            this.cellEls[i].classList.toggle('held', held);
            this.cellEls[i].classList.toggle('spent', phase === 'ready' && showFaces);
            this.cellEls[i].classList.toggle('winner', Boolean(game.result) && game.result.payout > 0 && phase !== 'hold');
            el.classList.toggle('recommended', phase === 'hold' && Boolean(this.hinted?.includes(i)));
        });

        // 賭け
        const limit = maxBetFor(game);
        bet.querySelectorAll('button').forEach(b => {
            const n = Number(b.dataset.bet);
            b.setAttribute('aria-checked', String(n === this.currentBet()));
            b.disabled = phase !== 'ready' || n > limit || Boolean(game.fixedBet && n !== game.fixedBet);
        });

        // ボタン
        main.hidden = phase === 'win';
        collect.hidden = phase !== 'win' || this.locked;
        main.disabled = phase === 'over' || this.locked;
        mainText.textContent = phase === 'hold' ? '引き換える' : phase === 'over' ? '終了' : '配る';
        hint.disabled = phase !== 'hold' || this.locked;
        // オンラインでは、ヒントを出さない
        hint.hidden = this.isOnline;

        // ダブルアップ
        const dueling = phase === 'win' || Boolean(this.reveal);
        doublePanel.hidden = !dueling;
        if (dueling) this.renderDouble();

        this.els.message.textContent = this.reveal ? this.revealText() : this.messageText();
        this.renderPayViewBets();
        this.markPayRow();
    }

    // 上の帯の小さい表示：今のハンド・決めた回数・設定
    modeLabelText() {
        const game = this.game;
        const n = game.phase === 'over' ? game.hand : game.hand + 1;
        if (this.isOnline) return `${n}/${game.rounds}回・オンライン`;
        if (this.session?.mode === 'daily') return `今日の問題・${n}/${game.rounds}回`;
        return `${n}/${game.rounds}回・${paytableLabel(game.paytable)}${game.double ? '・ダブルアップ' : ''}`;
    }

    // 賭け枚数の列を光らせる
    renderPayViewBets() {
        const bet = this.currentBet();
        this.els.payView.querySelectorAll('.pay-row').forEach(row => {
            [...row.querySelectorAll('.pay-cell')].forEach((cell, i) => cell.classList.toggle('on', i + 1 === bet));
        });
    }

    messageText() {
        const game = this.game;
        const r = game.result;
        switch (game.phase) {
            case 'ready':
                if (this.message) return this.message;
                if (!r) return '賭けを決めて「配る」を押してください';
                return r.payout > 0 ? `${HAND_NAMES[r.hand]}　+${r.payout}` : `${HAND_NAMES[r.hand]}　はずれ（−${r.bet}）`;
            case 'hold':
                return this.hintText || '残す札を押して、「引き換える」を押してください';
            case 'win':
                return `${HAND_NAMES[r.hand]}！　配当 ${game.pending}。ダブルアップか、受け取るか`;
            default:
                return game.won ? '終わりました（勝ち）' : '終わりました';
        }
    }

    revealText() {
        const { result, pick } = this.reveal;
        const side = pick === 0 ? '左' : '右';
        return result === 'win' ? `${side}の札が高い！　当たり` : result === 'lose' ? `${side}の札が低い…　はずれ` : '同じ数字で引き分け';
    }

    renderDouble() {
        const game = this.game;
        const { picks, doubleText } = this.els;
        const left = Math.max(0, DOUBLE_LIMIT - game.doubles);
        doubleText.textContent = this.reveal
            ? `配当 ${this.reveal.result === 'lose' ? 0 : this.reveal.pending}`
            : `配当 ${game.pending}：高い方の札を選ぶ（あと${left}回）`;
        picks.forEach((button, i) => {
            const card = this.reveal ? this.reveal.cards[i] : null;
            button.innerHTML = '';
            const el = createCardElement();
            el.classList.add('static');
            if (this.reveal && i === this.reveal.pick) el.classList.add('picked');
            button.append(el);
            if (card !== null) {
                const show = () => { setCard(el, card); el.classList.remove('down'); };
                if (this.reveal.shown) show();
                else Motion.flipCard(el.firstElementChild, { duration: FLIP_MS, delay: i * 80, onHalf: show });
            }
            button.disabled = Boolean(this.reveal) || this.locked;
            button.setAttribute('aria-label', this.reveal ? cardName(card) : i === 0 ? '左の札' : '右の札');
        });
        if (this.reveal) this.reveal.shown = true;
    }

    // ---- 操作 ----

    // ホールドの選び：配ったあと、まだ引き換えていない間だけ
    toggleHold(i) {
        const game = this.game;
        if (!game || game.phase !== 'hold' || this.locked) return;
        this.holds ??= new Set();
        if (this.holds.has(i)) this.holds.delete(i);
        else this.holds.add(i);
        music.play('select');
        this.render({ instant: true });
    }

    play(command) {
        const game = this.game;
        if (!game || game.phase === 'over') return null;
        if (this.isOnline && !this.race?.canPlay()) return null;
        const result = applyCommand(game, command);
        if (!result.ok) {
            music.play('error');
            return null;
        }
        this.persist();
        this.race?.changed(); // オンライン：記録を送る（終わっていれば確定する）
        return result;
    }

    deal() {
        const game = this.game;
        if (!game || game.phase !== 'ready' || this.locked) return;
        const bet = normalizeBet(game, this.settings.bet);
        const result = this.play({ type: 'deal', bet });
        if (!result) return;
        this.settledUntil = performance.now() + SETTLE_GUARD_MS; // 二度押しで、何も残さず引き換えないように
        this.holds = new Set();
        this.clearHint();
        this.message = '';
        music.play('draw');
        this.render();
    }

    draw() {
        const game = this.game;
        if (!game || game.phase !== 'hold' || this.locked) return;
        const holds = [...(this.holds ?? [])].sort();
        const result = this.play({ type: 'draw', holds });
        if (!result) return;
        this.settledUntil = performance.now() + SETTLE_GUARD_MS;
        this.holds = null;
        this.clearHint();
        const drawn = result.events.find(e => e.type === 'draw');
        music.play(drawn.payout > 0 ? 'gain' : 'place');
        this.render();
        if (game.phase === 'ready' || game.phase === 'over') this.afterHand();
    }

    collect() {
        const game = this.game;
        if (!game || game.phase !== 'win' || this.locked) return;
        const result = this.play({ type: 'collect' });
        if (!result) return;
        this.settledUntil = performance.now() + SETTLE_GUARD_MS;
        music.play('gain');
        this.render();
        this.afterHand();
    }

    async double(pick) {
        const game = this.game;
        if (!game || game.phase !== 'win' || this.locked) return;
        const before = game.pending;
        const result = this.play({ type: 'double', pick });
        if (!result) return;
        const event = result.events.find(e => e.type === 'double');
        this.reveal = { cards: event.cards, pick, result: event.result, pending: event.result === 'win' ? before * 2 : event.result === 'lose' ? 0 : before, shown: false };
        this.locked = true;
        if (game.phase === 'over' && !this.isOnline) this.record(); // めくる間にホームに戻る・読み込み直すと finish まで来ないので、先に記録する
        music.play(event.result === 'win' ? 'gain' : event.result === 'lose' ? 'pay' : 'notify');
        this.render({ instant: true });
        await wait(Motion.enabled() ? REVEAL_MS : 700);
        if (this.game !== game) return; // 待つ間に、別のゲームを始めた
        this.reveal = null;
        this.locked = false;
        this.render({ instant: true });
        if (this.els.game.hidden) return; // 待つ間に、ホームに戻った
        if (game.phase === 'ready' || game.phase === 'over') this.afterHand();
    }

    // ハンドが終わったあと：ゲームが終わったなら、記録して結果を出す
    afterHand() {
        const game = this.game;
        this.message = '';
        if (game.phase === 'over') this.finish();
    }

    // ---- ヒント ----

    clearHint() {
        this.hinted = null;
        this.hintText = '';
        this.cardEls?.forEach(el => el.classList.remove('recommended'));
    }

    showHint() {
        const game = this.game;
        if (!game || game.phase !== 'hold' || this.locked || this.isOnline) return;
        music.play('select');
        const result = bestHolds(game);
        this.hinted = result.holds;
        this.freshStats();
        recordHint(this.stats);
        this.keepStats();
        this.session.hints++;
        this.persist();
        this.hintText = `ヒント：${holdText(result.holds, (i) => shortName(game.cards[i]))}（期待値 ${(result.ev / game.bet).toFixed(2)}倍）`;
        this.render({ instant: true });
    }

    // ---- 保存 ----

    persist() {
        const s = this.session;
        if (!s || !this.game || s.done || s.online) return;
        if (s.mode === 'daily') save('daily', { key: s.dailyKey, commands: this.game.commands, hints: s.hints });
        else saveResume('save', { ...s.opts, commands: this.game.commands, hints: s.hints });
    }

    // ---- 終わり ----

    finish() {
        const s = this.session;
        const game = this.game;
        // オンライン：結果は対戦の終わりに順位の窓で出す（記録・成績には数えない）
        if (s.online) {
            if (s.done) return;
            s.done = true;
            music.play(game.won ? 'win' : 'lose');
            this.render({ instant: true });
            return;
        }
        const best = this.record();
        music.play(game.won ? 'win' : 'lose');
        this.render({ instant: true });
        this.cancelResult = Motion.afterIdle(() => this.showResultFromGame(best), 800);
    }

    // 終わったゲームの結果を、記録と保存に付ける（1回だけ。2回目は同じ結果を返す）
    record() {
        const s = this.session;
        const game = this.game;
        if (s.best) return s.best;
        s.done = true;
        const last = game.credits;
        let best = {};
        this.freshStats();
        if (s.mode === 'daily') {
            recordDaily(this.stats, s.dailyKey, { credits: last, hints: s.hints });
            save('daily', { key: s.dailyKey, done: { credits: last, hints: s.hints } });
            recordResult({ game: GAME, id: dailyResultId(s.dailyKey), outcome: last > START_CREDITS ? 'win' : last < START_CREDITS ? 'loss' : 'draw' });
        } else {
            best = recordGame(this.stats, game.rounds, { won: game.won, credits: last, bestPayout: game.stats.best, hints: s.hints, wild: game.paytable === DEUCES });
            saveResume('save', null);
            recordResult({ game: GAME, id: `${GAME}-${s.opts.seed}-${game.rounds}${game.paytable === DEUCES ? '-deuces' : ''}`, outcome: game.won ? 'win' : last < START_CREDITS ? 'loss' : 'draw' });
        }
        this.keepStats();
        s.best = best;
        return best;
    }

    showResultFromGame(best = {}) {
        const s = this.session;
        const game = this.game;
        this.showResult({ daily: s.mode === 'daily' ? s.dailyKey : null, credits: game.credits, hints: s.hints, hands: game.stats, played: game.hand, best, game });
    }

    showResult({ daily, credits, hints, hands, played, best, game }) {
        const { resultTitle, resultSub, resultList, resultBest, again, result } = this.els;
        const won = credits > START_CREDITS;
        resultTitle.textContent = won ? '勝ち！' : credits === START_CREDITS ? '引き分け' : credits < 1 ? 'クレジットがなくなりました' : '負け';
        const streak = daily ? dailyStreak(this.stats, daily) : 0;
        resultSub.textContent = daily
            ? `今日の問題 ${dateLabel(daily)}・${DAILY_ROUNDS}回${streak > 1 ? `・${streak}日連続` : ''}`
            : game ? `${game.rounds}回・配当表 ${paytableLabel(game.paytable)}${game.double ? '・ダブルアップ' : ''}` : '';
        const rows = [['最後のクレジット', String(credits)], ['増減', formatDelta(credits)]];
        let handsText = '';
        if (hands) {
            rows.push(['遊んだ回数', `${played}回`], ['1回の最高の配当', String(hands.best)]);
            handsText = handsFor(game.paytable).filter(id => id !== 'none' && hands.hands[id]).map(id => `${HAND_NAMES[id]} ${hands.hands[id]}回`).join('、');
        }
        rows.push(['ヒント', hints ? `${hints}回` : 'なし']);
        this.els.resultHands.textContent = handsText ? `できた役：${handsText}` : '';
        resultList.innerHTML = rows.map(([name, value]) => `<dt>${name}</dt><dd>${value}</dd>`).join('');
        resultBest.hidden = !best.bestCredits;
        resultBest.textContent = best.bestCredits ? '最後のクレジットの最高を更新しました' : '';
        this.resultDaily = Boolean(daily);
        again.textContent = !daily ? 'もう一度' : this.hasUnfinished() ? '続きから' : '新しいゲーム';
        if (!result.open) result.showModal();
    }

    // 結果の窓の主ボタン。今日の問題のあとで途中の対局があれば、捨てずに続きへ戻る
    playAgain() {
        if (!this.resultDaily) return startSame(this);
        if (!this.hasUnfinished()) return this.startFree();
        this.closeDialogs();
        this.cancelResult?.();
        this.resumeFree();
    }

    // 「配る・引き換える」と「受け取る」を押したとき。引き換え・受け取りの直後の、指やマウスの押しは捨てる
    pressAction(event, run) {
        if (event.detail > 0 && performance.now() < this.settledUntil) return;
        run();
    }

    // ---- メニュー・知らせ ----

    openMenu() {
        this.disarm();
        this.els.newGame.hidden = this.isOnline; // オンラインの対戦中は出さない
        const game = this.game;
        const lines = (game?.history ?? []).map((h, i) => {
            const gain = h.payout > 0 ? `+${h.payout}` : `−${h.bet}`;
            return `${i + 1}回目：${HAND_NAMES[h.hand]}（賭け${h.bet}）${h.doubled ? `・ダブルアップ${h.doubled}回` : ''}　${h.payout > 0 && h.doubled ? `配当 ${h.payout}` : gain}`;
        });
        this.els.log.innerHTML = lines.map(line => `<li>${line}</li>`).join('');
        this.els.menuDialog.showModal();
        this.els.log.scrollTop = this.els.log.scrollHeight;
    }

    closeDialogs() {
        document.querySelectorAll('dialog[open]').forEach(dialog => dialog.close());
    }

    toast(text, ms = 2800) {
        const { toast } = this.els;
        toast.textContent = text;
        toast.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => toast.classList.remove('show'), ms);
    }

    bind() {
        const { els } = this;
        const setting = (name, value) => {
            this.settings[name] = value;
            save('settings', this.settings);
            music.play('select');
            this.refreshTitle();
        };
        els.rounds.addEventListener('click', event => {
            const button = event.target.closest('button[data-rounds]');
            if (button) setting('rounds', normalizeRounds(button.dataset.rounds));
        });
        els.paytable.addEventListener('click', event => {
            const button = event.target.closest('button[data-paytable]');
            if (button) setting('paytable', normalizePaytable(button.dataset.paytable));
        });
        els.doubleOption.addEventListener('click', () => setting('double', !this.settings.double));
        els.start.addEventListener('click', event => this.confirmTwice(els.start, event, this.hasUnfinished(), 'やめて新しく？', () => this.startFree()));
        els.resume.addEventListener('click', () => this.resumeFree());
        els.daily.addEventListener('click', () => this.startDaily());
        $('home').addEventListener('click', () => (this.isOnline && this.onlineLeave ? this.onlineLeave() : this.showTitle()));
        $('open-help-title').addEventListener('click', () => els.help.showModal());
        $('open-help-game').addEventListener('click', () => els.help.showModal());
        document.querySelectorAll('dialog .close').forEach(button => button.addEventListener('click', () => button.closest('dialog').close()));
        // 外側（背景）を押したら閉じる
        document.querySelectorAll('dialog').forEach(dialog => dialog.addEventListener('click', event => {
            if (event.target === dialog && dialog !== els.result) dialog.close();
        }));

        els.hand.addEventListener('click', event => {
            const cell = event.target.closest('.hand-cell');
            if (cell) this.toggleHold(this.cellEls.indexOf(cell));
        });
        els.bet.addEventListener('click', event => {
            const button = event.target.closest('button[data-bet]');
            if (!button || button.disabled || !this.game || this.game.phase !== 'ready') return;
            this.settings.bet = Number(button.dataset.bet);
            save('settings', this.settings);
            music.play('select');
            this.render({ instant: true });
        });
        // 窓を閉じたら、2回押しの確かめを解く
        document.querySelectorAll('dialog').forEach(dialog => dialog.addEventListener('close', () => this.disarm()));
        els.main.addEventListener('click', event => this.pressAction(event, () => {
            if (this.game?.phase === 'hold') this.draw();
            else this.deal();
        }));
        els.collect.addEventListener('click', event => this.pressAction(event, () => this.collect()));
        els.picks.forEach(button => button.addEventListener('click', () => this.double(Number(button.dataset.pick))));
        els.hint.addEventListener('click', () => this.showHint());
        els.menu.addEventListener('click', () => this.openMenu());
        els.newGame.addEventListener('click', event => this.confirmTwice(els.newGame, event, this.hasUnfinished(), 'やめて新しく？', () => {
            if (this.session?.mode === 'daily') this.persist();
            this.startFree();
        }));
        els.again.addEventListener('click', () => this.playAgain());
        $('result-home').addEventListener('click', () => {
            this.closeDialogs();
            this.showTitle();
        });
        document.addEventListener('visibilitychange', () => { if (document.hidden) this.persist(); });
        window.addEventListener('pagehide', () => this.persist());
    }
}
