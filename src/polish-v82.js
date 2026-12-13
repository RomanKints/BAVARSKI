/* V82: warehouse presentation and stable disclosure state. No backend changes. */
(()=>{
'use strict';
const q=(s,e=document)=>e.querySelector(s), qa=(s,e=document)=>[...e.querySelectorAll(s)];
const el=(tag,c,txt)=>{const n=document.createElement(tag);if(c)n.className=c;if(txt!==undefined)n.textContent=txt;return n};
const icon=(name)=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+({
 add:'<path d="M12 5v14M5 12h14"/>',search:'<circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5 5"/>',
 box:'<path d="M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 5 9-5M12 12v9"/>',
 share:'<path d="M12 15V3m-4 4 4-4 4 4M5 12v8h14v-8"/>',
 check:'<path d="m5 13 4 4L19 7"/>',gear:'<circle cx="12" cy="12" r="4"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2"/>',
 history:'<path d="M3 12a9 9 0 1 1 2.6 6.4M3 6v6h6m3-5v5l3 2"/>',
 dots:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
 lock:'<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 1 1 8 0v3"/>',
 mic:'<rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2m-7 9v3"/>',
 send:'<path d="m22 2-7 20-4-9-9-4zM22 2 11 13"/>'
}[name]||'')+'</svg>';
function withIcon(button,name,label){if(!button)return;button.innerHTML=icon(name)+(label?'<span></span>':'');if(label)q('span',button).textContent=label;}
function button(name,label,action){const b=el('button','btn secondary v82-icon');b.type='button';b.setAttribute('aria-label',label);b.title=label;withIcon(b,name);b.onclick=action;return b;}
function heading(container,kicker,title,sub,action){const head=el('header','v82-pagehead');const text=el('div');text.append(el('div','v81-kicker',kicker),el('h1',null,title));if(sub)text.append(sub);head.append(text);if(action)head.append(action);container.prepend(head);return head;}

// Capture before a render (not on the asynchronous native toggle event).
// Keys are stable identities, not row numbers, so reordering or polling cannot collapse a card.
const disclosures=new Map();
const detailNodes=()=>qa('details[data-disclosure]');
let depth=0;
function preserve(fn){return function(...args){
 if(depth++===0)for(const d of detailNodes())disclosures.set(d.dataset.disclosure,d.open);
 try{return fn.apply(this,args);}finally{if(--depth===0){
   for(const d of detailNodes()){const key=d.dataset.disclosure;if(disclosures.has(key))d.open=disclosures.get(key);}
 }}
};}
renderOrders=preserve(renderOrders);
renderHistory=preserve(renderHistory);
openProductCard=preserve(openProductCard);
const nativeRenderChat=chatRenderMessages;
chatRenderMessages=preserve(function(items){
 const host=q('#chatMessages'),oldTop=host.scrollTop;
 const previous=chatCurrentItems.map(x=>String(x.id));
 const known=new Set(previous);
 const result=nativeRenderChat(items);
 const rows=qa('.chat-message',host);
 let day='';
 const localDay=new Date().toLocaleDateString('ru-RU');
 for(let i=0;i<rows.length;i++){
   const msg=items[i],bubble=rows[i],date=new Date(msg.created_at),next=date.toLocaleDateString('ru-RU');
   if(next!==day){day=next;bubble.before(el('div','v82-chat-date',next===localDay?'Сегодня':next));}
   const row=el('div','v82-chat-row'+(bubble.classList.contains('mine')?' mine':''));
   bubble.before(row);
   if(!bubble.classList.contains('mine')){
     const who=String(msg.author_name||'Сотрудник').trim()||'Сотрудник';
     const avatar=el('span','v82-avatar',who.split(/\s+/).slice(0,2).map(p=>Array.from(p)[0]).join('').toLocaleUpperCase('ru'));
     avatar.setAttribute('aria-hidden','true');row.append(avatar);
   }
   row.append(bubble);
   const time=q('time',bubble);
   if(time?.firstChild?.nodeType===Node.TEXT_NODE)time.firstChild.nodeValue=date.toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'})+' ';
 }
 // This separator marks messages actually appended after an open conversation, not historical unread guesses.
 const oldMarker=host.dataset.newMessageId;
 const newIndex=!chatSearchActive&&known.size&&host.dataset.followBottom==='0'?items.findIndex((m,i)=>i>items.findIndex(x=>String(x.id)===previous.at(-1))&&items.some(x=>String(x.id)===previous.at(-1))&&!known.has(String(m.id))&&m.employee_id!==chatEmployee?.id):-1;
 const markerId=chatSearchActive?'':(items.some(x=>String(x.id)===oldMarker)?oldMarker:(newIndex>=0?String(items[newIndex].id):''));
 host.dataset.newMessageId=markerId;
 if(markerId)rows.find(x=>x.dataset.messageId===markerId)?.parentElement.before(el('div','v82-chat-new','Новые сообщения'));
 if(host.dataset.followBottom==='0')requestAnimationFrame(()=>{
    if(qa('.v81-message-menu[open]',host).length)host.scrollTop=oldTop;
 });
 return result;
});

const catalog=q('#catalog'),panel=q('.catalog-panel',catalog),search=q('#catalogSearch'),list=q('#catalogList');
const oldTitle=q('.section-title',catalog),tally=q('.v81-tally',catalog);
oldTitle.remove();
const add=q('[onclick="editProduct()"]',catalog);add.classList.add('v82-icon');add.classList.remove('secondary');
withIcon(add,'add');add.setAttribute('aria-label','Добавить товар');add.title='Добавить товар';
heading(catalog,'ОСТАТКИ','Каталог',tally,add);
const searchbox=el('div','v82-search');search.before(searchbox);searchbox.innerHTML=icon('search');searchbox.append(search);
const share=q('[onclick="shareStock()"]',catalog),revision=q('[onclick="openRevision()"]',catalog),manage=q('[onclick="manageFactories()"]',catalog);
const actions=q('.catalog-actions',catalog);actions.append(share,revision);
actions.before(list);searchbox.after(actions,el('h2','v82-section-label','По заводам'),list);
share.classList.add('secondary');revision.classList.add('secondary');revision.classList.remove('revision-launch');
withIcon(share,'share','Поделиться');share.setAttribute('aria-label','Поделиться остатками');withIcon(revision,'check','Ревизия');
withIcon(manage,'gear','Управление категориями');manage.classList.add('v82-manage');list.after(manage);
const previousCatalog=renderCatalog;
function styleCatalog(){
 const query=search.value.trim();
 const factories=new Set(db.products.map(p=>p.factory||'Без категории'));
 tally.textContent=query?'Найдено: '+qa('.catalog-product',list).length:db.products.length+' поз. · '+factories.size+' кат.';
 for(const factory of qa('.catalog-factory-icon',list))factory.innerHTML=icon('box');
 for(const line of qa('.catalog-product',list)){
   const qty=q('.catalog-stock-value',line),status=q('.catalog-product-info small',line);
   if(!qty||!status)continue;
   status.textContent=qty.classList.contains('unknown')?'Не загружен':qty.classList.contains('low')?'Мало':qty.textContent.trim().startsWith('0')?'Нет в наличии':'В наличии';
   status.className=qty.classList.contains('low')?'low':qty.textContent.trim().startsWith('0')?'zero':'';
   const unit=q('small',qty);
   if(unit)unit.remove();
   if(qty.classList.contains('unknown'))qty.textContent='—';
 }
}
renderCatalog=function(...args){const result=previousCatalog(...args);styleCatalog();return result;};
renderCatalog();

const chat=q('#chat'),login=q('#chatLogin'),body=q('#chatBody'),head=q('.chat-head',chat),userName=q('#chatMe');
const chatSub=el('p','v82-sub','Вход под своим именем');
const oldMenu=q('.v81-chat-options',chat);
const settings=q('.chat-head-actions',oldMenu),searchRow=q('.chat-tools-row',chat);
const menu=button('dots','Настройки чата',()=>settingsView('menu'));
menu.setAttribute('aria-haspopup','dialog');
heading(chat,'КОМАНДА','Чат сотрудников',chatSub,menu);
const sheet=el('dialog','v89-chat-dialog');
sheet.setAttribute('aria-labelledby','chatSettingsTitle');
const sheetHead=el('header','v89-chat-dialog-head'),sheetTitle=el('h2',null,'Настройки чата');
sheetTitle.id='chatSettingsTitle';sheetTitle.tabIndex=-1;
const sheetClose=el('button','btn secondary','Закрыть');sheetClose.type='button';
const sheetBack=el('button','btn secondary','Назад');sheetBack.type='button';
const sheetScroll=el('div','v89-chat-dialog-scroll');
sheetHead.append(sheetBack,sheetTitle,sheetClose);sheet.append(sheetHead,sheetScroll);document.body.append(sheet);
const adminPanel=q('#chatAdmin'),profilePanel=q('#chatProfile'),profileBody=el('div','v89-chat-profile');
profileBody.append(...[...profilePanel.children].filter(n=>n.tagName!=='SUMMARY'));profilePanel.remove();
const notice=el('p','v89-chat-notice');notice.setAttribute('role','status');notice.hidden=true;
const searchButton=el('button','btn secondary','Поиск по переписке');searchButton.type='button';settings.prepend(searchButton);
const searchInput=q('#chatSearchInput'),searchReset=q('button',searchRow),searchSubmit=el('button','btn','Найти');searchSubmit.type='submit';
searchInput.removeAttribute('oninput');searchInput.required=true;searchInput.minLength=2;
searchReset.removeAttribute('onclick');searchReset.type='button';
const searchForm=el('form','v89-chat-search-form');
const searchLabel=el('label',null,'Что найти');searchLabel.htmlFor=searchInput.id;
searchForm.append(searchLabel,searchInput,searchSubmit,searchReset);
const searchBanner=el('div','v89-chat-search-banner');searchBanner.hidden=true;
const searchText=el('span'),resetResults=el('button','btn secondary','Сбросить');resetResults.type='button';
searchBanner.append(searchText,resetResults);q('#chatMessages').before(searchBanner);
const clearEntry=q('[onclick="chatOwnerClearAll()"]',adminPanel);
clearEntry.removeAttribute('onclick');clearEntry.type='button';
const clearBox=el('div','v89-chat-wipe');
clearBox.append(el('p',null,'Удалить все сообщения и вложения у всех сотрудников? Это действие нельзя отменить.'));
const clearAction=el('button','btn danger','Да, удалить всё');clearAction.type='button';
const cancelClear=el('button','btn secondary','Отмена');cancelClear.type='button';
clearBox.append(cancelClear,clearAction);
const chatViews={menu:settings,profile:profileBody,admin:adminPanel,search:searchForm,wipe:clearBox};
const titles={menu:'Настройки чата',profile:'Мой профиль и PIN',admin:'Управление сотрудниками',search:'Поиск по переписке',wipe:'Очистить чат?'};
let currentChatView='menu',clearBusy=false;
adminPanel.classList.remove('hidden');
sheetScroll.append(...Object.values(chatViews),notice);
oldMenu.remove();
function closeSettings(){if(!clearBusy&&sheet.open)sheet.close()}
function settingsView(name,message=''){
 if(!chatEmployee||!chat.classList.contains('active'))return;
 if(name==='admin'&&!['admin','owner'].includes(chatEmployee.role))name='menu';
 if(name==='wipe'&&chatEmployee.role!=='owner')return;
 currentChatView=name;
 for(const [key,view] of Object.entries(chatViews))view.hidden=key!==name;
 notice.hidden=!message;notice.textContent=message;
 sheetTitle.textContent=titles[name];sheetBack.hidden=name==='menu';
 if(!sheet.open)sheet.showModal();
 sheetScroll.scrollTop=0;sheetTitle.focus();
}
sheetBack.onclick=()=>settingsView(currentChatView==='wipe'?'admin':'menu');
sheetClose.onclick=closeSettings;
sheet.addEventListener('cancel',e=>{e.preventDefault();closeSettings()});
sheet.addEventListener('click',e=>{if(e.target===sheet){const r=sheet.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)closeSettings()}});
chatOpenProfile=()=>settingsView('profile');
chatToggleAdminPanel=()=>{settingsView('admin');chatAdminRefresh()};
searchButton.onclick=()=>settingsView('search');
searchForm.onsubmit=e=>{e.preventDefault();if(searchInput.value.trim().length<2)return;searchText.textContent='Поиск: '+searchInput.value.trim();searchBanner.hidden=false;closeSettings();chatSearch()};
searchReset.onclick=resetResults.onclick=()=>{searchInput.value='';searchBanner.hidden=true;chatSearchActive=false;closeSettings();chatLoadMessages()};
const soundButton=q('[onclick="chatToggleSound()"]',settings);
function labelChatSound(){const on=soundGetPrefs().chat;soundButton.textContent='Звук чата: '+(on?'вкл.':'выкл.');soundButton.setAttribute('aria-pressed',String(on))}
soundButton.removeAttribute('onclick');soundButton.onclick=()=>{soundSavePrefs({chat:!soundGetPrefs().chat});labelChatSound()};labelChatSound();
q('[onclick="chatLogout()"]',settings).addEventListener('click',closeSettings);
clearEntry.onclick=()=>settingsView('wipe');
cancelClear.onclick=()=>settingsView('admin');
clearAction.onclick=async()=>{
 if(clearBusy||currentChatView!=='wipe'||chatEmployee?.role!=='owner')return;
 clearBusy=true;[clearAction,cancelClear,sheetBack,sheetClose].forEach(b=>b.disabled=true);
 notice.textContent='Очищаем переписку…';notice.hidden=false;
 let message;
 try{
  searchInput.value='';searchBanner.hidden=true;
  const {deleted,mediaFailed}=await chatOwnerClearAll();
  message='Чат очищен. Удалено сообщений: '+deleted+'.'+(mediaFailed?' Вложения, которые не удалось удалить сразу, очистит сервер.':'');
 }catch(e){message='Не удалось очистить чат: '+(e.message||'ошибка')}
 finally{clearBusy=false;[clearAction,cancelClear,sheetBack,sheetClose].forEach(b=>b.disabled=false);}
 settingsView('admin',message);
};
head.hidden=true;
const guide=q('.v81-login-guide',login),guideLabels=qa('strong',guide);
guideLabels[0].textContent='Общая база';guideLabels[1].remove();
const status=el('span','v82-db-status');guideLabels[0].after(status);
const connectHandler=()=>{show('more');const pin=q('#cloudPin');const group=pin?.closest('details');if(group)group.open=true;requestAnimationFrame(()=>pin?.scrollIntoView({block:'center'}));};
q('p',guide).textContent='Подключи общую базу склада для входа в чат.';
const connect=q('button',guide);connect.onclick=connectHandler;withIcon(connect,'gear','Настройки подключения');
login.before(guide);
q(':scope > b',login).textContent='Личный вход';
for(const [id,title] of [['chatLoginName','Имя сотрудника'],['chatLoginPin','PIN сотрудника']]){
 const input=q('#'+id),l=el('label','v82-field-label',title);l.htmlFor=id;input.before(l);
}
const admin=q('details',login),summary=q('summary',admin);
summary.innerHTML=icon('lock')+'<span><b>Первый вход администратора</b><small>Только для владельца</small></span>';
login.after(admin);admin.classList.add('panel','v82-first-admin');
const composer=q('.chat-compose',chat),media=q('label[for="chatMediaInput"]',chat),voice=q('#chatVoiceButton'),send=q('[onclick="chatSend()"]',composer),input=q('#chatMessageInput');
withIcon(media,'add');media.setAttribute('aria-label','Прикрепить фото или видео');media.title='Фото или видео';
withIcon(voice,'mic');voice.setAttribute('aria-label','Голосовое');voice.title='Голосовое';
withIcon(send,'send');input.rows=1;
composer.prepend(media);send.before(voice);
q('.chat-compose-panel',chat).classList.add('v82-composer');
const authSync=()=>{
 const signed=!body.classList.contains('hidden');
 const ready=Boolean(cloudClient&&q('#globalCloudStatus')?.className.match(/cloud-ready/));
 chat.dataset.signed=String(signed);menu.hidden=!signed;guide.hidden=signed;admin.hidden=signed;
 if(!signed)closeSettings();
 if(signed&&sheet.open&&currentChatView==='admin'&&!['admin','owner'].includes(chatEmployee?.role))settingsView('menu');
 labelChatSound();
 chatSub.textContent=signed?'Общий чат · '+String(chatEmployee?.display_name||''): 'Вход под своим именем';
 status.textContent=ready?'Подключена':'Не подключена';status.classList.toggle('ready',ready);
};
const priorChatShow=chatShowBody;
chatShowBody=function(...args){const r=priorChatShow(...args);authSync();return r};
new MutationObserver(authSync).observe(body,{attributes:true,attributeFilter:['class']});
new MutationObserver(authSync).observe(q('#globalCloudStatus'),{attributes:true,childList:true,subtree:true,characterData:true});
authSync();

// Approved home structure: queue with per-shop tiles, quick actions and tooling groups.
// Preserve native swipe-to-reply and expose the same actions on a long press.
let press,swallow=false;
const messageHost=q('#chatMessages');
messageHost.addEventListener('pointerdown',e=>{
 const message=e.target.closest('.chat-message');
 if(!message||e.button!==0||e.target.closest('a,button,summary,audio,video'))return;
 const [x,y]=[e.clientX,e.clientY];
 const timer=setTimeout(()=>{if(!message.isConnected)return;const d=q('.v81-message-menu',message);if(d){d.open=true;swallow=true;}},520);
 press={timer,x,y};
});
function cancelPress(){if(press)clearTimeout(press.timer);press=null;}
messageHost.addEventListener('pointermove',e=>{if(press&&Math.hypot(e.clientX-press.x,e.clientY-press.y)>9)cancelPress()});
for(const event of ['pointerup','pointercancel','pointerleave'])messageHost.addEventListener(event,cancelPress);
messageHost.addEventListener('click',e=>{if(swallow){e.preventDefault();e.stopPropagation();swallow=false;}},true);
messageHost.addEventListener('pointerdown',()=>{swallow=false;},true);

const home=q('#home'),homeMenu=q('.menu',home),homeLead=q('.v81-home-lead',home),queue=q('.v81-home-queue',home);
homeLead.replaceChildren();
heading(home,'РАБОЧИЙ ЭКРАН','Склад',el('p','v82-sub','Быстрые действия и состояние смены'),button('search','Поиск по приложению',()=>show('globalSearch')));
homeLead.remove();
const shops=el('div','v82-home-shops');
for(const shop of ['БАВ 1','БАВ 2','БАВ 3']){
 const b=el('button','v82-home-shop');b.type='button';b.dataset.shop=shop;b.append(el('b',null,'0'),el('span',null,shop));
 b.onclick=()=>{queue.click();selectShop(shop);renderOrders()};shops.append(b);
}
const shopCard=el('section','v82-queue-card');queue.before(shopCard);shopCard.append(queue,shops);
const menuButtons=qa('button',homeMenu);
for(const [i,name] of [[0,'add'],[1,'box'],[2,'box'],[3,'check'],[4,'mic']])menuButtons[i]?.prepend(Object.assign(el('span','v82-home-icon'),{innerHTML:icon(name)}));
const alertBox=q('#homeAlerts',home);
const critical=el('button','v82-critical');critical.type='button';
critical.onclick=()=>show('catalog');
const prettyAlerts=()=>{
 const count=qa('.critical-stock-item',alertBox).length;
 critical.hidden=!count;
 critical.querySelector('strong').textContent='Низкий остаток · '+count+' поз.';
};
critical.append(Object.assign(el('span','v82-home-icon'),{innerHTML:icon('box')}),el('strong'),el('small',null,'Посмотреть в каталоге'));
if(alertBox){alertBox.hidden=true;new MutationObserver(prettyAlerts).observe(alertBox,{childList:true});prettyAlerts();}
const vehicle=q('.v81-home-link',home);vehicle.prepend(Object.assign(el('i','v82-home-icon'),{innerHTML:icon('box')}));
const quick=el('div','v82-home-quick');homeMenu.prepend(quick);
const shipmentShortcut=el('button');shipmentShortcut.type='button';
shipmentShortcut.append(Object.assign(el('span','v82-home-icon'),{innerHTML:icon('history')}),el('strong',null,'История отгрузок'));
shipmentShortcut.onclick=()=>{show('orders');q('#orders .v81-order-tabs [data-mode=history]').click()};
quick.append(...menuButtons.slice(0,2),shipmentShortcut);menuButtons[0].classList.add('v82-primary');q('strong',menuButtons[0]).textContent='Новая заявка';
for(const [i,key] of ['orders','incoming','catalog','schedule','voice'].entries())
 menuButtons[i].dataset.homeShortcut=key;
shipmentShortcut.dataset.homeShortcut='shipmentHistory';
const controlled=el('div','v82-home-stack'),toolsGroup=el('div','v82-home-stack');
controlled.append(critical,menuButtons[2],menuButtons[3]);toolsGroup.append(menuButtons[4],vehicle);
homeMenu.append(el('h2','v82-section-label','Под контролем'),controlled,el('h2','v82-section-label','Инструменты'),toolsGroup);
const baseOrders=renderOrders;
renderOrders=function(...args){const r=baseOrders(...args);syncHome();return r};
function syncHome(){q('strong',queue).textContent='Ожидают отгрузки';q('small',queue).textContent='Сборка и списание по магазинам';q(':scope > b',queue).classList.add('v82-count');q(':scope > b',queue).textContent=db.pending.length+' заявок';for(const b of shops.children){q('b',b).textContent=db.pending.filter(o=>o.shop===b.dataset.shop).length;}}
syncHome();
const backIcon='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m14 6-6 6 6 6"/></svg>';
for(const [id,kicker,title,desc,back] of [
 ['incoming','ПОПОЛНЕНИЕ','Приход товара','Проверь строки перед изменением остатков'],
 ['voice','ОТГРУЗКИ','Голосовая заявка','Надиктуй список и проверь распознавание','orders'],
 ['schedule','КОМАНДА','График','Рабочие смены сотрудников'],
 ['vehicle','ТРАНСПОРТ','Газель','Топливо и масло','more'],
 ['service','ТРАНСПОРТ','Обслуживание','Газель · работы и напоминания','vehicle'],
 ['analytics','ОБЗОР','Аналитика','Отгрузки и движение склада','more'],
 ['globalSearch','ИНСТРУМЕНТЫ','Поиск','По всем разделам склада','more'],
 ['dashboardSettings','НАСТРОЙКИ','Главный экран','Видимые разделы и размер текста','more'],
 ['more','РАБОЧЕЕ ПРОСТРАНСТВО','Ещё','Инструменты и настройки']
]){
 const screen=q('#'+id);q('.v81-extra-head',screen)?.remove();
 const action=id==='more'?button('search','Поиск по приложению',()=>show('globalSearch')):back?button('back','Назад',()=>show(back)):id==='schedule'?button('add','Добавить сотрудника',()=>q('.schedule-employee-btn',screen)?.click()):null;
 if(back){action.innerHTML=backIcon;qa(':scope > button',screen).find(b=>/^(назад|к инструментам)$/i.test(b.textContent.trim()))?.classList.add('v81-hide-legacy');}
 heading(screen,kicker,title,el('p','v82-sub',desc),action);
}
function segment(labels,active,change){const wrap=el('div','v82-segment');wrap.setAttribute('role','group');const buttons=labels.map((text,i)=>{
 const b=el('button',null,text);b.type='button';b.onclick=()=>{change(i);set(i)};wrap.append(b);return b;
 });function set(i){buttons.forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)));}set(active);return {wrap,set};}

