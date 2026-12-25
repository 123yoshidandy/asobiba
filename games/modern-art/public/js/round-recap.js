// packages/ui-parts 0.2.0 からコピーしたファイル。ここでは直さず、packages/ui-parts で直してから同期する
// 自分の番が来たら、前の自分の番のあとに起きたことを、席ごとに1行で見せる。
// 材料は記録の行（画面の「記録」と同じ文字）だけ。記録で伏せてあることは、ここでも伏せたままになる。
// どのゲームでも同じ中身で使う。ゲームごとの違いは、渡す値だけにする
import { loadJson, saveJson } from './safe-storage.js';

const PARTICLES = ['は', 'が', '：'];
const LINE = 18;        // 1行の高さ（px）
const MIN_LINES = 3;    // 相手の欄が低くても、これだけは出す

// 行の書き出しがどの席の名前か（書き出しが名前でない行は null）
export function actorOf(line, names) {
    const order = names.map((name, seat) => ({ name, seat })).sort((a, b) => b.name.length - a.name.length);
    for (const { name, seat } of order) {
        if (!line.startsWith(name) || !PARTICLES.includes(line[name.length])) continue;
        return { seat, rest: line.slice(name.length + 1).replace(/^[、\s]+/, '') };
    }
    return null;
}

// lines は記録の末尾、total はこれまでの行の総数。since は前の自分の番のときの総数（分からなければ null で、自分の行のあとから）。
// 返すのは、自分以外の席の { seat, name, text }。自分の次の席から順に並べる
export function recapRows({ lines, total = lines.length, names, you, since = null }) {
    const acts = lines.map(line => actorOf(String(line), names));
    const start = since === null
        ? acts.findLastIndex(act => act?.seat === you) + 1
        : Math.max(0, since - (total - lines.length));
    const bySeat = new Map();
    for (const act of acts.slice(start)) {
        if (!act || act.seat === you) continue;
        bySeat.set(act.seat, [...(bySeat.get(act.seat) ?? []), act.rest]);
    }
    const distance = seat => (seat - you + names.length) % names.length;
    return [...bySeat.keys()].sort((a, b) => distance(a) - distance(b))
        .map(seat => ({ seat, name: names[seat], text: bySeat.get(seat).join('、') }));
}

const CSS = `
.round-recap { position: fixed; z-index: 30; box-sizing: border-box; margin: 0; padding: 4px 10px; border: 0; border-radius: 10px;
    background: rgba(18, 24, 32, .94); color: #fff; font: inherit; font-size: 12px; line-height: ${LINE}px; text-align: left;
    box-shadow: 0 4px 14px rgba(0, 0, 0, .35); cursor: pointer; }
.round-recap[hidden] { display: none; }
.round-recap span { display: block; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.round-recap b { margin-right: .6em; }
.round-recap-status { position: fixed; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.round-recap-option { display: flex; align-items: center; gap: 8px; min-height: 44px; font-size: 14px; }
@media (prefers-reduced-motion: no-preference) {
    .round-recap { animation: round-recap-in .18s ease-out; }
    @keyframes round-recap-in { from { opacity: 0; transform: translateY(-4px); } }
}`;

export class RoundRecap {
    // key：出す・出さないの保存先。anchor()：重ねる場所（相手の欄）。dialog：記録の画面（切り替えを足す）。open()：記録を開く
    constructor({ key, anchor, dialog, open }) {
        this.key = key;
        this.anchor = anchor;
        this.enabled = loadJson(key, true) !== false;
        this.reset();

        const style = document.createElement('style');
        style.textContent = CSS;
        document.head.append(style);

        this.box = document.createElement('button');
        this.box.type = 'button';
        this.box.className = 'round-recap';
        this.box.hidden = true;
        this.box.setAttribute('aria-label', '前の番のあとに起きたこと。押すと記録を開く');
        this.box.addEventListener('click', () => { this.hide(); open(); });
        this.status = document.createElement('div');
        this.status.className = 'round-recap-status';
        this.status.setAttribute('role', 'status');
        document.body.append(this.box, this.status);

        const option = document.createElement('label');
        option.className = 'round-recap-option';
        option.innerHTML = '<input type="checkbox">自分の番の初めに、前の番のあとのまとめを出す';
        const check = option.querySelector('input');
        check.checked = this.enabled;
        check.addEventListener('change', () => {
            this.enabled = check.checked;
            saveJson(this.key, this.enabled);
            if (!this.enabled) this.hide();
        });
        const buttons = dialog.querySelector('.buttons');
        if (buttons) buttons.before(option);
        else dialog.append(option);

        // 最初の操作で消す（ダイアログの中の操作は数えない）
        const dismiss = (event) => {
            if (this.box.hidden || this.box.contains(event.target) || event.target.closest?.('dialog[open]')) return;
            this.hide();
        };
        document.addEventListener('pointerdown', dismiss, true);
        document.addEventListener('keydown', dismiss, true);
        window.addEventListener('resize', () => this.hide());
    }

    // 新しい対局・部屋を出たとき
    reset() {
        this.mark = null;
        this.seen = 0;
        this.wasTurn = false;
        this.hide();
    }

    hide() {
        if (!this.box) return;
        this.box.hidden = true;
        this.status.textContent = '';
    }

    // 画面を描くたびに呼ぶ。you が null（観戦）なら出さない
    update({ lines, total = lines.length, names, you, myTurn }) {
        if (total < this.seen) this.reset();
        this.seen = total;
        if (you === null || you === undefined || !myTurn) {
            this.wasTurn = false;
            this.hide();
            return;
        }
        if (!this.wasTurn) {
            this.wasTurn = true;
            if (this.enabled) this.show(recapRows({ lines, total, names, you, since: this.mark }));
        }
        this.mark = total;
    }

    show(rows) {
        const rect = this.anchor()?.getBoundingClientRect();
        if (!rows.length || !rect?.width) return;
        // 相手の欄の高さに収める（下の盤や手札に重ねない）
        const room = Math.max(MIN_LINES, Math.floor((rect.height - 8) / LINE));
        const shown = rows.length > room ? rows.slice(0, room - 1) : rows;
        this.box.replaceChildren(...shown.map((row) => {
            const line = document.createElement('span');
            const name = document.createElement('b');
            name.textContent = row.name;
            line.append(name, row.text);
            return line;
        }));
        if (shown.length < rows.length) {
            const more = document.createElement('span');
            more.textContent = `ほか${rows.length - shown.length}人…`;
            this.box.append(more);
        }
        const width = Math.min(Math.max(rect.width, 240), window.innerWidth - 16, 420);
        const left = Math.min(Math.max(8, rect.left + (rect.width - width) / 2), window.innerWidth - width - 8);
        Object.assign(this.box.style, { width: `${width}px`, left: `${left}px`, top: `${Math.max(4, rect.top)}px` });
        this.box.hidden = false;
        this.status.textContent = `前の番のあと。${rows.map(row => `${row.name}、${row.text}`).join('。')}`;
    }
}
