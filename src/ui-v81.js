/* V81 presentation only; V80 warehouse handlers, stock mutations and history share stay in app.js. */
(()=>{
'use strict';
const q=(s,e=document)=>e.querySelector(s), qa=(s,e=document)=>[...e.querySelectorAll(s)];
const svg=(d)=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+d+'</svg>';
const icons={
 home:'<path d="M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z"/>',
 orders:'<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6m-6 4h6m-6 4h4"/>',
 catalog:'<path d="M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 5 9-5M12 12v9"/>',
 chat:'<path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5H4l1.5-4A8.5 8.5 0 1 1 21 11.5z"/><path d="M9 11.5h7"/>',
 more:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>'
};
const el=(tag,cls,label)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(label!==undefined)x.textContent=label;return x};
const btn=(label,cls)=>{const x=el('button',cls,label);x.type='button';return x};
const nativeShow=show,nativeOrders=renderOrders,nativeCatalog=renderCatalog,nativePending=loadPending;
let mode='new',filterUI=null;
const nav=q('.tabbar');nav.setAttribute('aria-label','Разделы склада');
nav.replaceChildren(...[['home','Главная'],['orders','Заявки'],['catalog','Каталог'],['chat','Чат'],['more','Ещё']].map(([id,label])=>{
 const b=btn('',id==='home'?'active':'');b.dataset.tab=id;b.innerHTML=svg(icons[id])+'<span>'+label+'</span>';b.onclick=()=>show(id);return b;
}));
const header=q('.top');const brand=q('#homeBrand');brand.innerHTML='<span class="v81-brand-mark" aria-hidden="true">B</span><strong>BAVARSKI</strong>';
q('.top-action').classList.add('v81-hide-legacy');
const home=q('#home'),menu=q('#home .menu');
const lead=el('div','v81-home-lead');
lead.innerHTML='<span class="v81-kicker">РАБОЧЕЕ ПРОСТРАНСТВО</span><h1>Склад</h1><p>Заявки, товары и смены</p>';
home.prepend(lead);
const queue=btn('', 'v81-home-queue');
queue.innerHTML='<span><strong>Сборка заявок</strong><small>Открой очередь по магазинам</small></span><b aria-hidden="true">›</b>';
queue.onclick=()=>{show('orders');setMode('assembly')};
lead.after(queue);
const vehicle=btn('Газель','v81-home-link');vehicle.innerHTML='<strong>Газель</strong><small>Заправки и замена масла</small><span aria-hidden="true">›</span>';vehicle.onclick=()=>show('vehicle');menu.after(vehicle);
const homeAlert=q('#homeAlerts');if(homeAlert)queue.after(homeAlert);
qa('strong',menu).forEach((n,i)=>n.textContent=['Создать заявку','Приход товара','Каталог товаров','График','Голосовая заявка'][i]||n.textContent);
const homeFooter=q('#home > .panel.tiny');if(homeFooter){homeFooter.classList.add('v81-home-hint');homeFooter.textContent='Рабочие остатки загружаются из общей базы. Подключение и резервные копии находятся в разделе «Ещё».'}
const order=q('#orders'),title=q('.section-title',order),panels=qa(':scope > .panel',order);
const tabs=el('div','v81-order-tabs');tabs.setAttribute('role','group');tabs.setAttribute('aria-label','Режим работы с заявками');
const labels=[['new','Новая'],['assembly','Сборка'],['history','История']];
for(const [id,name] of labels){const b=btn(name);b.dataset.mode=id;b.onclick=()=>setMode(id);tabs.append(b)}
title.after(tabs);
const shopLabel=q('label',panels[0]);const shopWrap=el('div','v81-shop-box');shopLabel.before(shopWrap);shopWrap.append(shopLabel,q('.shop-choices',panels[0]));panels[0].before(shopWrap);
const draft=q('#orderDraft');draft.rows=5;draft.placeholder='Бойлерное св. 4\nПшеничное 2';
q('[onclick="checkOrderDraft()"]',order).textContent='Проверить список';
const instruction=q('#pendingOrders').previousElementSibling;instruction.textContent='Отмечай собранное. Неотмеченные товары останутся в очереди.';
const orderShop=q('#shop');
const draftKey='bavarskiLocalOrderDraftV81';
function keepDraft(){try{if(draft.value.trim())localStorage.setItem(draftKey,JSON.stringify({shop:orderShop.value,text:draft.value}));else localStorage.removeItem(draftKey)}catch{}}
try{const entry=JSON.parse(localStorage.getItem(draftKey)||'null');if(entry&&typeof entry.text==='string'){draft.value=entry.text;if([...orderShop.options].some(o=>o.value===entry.shop))orderShop.value=entry.shop}}catch{}
draft.addEventListener('input',keepDraft);
const oldSelectShop=selectShop, oldClear=clearOrderDraft, oldConfirm=confirmOrderQueue, oldAdd=addProductToOrder;
selectShop=function(...args){const result=oldSelectShop(...args);keepDraft();return result};
clearOrderDraft=function(...args){const result=oldClear(...args);keepDraft();return result};
confirmOrderQueue=function(...args){const result=oldConfirm(...args);keepDraft();if(!draft.value.trim()){setMode('assembly');renderOrders()}return result};
addProductToOrder=function(...args){setMode('new');const result=oldAdd(...args);keepDraft();return result};
q('#home .menu button[onclick="show(\'orders\')"]')?.addEventListener('click',()=>{setMode('new');renderOrders()});
const history=q('#shipmentHistory');
filterUI=el('div','v81-history-filters');
filterUI.innerHTML='<label>Магазин<select aria-label="Фильтр истории по магазину"><option value="">Все магазины</option><option>БАВ 1</option><option>БАВ 2</option><option>БАВ 3</option></select></label><label>Период<select aria-label="Период истории"><option value="0">За всё время</option><option value="7">7 дней</option><option value="30">30 дней</option></select></label>';
history.before(filterUI);
function setMode(next){
 if(!labels.some(([v])=>v===next))return;
 mode=next;title.textContent={new:'Новая заявка',assembly:'Сборка заявок',history:'История отгрузок'}[next];
 panels.forEach((p,i)=>{p.hidden=labels[i][0]!==next});
 if(panels[1].firstElementChild?.matches('b'))panels[1].firstElementChild.hidden=true;
 if(panels[2].firstElementChild?.matches('b'))panels[2].firstElementChild.hidden=true;
 shopWrap.hidden=next==='history';
 qa('button',tabs).forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.mode===next)));
 window.scrollTo(0,0);
}
function applyHistoryFilter(){
 const [shop,period]=qa('select',filterUI).map(s=>s.value);
 let n=0;
 qa('details.shipment-card',history).forEach((card,i)=>{
  const item=db.shipments[i];const showRow=Boolean(item)&&(!shop||item.shop===shop)&&(!Number(period)||Date.now()-Date.parse(item.date)<=Number(period)*86400000);
  card.hidden=!showRow;if(showRow)n++;
 });
 q('.v81-filter-empty',history)?.remove();
 if(!n&&db.shipments.length)history.append(el('div','empty v81-filter-empty','По фильтрам отгрузок нет'));
}
filterUI.addEventListener('change',applyHistoryFilter);
function decorateOrders(){
 const all=db.pending||[], selected=orderShop.value;
 q('[data-mode=assembly]',tabs).textContent=all.length?'Сборка · '+all.length:'Сборка';
 qa('.shop-choice',order).forEach(b=>{
  const n=all.filter(o=>o.shop===b.dataset.shop).length;
  b.textContent=b.dataset.shop+(mode==='assembly'&&n?' · '+n:'');
  b.setAttribute('aria-pressed',String(b.dataset.shop===selected));
 });
 const counts=all.length;
 q('small',queue).textContent=counts?counts+' в очереди · по магазинам':'Очередь пуста · по магазинам';
 for(const item of qa('#pendingOrders .pending-card')){
  const checkbox=qa('input[type=checkbox]',item),done=checkbox.filter(x=>x.checked).length;
  const progress=el('progress','v81-progress');progress.max=Math.max(checkbox.length,1);progress.value=done;progress.setAttribute('aria-label','Собрано '+done+' из '+checkbox.length);
  q(':scope > summary',item).after(progress);
  const primary=q('[onclick^="dispatch("]',item);if(primary){primary.textContent='Отгрузить и списать';const wrap=el('div','v81-dispatch');
    const label=done<checkbox.length?'Неотмеченное останется в очереди.':'Отмечены все позиции.';
    primary.before(wrap);wrap.append(el('div','tiny',label),primary);
    const other=el('details','v81-ellipsis');other.dataset.disclosure=item.dataset.disclosure+':actions';other.append(el('summary',null,'Действия с заявкой'));
    const edit=q('[onclick^="loadPending("]',item),remove=q('[onclick^="deletePending("]',item);
    const holder=el('div','v81-actions-row');if(edit)holder.append(edit);if(remove)holder.append(remove);other.append(holder);wrap.after(other);
  }
  for(const row of qa('.pending-product-line',item)){
   const text=q('.tiny',row); if(text&&/—/.test(text.textContent))text.textContent='Остаток не загружен';
  }
 }
 for(const entry of qa('.shipment-card',history)){
  const actions=q('.history-actions',entry); const del=actions&&q('.danger',actions);
  if(del){const m=el('details','v81-ellipsis');m.dataset.disclosure='shipment:'+entry.dataset.shipmentId+':actions';m.append(el('summary',null,'Действия с записью'));
   const id=entry.dataset.shipmentId;
   if(canAddShipmentGalleryPhoto(id)){
    const add=el('button','btn small secondary',shipmentGalleryBusy.has(id)?'Загрузка фото…':'📷 Добавить фото из галереи');add.type='button';add.disabled=shipmentGalleryBusy.has(id);add.onclick=()=>openShipmentGallery(id);m.append(add);
   }
   m.append(del);actions.after(m);
  }
  const photo=actions&&q('[onclick^="viewShipmentPhotos("]',actions);
  if(photo){const flag=el('span','v81-photo-count',photo.textContent.trim());flag.title='Файлы могут быть доступны только на устройстве, где сделаны';q('summary',entry).insertBefore(flag,q('.history-toggle',entry));}
 }
 applyHistoryFilter();
}
renderOrders=function(...args){const result=nativeOrders(...args);decorateOrders();return result};
loadPending=function(...args){const result=nativePending(...args);setMode('new');keepDraft();renderOrders();return result};
const origSetMode=setMode;
for(const modeBtn of qa('button',tabs))modeBtn.onclick=()=>{origSetMode(modeBtn.dataset.mode);renderOrders()};

