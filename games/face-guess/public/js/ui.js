/**
 * 顔当ての画面。上から、自分の顔と相手の残り・24人の顔・質問の一覧
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 */

import Shell, { $, escapeHtml } from './shell.js';
import { GROUPS, question, faceSvg } from './faces.js';
import { CPU_OPTIONS } from './cpu-player.js';
import { music } from './music.js';
import { currentUser } from './netplay/user-stats.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#setup-rows'));

const ROWS = [
    { key: 'mode', label: '相手', values: [{ value: 'cpu', label: 'CPU' }, { value: 'two', label: '2人で' }], default: 'cpu' },
    { key: 'level', label: 'CPU', values: CPU_OPTIONS, default: 'normal' }
];

export default class UI extends Shell {
    constructor() {
        super({
            id: 'face-guess',
            title: 'Guess Who?',
            rows: ROWS,
            Controller: LocalGameController,
            saves: { load: loadSavedGame, peek: peekSavedGame, clear: clearSavedGame },
            setup: (settings) => ({
                players: settings.mode === 'two'
                    ? [{ name: 'プレイヤー1', isCPU: false }, { name: 'プレイヤー2', isCPU: false }]
                    : [{ name: currentUser() || 'あなた', isCPU: false }, { name: 'CPU', isCPU: true }],
                options: {},
                level: settings.level
            }),
            lobby: {
                minPlayers: 2,
                maxPlayers: 2,
                cpuStepDelayMs: 1100,
                settings: [{ key: 'cpuLevel', label: 'CPU の強さ', options: CPU_OPTIONS }]
            }
        });
        const sample = (color, style, hat, glasses, shirt, item, skin) => faceSvg({ color, style, hat, glasses, shirt, item, skin });
        $('#title-art').innerHTML = [sample('brown', 'short', 'cap', 'none', 'red', 'none', 0), sample('gold', 'curly', 'none', 'round', 'blue', 'badge', 1),
            sample('black', 'bun', 'none', 'none', 'yellow', 'muffler', 2)].map(svg => `<span class="face title-face">${svg}</span>`).join('');
    }

    began() {
        this.group = 'color';
    }

    canAct() {
        const view = this.view;
        return !!view && view.phase !== 'end' && view.you !== null && view.turn === view.you;
    }

    // 盤を見る席。観戦は番の人
    get side() {
        return this.view.you ?? this.view.turn;
    }

    tapped(el) {
        const kind = el.dataset.tap;
        if (kind === 'group') this.group = el.dataset.id;
        else if (!this.canAct()) return;
        else if (kind === 'q') this.sel = { q: el.dataset.id };
        else if (kind === 'face') this.sel = { face: Number(el.dataset.id) };
        else if (kind === 'send') {
            const command = this.sel.q ? { type: 'ask', q: this.sel.q } : { type: 'guess', face: this.sel.face };
            this.sel = {};
            this.hint = null;
            this.controller.send(command);
            return;
        }
        music.play('select');
        this.render();
    }

    showHint() {
        if (!this.canAct() || this.controller.isOnline) return;
        const command = this.controller.hint();
        if (!command) return;
        music.play('select');
        if (command.type === 'ask') {
            this.group = GROUPS.find(g => g.questions.some(q => q.id === command.q)).id;
            this.sel = { q: command.q };
        } else this.sel = { face: command.face };
        this.hint = { at: this.view.logCount, command };
        this.render();
    }

    effects(before, view) {
        if (before === view) return;
        if (before.logCount === view.logCount) return;
        this.sel = {};
        if (view.phase === 'end' && before.phase !== 'end') {
            music.play(view.winner === 'draw' ? 'notify' : view.hotseat || view.winner === view.you ? 'win' : 'lose', { delay: 0.3 });
        } else if (view.last) {
            music.play(view.last.yes || view.last.ok ? 'gain' : 'place');
            if (view.turn === view.you) music.play('turn', { delay: 0.4 });
        }
    }

    nameOf(seat) {
        return seat === this.view.you && !this.view.hotseat ? 'あなた' : this.view.players[seat].name;
    }

    lastText() {
        const { last } = this.view;
        if (!last) return `${this.nameOf(this.view.turn)}から始めます`;
        const what = last.q ? question(last.q).text : `${last.face + 1}番の顔？`;
        const answer = last.q ? (last.yes ? 'はい' : 'いいえ') : (last.ok ? '当たり！' : 'はずれ');
        return `${this.nameOf(last.seat)}：${what} → ${answer}`;
    }

