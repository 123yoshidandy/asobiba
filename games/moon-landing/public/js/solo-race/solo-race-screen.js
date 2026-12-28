// packages/solo-race-kit 0.3.5 からコピーしたファイル。ここでは直さず、packages/solo-race-kit で直してから同期する
/**
 * 「同じ配牌で競う」オンラインの画面側の部品（ゲームの public/js/solo-race/ に写して使う）
 *
 *   SoloRaceSession … 対戦の進め方（DOM に触れない）。配られたシードで端末のゲームを作り、記録をときどき送り、
 *                     終わった・時間切れなら確定を送る。再読み込みしても、同じ対戦なら端末に残した記録から続ける
 *   RaceHud         … 残り時間（始まる前はカウントダウン）と、全員の今の結果を出す小さな帯
 *   showRaceResult  … 順位の窓（もう一度・ホーム）。選ばずに閉じたら「結果」のボタンを出し、開き直せる
 *
 * 使い方（ゲームの online.js。入口とロビーは netplay-kit の NetplayLobby）:
 *   const session = new SoloRaceSession({ adapter, storageKey: '<ゲーム>.race',
 *       onBegin: (game, view) => ui.beginOnline(game),   // 対戦が始まった（再戦・再読み込みでも）。game は端末で遊ぶゲーム
 *       onTick: (info) => hud.render(info),               // 250ms ごと。{ view, mine（自分の手元の結果）, countdownMs, remainingMs, finished }
 *       onEnd: (view) => showRaceResult({ view, format, onAgain, onHome }) });
 *   lobby の onStart: (controller) => session.attach(controller)、onUpdate: () => session.update()、onExit: () => session.stop()
 *   ゲームの画面は、操作の前に session.canPlay() を確かめ、操作のあとに session.changed() を呼ぶ
 *
 * サーバーとのやりとりは controller.send({ type: 'progress' | 'finish', log }) だけ（solo-race-definition.js）
 */

import { logLength, DIFF_CHUNK, DIFF_CHUNK_ITEMS } from './solo-race.js';

const TICK_MS = 250;
const PROGRESS_MS = 2000;  // 記録を送る間隔（変わったときだけ）
const RESEND_MS = 6000;    // 確定を送っても受け付けられないとき、送り直すまで
const SAVE_MS = 1000;      // 差分送りのゲーム（毎フレーム changed を呼ぶ）で、端末に保存する間隔

// 端末の保存。参照するだけで例外になる端末（保存を断る設定）では、保存せずに遊ぶ
const deviceStorage = () => {
    try {
        return globalThis.localStorage;
    } catch {
        return null;
    }
};

export class SoloRaceSession {
    constructor({ adapter, storageKey, onBegin, onTick = () => {}, onEnd = () => {}, storage = deviceStorage() }) {
        this.adapter = adapter;
        this.storageKey = storageKey;
        this.onBegin = onBegin;
        this.onTick = onTick;
        this.onEnd = onEnd;
        this.storage = storage;
        this.controller = null;
        this.view = null;
        this.game = null;
        this.timer = null;
        this.reset();
    }

    reset() {
        this.startAt = null;
        this.dirty = false;
        this.lastSentAt = 0;
        this.lastSavedAt = 0;
        this.finishing = false;
        this.finishSentAt = 0;
        this.ended = false;
        this.interrupted = false; // 接続が切れていた（戻ったら送り直す）
    }

    // ---- ロビーからの知らせ ----

    attach(controller) {
        this.controller = controller;
        this.update();
    }

    update() {
        const view = this.controller?.getView();
        if (!view?.deal) return;
        // 再戦：新しい対戦のビューが届いたら、最初から始める（前の対戦の終わったビューのまま呼ばれたときは待つ）
        if (this.startAt !== view.startAt) {
            if (this.game && view.phase === 'end') return;
            this.begin(view);
            return;
        }
        this.view = view;
        if (view.phase === 'end' && !this.ended) {
            this.ended = true;
            this.stopTimer();
            this.emitTick();
            this.onEnd(view);
        }
    }

    stop() {
        this.stopTimer();
        this.controller = null;
        this.view = null;
        this.game = null;
        this.reset();
    }

