/**
 * 遊び方の図：画面と同じカードの絵（art.js の pathSvg・startSvg・goalSvg・handCardHtml・toolIcon）で、小さな場面を描く（docs/help-pictures.md）
 * index.html の [data-pic] の中に描く。図柄の symbol（#i-…）は ui.js が #symbols に入れたものを使う
 *   場面：board / place / tools / map / reach / gold
 */

import { pathSvg, startSvg, goalSvg, handCardHtml, toolIcon, icon } from './art.js';
import { CARDS, TOOLS, SABOTEUR_REWARD } from './cards.js';
import { ROLE_NAMES } from './game.js';

// 形からカードの番号を探す（edges：'24' は左右、'13' は上下、'1234' は十字）
const pathId = shape => CARDS.findIndex(c => c.kind === 'path' && c.shape === shape && c.connected);
const actionId = (kind, tool) => CARDS.findIndex(c => c.kind === kind && (!tool || (c.tools.length === 1 && c.tools[0] === tool)));
const H = pathId('24');
const V = pathId('13');
const CROSS = pathId('1234');

// 盤の1マス（ui.js の renderBoard の .cell と同じ絵を、小さく並べる）
const cell = (svg, cls = '', extra = '') => `<span class="pic-cell ${cls}">${svg}${extra}</span>`;
const start = () => cell(startSvg());
const path = (id, cls = '') => cell(pathSvg(id), cls);
const back = (extra = '') => cell(goalSvg({ revealed: false }), '', extra);
const gold = () => cell(goalSvg({ revealed: true, card: 0, rotated: false }), 'pic-ok');
const role = kind => `<span class="role role-${kind}">${icon(kind)}${ROLE_NAMES[kind]}</span>`;
// 手札のカード（図の中では押せないので、読み上げから外す）
const hand = id => handCardHtml(id).replace(' role="button"', ' aria-hidden="true"');
const tools = broken => `<span class="pic-tools">${TOOLS.map(t => toolIcon(t, broken.includes(t))).join('')}</span>`;

const row = body => `<div class="pic-line">${body}</div>`;
const panel = (body, cls = '') => `<div class="pic-panel${cls ? ` ${cls}` : ''}">${body}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const caption = rows => `<div class="pic-cap">${rows.map(r => `<div>${r}</div>`).join('')}</div>`;
const OK = '<span class="pic-mark ok">○</span>';
const NG = '<span class="pic-mark ng">✕</span>';

const SCENES = {
    // 盤：スタートから右へ道をのばす。ゴールは伏せた3枚、金は1枚だけ
    board: () => `<div class="pic">${panel(`${start()}${path(H)}${path(CROSS)}${path(H)}<span class="pic-goals">${back()}${back()}${back()}</span>`)}${caption([
        `${role('digger')} 金までつなげたい`,
        `${role('saboteur')} それを止めたい`,
        '伏せたゴールのうち、金は1枚'
    ])}</div>`,

    // 道を置く：隣と道がすべて合う所だけ
    place: () => `<div class="pic">${panel(`${row(`${start()}${path(H)}${path(H, 'pic-target')}${OK}`)}${row(`${start()}${path(H)}${path(V, 'pic-target pic-ng')}${NG}`)}`, 'pic-col')}${caption([
        '隣と道がすべて合う所に置く',
        '道が合わない所には置けない',
        '180度回してもよい'
    ])}</div>`,

    // 壊す・直す：1つでも壊れていると道を置けない
    tools: () => `<div class="pic">${panel(`${row(`${hand(actionId('break', 'pick'))}${arrow}${tools(['pick'])}`)}${row(`${hand(actionId('repair', 'pick'))}${arrow}${tools([])}`)}`, 'pic-col')}${caption([
        '壊すと、道具に赤い斜線',
        `${NG} 1つでも壊れていると道を置けない`,
        '直すカードで元に戻る'
    ])}</div>`,

    // 地図：伏せたゴールを1枚、自分だけ見る
    map: () => `<div class="pic">${panel(`${hand(actionId('map'))}${arrow}${back(`<span class="known gold">${icon('eye')}金</span>`)}`)}${caption([
        '伏せたゴールを1枚、自分だけ見る',
        '見たゴールには印が残る'
    ])}</div>`,

    // ラウンドの終わり：金のゴールに届いたら金鉱掘りの勝ち
    reach: () => `<div class="pic">${panel(`${start()}${path(H)}${path(CROSS)}${path(H)}${gold()}`)}${caption([
        `金に届いたら ${role('digger')} の勝ち`
    ])}</div>`,

    // お邪魔者の勝ち：人数でもらう金塊が変わる
    gold: () => {
        const groups = {};
        Object.entries(SABOTEUR_REWARD).forEach(([n, g]) => { (groups[g] ??= []).push(Number(n)); });
        const lines = Object.entries(groups).sort((a, b) => b[0] - a[0]).map(([g, ns]) => {
            const who = ns.length > 1 ? `${ns[0]}〜${ns[ns.length - 1]}人` : `${ns[0]}人`;
            return `<div class="pic-gold"><span class="pic-note">${who}</span><span class="pic-nuggets">${icon('gold').repeat(Number(g))}</span><b>${g}</b></div>`;
        }).join('');
        return `<div class="pic">${panel(lines, 'pic-col')}${caption([`${role('saboteur')} の勝ちなら`, '1人ずつ、この数の金塊'])}</div>`;
    }
};

// root の中の [data-pic] に図を描く
export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw();
    });
}