    guide() {
        const view = this.view;
        if (view.phase === 'end') return this.resultText(view).title;
        if (!this.canAct()) return view.you === null ? `${this.nameOf(view.turn)}の番` : '相手の番です';
        if (view.lastChance) return '最後の番。顔を1つ言い当ててください';
        const who = view.hotseat ? `${this.nameOf(view.turn)}の番：` : '';
        return `${who}質問するか、顔を押して言い当てます`;
    }

    render() {
        const view = this.view;
        if (!view) return;
        const side = this.side;
        const board = view.boards[side];
        const rest = view.boards[1 - side].alive.length;
        $('#mode-info').textContent = view.phase === 'end' ? '終了' : `残り${board.alive.length}人`;
        const own = view.mine === null ? '' : `<span class="face mine">${faceSvg(view.faces[view.mine])}</span><span class="label">あなたの顔</span>`;
        const other = view.hotseat || view.you === null ? `${escapeHtml(this.nameOf(side))}の盤` : '';
        const picked = this.hint?.command;
        const cards = view.faces.map((face, i) => {
            const out = !board.alive.includes(i);
            const secret = view.secrets?.[1 - side] === i;
            const classes = ['face', out && !secret ? 'out' : '', this.sel.face === i ? 'picked' : '', picked?.face === i ? 'recommended' : '', secret ? 'answer' : ''].filter(Boolean).join(' ');
            return `<button type="button" class="${classes}" data-tap="face" data-id="${i}" aria-label="${i + 1}番の顔${out ? '（伏せた）' : ''}" ${out || !this.canAct() ? 'disabled' : ''}>${faceSvg(face)}<i>${i + 1}</i></button>`;
        }).join('');
        const tabs = GROUPS.map(g => `<button type="button" data-tap="group" data-id="${g.id}" class="${g.id === this.group ? 'on' : ''}" aria-pressed="${g.id === this.group}">${g.label}</button>`).join('');
        const chips = GROUPS.find(g => g.id === this.group).questions.map((q) => {
            const classes = [this.sel.q === q.id ? 'picked' : '', picked?.q === q.id ? 'recommended' : ''].filter(Boolean).join(' ');
            return `<button type="button" data-tap="q" data-id="${q.id}" class="${classes}" ${board.asked.includes(q.id) || !this.canAct() || view.lastChance ? 'disabled' : ''}>${q.chip}</button>`;
        }).join('');
        $('#table').innerHTML = `<div class="strip">${own}<span class="ellipsis">${other}</span><span class="rest">相手の残り${rest}人</span></div>
            <div class="faces">${cards}</div>
            ${view.phase === 'end' ? '' : `<div class="tabs">${tabs}</div><div class="chips">${chips}</div>`}`;
        $('#message').innerHTML = `<div class="last">${escapeHtml(this.lastText())}</div><div>${escapeHtml(this.guide())}</div>`;
        let actions;
        if (view.phase === 'end') actions = this.endActions();
        else if (this.canAct()) {
            const label = this.sel.q ? `聞く：${question(this.sel.q).text}` : this.sel.face === undefined ? '質問か顔を選ぶ' : `${this.sel.face + 1}番だ！`;
            actions = `<button type="button" class="btn primary" data-tap="send" ${this.sel.q || this.sel.face !== undefined ? '' : 'disabled'}>${label}</button>`;
        } else actions = `<span class="act-label">${view.you === null ? '観戦しています' : '相手が考えています'}</span>`;
        $('#actions').innerHTML = actions;
        $('#hint').hidden = Boolean(this.controller.isOnline);
        $('#hint').disabled = !this.canAct();
    }

    // 観戦している人には「もう一度」を出さない
    showResult() {
        $('#again').hidden = this.view.you === null;
        super.showResult();
    }

    outcome(view) {
        if (view.winner === 'draw') return 'draw';
        return view.winner === view.you ? 'win' : 'loss';
    }

    resultText(view) {
        const answer = view.you === null || view.hotseat
            ? `正解は ${view.players[0].name}：${view.secrets[0] + 1}番、${view.players[1].name}：${view.secrets[1] + 1}番`
            : `相手の顔は${view.secrets[1 - view.you] + 1}番でした`;
        if (view.winner === 'draw') return { title: '引き分け', note: answer };
        const mine = !view.hotseat && view.you !== null;
        return { title: mine ? (view.winner === view.you ? 'あなたの勝ち！' : 'あなたの負け') : `${view.players[view.winner].name}の勝ち`, note: answer };
    }
}
