/**
 * タイトルの絵（SVG）：台の上のパックとマレット
 */
export function titleArt() {
    return `<svg viewBox="0 0 220 120" role="img" aria-label="" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="ice" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d7eeff"/><stop offset="1" stop-color="#a9d3f3"/></linearGradient>
    <radialGradient id="mo" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#fff"/><stop offset=".4" stop-color="#ff8a5c"/><stop offset="1" stop-color="#c24a2c"/></radialGradient>
    <radialGradient id="mb" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#fff"/><stop offset=".4" stop-color="#2fa7ff"/><stop offset="1" stop-color="#1670b8"/></radialGradient>
  </defs>
  <rect x="6" y="8" width="208" height="104" rx="22" fill="#e8f1fb"/>
  <rect x="12" y="14" width="196" height="92" rx="16" fill="url(#ice)"/>
  <path d="M110 14v92" stroke="#4f8fcf" stroke-width="2" opacity=".55"/>
  <circle cx="110" cy="60" r="20" fill="none" stroke="#4f8fcf" stroke-width="2" opacity=".55"/>
  <rect x="12" y="44" width="5" height="32" fill="#16314f"/><rect x="203" y="44" width="5" height="32" fill="#16314f"/>
  <path d="M78 74 L128 52" stroke="#fff" stroke-width="3" stroke-dasharray="3 5" opacity=".8"/>
  <circle cx="58" cy="84" r="17" fill="url(#mo)"/><circle cx="58" cy="84" r="9" fill="none" stroke="#c24a2c" stroke-width="2"/>
  <circle cx="160" cy="38" r="17" fill="url(#mb)"/><circle cx="160" cy="38" r="9" fill="none" stroke="#1670b8" stroke-width="2"/>
  <circle cx="108" cy="62" r="10" fill="#1c2430"/><circle cx="108" cy="62" r="6" fill="none" stroke="#8fb6dd" stroke-width="1.5"/>
</svg>`;
}
