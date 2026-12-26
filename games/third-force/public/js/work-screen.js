/**
 * 「行ごとの働き」の窓：出撃ルールの行ごとに、動いた回数・出した兵器・使ったお金・倒した敵・敵陣に着いた数
 * 行を押すと、エディタのその行を開く
 */

import { workOf, sumWork, judgeLines } from './work.js';
import { lineText, firedText } from './rules-text.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DOUBLE_TAP_MS = 450; // 開いた直後の2回目のタップは数えない
// 色だけに頼らないよう、印と言葉を付ける
const TAGS = { best: '★ いちばん働いた', ok: '○ 働いた', none: '△ 成果なし', save: '… ためた', idle: '× 一度も動かず', off: '－ 切ってある' };

/** deps: { sound(name) } */
export function createWorkScreen({ sound }) {
    let shown = null; // { edit(行の番号), openedAt }

    // records の対戦を合計して出す。side は自分の席、tactic はその戦術
    function open({ records, side = 0, tactic, edit }) {
        const dialog = $('work-dialog');
        if (dialog.open) return;
        const lines = sumWork(records.map((r) => workOf(r, side)));
        const tags = judgeLines(tactic.rules, lines);
        const most = Math.max(1, ...lines.map((w) => w.killed + w.reached));
        shown = { edit, openedAt: performance.now() };
        $('work-note').textContent = `${records.length > 1 ? `${records.length}戦の合計。` : ''}帯の長さは、倒した敵と敵陣に着いた数。行を押すと、直せます。`;
        $('work-list').innerHTML = lines.map((w, i) => {
            const save = tactic.rules[i].act.k === 'save';
            const fact = (label, value) => `<span>${label} <b>${value}</b></span>`;
            const facts = save ? fact('ためた時間', firedText(tactic.rules[i], w.fired)) : [
                fact('動いた', `${w.fired}回`), fact('出した', `${w.spawned}体`), fact('使った', w.spent),
                w.refund ? fact('退却で戻った', w.refund) : '', fact('倒した', w.killed), fact('敵陣に着いた', w.reached)
            ].join('');
            return `<li><button type="button" class="work-row ${tags[i]}" data-line="${i}">
                <span class="work-head"><b>${i + 1}行目</b><i>${TAGS[tags[i]]}</i></span>
                <span class="work-rule">${esc(lineText(tactic.rules[i]))}</span>
                <span class="work-facts">${facts}</span>
                ${save ? '' : `<span class="work-bar" aria-hidden="true"><i style="width:${Math.round(((w.killed + w.reached) * 100) / most)}%"></i></span>`}
            </button></li>`;
        }).join('') || '<li class="empty">行がありません</li>';
        dialog.showModal();
        dialog.scrollTop = 0;
        sound('select');
    }

    const close = () => { if ($('work-dialog').open) $('work-dialog').close(); };

    $('work-list').addEventListener('click', (event) => {
        const b = event.target.closest('[data-line]');
        if (!b || !shown || (event.detail > 0 && performance.now() - shown.openedAt < DOUBLE_TAP_MS)) return;
        const { edit } = shown;
        close();
        edit(Number(b.dataset.line));
    });

    return { open, close };
}
