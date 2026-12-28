// オフラインでも開けるようにする service worker
// 中身は packages/pwa の js/sw-core.js（同期した写し）。ここには、このゲームのキャッシュの名前と、先に読むファイルの一覧だけを書く
// キャッシュの名前は、直すたびに変えない（変えると、前の版が入れた分が消えて、かえってオフラインに弱くなる）
const CACHE = 'mine-blocks-v1';
const PRECACHE = [
    './', 'index.html', 'manifest.webmanifest', 'favicon.svg', 'favicon.png', 'apple-touch-icon.png', 'icon-192.png',
    'icon-512.png', 'icon-maskable-512.png', 'css/style.css', 'js/asobiba-logo.svg', 'js/assist.js', 'js/block.js',
    'js/board.js', 'js/challenge.js', 'js/effects.js', 'js/feedback.js', 'js/game-state.js', 'js/help-pictures.js',
    'js/hint.js', 'js/interaction.js', 'js/main.js', 'js/motion-init.js', 'js/motion/motion.js', 'js/music.js',
    'js/netplay/netplay-client.js', 'js/netplay/netplay-client.mjs', 'js/netplay/netplay-lobby.js',
    'js/netplay/user-stats.js', 'js/online-config.js', 'js/online.js', 'js/piece-shape.js', 'js/pwa.js', 'js/pwa.mjs',
    'js/pause.js', 'js/random.js', 'js/resume.js', 'js/solution.js', 'js/sound/bgm.js', 'js/sound/effects.js', 'js/sound/engine.js',
    'js/sound/engine.mjs', 'js/stats.js', 'js/surrender.js', 'js/sw-core.js', 'js/timeattack.js', 'js/top.js',
    'js/ui.js'
];
importScripts('js/sw-core.js');
