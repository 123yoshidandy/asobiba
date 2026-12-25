/** 絵（すべて自作の SVG） */
const cannon = (x, y, color, dir) => `<path d="M${x} ${y - 7}l${dir * 16} -14" stroke="#22262e" stroke-width="6" stroke-linecap="round"/><path d="M${x - 12} ${y}a12 12 0 0 1 24 0z" fill="${color}"/><rect x="${x - 15}" y="${y}" width="30" height="6" rx="2" fill="${color}"/>`;

const scene = (width, extra) => `<svg viewBox="0 0 240 160" width="${width}" role="img" aria-label="丘をはさんだ2つの砲台">
<rect width="240" height="160" rx="12" fill="#3c6ea8"/>
<path d="M0 126H52C80 126 92 66 122 66S160 118 188 118H240V160H0Z" fill="#7a5b34"/>
<path d="M0 126H52C80 126 92 66 122 66S160 118 188 118H240" fill="none" stroke="#69b34c" stroke-width="6"/>
${cannon(28, 118, '#ff6b5e', 1)}${cannon(212, 110, '#4aa8ff', -1)}${extra}</svg>`;

const arc = '<path d="M46 96Q108 -22 204 100" fill="none" stroke="#fff" stroke-width="3" stroke-dasharray="6 7"/>';

export const titleArt = () => scene(210, `${arc}<circle cx="140" cy="30" r="7" fill="#16181d"/>`);

export const helpPicture = () => scene(230, `${arc}<circle cx="204" cy="103" r="17" fill="#ffaa3c" opacity=".85"/>`);
