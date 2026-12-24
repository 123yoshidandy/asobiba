/**
 * 遊び方の図：画面と同じ印（穴・旗・ゴール・玉）と、引き方
 *   場面：marks（盤の印）・drag（指の動かし方）
 */

const hole = '<svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="17" fill="#fff4dc"/><circle cx="20" cy="20" r="14" fill="#1c120a"/></svg>';
const flag = (color) => `<svg viewBox="0 0 40 40"><path d="M13 35V6" stroke="#fff4dc" stroke-width="3"/><path d="M14 6l18 7-18 8z" fill="${color}"/></svg>`;
const goal = '<svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="18" fill="#2f7d4f"/><path d="M15 31V9" stroke="#2b1c12" stroke-width="3"/><path d="M16 9l15 6-15 7z" fill="#fff"/></svg>';
const ball = '<svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="12" fill="#8d99a6"/><circle cx="16" cy="16" r="4" fill="#fff"/></svg>';
const drag = '<svg viewBox="0 0 120 56"><circle cx="30" cy="28" r="12" fill="none" stroke="#fff4dc" stroke-width="3"/><path d="M44 28h52m-14-12 14 12-14 12" fill="none" stroke="#ffcf6a" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg>';

const MARKS = [[ball, '玉'], [hole, '穴'], [flag('#c23b3b'), '途中の旗'], [goal, 'ゴール']];

export const SCENES = {
    marks: () => `<span class="pic-panel" role="img" aria-label="${MARKS.map(([, name]) => name).join('、')}">${MARKS.map(([svg, name]) => `<span class="pic-mark"><span class="pic-art">${svg}</span><small>${name}</small></span>`).join('')}</span>`
        + '<span class="pic-cap">穴に落ちると、最後に通った旗（なければ、はじめ）からやり直します。</span>',
    drag: () => `<span class="pic-panel" role="img" aria-label="右へ引くと、盤が右に傾いて、玉が右へ転がる">${drag}</span>`
        + '<span class="pic-cap">右へ引くと右へ転がります。指を離すと盤は平らに戻りますが、玉は少し進んで止まります。</span>'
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
