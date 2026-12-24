/**
 * 品・客の絵（SVG の文字列）と、タイトルの絵。品は形と名前で見分ける
 */

const svg = (body) => `<svg viewBox="0 0 100 100" aria-hidden="true">${body}</svg>`;
const line = 'stroke="#3a2412" stroke-width="3" stroke-linejoin="round"';

export const DISH_ART = {
    rice: svg(`<path d="M14 52q4-34 36-34t36 34z" fill="#fff" ${line}/><path d="M10 52h80q-4 30-30 34H40Q14 82 10 52z" fill="#3f6db0" ${line}/>`),
    soup: svg(`<path d="M12 48h76q-4 34-30 38H42Q16 82 12 48z" fill="#7a2f23" ${line}/><ellipse cx="50" cy="48" rx="38" ry="12" fill="#c98a3d" ${line}/><path d="M38 34q-8-10 0-20M58 34q-8-10 0-20" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round"/>`),
    fish: svg(`<path d="M8 50q24-30 56-8l26-18-6 26 6 26-26-18Q32 80 8 50z" fill="#8fa9b8" ${line}/><circle cx="26" cy="44" r="4" fill="#1b120a"/><path d="M42 36l-8 28M54 40l-8 24" stroke="#3a2412" stroke-width="4"/>`),
    egg: svg(`<rect x="10" y="32" width="80" height="42" rx="10" fill="#ffd34d" ${line}/><path d="M32 34q10 18 0 38M54 34q10 18 0 38M74 34q8 18 0 38" fill="none" stroke="#c98a1a" stroke-width="4"/>`),
    pickle: svg(`<ellipse cx="50" cy="72" rx="42" ry="14" fill="#e9e4d8" ${line}/><circle cx="34" cy="56" r="17" fill="#8fbf5a" ${line}/><circle cx="64" cy="58" r="17" fill="#e86a7c" ${line}/><circle cx="50" cy="38" r="15" fill="#f2d25c" ${line}/>`),
    tea: svg(`<path d="M28 26h44l-6 60H34z" fill="#4f8a5b" ${line}/><ellipse cx="50" cy="26" rx="22" ry="8" fill="#b9d46a" ${line}/><path d="M34 50h32" stroke="#fff" stroke-width="5"/>`)
};

const SKIN = ['#f2c9a0', '#d9a577', '#f6d7b8', '#b9835a'];
const HAIR = ['<path d="M18 46q2-34 32-34t32 34q-30-22-64 0z" fill="#2b1a10"/>', '<path d="M16 60V42q4-30 34-30t34 30v18l-12-28q-20 10-44 0z" fill="#6b3b1d"/>', '<circle cx="50" cy="12" r="10" fill="#444"/><path d="M20 40q6-24 30-24t30 24q-30-14-60 0z" fill="#444"/>', '<path d="M22 36q4-20 28-20t28 20z" fill="#23345e"/><rect x="16" y="34" width="68" height="7" rx="3" fill="#23345e"/>'];
const MOUTH = { wait: 'M40 68h20', hurry: 'M40 72q10-9 20 0', happy: 'M36 64q14 16 28 0', angry: 'M38 74q12-12 24 0' };

export function faceArt(face, mood) {
    const brows = mood === 'angry' ? '<path d="M30 40l14 6M70 40l-14 6" stroke="#3a2412" stroke-width="4" stroke-linecap="round"/>' : '';
    const sweat = mood === 'hurry' ? '<path d="M86 34q10 16 0 18t0-18z" fill="#7fc4ff"/>' : '';
    return svg(`<circle cx="50" cy="52" r="34" fill="${SKIN[face % 4]}" ${line}/>${HAIR[face % 4]}<circle cx="38" cy="52" r="4" fill="#1b120a"/><circle cx="62" cy="52" r="4" fill="#1b120a"/>${brows}${sweat}<path d="${MOUTH[mood]}" fill="none" stroke="#3a2412" stroke-width="4" stroke-linecap="round"/>`);
}

export function drawTitle(ctx, w, h) {
    ctx.fillStyle = '#4a2a1a';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#f3d9a4';
    ctx.fillRect(14, 16, w - 28, 8);
    for (let i = 0; i < 4; i++) {
        ctx.fillStyle = '#23345e';
        ctx.fillRect(24 + i * 50, 24, 44, 50);
        ctx.fillStyle = '#f6f1e4';
        ctx.beginPath();
        ctx.arc(46 + i * 50, 48, 9, 0, Math.PI * 2);
        ctx.fill();
    }
    ctx.fillStyle = '#9a6a3c';
    ctx.fillRect(0, 112, w, h - 112);
    const bowl = (x, top, body) => {
        ctx.fillStyle = top;
        ctx.beginPath();
        ctx.arc(x, 108, 24, Math.PI, 0);
        ctx.fill();
        ctx.fillStyle = body;
        ctx.beginPath();
        ctx.moveTo(x - 28, 108);
        ctx.quadraticCurveTo(x - 22, 140, x, 140);
        ctx.quadraticCurveTo(x + 22, 140, x + 28, 108);
        ctx.fill();
    };
    bowl(60, '#fff', '#3f6db0');
    bowl(120, '#ffd34d', '#f6f1e4');
    bowl(180, '#c98a3d', '#c0462f');
}
