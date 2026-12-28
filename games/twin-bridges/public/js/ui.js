/** ブリジットの画面。盤の小さい点を押すと、自分の色の橋が架かる */
import BaseUI, { $, escapeHtml } from './base-ui.js';
import { eventText, COLOR_NAMES } from './game.js';
import { normalizeLevel } from './cpu-player.js';
import { local } from './game-controller.js';
import { boardSvg, titleArt, COLORS } from './art.js';
import { normalizeSize } from './board.js';
import { music } from './music.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const DELAY = 700;

export default class UI extends BaseUI {
    constructor() {
        super({
            title: 'ブリジット',
            local,
            keys: [['mode', 'mode'], ['level', 'level'], ['size', 'size', Number], ['swap', 'swap']],
            normalize: (s) => ({ mode: s?.mode === 'two' ? 'two' : 'cpu', level: normalizeLevel(s?.level), size: normalizeSize(s?.size), swap: s?.swap === 'off' ? 'off' : 'on' }),
            players: (s, me) => s.mode === 'two' ? [{ name: 'プレイヤー1' }, { name: 'プレイヤー2' }] : [{ name: me }, { name: 'CPU', isCPU: true }],
            options: (s) => ({ size: s.size, swap: s.swap === 'on' }),
            eventText,
            lobby: {
                cpuStepDelayMs: DELAY, minPlayers: 2, maxPlayers: 2,
                settings: [
                    { key: 'size', label: '盤の大きさ', options: [{ value: '5', label: '小' }, { value: '6', label: '中' }, { value: '7', label: '大' }] },
                    { key: 'swap', label: '色の入れ替え', options: [{ value: 'on', label: 'あり' }, { value: 'off', label: 'なし' }] },
                    { key: 'level', label: 'CPU の強さ', options: [{ value: 'easy', label: 'やさしい' }, { value: 'normal', label: 'ふつう' }, { value: 'strong', label: 'つよい' }] }
                ]
            }
        });
        $('title-art').innerHTML = titleArt();
        $('bridges').addEventListener('click', (e) => {
            const at = e.target.dataset?.at;
            if (at !== undefined) this.tap(Number(at));
        });
        $('swap-color').addEventListener('click', () => this.send({ type: 'swap' }));
    }

    // 1回目は薄く下見を置き、同じ所をもう一度押すと架ける（別の所を押すと下見が移る）
    tap(at) {
        if (!this.myTurn) return;
        if (this.pending === at) return this.send({ type: 'place', at });
        this.pending = at;
        music.play('select');
        this.draw();
    }

    resetBoard() {
        this.pending = null;
        this.hint = null;
        this.sent = false;
    }

    get myTurn() {
        return super.myTurn && !this.sent;
    }

    send(command) {
        if (!this.myTurn) return;
        this.sent = true;
        this.pending = null;
        this.hint = null;
        this.controller.send(command);
    }

    render(fresh) {
        // 返事を待っていなければ、出来事のない更新（つなぎ直しで送った操作が失われたときなど）でも押せるように戻す
        if (fresh.length || !this.controller?.awaitingResponse) this.sent = false;
        // 手が進んだら、下見は消す
        if (fresh.length) this.pending = null;
        for (const e of fresh) {
            if (e.type === 'place') music.play('place');
            else if (e.type === 'swap') {
                music.play('turn');
                this.announce('色が入れ替わりました');
            }
        }
        this.draw();
    }

    draw() {
        const v = this.view;
        const winner = v.over ? v.players[v.winners[0]] : null;
        $('bridges').innerHTML = boardSvg(v.size, v.owner, { last: v.last, path: v.path, pathColor: winner?.color ?? 0, hint: this.hint, playable: this.myTurn, pending: this.myTurn ? this.pending : null, pendingColor: v.players[v.current]?.color ?? 0 });
        $('scoreboard').innerHTML = v.players.map(p => `<div class="who${!v.over && v.current === p.id ? ' active' : ''}" style="--c:${COLORS[p.color]}">
            <span class="nm"><i>${p.color === 0 ? '●' : '■'}</i>${escapeHtml(this.nameOf(p.id))}</span><span>${p.color === 0 ? '上下' : '左右'}</span></div>`).join('');
        let text = v.over ? this.resultTitle() : `${this.nameOf(v.current)}の番です`;
        if (!v.over && v.current === v.seat) {
            const color = v.players[v.seat].color;
            text = `${COLOR_NAMES[color]}の番：${color === 0 ? '上と下' : '左と右'}をつなぎます`;
        }
        if (this.myTurn && this.pending !== null) text = 'もう一度押すと橋を架けます';
        $('status').textContent = text;
        $('swap-color').hidden = !(v.canSwap && this.myTurn);
    }

    showHint(command) {
        if (command.type === 'swap') this.toast('ヒント：色を入れ替える');
        else {
            this.hint = command.at;
            this.draw();
        }
    }

    resultDetail() {
        const v = this.view;
        return `${COLOR_NAMES[v.players[v.winners[0]].color]}が、${v.players[v.winners[0]].color === 0 ? '上下' : '左右'}をつなぎました`;
    }
}
