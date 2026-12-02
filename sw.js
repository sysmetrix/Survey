// 서비스 종료(2026-12-02): 설문 분석 · 평가 도구는 운영을 종료했습니다.
// 이 워커는 남아 있는 사전 캐시를 모두 지우고 스스로 등록을 해제합니다.
// 예전 워커가 캐시에서 꺼내 주던 앱 화면 대신 네트워크의 종료 안내(index.html)가 보이게 하는 것이 목적입니다.
// 기기에 저장된 작업 내역(IndexedDB)은 건드리지 않습니다.

self.addEventListener("install", event => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.map(key => caches.delete(key)));
    try { await self.registration.unregister(); } catch (err) { /* 등록 해제가 거부되면 캐시만 지운 채 둔다 */ }
    const windows = await self.clients.matchAll({ type: "window" });
    for (const client of windows) {
      try { await client.navigate(client.url); } catch (err) { /* 새로 고칠 수 없는 화면은 그대로 둔다 */ }
    }
  })());
});

// 캐시를 거치지 않고 항상 네트워크로 (종료 안내가 곧바로 보이도록)
self.addEventListener("fetch", () => { /* respondWith 없음 = 브라우저 기본 네트워크 처리 */ });
