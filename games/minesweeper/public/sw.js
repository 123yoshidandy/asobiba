// オフラインでも開けるようにする service worker
// 中身は packages/pwa の js/sw-core.js（同期した写し）。ここには、このゲームのキャッシュの名前と、先に読むファイルの一覧だけを書く
// キャッシュの名前は、直すたびに変えない（変えると、前の版が入れた分が消えて、かえってオフラインに弱くなる）
const CACHE = 'minesweeper-v1';
const PRECACHE = [
    './', 'index.html', 'manifest.webmanifest', 'favicon.svg', 'favicon.png', 'apple-touch-icon.png', 'icon-192.png',
    'icon-512.png', 'icon-maskable-512.png', 'css/style.css', 'js/art.js', 'js/asobiba-logo.svg', 'js/daily.js',
    'js/duel-cpu.js', 'js/duel-ui.js', 'js/duel.js', 'js/game.js', 'js/help-pictures.js', 'js/help-tabs/help-tabs.js',
    'js/hint.js', 'js/main.js', 'js/motion/motion.js', 'js/music.js', 'js/netplay/netplay-client.js',
    'js/netplay/netplay-client.mjs', 'js/netplay/netplay-lobby.js', 'js/netplay/user-stats.js', 'js/online-config.js',
    'js/online.js', 'js/path.js', 'js/pwa.js', 'js/pwa.mjs', 'js/race-adapter.js', 'js/random.js',
    'js/solo-race/solo-race-definition.js', 'js/solo-race/solo-race-screen.js', 'js/solo-race/solo-race.js',
    'js/solver.js', 'js/sound/bgm.js', 'js/sound/effects.js', 'js/sound/engine.js', 'js/sound/engine.mjs',
    'js/stats.js', 'js/storage.js', 'js/sw-core.js', 'js/ui.js', 'js/vibrate.js'
];
importScripts('js/sw-core.js');