    // ---- 始める ----

    begin(view) {
        this.reset();
        this.view = view;
        this.startAt = view.startAt;
        const { seed, settings } = view.deal;
        this.game = this.restoreSaved(view) ?? this.adapter.create({ seed, settings });
        this.save();
        this.onBegin(this.game, view);
        // 終わった局面で再開した（確定が届く前に読み込み直した）：もう操作がないので、ここで確定を送る（送らないと、全員が制限時間まで待つ）
        if (view.phase === 'playing' && (this.me()?.finishedAt ?? null) === null && this.adapter.measure(this.game).done) this.finish();
        this.startTimer();
        if (view.phase === 'end') this.update();
    }

    // 同じ対戦（開始の時刻とシードが同じ）の記録が端末にあれば、そこから続ける
    restoreSaved(view) {
        const saved = this.load();
        if (!saved || saved.startAt !== view.startAt || saved.seed !== view.deal.seed) return null;
        try {
            return this.adapter.replay({ seed: view.deal.seed, settings: view.deal.settings, log: saved.log });
        } catch {
            return null;
        }
    }

    // ---- 遊ぶ ----

    me() {
        return this.view?.players?.[this.view.seat] ?? null;
    }

    // 送ってよいか（切れている間と、つなぎ直して部屋に戻るまでは送らない。切断の知らせはロビーが出す）
    online() {
        return this.controller?.net?.isReady?.() ?? true;
    }

    serverNow() {
        return this.controller?.net?.serverNow?.() ?? Date.now();
    }

    // 操作してよいか：始まっていて、確定していなくて、時間が残っている
    canPlay() {
        if (!this.game || !this.view || this.view.phase !== 'playing' || this.finishing) return false;
        if (this.me()?.finishedAt !== null && this.me()?.finishedAt !== undefined) return false;
        const now = this.serverNow();
        return now >= this.view.startAt && now < this.view.endsAt;
    }

    // ゲームの画面が、操作のあとに呼ぶ
    changed() {
        if (!this.game) return;
        this.dirty = true;
        if (!this.adapter.diffLog || Date.now() - this.lastSavedAt >= SAVE_MS) this.save();
        if (this.adapter.measure(this.game).done) this.finish();
        else this.flush();
    }

    // ここで確定する（終わった・あきらめた・時間切れ）
    finish() {
        if (!this.game || this.finishing) return;
        this.finishing = true;
        this.sendLog('finish');
    }

    sendLog(type) {
        if (!this.controller || !this.online()) return false;
        const log = this.adapter.logOf(this.game);
        if (!(this.adapter.diffLog ? this.sendDiff(type, log) : this.controller.send({ type, log }))) return false;
        this.lastSentAt = Date.now();
        this.dirty = false;
        if (type === 'finish') this.finishSentAt = Date.now();
        return true;
    }

    // 差分送り：サーバーが受け付けた長さ（view の accepted）からの続きだけを送る。長いときは、DIFF_CHUNK ずつの progress に分ける
    sendDiff(type, log) {
        const size = typeof log === 'string' ? DIFF_CHUNK : DIFF_CHUNK_ITEMS;
        let from = Math.min(this.me()?.accepted ?? 0, logLength(log));
        while (logLength(log) - from > size) {
            const cut = this.adapter.logBoundary?.(log, from, from + size) ?? from + size;
            const end = cut > from ? cut : from + size;
            if (!this.controller.send({ type: 'progress', from, add: log.slice(from, end) })) return false;
            from = end;
        }
        return this.controller.send({ type, from, add: log.slice(from) });
    }

    // 送れていない分を送る（記録は間を置いて、確定は届くまで）
    flush() {
        if (!this.game || !this.view || this.view.phase !== 'playing') return;
        if (!this.online()) {
            this.interrupted = true;
            return;
        }
        if (this.interrupted) {
            // 切れる前に送った分が届いていないかもしれないので、送り直す
            this.interrupted = false;
            this.dirty = true;
            this.finishSentAt = 0;
        }
        const confirmed = this.me()?.finishedAt !== null && this.me()?.finishedAt !== undefined;
        if (this.finishing) {
            if (!confirmed && (!this.finishSentAt || Date.now() - this.finishSentAt > RESEND_MS)) this.sendLog('finish');
            return;
        }
        if (this.dirty && Date.now() - this.lastSentAt >= PROGRESS_MS) this.sendLog('progress');
    }

