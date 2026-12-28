/**
 * コヨーテの画面
 * - 上に席の一覧（ほかの人の札は表、自分の札は裏）、中央の札と今の宣言、下に宣言する数と「うそだ」
 * - だれかが「うそだ」と言うと、全部の札と合計を開いて見せる（端末の中の対戦では、閉じるまで CPU を止める）
 */
import BaseUI, { $, escapeHtml } from './base-ui.js';
import { eventText, MIN_PLAYERS, MAX_PLAYERS, MAX_BID, LIVES } from './game.js';
import { normalizeLevel } from './cpu-player.js';
import { local } from './game-controller.js';
import { cardHtml, titleArt } from './art.js';
import { music } from './music.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const DELAY = 1100;

const COUNTS = [2, 3, 4, 5, 6, 7, 8];

export default class UI extends BaseUI {
    constructor() {
        super({
            title: 'コヨーテ',
            local,
            keys: [['count', 'count', Number], ['level', 'level']],
            normalize: (s) => ({ count: COUNTS.includes(Number(s?.count)) ? Number(s.count) : 4, level: normalizeLevel(s?.level) }),
            players: (s, me) => [{ name: me }, ...Array.from({ length: s.count - 1 }, (_, i) => ({ name: `CPU${i + 1}`, isCPU: true }))],
            options: () => ({}),
            eventText,
            lobby: {
                cpuStepDelayMs: DELAY, minPlayers: MIN_PLAYERS, maxPlayers: MAX_PLAYERS,
                settings: [{ key: 'level', label: 'CPU の強さ', options: [{ value: 'easy', label: 'やさしい' }, { value: 'normal', label: 'ふつう' }, { value: 'strong', label: 'つよい' }] }]
            }
        });
        $('title-art').innerHTML = titleArt();
        const step = (d) => () => {
            this.value = Math.max(this.minBid, Math.min(MAX_BID, this.value + d));
            this.renderValue();
        };
        $('minus').addEventListener('click', step(-1));
        $('plus').addEventListener('click', step(1));
        $('plus5').addEventListener('click', step(5));
        $('bid').addEventListener('click', () => this.send({ type: 'bid', value: this.value }));
        $('doubt').addEventListener('click', () => this.send({ type: 'doubt' }));
        $('reveal').addEventListener('close', () => this.controller?.resume?.());
    }

    resetBoard() {
        this.value = 1;
        this.sent = false;
        if ($('reveal').open) $('reveal').close();
    }

    // 開いた札の窓を残したままタイトルへ戻ると、画面が押せなくなる
    showTitle() {
        this.resultShown = true; // 窓を閉じたあとに予約した結果（音と窓）を出さない
        if ($('reveal').open) $('reveal').close();
        super.showTitle();
    }

    get myTurn() {
        return super.myTurn && !this.sent;
    }

    get minBid() {
        return (this.view?.bids.at(-1)?.value ?? 0) + 1;
    }

    send(command) {
        if (!this.myTurn) return;
        this.sent = true;
        this.controller.send(command);
    }

    render(fresh) {
        const v = this.view;
        // 返事を待っていなければ、出来事のない更新（つなぎ直しで送った操作が失われたときなど）でも押せるように戻す
        if (fresh.length || !this.controller?.awaitingResponse) this.sent = false;
        for (const e of fresh) {
            if (e.type === 'bid') music.play('place');
            if (e.type === 'reveal') this.showReveal(e);
        }
        const last = v.bids.at(-1);
        this.value = Math.max(this.minBid, this.myTurn ? this.value : 1);
        $('seats').innerHTML = v.players.map(p => {
            const said = v.bids.filter(b => b.seat === p.id).at(-1);
            const mine = p.id === v.seat;
            const hearts = p.lives ? '●'.repeat(p.lives) + '○'.repeat(LIVES - p.lives) : '脱落';
            return `<div class="seat${v.current === p.id && !v.over ? ' active' : ''}${p.lives ? '' : ' out'}">
                <span class="nm">${escapeHtml(this.nameOf(p.id))}</span>
                ${p.lives && !v.over ? cardHtml(p.card, mine) : '<span class="card empty"></span>'}
                <span class="lives" aria-label="残りの命 ${p.lives}">${hearts}</span>
                <span class="said">${said ? said.value : ''}</span></div>`;
        }).join('');
        $('center').innerHTML = `<div class="middle"><span class="note">中央の札</span>${v.over ? '' : cardHtml(null)}</div>
            <div class="now"><span class="note">今の宣言</span><b>${last ? last.value : '―'}</b><span class="note who">${last ? escapeHtml(this.nameOf(last.seat)) : ''}</span></div>`;
        $('used').textContent = v.used.length ? `使った札 ${v.used.length}枚` : '';
        let text = v.over ? this.resultTitle() : `${this.nameOf(v.current)}の番です`;
        if (!v.over && v.current === v.seat) text = last ? '合計は宣言以上？ 上げるか、うそだと言います' : '合計以下だと思う数を宣言します';
        $('status').textContent = text;
        this.renderValue();
    }

    renderValue() {
        $('value').textContent = String(this.value);
        const mine = this.myTurn;
        $('bid').disabled = !mine || this.value < this.minBid;
        $('doubt').disabled = !mine || !this.view.bids.length;
        $('plus').disabled = $('plus5').disabled = !mine;
        $('minus').disabled = !mine || this.value <= this.minBid;
        $('controls').style.visibility = this.view.seat === null || this.view.over ? 'hidden' : '';
    }

    showReveal(e) {
        const v = this.view;
        const rows = e.hands.map((card, seat) => card === null ? '' : `<li${seat === e.loser ? ' class="lose"' : ''}><span class="nm">${escapeHtml(this.nameOf(seat))}</span>${cardHtml(card)}</li>`).join('');
        $('reveal-cards').innerHTML = `<ul>${rows}<li><span class="nm">中央</span>${cardHtml(e.center)}</li>${e.drawn.map(c => `<li><span class="nm">？で引いた</span>${cardHtml(c)}</li>`).join('')}</ul>`;
        $('reveal-title').textContent = `合計 ${e.total}（宣言 ${e.value}）`;
        $('reveal-text').textContent = `${this.nameOf(e.bidder)}の宣言に${this.nameOf(e.doubter)}が「うそだ」。${this.nameOf(e.loser)}が命を1つ失う${e.out ? '（脱落）' : ''}`;
        music.play(e.loser === v.seat ? 'error' : 'gain');
        this.controller?.pause?.();
        if (!$('reveal').open) $('reveal').showModal();
    }

    showHint(command) {
        if (command.type === 'doubt') {
            this.toast('ヒント：「うそだ」がよさそうです');
            return;
        }
        this.value = command.value;
        this.renderValue();
        this.toast(`ヒント：${command.value} を宣言`);
    }

    finishGame() {
        // 最後の開きを閉じてから、結果を出す
        if ($('reveal').open) {
            // 再戦などで次の対局が始まって閉じたときは、何もしない
            $('reveal').addEventListener('close', () => { if (this.view?.over) super.finishGame(); }, { once: true });
            return;
        }
        super.finishGame();
    }

    resultBoard() {
        return `<ul class="ranks">${this.view.players.map(p => `<li><span class="nm">${escapeHtml(this.nameOf(p.id))}</span><span>${p.lives ? `残り ${p.lives}` : '脱落'}</span></li>`).join('')}</ul>`;
    }
}