const more=q('#more'),oldTools=q('.feature-grid',more);
const work=el('div','v82-settings-card');
const navRow=(name,sub,pict,fn)=>{
 const b=el('button','v82-setting-row');b.type='button';b.onclick=fn;
 const label=el('span');label.append(el('b',null,name),el('small',null,sub));
 const pictNode=el('span','v82-home-icon');pictNode.innerHTML=icon(pict);b.append(pictNode,label,el('span','v82-row-tail','›'));return b;
};
oldTools.parentElement.replaceWith(el('h2','v82-section-label','Работа'),work);
work.append(
 navRow('Приход товара','Пополнение и история','box',()=>show('incoming')),
 navRow('График','Рабочие смены','check',()=>show('schedule')),
 navRow('Аналитика','Отгрузки и популярные позиции','box',()=>show('analytics')),
 navRow('Газель','Топливо, масло и обслуживание','gear',()=>show('vehicle'))
);
const cfg=el('div','v82-settings-card');
work.after(el('h2','v82-section-label','Настройки'),cfg);
cfg.append(navRow('Главный экран','Разделы и размер текста','gear',()=>show('dashboardSettings')),...qa(':scope > .v81-extra-disclosure',more));

const orders=q('#orders'),orderTitle=q('.section-title',orders),orderHead=el('header','v82-pagehead'),orderHeadText=el('div'),orderSub=el('p','v82-sub');
orderTitle.before(orderHead);orderHead.append(orderHeadText,button('mic','Голосовая заявка',()=>show('voice')));
orderHeadText.append(el('div','v81-kicker','ОТГРУЗКИ'),orderTitle,orderSub);
const orderModes=q('.v81-order-tabs',orders);
function labelOrder(){
 const mode=q('[aria-pressed=true]',orderModes)?.dataset.mode;
 orderTitle.textContent={new:'Заявки',assembly:'Сборка',history:'История отгрузок'}[mode]||'Заявки';
 orderSub.textContent={new:'Создай заявку из списка',assembly:'Отметь собранные позиции',history:'Последние записи сверху'}[mode]||'';
}
new MutationObserver(labelOrder).observe(orderModes,{subtree:true,attributes:true,attributeFilter:['aria-pressed']});labelOrder();
const shipmentList=q('#shipmentHistory');
function groupHistory(){
 qa('.v82-date-group',shipmentList).forEach(n=>n.remove());
 const now=new Date(),yesterday=new Date(now);yesterday.setDate(yesterday.getDate()-1);
 const format=d=>d.toLocaleDateString('ru-RU');let prev='';
 qa('.shipment-card',shipmentList).forEach((card,index)=>{
   if(card.hidden)return;const item=db.shipments[index];const date=new Date(item.date),day=format(date);
   if(day!==prev){prev=day;card.before(el('h2','v82-date-group',day===format(now)?'Сегодня':day===format(yesterday)?'Вчера':day));}
   const title=q('.shipment-summary b',card);
   const time=date.toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'});
   title.textContent=item.shop+' · '+time;
   title.append(el('small','v82-shipment-meta',[item.dispatcherName,(item.rows||[]).length+' поз.'].filter(Boolean).join(' · ')));
   const full=q('.shipment-summary > .tiny',card);if(full)full.hidden=true;
 });
}
const orderRenderer=renderOrders;
renderOrders=function(...args){const r=orderRenderer(...args);groupHistory();return r};
q('.v81-history-filters').addEventListener('change',groupHistory);
renderOrders();