    tick() {
        if (!this.view) return;
        if (this.view.phase === 'playing' && !this.finishing && this.serverNow() >= this.view.endsAt) this.finish();
        this.flush();
        this.emitTick();
    }

    // 手詰まりなどで「ここで終える」。確認の窓を開いている間に、次の対戦になっていたら何もしない
    giveUp(startAt) {
        if (startAt !== this.startAt || !this.canPlay()) return;
        this.save();
        this.finish();
        this.emitTick();
    }

    emitTick() {
        const now = this.serverNow();
        const view = this.view;
        this.onTick({
            view,
            // 自分の今の結果（サーバーの返事を待たずに、手元のゲームから。終わったあとはサーバーの確定した値を使う）
            mine: this.game && view.phase !== 'end' ? this.adapter.measure(this.game) : null,
            countdownMs: Math.max(0, view.startAt - now),
            remainingMs: view.phase === 'end' ? 0 : Math.max(0, view.endsAt - now),
            finished: this.finishing || (this.me()?.finishedAt ?? null) !== null,
            giveUp: () => this.giveUp(view.startAt)
        });
    }

    startTimer() {
        this.stopTimer();
        this.timer = setInterval(() => this.tick(), TICK_MS);
        this.tick();
    }

    stopTimer() {
        clearInterval(this.timer);
        this.timer = null;
    }

    // ---- 端末の保存（再読み込みで続けるため） ----

    save() {
        if (!this.game || !this.view) return;
        this.lastSavedAt = Date.now();
        this.write({ startAt: this.view.startAt, seed: this.view.deal.seed, log: this.adapter.logOf(this.game) });
    }

    load() {
        try {
            return JSON.parse(this.storage?.getItem(this.storageKey) ?? 'null');
        } catch {
            return null;
        }
    }

    // 途中の記録：書けないときは消してから書き直し、だめなら消したままにする（古い局面から再開させない）
    write(value) {
        try {
            const text = JSON.stringify(value);
            try {
                this.storage?.setItem(this.storageKey, text);
            } catch {
                this.storage?.removeItem(this.storageKey);
                this.storage?.setItem(this.storageKey, text);
            }
        } catch {
            // 保存できなくても遊べる
        }
    }
}

// ---------- 見た目 ----------

const STYLE_ID = 'solo-race-style';
const CSS = `
.solo-race-hud { display: flex; flex-direction: column; gap: 4px; width: 100%; max-width: 560px; margin: 0 auto; font-size: 13px; }
.solo-race-hud[hidden] { display: none; }
.solo-race-hud .sr-time { font-weight: 700; text-align: center; font-variant-numeric: tabular-nums; }
.solo-race-hud .sr-time.sr-low { color: var(--sr-warn, #e0564f); }
.solo-race-hud .sr-head { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; column-gap: 8px; }
.solo-race-hud .sr-head .sr-time { grid-column: 2; }
.solo-race-hud .sr-giveup { grid-column: 3; justify-self: end; position: relative; width: auto; min-width: 0; min-height: 0; height: 24px; margin: -3px 0; padding: 0 10px; border: 1px solid rgba(127, 127, 127, 0.55); border-radius: 999px; background: none; color: inherit; font: inherit; font-size: 12px; line-height: 1; white-space: nowrap; cursor: pointer; }
.solo-race-hud .sr-giveup::after { content: ''; position: absolute; inset: -10px 0; }
.solo-race-hud .sr-giveup[hidden] { display: none; }
.solo-race-hud .sr-rivals { display: flex; flex-wrap: wrap; gap: 4px 6px; justify-content: center; margin: 0; padding: 0; list-style: none; }
.solo-race-hud .sr-rivals li { padding: 2px 8px; border-radius: 999px; background: var(--sr-chip, rgba(127, 127, 127, 0.18)); white-space: nowrap; font-variant-numeric: tabular-nums; }
.solo-race-hud .sr-rivals li.sr-me { outline: 2px solid var(--sr-accent, currentColor); outline-offset: -2px; }
.solo-race-hud .sr-rivals li.sr-done::after { content: ' ✓'; }
.solo-race-hud .sr-rivals li.sr-left { opacity: 0.55; }
.solo-race-reopen { position: fixed; left: 50%; bottom: calc(16px + env(safe-area-inset-bottom)); z-index: 30; min-width: 140px; min-height: 44px; transform: translateX(-50%); }
.solo-race-result ol { margin: 8px 0 12px; padding: 0; list-style: none; }
.solo-race-result li { display: grid; grid-template-columns: 2.2em 1fr auto; gap: 8px; align-items: baseline; padding: 6px 4px; border-bottom: 1px solid rgba(127, 127, 127, 0.25); font-variant-numeric: tabular-nums; }
.solo-race-result li.sr-me { font-weight: 700; }
.solo-race-result .sr-rank { text-align: right; }
.solo-race-result .sr-buttons, .solo-race-giveup .sr-buttons { display: flex; gap: 8px; justify-content: center; flex-wrap: wrap; }
`;

