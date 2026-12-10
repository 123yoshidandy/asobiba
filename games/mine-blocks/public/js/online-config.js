/**
 * オンライン対戦の接続先
 * GAME はフォルダ名。配備先の URL は、サイトの直下の online-url.js に1か所だけ書く（node scripts/set-online-url.mjs <wss://...>）
 * 空のあいだは、公開したページでは「オンライン対戦」を出さない（手元では npm run dev:online のサーバーにつなぐ）
 */

const GAME = 'mine-blocks';

// ?server= で接続先を変えられる。どの接続先にも ?game=mine-blocks を付ける。つなぐ先がなければ null
// ほかのゲームの resolveOnlineServerUrl（netplay-lobby.js）と同じ決め方。このゲームは普通の <script> で読むので import できず、
// window.NetplayClient の resolveServerUrl に ?game= を足す
// 配備先は、index.html が先に読む ../online-url.js（globalThis.DEPLOYED_SERVER_URL）。手元（localhost）では読まないので未定義になる
function getServerUrl() {
    const url = NetplayClient.resolveServerUrl({ deployed: globalThis.DEPLOYED_SERVER_URL ?? '' });
    if (!url) return null;
    const parsed = new URL(url);
    if (!parsed.searchParams.has('game')) parsed.searchParams.set('game', GAME);
    return parsed.toString();
}
