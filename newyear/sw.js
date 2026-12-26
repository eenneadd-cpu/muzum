/* MUZUM offline catalogue – same-origin only, network first. */
const CACHE='muzum-newyear-pwa-v3', PREFIX='muzum-newyear-pwa-';
const SCOPE=new URL(self.registration.scope);
const HOME=new URL('./',SCOPE).href;
const ASSETS=['cover-family-2027.jpg','manifest.webmanifest','icon-180.png','icon-192.png','icon-512.png','culture-seed.js','culture.js'].map(x=>new URL(x,SCOPE).href);
self.addEventListener('install',event=>{
  event.waitUntil((async()=>{
    const cache=await caches.open(CACHE);
    await cache.addAll([HOME,...ASSETS].map(url=>new Request(url,{cache:'reload'})));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    for(const key of await caches.keys())if(key.startsWith(PREFIX)&&key!==CACHE)await caches.delete(key);
    await self.clients.claim();
  })());
});
async function page(request){
  const cache=await caches.open(CACHE);
  try{
    const response=await fetch(request,{cache:'no-cache'});
    if(response.ok&&response.headers.get('content-type')?.includes('text/html')&&new URL(response.url||request.url).origin===SCOPE.origin){
      try{await cache.put(HOME,response.clone())}catch{}
      return response;
    }
    const saved=await cache.match(HOME);
    return saved||response;
  }catch{
    const saved=await cache.match(HOME);
    return saved||new Response('MUZUM: откройте гид при подключении к интернету.',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}});
  }
}
async function asset(request,key){
  const cache=await caches.open(CACHE);
  try{
    const response=await fetch(request);
    if(response.ok){try{await cache.put(key,response.clone())}catch{};return response}
    return (await cache.match(key))||response;
  }catch(error){const saved=await cache.match(key);if(saved)return saved;throw error}
}
self.addEventListener('fetch',event=>{
  const request=event.request;
  if(request.method!=='GET')return;
  const url=new URL(request.url);
  if(url.origin!==SCOPE.origin)return; // Never intercept Yandex Maps or other third parties.
  if(request.mode==='navigate'&&(url.pathname===SCOPE.pathname||url.pathname===SCOPE.pathname+'index.html')){
    event.respondWith(page(request));return;
  }
  url.search='';url.hash='';
  if(ASSETS.includes(url.href))event.respondWith(asset(request,url.href));
});
