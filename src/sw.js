const CACHE='bavarski-pwa-v88-photo-reliability';
const FILES=['./','./index.html','./app.js?v=88','./stock-image-v81.js?v=82','./ui-v81.js?v=82','./ui-v81.css?v=82','./extras-v81.js?v=82','./extras-v81.css?v=82','./polish-v82.js?v=82','./polish-v82.css?v=87','./manifest.webmanifest','./icon.svg', './sounds/chat-in.mp3','./sounds/chat-out.mp3','./sounds/ui-click.mp3','./sounds/ui-success.mp3','./sounds/ui-confirm.mp3','./sounds/ui-error.mp3','./sounds/camera.mp3','./sounds/order-dispatch-v82.mp3'];
self.addEventListener('install',event=>event.waitUntil((async()=>{const cache=await caches.open(CACHE);await cache.addAll(FILES);await self.skipWaiting()})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{const keys=await caches.keys();await Promise.all(keys.filter(key=>key!==CACHE).map(key=>caches.delete(key)));await self.clients.claim()})()));
self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET')return;
  const url=new URL(event.request.url);
  if(url.origin!==self.location.origin)return;
  const isAppFile=url.pathname.endsWith('/')||url.pathname.endsWith('/index.html')||url.pathname.endsWith('/app.js')||url.pathname.endsWith('/sw.js');
  if(isAppFile){event.respondWith((async()=>{try{const response=await fetch(event.request,{cache:'no-store'});if(response&&response.ok){const cache=await caches.open(CACHE);await cache.put(event.request,response.clone())}return response}catch(error){const cached=await caches.match(event.request);return cached||caches.match('./index.html')}})());return}
  event.respondWith(caches.match(event.request).then(cached=>cached||fetch(event.request).then(response=>{if(response&&response.ok){const copy=response.clone();caches.open(CACHE).then(cache=>cache.put(event.request,copy))}return response}).catch(()=>caches.match('./index.html'))));
});
self.addEventListener('push',event=>{
  let data={title:'BAVARSKI · Чат сотрудников',body:'Новое сообщение',url:'/'};
  try{if(event.data)data={...data,...event.data.json()}}catch(e){}
  event.waitUntil((async()=>{
    const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    const visible=windows.filter(client=>{try{return new URL(client.url).origin===self.location.origin&&client.visibilityState==='visible'}catch(e){return false}});
    let chatIsOpen=false;
    for(const client of visible){
      try{
        const channel=new MessageChannel();
        const answer=new Promise(resolve=>{const timer=setTimeout(()=>resolve(false),1000);channel.port1.onmessage=message=>{clearTimeout(timer);resolve(message.data?.chatOpen===true)};});
        client.postMessage({type:'BAVARSKI_PUSH_CHECK_CHAT'},[channel.port2]);
        if(await answer){chatIsOpen=true;break;}
      }catch(e){}
    }
    if(chatIsOpen)return;
    await self.registration.showNotification(data.title,{body:data.body,tag:data.tag||'bavarski-chat',data:{url:data.url||'/'},icon:'./icon.svg',badge:'./icon.svg'});
  })());
});
self.addEventListener('notificationclick',event=>{event.notification.close();const target=new URL(event.notification.data?.url||'/',self.location.origin).href;event.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(list=>{for(const client of list){if(new URL(client.url).origin===self.location.origin){client.focus();client.postMessage({type:'BAVARSKI_OPEN_CHAT'});return}}return self.clients.openWindow(target)}))});
