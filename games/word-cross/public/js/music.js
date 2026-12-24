// 音（BGM は sound/bgm.js、共通の効果音は sound/effects.js、再生エンジンは packages/sound の写しの sound/engine.mjs）
// 最初のタップ・クリックのあとに鳴り始める。.sound-toggle のボタン1つで BGM と効果音をまとめて ON/OFF し、localStorage に保存する
import Sound from './sound/engine.mjs';
import './sound/effects.js';
import './sound/bgm.js';

export const music = Sound.createPlayer({ library: 'word-cross', storageKey: 'word-cross.sound' });
music.setup();
music.playBgm('main');

Sound.bindToggle(music);