const vehicleHost=q('#vehicleContent');
const vehicleRenderer=renderVehicle;
renderVehicle=function(...args){
 const r=vehicleRenderer(...args),tabs=q('.vehicle-tabs',vehicleHost),label=q('.vehicle-action',vehicleHost);
 if(!tabs||!label)return r;
 const nav=el('button',null,'Сервис');nav.type='button';nav.onclick=()=>show('service');tabs.append(nav);
 const first=q('button',tabs),oil=first.nextElementSibling;
 first.textContent='Заправки';oil.textContent='Масло';
 label.textContent=vehicleSection==='fuel'?'Добавить заправку':'Добавить замену масла';
 const report=q('.vehicle-report',vehicleHost);if(report){report.classList.add('secondary');report.textContent='Сформировать отчёт';}
 if(vehicleSection==='fuel'&&q('.vehicle-entry',vehicleHost)){
   const fuel=(db.incomingHistory||[]).filter(e=>e.type==='vehicle_fuel').slice().sort((a,b)=>Date.parse(b.date)-Date.parse(a.date))[0];
   const card=el('div','v82-queue-card v82-vehicle-last');card.append(el('h2','v82-section-label','Последняя заправка'),el('strong',null,vehicleFormat(fuel.liters)+' л'),el('p','v82-sub',vehicleDate(fuel.date)+' · '+vehicleFormat(fuel.tripKm)+' км до заправки'));
   label.before(card);
 }
 return r;
};
const service=q('#service'),serviceNav=segment(['Заправки','Масло','Сервис'],2,i=>{if(i!==2){show('vehicle');setVehicleSection(i===0?'fuel':'oil')}});
q('.v82-pagehead',service).after(serviceNav.wrap);
q('[onclick="vehicleAddService()"]',service).textContent='Добавить обслуживание';
q('[onclick="vehicleAddReminder()"]',service).textContent='Добавить напоминание';

