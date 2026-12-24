/**
 * 遊び方の図：画面と同じ印（自分・敵・線）と、囲み方
 *   場面：claim（囲み方）・marks（盤の印）
 */

const LAND = '#2f8f7f';
const SEA = '#101b33';
const LINE = '#ffd166';

const player = '<svg viewBox="0 0 40 40"><rect x="8" y="8" width="24" height="24" fill="#1c2b4f" stroke="#fff" stroke-width="4"/><rect x="16" y="16" width="8" height="8" fill="#ffd166"/></svg>';
const ball = '<svg viewBox="0 0 40 40"><path d="M20 3v34M3 20h34" stroke="#ff6b6b" stroke-width="4"/><circle cx="20" cy="20" r="11" fill="#ff6b6b"/></svg>';
const walker = '<svg viewBox="0 0 40 40"><path d="M20 4l16 16-16 16L4 20z" fill="#c58bff" stroke="#2a0f45" stroke-width="3"/></svg>';
const line = `<svg viewBox="0 0 40 40"><path d="M3 20h34" stroke="${LINE}" stroke-width="8" stroke-dasharray="7 3"/></svg>`;

const claim = `<svg viewBox="0 0 160 90"><rect width="160" height="90" fill="${LAND}"/><rect x="14" y="12" width="132" height="66" fill="${SEA}"/>`
    + `<path d="M50 78V42h56v36" fill="none" stroke="${LINE}" stroke-width="6" stroke-dasharray="8 3"/>`
    + '<circle cx="124" cy="28" r="6" fill="#ff6b6b"/><rect x="100" y="70" width="12" height="12" fill="#1c2b4f" stroke="#fff" stroke-width="2.5"/></svg>';

const MARKS = [[player, '自分'], [line, '引いた線'], [ball, '敵'], [walker, '陸を回る敵']];

export const SCENES = {
    claim: () => `<span class="pic-panel" role="img" aria-label="自分の土地から空き地へ出て、ぐるりと回って土地へ戻る">${claim}</span>`
        + '<span class="pic-cap">土地へ戻ると、線の内側（敵がいない側）が自分の土地になります。</span>',
    marks: () => `<span class="pic-panel" role="img" aria-label="${MARKS.map(([, name]) => name).join('、')}">${MARKS.map(([svg, name]) => `<span class="pic-mark"><span class="pic-art">${svg}</span><small>${name}</small></span>`).join('')}</span>`
        + '<span class="pic-cap">敵が引いている途中の線か自分に触れると、ミスです。</span>'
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
