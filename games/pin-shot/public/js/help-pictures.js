/**
 * 遊び方の図：画面と同じ印（的・ふつうのピン・玉）と、狙い方
 *   場面：marks（盤の印）・aim（狙い方）
 */

const star = (cx, cy, r) => Array.from({ length: 10 }, (_, i) => {
    const a = -Math.PI / 2 + i * Math.PI / 5;
    const d = i % 2 ? r * 0.45 : r;
    return `${(cx + Math.cos(a) * d).toFixed(1)},${(cy + Math.sin(a) * d).toFixed(1)}`;
}).join(' ');

const target = `<svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="16" fill="#ff9f2e"/><polygon points="${star(20, 20, 12)}" fill="#3a1c00"/></svg>`;
const peg = '<svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="16" fill="#6fb7ff"/><circle cx="15" cy="15" r="4" fill="#fff"/></svg>';
const ball = '<svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="11" fill="#f4f6ff"/></svg>';

const aim = '<svg viewBox="0 0 160 90"><rect width="160" height="90" fill="#141a3a"/><circle cx="80" cy="10" r="8" fill="#59619a"/>'
    + '<path d="M86 17Q112 34 126 62" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-dasharray="1 8"/>'
    + `<circle cx="132" cy="72" r="10" fill="#ff9f2e"/><polygon points="${star(132, 72, 7)}" fill="#3a1c00"/>`
    + '<circle cx="54" cy="56" r="9" fill="#6fb7ff"/><circle cx="30" cy="76" r="9" fill="#6fb7ff"/></svg>';

const MARKS = [[target, '的'], [peg, 'ピン'], [ball, '玉']];

export const SCENES = {
    marks: () => `<span class="pic-panel" role="img" aria-label="${MARKS.map(([, name]) => name).join('、')}">${MARKS.map(([svg, name]) => `<span class="pic-mark"><span class="pic-art">${svg}</span><small>${name}</small></span>`).join('')}</span>`
        + '<span class="pic-cap">橙に星の印が的です。青いピンは消さなくてもかまいません。</span>',
    aim: () => `<span class="pic-panel" role="img" aria-label="上の発射台から、点線の向きに玉が飛ぶ">${aim}</span>`
        + '<span class="pic-cap">点線は、はじめの道すじです。当たったあとの跳ね返りは、自分で読みます（やさしいは少し先も見えます）。</span>'
};

export const SCENE_NAMES = Object.keys(SCENES);

export const sceneHtml = (name) => SCENES[name]();

export function renderHelpPictures(root) {
    for (const el of root.querySelectorAll('[data-pic]')) {
        const name = el.dataset.pic;
        if (!SCENES[name]) continue;
        el.classList.add('pic');
        el.innerHTML = sceneHtml(name);
    }
}
