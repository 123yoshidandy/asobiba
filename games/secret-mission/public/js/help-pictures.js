/**
 * 遊び方の図：画面と同じ任務の丸（.track・.dot）で、決まった見本を描く（今の対局の役目や札は使わない）
 * index.html の [data-pic] の中に描く。場面：track（任務の丸の見方）/ vote（投票）/ cards（任務の札）
 */
import { TEAM_SIZES, failsNeeded } from './game.js';

export const EXAMPLE = { players: 7, results: [true, false], now: 2, votes: [4, 3], tie: [3, 3] };
export const approved = ([yes, no]) => yes * 2 > yes + no;
const word = (ok) => (ok ? '出発' : '否決');
const panel = (label, html) => `<div class="fig-panel" role="img" aria-label="${label}">${html}</div>`;

export const SCENES = {
    track: () => {
        const { players, results, now } = EXAMPLE;
        const dots = TEAM_SIZES[players].map((size, i) => {
            const cls = i < results.length ? (results[i] ? 'ok' : 'ng') : (i === now ? 'now' : '');
            return `<span class="dot ${cls}">${i < results.length ? (results[i] ? '成' : '失') : `${size}${failsNeeded(players, i) > 1 ? '*' : ''}`}</span>`;
        }).join('');
        return `<div class="fig">${panel(`${players}人の例。1回目は成功、2回目は失敗、次は3回目で${TEAM_SIZES[players][now]}人`, `<div class="track">${dots}</div>`)}
            <div class="fig-cap">${players}人の例。<b>成</b>＝成功、<b>失</b>＝失敗、数字＝班の人数<br>金の枠が今の任務、<b>*</b>は失敗2枚で失敗</div></div>`;
    },
    vote: () => {
        const row = (votes) => {
            const label = `賛成${votes[0]}・反対${votes[1]} → ${word(approved(votes))}`;
            return `<div class="fig-cap"><b>${label}</b></div>`;
        };
        return `<div class="fig">${row(EXAMPLE.votes)}${row(EXAMPLE.tie)}<div class="fig-cap">賛成が半分より多いときだけ出発します</div></div>`;
    },
    cards: () => {
        const n = EXAMPLE.players;
        return `<div class="fig">${panel('任務の札の例。成功、成功、失敗', ['成功', '成功', '失敗'].map(t => `<span class="card">${t === '成功' ? '○' : '✕'}<b>${t}</b></span>`).join(''))}
            <div class="fig-cap">失敗が1枚なら、任務は<b>失敗</b><br>${n}人の4回目だけは、失敗${failsNeeded(n, 3)}枚が要るので<b>成功</b></div></div>`;
    }
};

export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw();
    });
}
