// 수의계산기 서비스 워커 — 오프라인 사용 + 약한 신호 대응
// 동작: 최신 파일을 먼저 시도 → 3초 안에 응답 없으면 저장된 버전으로 즉시 열기
//       (늦게 도착한 최신 파일은 뒤에서 저장 → 다음 실행 때 반영)
const CACHE = 'vetcalc-v10';
const TIMEOUT_MS = 3000;
const APP_SHELL = [
  './',
  './index.html',
  './cpr.html',
  './desktop.html',
  './anti.html',
  './onco.html',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
  './fgs/ear0.webp',
  './fgs/ear1.webp',
  './fgs/ear2.webp',
  './fgs/eye0.webp',
  './fgs/eye1.webp',
  './fgs/eye2.webp',
  './fgs/muzzle0.webp',
  './fgs/muzzle1.webp',
  './fgs/muzzle2.webp',
  './fgs/whisker0.webp',
  './fgs/whisker1.webp',
  './fgs/whisker2.webp',
  './fgs/head0.webp',
  './fgs/head1.webp',
  './fgs/head2.webp'
];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // 파일 하나가 없어도 나머지는 저장되도록 하나씩 저장
    await Promise.all(APP_SHELL.map((u) => cache.add(u).catch(() => {})));
    self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    // 새 저장본이 제대로 만들어졌을 때만 옛 저장본 삭제 (업데이트 중 실패해도 앱이 사라지지 않게)
    const ok = await (await caches.open(CACHE)).match('./index.html');
    if (ok) {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;

  // 네트워크 요청 (성공 시 저장)
  const network = (async () => {
    const res = await fetch(e.request);
    if (res && (res.ok || res.type === 'opaque')) {
      const cache = await caches.open(CACHE);
      await cache.put(e.request, res.clone());
    }
    return res;
  })();
  // 늦게 도착해도 저장은 끝까지 완료
  e.waitUntil(network.catch(() => {}));

  e.respondWith((async () => {
    // 모든 저장본(옛 버전 포함)에서 찾기
    const cached = (await caches.match(e.request, { ignoreSearch: true })) ||
                   (e.request.mode === 'navigate' ? await caches.match('./index.html') : undefined);

    // 저장본이 없으면 (첫 실행) 네트워크를 끝까지 기다림
    if (!cached) return network;

    // 저장본이 있으면: 3초 경쟁 → 먼저 오는 쪽 사용
    // 서버가 오류(404·500 등)를 돌려주면 실패로 보고 저장본 사용 (GitHub 장애·파일 누락 대비)
    const goodNetwork = network.then((res) =>
      (res && (res.ok || res.type === 'opaque')) ? res : Promise.reject(new Error('bad status')));
    const timeout = new Promise((resolve) => setTimeout(() => resolve('timeout'), TIMEOUT_MS));
    try {
      const winner = await Promise.race([goodNetwork, timeout]);
      return winner === 'timeout' ? cached : winner;
    } catch (_) {
      return cached; // 오프라인 / 서버 오류
    }
  })());
});
