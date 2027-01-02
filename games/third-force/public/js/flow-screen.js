/**
 * 「試合の流れ」の窓：体力・戦力・お金を両軍の線で縦に並べ、陣地が攻撃された時刻に印を付ける
 * 時刻を選んで「ここから見る」を押すと、その少し前からリプレイが始まる。文字は HTML に置く（図を縮めても小さくならない）
 */

import { ARMS, TICKS_PER_SECOND } from './arms.js';
import { flowOf, replayStart, sampleAt } from './flow.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PANELS = [
    { key: 'life', title: '体力' },
    { key: 'force', title: '戦力（盤の兵器の費用の合計）' },
    { key: 'money', title: 'お金' }
];
const DOUBLE_TAP_MS = 450; // 開いた直後の2回目のタップは数えない
const sec = (tick) => Math.floor(tick / TICKS_PER_SECOND);

/** deps: { sound(name) } */
export function createFlowScreen({ sound }) {
    let shown = null; // { flow, mySide, who, play, at, openedAt }

    // 線は [こちら, 相手] の順。こちらは実線、相手は点線
    function panel({ key, title }) {
        const { flow, mySide } = shown;
        const sides = [mySide, 1 - mySide];
        const value = (s, side) => Math.max(0, s[key][side]);
        const max = Math.max(1, ...flow.samples.flatMap((s) => sides.map((side) => value(s, side))));
        const lines = sides.map((side, i) => {
            const points = flow.samples.map((s) => `${((s.t * 1000) / Math.max(1, flow.end)).toFixed(1)},${(97 - (value(s, side) * 94) / max).toFixed(1)}`).join(' ');
            return `<polyline class="${i ? 'enemy' : 'own'}" points="${points}"/>`;
        }).join('');
        return `<p class="flow-head"><b>${title}</b><span>最大 ${max}</span></p>
            <div class="flow-plot"><svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">${lines}</svg><i class="flow-cursor"></i></div>`;
    }

    // 陣地の行。印は、その陣地が攻撃された時刻
    function raidRow(index) {
        const { flow, mySide, who } = shown;
        const attacker = index ? mySide : 1 - mySide;
        const marks = flow.raids.filter((r) => r.side === attacker)
            .map((r) => `<i style="left:${((r.t * 100) / Math.max(1, flow.end)).toFixed(1)}%"></i>`).join('');
        return `<p class="flow-head"><b>${esc(who[index])}の陣地が攻撃された時</b><span>${marks ? '' : 'なし'}</span></p>
            <div class="flow-plot flow-raids ${index ? 'enemy' : 'own'}">${marks}<i class="flow-cursor"></i></div>`;
    }

    function select(tick) {
        const { flow, mySide, who } = shown;
        shown.at = Math.max(0, Math.min(Math.round(tick), flow.end));
        const at = shown.at;
        for (const c of $('flow-chart').querySelectorAll('.flow-cursor')) c.style.left = `${(at * 100) / Math.max(1, flow.end)}%`;
        $('flow-time').value = String(Math.ceil(at / TICKS_PER_SECOND));
        const s = sampleAt(flow, at);
        const pair = (key) => `${Math.max(0, s[key][mySide])} 対 ${Math.max(0, s[key][1 - mySide])}`;
        const near = flow.raids.filter((r) => Math.abs(r.t - at) <= 3 * TICKS_PER_SECOND);
        const attacks = [1 - mySide, mySide].map((side, i) => {
            const names = [...new Set(near.filter((r) => r.side === side).map((r) => ARMS[r.type].name))].join('・');
            return names ? `${esc(who[i])}の陣地に${names}が到達` : '';
        }).filter(Boolean).join('、');
        $('flow-now').innerHTML = `<span><b>${sec(at)}秒ごろ</b></span><span>体力 ${pair('life')}</span><span>戦力 ${pair('force')}</span><span>お金 ${pair('money')}</span>${attacks ? `<br>${attacks}` : ''}`;
        $('flow-play').textContent = `ここから見る（${sec(replayStart(flow, at))}秒〜）`;
    }

    // play(startTick) は、呼んだ側がリプレイを始める
    function open({ record, mySide = 0, names, watch = false, play }) {
        const dialog = $('flow-dialog');
        if (dialog.open) return;
        const flow = flowOf(record);
        const who = watch ? [names[mySide], names[1 - mySide]] : ['自分', '相手'];
        shown = { flow, mySide, who, play, at: 0, openedAt: performance.now() };
        $('flow-legend').innerHTML = `<span><i class="own"></i>実線：${esc(names[mySide])}</span><span><i class="enemy"></i>点線：${esc(names[1 - mySide])}</span>`;
        $('flow-chart').innerHTML = `${PANELS.map(panel).join('')}${raidRow(0)}${raidRow(1)}
            <p class="flow-head flow-axis"><span>0秒</span><span>${sec(flow.end)}秒</span></p>`;
        $('flow-time').max = String(Math.ceil(flow.end / TICKS_PER_SECOND));
        dialog.showModal();
        dialog.scrollTop = 0;
        // 最初は、こちらの陣地が初めて攻撃された時。なければ、相手の陣地に初めて届いた時
        select((flow.raids.find((r) => r.side !== mySide) ?? flow.raids[0])?.t ?? flow.end);
        sound('select');
    }

    const close = () => { if ($('flow-dialog').open) $('flow-dialog').close(); };

    function pick(event) {
        const plot = $('flow-chart').querySelector('.flow-plot');
        if (!shown || !plot) return;
        const box = plot.getBoundingClientRect();
        select(((event.clientX - box.left) / Math.max(1, box.width)) * shown.flow.end);
    }
    // 2本目の指では、時刻を動かさない
    $('flow-chart').addEventListener('pointerdown', (event) => { if (event.isPrimary !== false) pick(event); });
    $('flow-chart').addEventListener('pointermove', (event) => { if (event.isPrimary !== false && event.buttons) pick(event); });
    $('flow-time').addEventListener('input', (event) => { if (shown) select(Number(event.target.value) * TICKS_PER_SECOND); });
    $('flow-play').addEventListener('click', (event) => {
        if (!shown || (event.detail > 0 && performance.now() - shown.openedAt < DOUBLE_TAP_MS)) return;
        const { flow, at, play } = shown;
        close();
        play(replayStart(flow, at));
    });

    return { open, close };
}