function injectStyle(doc) {
    if (doc.getElementById(STYLE_ID)) return;
    const style = doc.createElement('style');
    style.id = STYLE_ID;
    style.textContent = CSS;
    doc.head.append(style);
}

const el = (doc, tag, className, text) => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
};

export const formatClock = (ms) => {
    const seconds = Math.ceil(Math.max(0, ms) / 1000);
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

const nameOf = (player, seat, view) => `${player.name}${player.isCPU ? '（CPU）' : ''}${seat === view.seat ? '（あなた）' : ''}`;

// 残り時間と全員の結果の帯。format(measure) は結果の短い文（例：「1234点」）
export class RaceHud {
    constructor(container, { format, doc = document }) {
        injectStyle(doc);
        this.doc = doc;
        this.format = format;
        this.root = el(doc, 'div', 'solo-race-hud');
        this.root.hidden = true;
        this.time = el(doc, 'div', 'sr-time');
        this.rivals = el(doc, 'ul', 'sr-rivals');
        this.rivals.setAttribute('aria-label', '全員の結果');
        const head = el(doc, 'div', 'sr-head');
        this.giveUpButton = el(doc, 'button', 'sr-giveup', 'ここで終える');
        this.giveUpButton.type = 'button';
        this.giveUpButton.hidden = true;
        this.giveUpButton.addEventListener('click', () => this.confirmGiveUp());
        this.onGiveUp = null;
        head.append(this.time, this.giveUpButton);
        this.root.append(head, this.rivals);
        container.prepend(this.root);
    }

    show(visible) {
        this.root.hidden = !visible;
        if (!visible && this.dialog?.open) this.dialog.close();
        if (!visible) clearRaceResult(this.doc);
    }

    // 取り消せないので、確かめてから確定する
    confirmGiveUp() {
        const doc = this.doc;
        if (!this.dialog) {
            this.dialog = el(doc, 'dialog', 'solo-race-giveup sheet');
            const heading = el(doc, 'h2', '', 'ここで終えますか？');
            const note = el(doc, 'p', 'muted note', '今の結果で確定します。続きは遊べません。');
            const buttons = el(doc, 'div', 'buttons sr-buttons');
            const back = el(doc, 'button', 'btn secondary', '続ける');
            const end = el(doc, 'button', 'btn primary', 'ここで終える');
            back.type = end.type = 'button';
            back.addEventListener('click', () => this.dialog.close());
            end.addEventListener('click', () => {
                this.dialog.close();
                this.onGiveUp?.();
            });
            buttons.append(back, end);
            this.dialog.append(heading, note, buttons);
            doc.body.append(this.dialog);
        }
        if (!this.dialog.open) this.dialog.showModal();
    }

    render({ view, mine = null, countdownMs, remainingMs, finished, giveUp = null }) {
        if (!view) return;
        this.show(true);
        if (view.phase !== 'end') clearRaceResult(this.doc); // 次の対戦が始まった
        const playing = view.phase === 'playing' && countdownMs === 0 && remainingMs > 0 && !finished && Boolean(giveUp);
        this.onGiveUp = giveUp;
        this.giveUpButton.hidden = !playing;
        if (!playing && this.dialog?.open) this.dialog.close();
        if (view.phase === 'end') this.time.textContent = '終了';
        else if (countdownMs > 0) this.time.textContent = `まもなく開始　${Math.ceil(countdownMs / 1000)}`;
        else this.time.textContent = finished ? `ほかの人を待っています　残り ${formatClock(remainingMs)}` : `残り ${formatClock(remainingMs)}`;
        this.time.classList.toggle('sr-low', view.phase === 'playing' && countdownMs === 0 && remainingMs < 30000);
        const items = view.players.map((player, seat) => {
            const measure = seat === view.seat && mine ? mine : player.measure;
            const item = el(this.doc, 'li', '', `${player.name} ${this.format(measure)}`);
            item.classList.toggle('sr-me', seat === view.seat);
            item.classList.toggle('sr-done', player.finishedAt !== null && player.finishedAt !== undefined);
            item.classList.toggle('sr-left', Boolean(player.left));
            item.title = nameOf(player, seat, view);
            return item;
        });
        this.rivals.replaceChildren(...items);
    }
}

const reopenButton = (doc) => doc.querySelector('button.solo-race-reopen');

// 順位の窓の片づけ（部屋を出た・次の対戦が始まった）。このあと窓が閉じても、「結果」のボタンは出さない
function clearRaceResult(doc) {
    const dialog = doc.querySelector('dialog.solo-race-result');
    if (dialog) dialog.srWaiting = false;
    reopenButton(doc)?.remove();
}

// 順位の窓。onAgain（もう一度）・onHome（ホーム）
// どちらも選ばずに閉じたとき（戻る操作・Esc など）は、「結果」のボタンを出して開き直せるようにする
export function showRaceResult({ view, format, title = '結果', onAgain, onHome, doc = document }) {
    injectStyle(doc);
    let dialog = doc.querySelector('dialog.solo-race-result');
    if (!dialog) {
        dialog = el(doc, 'dialog', 'solo-race-result sheet');
        dialog.addEventListener('close', () => {
            if (!dialog.srWaiting || dialog.open || reopenButton(doc)) return;
            const reopen = el(doc, 'button', 'btn primary solo-race-reopen', '結果');
            reopen.type = 'button';
            reopen.addEventListener('click', () => {
                reopen.remove();
                if (!dialog.open) dialog.showModal();
            });
            doc.body.append(reopen);
        });
        doc.body.append(dialog);
    }
    const heading = el(doc, 'h2', '', title);
    heading.tabIndex = -1;
    const mine = view.ranking?.find(row => row.seat === view.seat);
    const lead = el(doc, 'p', 'muted note', mine ? `あなたは ${view.players.length}人中 ${mine.rank}位` : '');
    const list = el(doc, 'ol');
    for (const row of view.ranking ?? []) {
        const player = view.players[row.seat];
        const item = el(doc, 'li', row.seat === view.seat ? 'sr-me' : '');
        item.append(el(doc, 'span', 'sr-rank', `${row.rank}位`), el(doc, 'span', 'sr-name', nameOf(player, row.seat, view)), el(doc, 'span', 'sr-measure', format(player.measure)));
        list.append(item);
    }
    const buttons = el(doc, 'div', 'buttons sr-buttons');
    const again = el(doc, 'button', 'btn primary', 'もう一度');
    const home = el(doc, 'button', 'btn secondary', 'ホーム');
    const choose = (run) => () => {
        dialog.srWaiting = false;
        dialog.close();
        run?.();
    };
    again.addEventListener('click', choose(onAgain));
    home.addEventListener('click', choose(onHome));
    buttons.append(again, home);
    dialog.replaceChildren(heading, lead, list, buttons);
    reopenButton(doc)?.remove();
    dialog.srWaiting = true;
    if (!dialog.open) dialog.showModal();
    heading.focus?.();
    return dialog;
}