const catalog=q('#catalog'),search=q('#catalogSearch');
const tally=el('p','v81-tally'); search.after(tally); tally.setAttribute('role','status');
search.setAttribute('aria-label','Найти товар');search.type='search';
function decorateCatalog(){
 const query=search.value.trim();
 tally.textContent=query?'Найдено: '+qa('.catalog-product',catalog).length:'Товаров в каталоге: '+db.products.length;
 for(const row of qa('.catalog-product',catalog)){
  const id=row.dataset.productId;const name=q('.catalog-product-info b',row)?.textContent||'Товар';
  row.setAttribute('aria-label','Открыть товар: '+name);
  if(q('.catalog-stock-value.unknown',row))q('.catalog-stock-value.unknown',row).innerHTML='<small>Не загружен</small>';
 }
}
renderCatalog=function(...args){const result=nativeCatalog(...args);decorateCatalog();return result};

const chatActions=q('.chat-head-actions');const opts=el('details','v81-ellipsis v81-chat-options');
if(chatActions){chatActions.before(opts);opts.append(el('summary',null,'Настройки чата'),chatActions);}
const nativeChatRender=chatRenderMessages;
chatRenderMessages=function(...args){
 const ret=nativeChatRender(...args);
 for(const tools of qa('#chatMessages .chat-message-tools')){
  const d=el('details','v81-message-menu');const sum=el('summary',null,'⋯');sum.setAttribute('aria-label','Действия с сообщением');
  tools.before(d);d.append(sum,tools);d.dataset.disclosure='chat:'+tools.closest('.chat-message').dataset.messageId;
 }
 return ret;
};
const searchRow=q('.chat-tools-row');
if(searchRow){const d=el('details','v81-ellipsis v81-chat-search');d.append(el('summary',null,'Поиск в переписке'));searchRow.before(d);d.append(searchRow)}
const login=q('#chatLogin');const need=el('div','v81-login-guide');
need.innerHTML='<strong>1 · Общая база</strong><p>Для чата нужно подключение к складу.</p><button class="btn secondary" type="button">Открыть подключение</button><strong>2 · Личный вход</strong>';
login.prepend(need);q('button',need).onclick=()=>{show('more');const field=q('#cloudPin');if(field)field.scrollIntoView({block:'center'});};
for(const [selector,label] of [['#chatLoginName','Имя сотрудника'],['#chatLoginPin','Личный PIN, шесть цифр'],['#chatMessageInput','Сообщение'],['#chatSearchInput','Поиск по переписке'],['#orderDraft','Список товаров']])q(selector)?.setAttribute('aria-label',label);
q('[onclick="chatSend()"]')?.setAttribute('aria-label','Отправить сообщение');
show=function(id,...args){
 const ret=nativeShow(id,...args);brand.classList.remove('hidden');
 const tabId=({voice:'orders',incoming:'home',vehicle:'more',schedule:'more',analytics:'more',dashboardSettings:'more',globalSearch:'more',service:'more'})[id]||id;
 qa('button[data-tab]',nav).forEach(b=>{const on=b.dataset.tab===tabId;b.classList.toggle('active',on);b.toggleAttribute('aria-current',on);if(on)b.setAttribute('aria-current','page')});
 document.body.dataset.activeScreen=id;
 if(id==='orders')setMode(mode);
 else window.scrollTo(0,0);
 return ret;
};
setMode(mode);
decorateOrders();decorateCatalog();show('home');
})();