const rev=q('#revisionModal'),revCategories=q('#revisionCategories'),revSummary=q('#revisionSummary');
const revHistory=q('#revisionHistory'),revHome=revHistory.parentElement;
const revHelp=q('.revision-help',rev),revButton=q('.revision-conduct',rev);
const historyPlace=el('div','v82-revision-history');
revButton.after(historyPlace);
function revisionMode(mode){
 const historyOn=mode===1;
 for(const n of [revCategories,revHelp,revSummary,revButton])n.hidden=historyOn;
 historyPlace.hidden=!historyOn;
 if(historyOn)historyPlace.append(revHistory);else if(revHistory.parentElement!==revHome)revHome.append(revHistory);
}
const revTabs=segment(['Подсчёт','История'],0,revisionMode);revHelp.before(revTabs.wrap);revisionMode(0);
const previousOpenRevision=openRevision;
openRevision=function(...args){revTabs.set(0);revisionMode(0);return previousOpenRevision(...args)};
new MutationObserver(()=>{if(rev.classList.contains('hidden'))revisionMode(0);}).observe(rev,{attributes:true,attributeFilter:['class']});
const analytics=q('#analytics'),analyticsHost=q('#analyticsContent');
const rangePanel=el('div','v82-analytics-range');rangePanel.hidden=true;
const dateRange=['С','По'].map((label,i)=>{
   const l=el('label',null,label),d=el('input','field');d.type='date';d.setAttribute('aria-label',i?'Дата окончания':'Дата начала');l.append(d);rangePanel.append(l);return d;
});
const today=new Date(),earlier=new Date();earlier.setDate(earlier.getDate()-29);
const dateValue=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
dateRange[0].value=dateValue(earlier);dateRange[1].value=dateValue(today);
let analyticsRange=1,analyticsType=0;
const ranges=segment(['7 дней','30 дней','Период'],1,i=>{analyticsRange=i;rangePanel.hidden=i!==2;renderAnalytics()});
const formatSelect=segment(['Розлив','ПЭТ и стекло'],0,i=>{analyticsType=i;renderAnalytics()});
analyticsHost.before(ranges.wrap,rangePanel);
dateRange.forEach(input=>input.onchange=()=>renderAnalytics());
const brewery=/^(ПЕРВОРЕЧЕНСКИЙ|ДИНСКОЙ|ХАДЫЖЕНСКИЙ|ОСЕТИНСКИЙ) ЗАВОД$/i;
const originalAnalytics=renderAnalytics;
renderAnalytics=function(){
 originalAnalytics(); // Preserve the fuel metrics and their pre-existing behavior.
 const fuelCard=qa('.feature-card',analyticsHost).at(-1);
 const now=new Date(),end=new Date(now),start=new Date(now);
 end.setHours(23,59,59,999);
 start.setHours(0,0,0,0);
 start.setDate(start.getDate()-(analyticsRange===0?6:29));
 const startTime=analyticsRange===2?Date.parse(dateRange[0].value+'T00:00:00'):start.getTime();
 const endTime=analyticsRange===2?Date.parse(dateRange[1].value+'T23:59:59.999'):end.getTime();
 const entries=(db.shipments||[]).filter(s=>{const time=Date.parse(s.date);return time>=startTime&&time<=endTime;});
 const qty=new Map();let total=0;
 const knownFactories=new Map(db.products.map(p=>[String(p.id),p.factory]));
 for(const shipment of entries)for(const r of shipment.rows||[]){
  const n=Number(r.qty)||0;total+=n;
  const factory=knownFactories.get(String(r.id))||r.factory||'';
  if((analyticsType===0)===brewery.test(factory))qty.set(r.name,(qty.get(r.name)||0)+n);
 }
 const top=[...qty].sort((a,b)=>b[1]-a[1]).slice(0,8),stats=el('div','v82-analytics-stats');
 for(const [label,n] of [['Отгрузки',entries.length],['Единиц',total],['Магазинов',new Set(entries.map(s=>s.shop).filter(Boolean)).size]]){
  const cell=el('div','feature-card');cell.append(el('b',null,String(n)),el('small',null,label));stats.append(cell);
 }
 const chart=el('div','feature-card');
 if(!top.length)chart.append(el('p','v82-sub','За выбранный период нет отгрузок в этой категории.'));
 for(const [name,n] of top){
  const line=el('div','v82-chart-line');line.append(el('span',null,name),el('b',null,n+' шт.'));
  const bar=el('progress','v81-progress');bar.max=Math.max(1,top[0][1]);bar.value=n;bar.setAttribute('aria-hidden','true');line.append(bar);chart.append(line);
 }
 analyticsHost.replaceChildren();
 if(!Number.isFinite(startTime)||!Number.isFinite(endTime)||endTime<startTime)analyticsHost.append(el('p','v82-sub','Укажи даты периода по порядку.'));
 analyticsHost.append(stats,el('h2','v82-section-label',analyticsRange===0?'Топ за 7 дней':analyticsRange===1?'Топ за 30 дней':'Топ за период'),formatSelect.wrap,chart);
 if(fuelCard)analyticsHost.append(fuelCard);
};

