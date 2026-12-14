// Usage: node renderer/clip-push.mjs <글번호>
// 폰 푸시 알림(ntfy 무료 앱). 사용자가 ntfy 앱에서 아래 주제를 구독하면 알림이 온다. 알림을 누르면 클립 올리기 페이지가 열린다.
import fs from 'node:fs/promises';
const TOPIC = process.env.NTFY_TOPIC || 'kimdaeri-clip-b539095bbd';
const id = process.argv[2];
const clip = JSON.parse(await fs.readFile(`docs/p/${id}/clip.json`, 'utf8'));
const page = `https://a01022733087-oss.github.io/kimdaeri-sns/clip/${id}.html`;
const res = await fetch('https://ntfy.sh/', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ topic: TOPIC, title: '📱 클립 올릴 차례', message: clip.blogTitle + '\n누르면 영상 저장·문구 복사 화면이 열려요', click: page, tags: ['movie_camera'] }),
});
console.log(`[clip-push] ${id} → ntfy ${res.status}`);
if (!res.ok) process.exit(1);