const appSearch=q('#globalSearchInput'),results=q('#globalSearchResults');
const searchBox=el('div','v82-search');appSearch.before(searchBox);searchBox.innerHTML=icon('search');searchBox.append(appSearch);
let searchScope=0;
const views=segment(['Всё','Товары','Заявки','Операции'],0,i=>{searchScope=i;renderGlobalSearch()});searchBox.after(views.wrap);
function openFoundOrder(order,historyMode){
 show('orders');q('[data-mode='+(historyMode?'history':'assembly')+']').click();
 if(historyMode){
  const filters=qa('.v81-history-filters select');
  filters[0].value='';filters[1].value='0';filters[1].dispatchEvent(new Event('change'));
 }else selectShop(order.shop);
 const card=historyMode?qa('.shipment-card').find(c=>c.dataset.shipmentId===String(order.id||'')):qa('.pending-card').find(c=>c.dataset.disclosure==='pending:'+order.id);
 if(card){card.open=true;requestAnimationFrame(()=>card.scrollIntoView({block:'start'}));}
}
renderGlobalSearch=function(){
 const term=appSearch.value.trim().toLocaleLowerCase('ru');results.replaceChildren();
 if(!term){results.append(el('p','v82-sub','Введи название товара, магазин или операцию.'));return;}
 const matches=(value)=>String(value??'').toLocaleLowerCase('ru').includes(term);
 const dateLabel=(v)=>new Date(v).toLocaleString('ru-RU',{dateStyle:'short',timeStyle:'short'});
 const blocks=[
  ['Товары',1,(db.products||[]).filter(p=>[p.name,p.factory,p.barcode].some(matches)).map(p=>[p.name,p.factory+' · Остаток: '+cloudStockLabel(p.id),'box',()=>openProductCard(p.id)])],
  ['Заявки',2,(db.pending||[]).filter(o=>matches(o.shop)||(o.rows||[]).some(r=>matches(r.name))).map(o=>[o.shop,dateLabel(o.date)+' · '+(o.rows||[]).length+' поз.','box',()=>openFoundOrder(o,false)])],
  ['Отгрузки',3,(db.shipments||[]).filter(o=>matches(o.shop)||matches(o.dispatcherName)||(o.rows||[]).some(r=>matches(r.name))).map(o=>[o.shop,dateLabel(o.date)+' · '+(o.rows||[]).length+' поз.','check',()=>openFoundOrder(o,true)])],
  ['Приходы',3,(db.incomingHistory||[]).filter(e=>e.type==='incoming'&&[...(e.done||[]),...(e.skipped||[])].some(matches)).map(e=>[dateLabel(e.date),(e.done||[]).find(matches)||'Приход товара','add',()=>{show('incoming');q('.v81-extra-switch button:nth-child(2)',q('#incoming')).click();const d=qa('#incomingHistory details').find(x=>x.dataset.disclosure==='history:'+e.id);if(d){d.open=true;d.scrollIntoView({block:'start'});}}])]
 ];
 for(const [title,scope,rows] of blocks){
  if(!rows.length||(searchScope&&searchScope!==scope))continue;
  const c=el('div','v82-settings-card');
  results.append(el('h2','v82-section-label',title+' · '+rows.length),c);
  for(const [name,sub,pict,fn] of rows.slice(0,20))c.append(navRow(name,sub,pict,fn));
 }
 if(!results.children.length)results.append(el('p','v82-sub','Ничего не найдено.'));
};
})();
