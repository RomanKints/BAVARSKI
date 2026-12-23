const FIRST='ПЕРВОРЕЧЕНСКИЙ ЗАВОД', SECOND='ОСЕТИНСКИЙ ЗАВОД';
const seed=['Бойлерное св.','Бойлерное НФ.','Белое','Чех НФ.','Чех св.','Первореченское св.','Первореченское НФ.','Пшеничное','Домашнее','Краснодарское св.','Краснодарское НФ.','Танковое св.','Танковое НФ.','Советское св.','Советское НФ.','Лагер св.','Лагер НФ.','Безалкогольное','Сухумское св.','Сухумское НФ.','Фирменное св.','Эль','Венское'].map(name=>({id:crypto.randomUUID(),name,factory:FIRST})).concat(['Бавария св','Бавария нф','Бавария темная','Бельгийское','Осетия св','Осетия нф','Немецкое','Жигулёвское'].map(name=>({id:crypto.randomUUID(),name,factory:SECOND})));
const defaults={factories:[FIRST,SECOND],products:seed,aliases:{'сухум нф':'Сухумское НФ.','сухум св':'Сухумское св.','лагерь св':'Лагер св.','лагер св':'Лагер св.','лагерь нф':'Лагер НФ.','лагер нф':'Лагер НФ.','фирменное св':'Фирменное св.','фирменное нф':'Фирменное НФ.','танк нф':'Танковое НФ.','танк св':'Танковое св.','чех св':'Чех св.','чех нф':'Чех НФ.','перворечка св':'Первореченское св.','перворечка нф':'Первореченское НФ.','краснодар св':'Краснодарское св.','краснодар нф':'Краснодарское НФ.'},importHistory:[],incomingHistory:[],pending:[],shipments:[],current:[],scheduleEmployees:[],scheduleShifts:[]};
let db=load(),filterFactory='Все',drafts={import:[],incoming:[]},openedPendingId=null,openedShipmentIds=new Set(),stockShareFactory='Все',stockShareSelected=new Set(),pendingStockShare=null;
let activeVoiceShop='БАВ 1',voiceRecognition=null;
let revisionDraft={},revisionCounted=new Set(),revisionOpenFactories=new Set(),revisionConducted=false;
const REVISION_DRAFT_KEY='bavarskiRevisionDraftV1';
function revisionSaveDraft(){try{localStorage.setItem(REVISION_DRAFT_KEY,JSON.stringify({draft:revisionDraft,counted:[...revisionCounted],open:[...revisionOpenFactories],savedAt:new Date().toISOString()}))}catch(e){}}
function revisionClearDraft(){try{localStorage.removeItem(REVISION_DRAFT_KEY)}catch(e){}}
function revisionLoadDraft(){try{const x=JSON.parse(localStorage.getItem(REVISION_DRAFT_KEY)||'null');if(x&&x.draft&&typeof x.draft==='object'){revisionDraft=x.draft;revisionCounted=new Set((x.counted||[]).map(String));revisionOpenFactories=new Set((x.open||[]).map(String));return true}}catch(e){}revisionDraft={};revisionCounted=new Set();revisionOpenFactories=new Set();return false}
function revisionStats(){const products=db.products||[],selected=products.filter(p=>revisionCounted.has(String(p.id))),changed=selected.filter(p=>{const n=Number(String(revisionDraft[String(p.id)]??'').trim());return cloudStockNumber(p.id)!==null&&Number.isInteger(n)&&n>=0&&cloudStockNumber(p.id)!==n});return {total:products.length,counted:selected.length,skipped:Math.max(0,products.length-selected.length),changed:changed.length}}
function renderRevisionStats(){const host=document.getElementById('revisionSummary');if(!host)return;const x=revisionStats();host.innerHTML=`<div class="revision-summary-title">ИТОГ ПЕРЕД ПРОВЕДЕНИЕМ</div><div class="revision-summary-grid"><div><b>${x.counted}</b><span>Посчитано</span></div><div><b>${x.skipped}</b><span>Пропущено</span></div><div><b>${x.changed}</b><span>Расхождений</span></div></div><div class="tiny">Остатки изменятся только по ${x.counted} посчитанным товарам.</div>`}
function normalizePendingRowIds(state){for(const order of state?.pending||[]){order.rows=order.rows||[];order.rows.forEach((row,i)=>{if(!row.row_id)row.row_id='legacy-'+String(order.id)+'-'+i})}return state}
function load(){return normalizePendingRowIds(structuredClone(defaults))}
let cloudReady=false,cloudApplying=false,cloudTimer=null,cloudPollTimer=null,cloudLastUpdated='',cloudLastData='',cloudPollBusy=false,cloudStockRefreshBusy=false,cloudRestoreBusy=false,cloudPushBusy=false,cloudSyncEpoch=0,cloudLocalRevision=0,cloudStockValues=new Map(),cloudStockQueue=[],cloudStockBusy=false,cloudStockDrainPromise=null,cloudStockEpoch=0,cloudStockReady=false,cloudStockFetchSeq=0,cloudStockRefreshPending=false,cloudEntityVersions=new Map(),cloudStockChannel=null,cloudOpsChannel=null,cloudMetaBaseline=null,cloudOpQueue=[],cloudOpBusy=false,cloudOwnOps=new Set(),cloudSeenOps=new Set(),cloudPollAgain=false,cloudReplayingOps=false,cloudRealtimeBuffer=[],cloudReplayPromise=null,cloudReplayCursor=0,hydrationPromise=Promise.resolve();
const CLOUD_URL='https://cgrfgrxfbjffqfrroggl.supabase.co';
const CLOUD_KEY='sb_publishable_d0XI-LWOQWTHW4GSCNYfnQ_vU64FQee';
const cloudClient=window.supabase?.createClient(CLOUD_URL,CLOUD_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false,storage:window.localStorage,storageKey:'bavarski-supabase-auth'}});
function cloudStockNumber(id){const key=String(id);return cloudStockReady&&cloudStockValues.has(key)?Math.max(0,Number(cloudStockValues.get(key))||0):null}
function cloudStockLabel(id){const value=cloudStockNumber(id);return value===null?'—':String(value)}
function cloudQueueSave(){try{localStorage.setItem('bavarskiStockQueue',JSON.stringify(cloudStockQueue))}catch(e){}}
function cloudQueueLoad(){try{const q=JSON.parse(localStorage.getItem('bavarskiStockQueue')||'[]');if(Array.isArray(q))cloudStockQueue=q.filter(x=>x&&x.opId&&x.id!==undefined&&(x.ensure||Number.isFinite(Number(x.delta))||Number.isFinite(Number(x.setValue))))}catch(e){cloudStockQueue=[]}}
cloudQueueLoad();
function cloudMetaSnapshot(source=db){const copy=JSON.parse(JSON.stringify(source));for(const p of copy.products||[])delete p.stock;return copy}
function cloudSerialize(value){if(Array.isArray(value))return '['+value.map(cloudSerialize).join(',')+']';if(value&&typeof value==='object')return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+cloudSerialize(value[k])).join(',')+'}';return JSON.stringify(value)}
function cloudMetaSerialize(value){return cloudSerialize(cloudMetaSnapshot(value))}
function cloudClearEmbeddedStocks(){for(const product of db.products||[])delete product.stock}
function cloudQueueStockEnsure(id,stock=0){const key=String(id);if(cloudStockValues.has(key)||cloudStockQueue.some(x=>x.ensure&&String(x.id)===key))return;cloudStockQueue.push({opId:crypto.randomUUID(),id:key,delta:0,ensure:true,stock:Math.max(0,Number(stock)||0)});cloudStockEpoch++;cloudQueueSave();if(cloudStockReady)cloudDrainStockQueue()}
function cloudQueueStockDelta(id,delta){const key=String(id),amount=Number(delta);if(!cloudStockReady||!cloudStockValues.has(key)||!Number.isFinite(amount)||amount===0)return false;cloudStockQueue.push({opId:crypto.randomUUID(),id:key,delta:amount});cloudStockEpoch++;cloudQueueSave();cloudDrainStockQueue();return true}
function cloudQueueStockSet(id,value){const key=String(id),amount=Math.max(0,Number(value)||0);if(!cloudStockReady||!cloudStockValues.has(key))return false;cloudStockQueue.push({opId:crypto.randomUUID(),id:key,delta:0,setValue:amount});cloudStockEpoch++;cloudQueueSave();cloudDrainStockQueue();return true}
function cloudStockMutationReady(){if(!cloudStockReady){alert('Сначала дождись загрузки остатков из облака.');return false}if(cloudStockBusy||cloudStockQueue.length){alert('Предыдущая операция с остатками ещё синхронизируется. Подожди подтверждения из облака.');return false}return true}
function cloudApplySnapshot(snapshot){const incoming=normalizePendingRowIds(JSON.parse(JSON.stringify(snapshot)));db={...defaults,...incoming};cloudClearEmbeddedStocks();cloudMetaBaseline=cloudMetaSnapshot(db);if(cloudStockReady){for(const p of db.products)cloudQueueStockEnsure(p.id,0);cloudQueueSave()}cloudApplying=true;save();cloudApplying=false;renderCatalog();renderOrders();renderShopButtons();renderHistory('incoming');renderMore();renderVehicleIfOpen();if(document.getElementById('schedule')?.classList.contains('active'))renderSchedule()}
function showSaveToast(message='Сохранено'){let toast=document.getElementById('bavarskiToast');if(!toast){toast=document.createElement('div');toast.id='bavarskiToast';toast.className='bavarski-toast';document.body.appendChild(toast)}toast.textContent=message;toast.classList.add('visible');clearTimeout(window.__bavarskiToastTimer);window.__bavarskiToastTimer=setTimeout(()=>toast.classList.remove('visible'),1500)}
function save(){
 if(!cloudApplying){playSound('success','ui');if(cloudReady)cloudLocalRevision++;cloudClearEmbeddedStocks();cloudTrackMetaOps()}
 // Local persistence is an outbox/safety copy only; visible stock is normalized
 // to the last cloud-confirmed value before it is written.
 const payload=JSON.stringify(db),savedAt=Date.now();
 try{localStorage.setItem('bavarskiDB',payload);localStorage.setItem('bavarskiDBSavedAt',String(savedAt))}catch(e){console.warn('BAVARSKI local save:',e)}
 try{const req=indexedDB.open('BAVARSKI_DB',1);req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains('state'))req.result.createObjectStore('state')};req.onsuccess=()=>{const d=req.result;try{const tx=d.transaction('state','readwrite'),store=tx.objectStore('state');store.put(db,'main');store.put(savedAt,'savedAt');tx.oncomplete=()=>d.close();tx.onerror=()=>{console.warn('BAVARSKI IndexedDB save:',tx.error);d.close()}}catch(e){d.close();console.warn('BAVARSKI IndexedDB transaction:',e)}};req.onerror=()=>console.warn('BAVARSKI IndexedDB open:',req.error)}catch(e){console.warn('BAVARSKI IndexedDB unavailable:',e)}
}
function renderCloudData(snapshot){cloudApplySnapshot(snapshot)}
function startCloudPolling(){cloudReady=true;clearInterval(cloudPollTimer);cloudPollTimer=setInterval(()=>{pollCloud()},5000)}
// Metadata changes use the append-only operation log as their source of truth.
// Realtime events are notifications only; poll the authoritative warehouse snapshot to avoid stale event replay.
function cloudEntityVersionKey(collection,entityId){return String(collection)+'::'+String(entityId)}
function cloudReceiveMetaOp(op){
 if(!op?.op_id||cloudSeenOps.has(op.op_id))return;
 if(op.collection==='pending_rows'&&op.action==='upsert'){
  const parent=String(op.payload?.order_id||String(op.entity_id).split('::')[0]);
  if(!db.pending.some(x=>String(x.id)===parent)&&!cloudReplayingOps){
   if(!cloudRealtimeBuffer.some(x=>x.op_id===op.op_id))cloudRealtimeBuffer.push(op);
   cloudReplayOperations().catch(e=>console.warn('BAVARSKI pending row replay:',e));
   return;
  }
 }
 const key=cloudEntityVersionKey(op.collection,op.entity_id),revision=Number(op.entity_revision);
 const known=cloudEntityVersions.get(key)??0;
 // A delayed Realtime event or replay page must never roll an entity backwards.
 if(Number.isFinite(revision)&&revision>0&&revision<=known){cloudSeenOps.add(op.op_id);return}
 cloudSeenOps.add(op.op_id);
 cloudApplyMetaOp(op);
 if(Number.isFinite(revision)&&revision>0)cloudEntityVersions.set(key,revision);
}
function cloudLoadEntityVersions(rows){
 cloudEntityVersions=new Map();
 for(const row of rows||[]){if(row?.collection&&row?.entity_id!==undefined)cloudEntityVersions.set(cloudEntityVersionKey(row.collection,row.entity_id),Number(row.revision)||0)}
}
function cloudApplySyncSnapshot(snapshot){
 if(!snapshot?.data||!Array.isArray(snapshot.data.products))throw new Error('Облачный снимок BAVARSKI v32 не получен');
 cloudLastUpdated=snapshot.updated_at||'';
 cloudReplayCursor=Number(snapshot.operation_cursor)||0;
 cloudSeenOps.clear();
 cloudLoadEntityVersions(snapshot.entity_versions||[]);
 cloudRestoreAuthoritative(snapshot.data);
 cloudLastData=cloudMetaSerialize(snapshot.data);
}
async function cloudFetchSyncSnapshot(){const {data,error}=await cloudClient.rpc('bavarski_get_sync_snapshot');if(error)throw error;cloudApplySyncSnapshot(data);return data}
// Reconcile missed Realtime messages from the append-only operation log.
// The warehouse row is used only as the initial snapshot; it is never polled
// over live edits, so an old snapshot cannot resurrect a deleted order/product.
async function cloudReplayOperations(){
 if(!cloudClient)return;
 if(cloudReplayPromise){cloudPollAgain=true;return cloudReplayPromise}
 cloudReplayPromise=(async()=>{
  cloudReplayingOps=true;
  try{
   do{
    cloudPollAgain=false;
    for(;;){
     const cursor=Number(cloudReplayCursor)||0;
     let request=cloudClient.from('bavarski_operations')
      .select('op_id,collection,action,entity_id,payload,created_at,entity_revision,server_seq')
      .order('server_seq',{ascending:true})
      .range(0,499);
     // Start strictly after the operation sequence captured atomically with the snapshot.
     // The server allocates server_seq only after locking the warehouse row, so
     // a transaction cannot commit later with a sequence below this cursor.
     request=request.gt('server_seq',cursor);
     const {data,error}=await request;
     if(error)throw error;
     const batch=data||[];
     for(const op of batch){
      if(!op?.op_id)continue;
      // Advance even for our own/already-seen operations: the cursor is a log
      // position, not a record of which operations changed this local screen.
      cloudReplayCursor=Math.max(Number(cloudReplayCursor)||0,Number(op.server_seq)||0);
      if(cloudSeenOps.has(op.op_id))continue;
      const queuedAt=cloudOpQueue.findIndex(q=>q.opId===op.op_id);
      if(queuedAt>=0){cloudReceiveMetaOp(op);cloudOpQueue.splice(queuedAt,1);cloudOpQueueSave();continue}
      cloudReceiveMetaOp(op);
     }
     if(batch.length<500)break;
    }
   }while(cloudPollAgain);
  }finally{
   cloudReplayingOps=false;
   const buffered=cloudRealtimeBuffer.splice(0).sort((a,b)=>(Number(a.server_seq)||0)-(Number(b.server_seq)||0));
   for(const op of buffered){
    if(op.collection==='pending_rows'&&op.action==='upsert'){
     const parent=String(op.payload?.order_id||String(op.entity_id).split('::')[0]);
     if(!db.pending.some(x=>String(x.id)===parent)){cloudSeenOps.add(op.op_id);continue}
    }
    cloudReceiveMetaOp(op);
   }
  }
 })();
 try{return await cloudReplayPromise}finally{cloudReplayPromise=null;if(cloudPollAgain){cloudPollAgain=false;cloudReplayOperations().catch(e=>console.warn('BAVARSKI follow-up replay:',e))}}
}
// The warehouse JSON is the current materialized state. Replacing it on startup
// prevents stale local/legacy snapshots from reviving deleted rows. Only locally
// queued, not-yet-confirmed edits are replayed on top of that authoritative state.
function cloudRestoreAuthoritative(remote){
 const incoming=normalizePendingRowIds(JSON.parse(JSON.stringify(remote||{})));
 db={...defaults,...incoming};
 db.factories=Array.isArray(db.factories)?db.factories:[];
 db.products=Array.isArray(db.products)?db.products:[];
 db.pending=Array.isArray(db.pending)?db.pending:[];
 db.shipments=Array.isArray(db.shipments)?db.shipments:[];
 db.importHistory=Array.isArray(db.importHistory)?db.importHistory:[];
 db.incomingHistory=Array.isArray(db.incomingHistory)?db.incomingHistory:[];
 db.aliases=db.aliases&&typeof db.aliases==='object'?db.aliases:{};
 cloudClearEmbeddedStocks();
 cloudMetaBaseline=cloudMetaSnapshot(db);
 cloudApplying=true;save();cloudApplying=false;
 // Do not render warehouse-embedded stock here: bavarski_stock is authoritative.
 // The caller renders only after cloudLoadStock() has completed.
}
function cloudApplyMetaOp(op){
 if(!op||!op.collection)return;
 const c=op.collection,id=String(op.entity_id);
 if(c==='aliases'){
  db.aliases=db.aliases||{};
  if(op.action==='delete')delete db.aliases[id];else db.aliases[id]=op.payload;
 }else if(c==='pending_rows'){
  const data=op.payload||{},orderId=String(data.order_id||id.split('::')[0]),rowId=String(data.row_id||id.split('::')[1]||'');
  // A row event must never recreate an order whose header was deleted.
  // Server-sequenced replay delivers the header before its child rows.
  let order=db.pending.find(x=>String(x.id)===orderId);
  if(order){
   order.rows=order.rows||[];
   const index=order.rows.findIndex((x,i)=>String(x.row_id||('legacy-'+orderId+'-'+i))===rowId);
   if(op.action==='delete'){if(index>=0)order.rows.splice(index,1)}
   else if(data.row){const row=JSON.parse(JSON.stringify(data.row));if(index>=0)order.rows[index]=row;else order.rows.push(row)}
  }
 }else if(['products','pending','shipments','importHistory','incomingHistory','factories'].includes(c)){
  const arr=db[c]||(db[c]=[]),key=x=>cloudOpKey(c,x),index=arr.findIndex(x=>key(x)===id);
  if(op.action==='delete'){if(index>=0)arr.splice(index,1)}
  else if(op.payload!==null&&op.payload!==undefined){
   const value=JSON.parse(JSON.stringify(op.payload));
   if(c==='products')delete value.stock
   if(c==='pending'){const old=index>=0?arr[index]:null;value.rows=Array.isArray(value.rows)?value.rows:(old?.rows||[])}
   if(index>=0)arr[index]=value;else{if(c==='pending')value.rows=value.rows||[];arr.push(value)}
  }
 }
 if(c==='products'&&op.action!=='delete'&&cloudStockReady)cloudQueueStockEnsure(id,0);
 cloudApplying=true;save();cloudApplying=false;
 cloudMetaBaseline=cloudMetaSnapshot(db);
 if(c==='products'||c==='factories')renderCatalog();
 if(c==='incomingHistory')renderSchedule();
 if(c==='pending'||c==='pending_rows'||c==='shipments')renderOrders();
 if(c==='importHistory')renderHistory('import');
 if(c==='incomingHistory'){renderHistory('incoming');renderRevisionHistory();renderVehicleIfOpen()}
 renderMore();
}
function cloudEqual(a,b){return cloudSerialize(a)===cloudSerialize(b)}
function cloudMerge3(base,local,remote,path=''){
 if(cloudEqual(local,base))return remote;
 if(cloudEqual(remote,base))return local;
 if(cloudEqual(local,remote))return local;
 const isObj=x=>x&&typeof x==='object'&&!Array.isArray(x);
 if(Array.isArray(base)||Array.isArray(local)||Array.isArray(remote)){
  const B=Array.isArray(base)?base:[],L=Array.isArray(local)?local:[],R=Array.isArray(remote)?remote:[];
  const keyed=[...B,...L,...R].every(x=>x&&typeof x==='object'&&!Array.isArray(x)&&(x.id!==undefined||x.date!==undefined));
  if(keyed){
   const key=x=>String(x.row_id??x.id??x.date),bm=new Map(B.map(x=>[key(x),x])),lm=new Map(L.map(x=>[key(x),x])),rm=new Map(R.map(x=>[key(x),x]));
   const order=[...R.map(key),...L.map(key),...B.map(key)],seen=new Set(),out=[];
   for(const k of order){
    if(seen.has(k))continue;seen.add(k);
    const hasB=bm.has(k),hasL=lm.has(k),hasR=rm.has(k),bv=bm.get(k),lv=lm.get(k),rv=rm.get(k);
    if(hasB&&!hasL&&!hasR)continue;
    // A deletion on one device must not erase a row that the other device
    // changed after the common base (for example a collected checkbox).
    if(hasB&&!hasL){if(cloudEqual(rv,bv))continue;out.push(rv);continue}
    if(hasB&&!hasR){if(cloudEqual(lv,bv))continue;out.push(lv);continue}
    if(!hasB){if(hasL&&hasR){const v=cloudMerge3(undefined,lv,rv,path+'['+k+']');if(v!==undefined)out.push(v)}else if(hasL)out.push(lv);else if(hasR)out.push(rv);continue}
    const v=cloudMerge3(bv,lv,rv,path+'['+k+']');if(v!==undefined)out.push(v);
   }
   return out;
  }
  // Primitive arrays (for example category names): additions from either device,
  // but a value that existed in the base survives only if both devices retain it.
  const primitive=[...B,...L,...R].every(x=>x===null||['string','number','boolean'].includes(typeof x));
  if(primitive){
   const id=x=>cloudSerialize(x),bm=new Set(B.map(id)),lm=new Set(L.map(id)),rm=new Set(R.map(id));
   const order=[...R,...L,...B],seen=new Set(),out=[];
   for(const x of order){const k=id(x);if(seen.has(k))continue;seen.add(k);if(bm.has(k)){if(lm.has(k)&&rm.has(k))out.push(x)}else if(lm.has(k)||rm.has(k))out.push(x)}
   return out;
  }
  // Non-keyed structured arrays are merged without duplicating identical entries.
  const out=[],seen=new Set();for(const x of [...R,...L]){const k=cloudSerialize(x);if(!seen.has(k)){seen.add(k);out.push(x)}}return out;
 }
 if(isObj(base)||isObj(local)||isObj(remote)){
  const B=isObj(base)?base:{},L=isObj(local)?local:{},R=isObj(remote)?remote:{},keys=new Set([...Object.keys(B),...Object.keys(L),...Object.keys(R)]),out={};
  for(const k of keys){const v=cloudMerge3(B[k],L[k],R[k],path+'.'+k);if(v!==undefined)out[k]=v}return out;
 }
 return local;
}
function cloudMergeLocalAndRemote(remote){
 const localRaw=normalizePendingRowIds(JSON.parse(JSON.stringify(db))),remoteRaw=normalizePendingRowIds(JSON.parse(JSON.stringify(remote)));
 const merged=cloudMerge3(undefined,cloudMetaSnapshot(localRaw),cloudMetaSnapshot(remoteRaw));
 const localProducts=new Map((localRaw.products||[]).map(p=>[String(p.id),p]));
 const remoteProducts=new Map((remoteRaw.products||[]).map(p=>[String(p.id),p]));
 for(const p of merged.products||[])delete p.stock
 cloudLastData=cloudMetaSerialize(remoteRaw);
 cloudApplySnapshot(merged);
 cloudMetaBaseline=cloudMetaSnapshot(remoteRaw);
}
function cloudOpQueueSave(){try{localStorage.setItem('bavarskiMetaOpQueue',JSON.stringify(cloudOpQueue))}catch(e){}}
function cloudOpQueueLoad(){try{const q=JSON.parse(localStorage.getItem('bavarskiMetaOpQueue')||'[]');if(Array.isArray(q))cloudOpQueue=q.filter(x=>x&&x.opId&&x.collection&&x.action&&x.entityId!==undefined)}catch(e){cloudOpQueue=[]}}
cloudOpQueueLoad();
async function cloudReconcileMetaQueue(){
 if(!cloudClient||!cloudOpQueue.length)return;
 const confirmed=new Set(),ids=cloudOpQueue.map(x=>x.opId).filter(Boolean);
 for(let i=0;i<ids.length;i+=100){const batch=ids.slice(i,i+100);const {data,error}=await cloudClient.from('bavarski_operations').select('op_id').in('op_id',batch);if(error)throw error;for(const row of data||[])if(row?.op_id)confirmed.add(row.op_id)}
 cloudOpQueue=cloudOpQueue.filter(x=>!confirmed.has(x.opId));
 // v50 and older outbox rows have no entity revision. Their age/order is unknowable,
 // so replaying them could resurrect deleted data. Preserve them in a local quarantine
 // for recovery, but never send them over the new concurrency protocol.
 // V69 compatibility: the existing Supabase RPC only accepts established collections.
 // Store schedule records inside the already-supported incomingHistory collection.
 cloudOpQueue=cloudOpQueue.map(op=>{
  if(op.collection==='scheduleEmployees'){
   const oldId=String(op.entityId),recordId='schedule_employee:'+oldId;
   return {...op,collection:'incomingHistory',entityId:recordId,payload:op.payload?{...op.payload,id:recordId,type:'schedule_employee'}:null};
  }
  if(op.collection==='scheduleShifts'){
   const oldId=String(op.entityId),recordId='schedule_shift:'+oldId;
   return {...op,collection:'incomingHistory',entityId:recordId,payload:op.payload?{...op.payload,id:recordId,type:'schedule_shift',employeeId:'schedule_employee:'+String(op.payload.employeeId)}:null};
  }
  return op;
 });
 const legacy=cloudOpQueue.filter(x=>!Number.isFinite(Number(x.expectedRevision)));
 if(legacy.length){try{const old=JSON.parse(localStorage.getItem('bavarskiMetaLegacyQueue')||'[]');localStorage.setItem('bavarskiMetaLegacyQueue',JSON.stringify([...old,...legacy]))}catch(e){}cloudOpQueue=cloudOpQueue.filter(x=>Number.isFinite(Number(x.expectedRevision)));}
 cloudOpQueueSave();
}
// Establish a local baseline immediately so offline edits enter the durable operation queue too.
cloudMetaBaseline=cloudMetaSnapshot(db);
function cloudOpKey(collection,item){return collection==='factories'?String(item):collection==='shipments'?String(item?.id??'')+'::'+String(item?.date??''):String(item?.id??item?.date??'')}
function cloudEnqueueMeta(collection,action,entityId,payload){
 const id=String(entityId),key=cloudEntityVersionKey(collection,id),base=cloudEntityVersions.get(key)??0;
 const queued=cloudOpQueue.filter(x=>x.collection===collection&&String(x.entityId)===id).length;
 cloudOpQueue.push({opId:crypto.randomUUID(),collection,action,entityId:id,payload:payload===undefined?null:JSON.parse(JSON.stringify(payload)),expectedRevision:base+queued});
 cloudOpQueueSave();
}
function cloudTrackMetaOps(){
 const next=cloudMetaSnapshot(db),prev=cloudMetaBaseline||next;
 // Orders are synchronized as a header plus independent row operations.
 // This prevents two phones checking different rows from overwriting each other.
 const beforeOrders=new Map((prev.pending||[]).map(x=>[String(x.id),x]));
 const afterOrders=new Map((next.pending||[]).map(x=>[String(x.id),x]));
 for(const [id] of beforeOrders)if(!afterOrders.has(id))cloudEnqueueMeta('pending','delete',id,null);
 for(const [id,order] of afterOrders){
  const old=beforeOrders.get(id);
  const header=x=>{const y={...x};delete y.rows;return y};
  if(!old||!cloudEqual(header(old),header(order)))cloudEnqueueMeta('pending','upsert',id,header(order));
  const oldRows=new Map((old?.rows||[]).map((r,i)=>[String(r.row_id||('legacy-'+id+'-'+i)),r]));
  const newRows=new Map((order.rows||[]).map((r,i)=>[String(r.row_id||('legacy-'+id+'-'+i)),r]));
  for(const [rid] of oldRows)if(!newRows.has(rid))cloudEnqueueMeta('pending_rows','delete',id+'::'+rid,{order_id:id,row_id:rid});
  for(const [rid,row] of newRows)if(!oldRows.has(rid)||!cloudEqual(oldRows.get(rid),row))cloudEnqueueMeta('pending_rows','upsert',id+'::'+rid,{order_id:id,row:{...row,row_id:rid}});
 }
 // Histories are first-class append/update/delete collections in the same confirmed operation log.
 for(const collection of ['products','shipments','importHistory','incomingHistory','factories']){
  const before=new Map((prev[collection]||[]).map(x=>[cloudOpKey(collection,x),x]));
  const after=new Map((next[collection]||[]).map(x=>[cloudOpKey(collection,x),x]));
  for(const [id] of before)if(!after.has(id))cloudEnqueueMeta(collection,'delete',id,null);
  for(const [id,value] of after)if(!before.has(id)||!cloudEqual(before.get(id),value))cloudEnqueueMeta(collection,'upsert',id,value);
 }
 const ba=prev.aliases||{},na=next.aliases||{};
 for(const k of Object.keys(ba))if(!(k in na))cloudEnqueueMeta('aliases','delete',k,null);
 for(const k of Object.keys(na))if(!(k in ba)||!cloudEqual(ba[k],na[k]))cloudEnqueueMeta('aliases','upsert',k,na[k]);
 cloudMetaBaseline=next;cloudOpQueueSave();if(cloudOpQueue.length)cloudDrainMetaOps();
}
async function cloudReloadAuthoritative(){
 const snapshot=await cloudFetchSyncSnapshot();
 await cloudLoadStock();
 renderCatalog();renderOrders();renderShopButtons();renderHistory('incoming');renderMore();renderVehicleIfOpen();
 await cloudReplayOperations();
 return snapshot;
}
async function cloudQuarantineConflict(op,serverData){
 const key=cloudEntityVersionKey(op.collection,op.entityId);
 const rejected=cloudOpQueue.filter(x=>cloudEntityVersionKey(x.collection,x.entityId)===key);
 try{const old=JSON.parse(localStorage.getItem('bavarskiMetaConflictQueue')||'[]');localStorage.setItem('bavarskiMetaConflictQueue',JSON.stringify([...old,...rejected.map(x=>({...x,serverRevision:serverData?.current_revision,conflictAt:new Date().toISOString()}))]))}catch(e){}
 cloudOpQueue=cloudOpQueue.filter(x=>cloudEntityVersionKey(x.collection,x.entityId)!==key);cloudOpQueueSave();
 await cloudReloadAuthoritative();
 setCloudStatus('Конфликт на другом телефоне: облачная версия восстановлена. Устаревшее локальное изменение сохранено отдельно и не перезаписало данные.');
}
async function cloudDrainMetaOps(){
 if(!cloudReady||cloudOpBusy||!cloudClient)return;cloudOpBusy=true;
 try{
  while(cloudOpQueue.length){
   const op=cloudOpQueue[0];
   if(!Number.isFinite(Number(op.expectedRevision))){cloudOpQueue.shift();cloudOpQueueSave();continue}
   cloudOwnOps.add(op.opId);setTimeout(()=>cloudOwnOps.delete(op.opId),30000);
   const {data,error}=await cloudClient.rpc('bavarski_apply_operation',{p_op_id:op.opId,p_collection:op.collection,p_action:op.action,p_entity_id:op.entityId,p_payload:op.payload,p_expected_revision:Number(op.expectedRevision)});
   if(error)throw error;
   if(data?.conflict){await cloudQuarantineConflict(op,data);if(cloudOpQueue.length)setTimeout(()=>cloudDrainMetaOps(),0);break}
   if(data?.applied!==true&&data?.duplicate!==true)throw new Error('Облако не подтвердило операцию');
   const revision=Number(data?.revision);
   if(Number.isFinite(revision))cloudEntityVersions.set(cloudEntityVersionKey(op.collection,op.entityId),revision);
   if(data?.updated_at)cloudLastUpdated=data.updated_at;cloudSeenOps.add(op.opId);
   cloudApplyMetaOp({op_id:op.opId,collection:op.collection,action:op.action,entity_id:op.entityId,payload:op.payload,entity_revision:revision});
   cloudOpQueue.shift();cloudOpQueueSave();
  }
  if(!cloudOpQueue.length)setCloudStatus('Облако подключено · все операции синхронизированы');
 }catch(e){
  console.error('BAVARSKI operation sync:',e);const msg=String(e?.message||e);
  if(/bavarski_apply_operation|PGRST202|Could not find the function|client upgrade required/i.test(msg))setCloudStatus('Нужно выполнить SQL-миграцию BAVARSKI v32 в Supabase. Очередь действий сохранена.');
  else setCloudStatus('Ошибка синхронизации действий. Очередь сохранена; повторим отправку.');
  setTimeout(()=>cloudDrainMetaOps(),5000);
 }finally{cloudOpBusy=false}
}
function cloudSubscribeOperations(){
 if(!cloudClient)return;
 if(cloudOpsChannel)cloudClient.removeChannel(cloudOpsChannel);
 cloudOpsChannel=cloudClient.channel('bavarski-operations-live')
  .on('postgres_changes',{event:'INSERT',schema:'public',table:'bavarski_operations'},payload=>{
   const op=payload.new;if(!op?.op_id)return;
   if(cloudOwnOps.has(op.op_id)){cloudSeenOps.add(op.op_id);return}
   // Apply live events immediately; per-entity revisions reject delayed/older events.
   // Events arriving during catch-up are buffered and replayed by server sequence.
   if(cloudReplayingOps){cloudRealtimeBuffer.push(op);return}
   cloudReceiveMetaOp(op);
  })
  .subscribe(status=>{
   if(status==='SUBSCRIBED'){
    cloudReplayOperations().then(()=>{
     if(cloudOpQueue.length)cloudDrainMetaOps();
     setCloudStatus('Облако подключено · изменения передаются в реальном времени');
    }).catch(e=>{
     console.error('BAVARSKI operation replay:',e);
     setCloudStatus('Ошибка получения журнала операций: '+(e.message||'проверь подключение'));
    });
   }else if(status==='CHANNEL_ERROR'||status==='TIMED_OUT'){
    setCloudStatus('Realtime временно недоступен. Изменения останутся в очереди и догрузятся при восстановлении связи.');
   }
  });
 if(cloudOpQueue.length)cloudDrainMetaOps();
}
function cloudApplyStockRow(row){
 if(!row||row.product_id===undefined)return false;
 const id=String(row.product_id),value=Math.max(0,Number(row.stock)||0);
 cloudStockValues.set(id,value);
 cloudStockEpoch++;
 return true;
}
function cloudApplyStockRows(rows){
 const next=new Map();
 for(const row of rows||[]){if(!row||row.product_id===undefined)continue;next.set(String(row.product_id),Math.max(0,Number(row.stock)||0))}
 cloudStockValues=next;cloudStockReady=true;cloudStockEpoch++;
 cloudClearEmbeddedStocks();cloudApplying=true;save();cloudApplying=false;
 renderCatalog();renderOrders();
}
async function cloudLoadStock(){
 if(!cloudClient)throw new Error('Supabase client unavailable');
 let {data,error}=await cloudClient.from('bavarski_stock').select('product_id,stock,last_op_id,updated_at');if(error)throw error;
 const present=new Set((data||[]).map(row=>String(row.product_id)));
 const missing=(db.products||[]).filter(p=>!present.has(String(p.id))).map(p=>{const queued=cloudStockQueue.find(x=>x.ensure&&String(x.id)===String(p.id));return {product_id:String(p.id),stock:Math.max(0,Number(queued?.stock??queued?.delta)||0)}});
 if(missing.length){const ensured=await cloudClient.rpc('bavarski_stock_ensure_many',{p_items:missing});if(ensured.error)throw ensured.error;const reread=await cloudClient.from('bavarski_stock').select('product_id,stock,last_op_id,updated_at');if(reread.error)throw reread.error;data=reread.data||[]}
 cloudApplyStockRows(data);
 if(!cloudStockChannel)cloudStockChannel=cloudClient.channel('bavarski-stock-live-v59').on('postgres_changes',{event:'*',schema:'public',table:'bavarski_stock'},()=>{
  // Realtime is only a wake-up signal. Read the authoritative current table;
  // never trust an event payload that may arrive out of order.
  cloudRefreshStockValues().catch(e=>console.warn('BAVARSKI Realtime stock refresh:',e));
 }).subscribe();
}
async function cloudRefreshStockValues(){
 if(!cloudClient)return;
 if(cloudStockBusy){cloudStockRefreshPending=true;return}
 const request=++cloudStockFetchSeq;
 const {data,error}=await cloudClient.from('bavarski_stock').select('product_id,stock,last_op_id,updated_at');
 if(error)throw error;
 if(request!==cloudStockFetchSeq||cloudStockBusy)return;
 cloudApplyStockRows(data||[]);
}
async function cloudForceReloadStock(){
 if(!cloudClient)throw new Error('Supabase client unavailable');
 await cloudRefreshStockValues();
}
async function cloudDrainStockQueue(){
 if(!cloudStockReady||!cloudClient)return;if(cloudStockDrainPromise)return cloudStockDrainPromise;
 cloudStockDrainPromise=(async()=>{
  cloudStockBusy=true;
  try{
   while(cloudStockQueue.length){
    const op=cloudStockQueue[0];
    if(op.ensure){const {error}=await cloudClient.rpc('bavarski_stock_ensure_many',{p_items:[{product_id:String(op.id),stock:Math.max(0,Number(op.stock??op.delta)||0)}]});if(error)throw error}
    else{const {error}=await cloudClient.rpc('bavarski_stock_apply',{p_op_id:op.opId,p_product_id:String(op.id),p_delta:Number(op.delta)||0,p_set_value:op.setValue===undefined?null:Math.max(0,Number(op.setValue)||0)});if(error)throw error}
    // Remove an outbox entry only after reading the current row with its server timestamp.
    const q=await cloudClient.from('bavarski_stock').select('product_id,stock,last_op_id,updated_at').eq('product_id',String(op.id)).maybeSingle();if(q.error)throw q.error;if(!q.data)throw new Error('Облако не вернуло подтверждённый остаток');
    cloudStockFetchSeq++;cloudApplyStockRow(q.data);cloudStockQueue.shift();cloudQueueSave();cloudClearEmbeddedStocks();cloudApplying=true;save();cloudApplying=false;renderCatalog();renderOrders();
   }
   const request=++cloudStockFetchSeq;const {data,error}=await cloudClient.from('bavarski_stock').select('product_id,stock,last_op_id,updated_at');if(error)throw error;if(request===cloudStockFetchSeq&&!cloudStockQueue.length)cloudApplyStockRows(data);
   setCloudStatus('Облако подключено · остатки синхронизированы');
  }catch(e){console.error('BAVARSKI stock sync:',e);setCloudStatus('Ошибка синхронизации остатков. Операция сохранена в очереди; повторим отправку.');setTimeout(()=>cloudDrainStockQueue(),3000)}
  finally{cloudStockBusy=false;if(cloudStockRefreshPending){cloudStockRefreshPending=false;setTimeout(()=>cloudRefreshStockValues().catch(e=>console.warn('BAVARSKI deferred stock refresh:',e)),0)}}
 })();
 try{return await cloudStockDrainPromise}finally{cloudStockDrainPromise=null;if(cloudStockQueue.length)setTimeout(()=>cloudDrainStockQueue(),0)}
}
async function pollCloud(){
 if(!cloudReady||!cloudClient)return;
 // Never wait for the metadata journal before refreshing the stock display.
 if(!cloudStockRefreshBusy){
  cloudStockRefreshBusy=true;
  try{await cloudRefreshStockValues()}
  catch(e){console.warn('BAVARSKI stock display refresh:',e);setCloudStatus('Не удалось обновить отображение остатков: '+(e?.message||'повторим автоматически'))}
  finally{cloudStockRefreshBusy=false}
 }
 // Metadata replay remains its existing process and cannot block stock polling.
 if(!cloudPollBusy){
  cloudPollBusy=true;
  cloudReplayOperations().catch(e=>{console.warn('BAVARSKI metadata catch-up:',e);setCloudStatus('Не удалось обновить журнал операций: '+(e?.message||'повторим автоматически'))}).finally(()=>{cloudPollBusy=false});
 }
}
function setCloudStatus(message){const text=String(message||'');const ok=/все операции синхронизированы|остатки синхронизированы|облако подключено|подключено · журнал и остатки проверены|изменения передаются в реальном времени|единый снимок и версии подтверждены|версии записей проверены/i.test(text);const bad=/ошибка|не удалось|не подключено|недоступ|не доступно|не загрузил|pin не подошёл|нужно выполнить sql|конфликт на другом телефоне/i.test(text);const state=bad?'error':ok?'ready':'syncing';const short=bad?'ОШИБКА':ok?'ОБЛАКО ОК':/провер|подключаем/i.test(text)?'ПРОВЕРКА':'СИНХР.';for(const id of ['globalCloudStatus','cloudStatus']){const el=document.getElementById(id);if(el){el.textContent=id==='globalCloudStatus'?short:text;el.title=text;el.classList.remove('cloud-ready','cloud-syncing','cloud-error');el.classList.add('cloud-'+state)}}}
async function restoreCloud(){
 if(!cloudClient||cloudReady||cloudRestoreBusy)return;cloudRestoreBusy=true;
 try{
  await hydrationPromise;setCloudStatus('Проверяем сохранённое подключение…');
  const {data:sessionData,error:sessionError}=await cloudClient.auth.getSession();if(sessionError)throw sessionError;
  if(!sessionData?.session){setCloudStatus('Облако не подключено. Нажми «Подключить общую базу» один раз.');return}
  const snapshot=await cloudFetchSyncSnapshot();
  await cloudReconcileMetaQueue();await cloudLoadStock();
  renderCatalog();renderOrders();renderShopButtons();renderHistory('incoming');renderMore();
  startCloudPolling();cloudSubscribeOperations();await cloudReplayOperations();
  if(cloudOpQueue.length)await cloudDrainMetaOps();if(cloudStockQueue.length)await cloudDrainStockQueue();
  await cloudReplayOperations();await cloudForceReloadStock();if(cloudReady)await photoRefreshOrderCounts();
  setCloudStatus('Облако подключено · единый снимок и версии подтверждены');
 }catch(e){console.warn('BAVARSKI cloud restore:',e);const msg=String(e?.message||e);setCloudStatus(/bavarski_get_sync_snapshot|PGRST202|Could not find the function/i.test(msg)?'Нужно выполнить SQL-миграцию BAVARSKI v32 в Supabase.':'Не удалось восстановить облако: '+(e.message||'проверь интернет'))}
 finally{cloudRestoreBusy=false}
}
async function connectCloud(){
 await hydrationPromise;const pin=document.getElementById('cloudPin')?.value.trim()||'';if(!/^\d{4}$/.test(pin))return alert('Введи свой четырёхзначный PIN');if(!cloudClient)return alert('Не загрузился модуль облака. Проверь интернет и обнови страницу.');
 const btn=document.getElementById('cloudConnectBtn');if(btn)btn.disabled=true;setCloudStatus('Подключаемся…');
 try{
  let {data:sessionData,error:sessionError}=await cloudClient.auth.getSession();if(sessionError)throw sessionError;if(!sessionData.session){const signed=await cloudClient.auth.signInAnonymously();if(signed.error)throw signed.error}
  const joined=await cloudClient.rpc('bavarski_join',{p_pin:pin});if(joined.error)throw joined.error;if(joined.data!==true){setCloudStatus('PIN не подошёл. Проверь и попробуй ещё раз.');return alert('Неверный PIN')}
  const snapshot=await cloudFetchSyncSnapshot();
  await cloudReconcileMetaQueue();await cloudLoadStock();renderCatalog();renderOrders();renderShopButtons();renderHistory('incoming');renderMore();
  startCloudPolling();cloudSubscribeOperations();await cloudReplayOperations();if(cloudOpQueue.length)await cloudDrainMetaOps();if(cloudStockQueue.length)await cloudDrainStockQueue();await cloudReplayOperations();await cloudForceReloadStock();if(cloudReady)await photoRefreshOrderCounts();
  document.getElementById('cloudPin').value='';setCloudStatus('Подключено · версии записей проверены, изменения передаются в реальном времени');chatBackgroundInit();
 }catch(e){console.error('BAVARSKI cloud connect:',e);cloudApplying=false;const msg=String(e?.message||e);setCloudStatus(/bavarski_get_sync_snapshot|PGRST202|Could not find the function/i.test(msg)?'Нужно выполнить SQL-миграцию BAVARSKI v32 в Supabase.':'Ошибка подключения: '+(e.message||'проверь интернет и настройки'));alert('Не удалось подключиться: '+(e.message||'неизвестная ошибка'))}
 finally{if(btn)btn.disabled=false}
}
async function hydrate(){
 // V51: localStorage/IndexedDB are never read to hydrate application data.
 // The first visible business state is rendered only after the cloud snapshot loads.
 db=normalizePendingRowIds(structuredClone(defaults));
 cloudClearEmbeddedStocks();
 cloudMetaBaseline=cloudMetaSnapshot(db);
}
// V69: shared employee shift calendar. Employees are archived, never hard-deleted,
// so older months remain readable and their shift records stay intact.
let scheduleMonthDate=new Date(new Date().getFullYear(),new Date().getMonth(),1);
let scheduleTouchStartX=null;
let scheduleEditMode=false;
function scheduleEmployees(){return (db.incomingHistory||[]).filter(x=>x?.type==='schedule_employee'&&x.active!==false).sort((a,b)=>String(a.name).localeCompare(String(b.name),'ru'))}
function scheduleShifts(){return (db.incomingHistory||[]).filter(x=>x?.type==='schedule_shift')}
function scheduleDateKey(y,m,d){return `${y}-${String(m+1).padStart(2,'0')}-${String(d).padStart(2,'0')}`}
function renderSchedule(){
 const monthHost=document.getElementById('scheduleMonth'),gridHost=document.getElementById('scheduleGrid'),statsHost=document.getElementById('scheduleStats'),fillButton=document.getElementById('scheduleFillButton');
 if(!monthHost||!gridHost||!statsHost)return;
 if(fillButton){fillButton.textContent=scheduleEditMode?'ЗАВЕРШИТЬ ЗАПОЛНЕНИЕ':'ЗАПОЛНИТЬ ГРАФИК';fillButton.setAttribute('aria-pressed',String(scheduleEditMode));}
 const y=scheduleMonthDate.getFullYear(),m=scheduleMonthDate.getMonth(),days=new Date(y,m+1,0).getDate(),shifts=scheduleShifts(),activeEmployees=scheduleEmployees(),monthPrefix=`${y}-${String(m+1).padStart(2,'0')}-`,archivedWithHistory=(db.incomingHistory||[]).filter(x=>x?.type==='schedule_employee'&&x.active===false&&shifts.some(s=>String(s.employeeId)===String(x.id)&&s.date?.startsWith(monthPrefix))),employees=[...activeEmployees,...archivedWithHistory].sort((a,b)=>String(a.name).localeCompare(String(b.name),'ru'));
 monthHost.textContent=new Intl.DateTimeFormat('ru-RU',{month:'long',year:'numeric'}).format(scheduleMonthDate);
 const prefix=`${y}-${String(m+1).padStart(2,'0')}-`,monthShifts=shifts.filter(x=>x.date?.startsWith(prefix)&&employees.some(e=>String(e.id)===String(x.employeeId)));
 statsHost.innerHTML=`<span>Сотрудников: <b>${activeEmployees.length}</b></span><span>Смен за месяц: <b>${monthShifts.length}</b></span>`;
 if(!employees.length){gridHost.innerHTML='<div class="schedule-empty">Пока нет сотрудников. Добавь первого сотрудника выше.</div>';return}
 const weekdays=['ПН','ВТ','СР','ЧТ','ПТ','СБ','ВС'];let html='<div class="schedule-grid-wrap" id="scheduleGridScroller"><table class="schedule-grid"><thead><tr><th class="employee-cell">Сотрудник</th>';
 for(let d=1;d<=days;d++){const dow=(new Date(y,m,d).getDay()+6)%7;html+=`<th class="${dow>=5?'schedule-weekend':''}">${weekdays[dow]}<br>${String(d).padStart(2,'0')}</th>`}
 html+='</tr></thead><tbody>';
 const today=scheduleDateKey(new Date().getFullYear(),new Date().getMonth(),new Date().getDate());
 for(const emp of employees){const archived=emp.active===false,employeeShiftCount=monthShifts.filter(x=>String(x.employeeId)===String(emp.id)).length;const removeButton=scheduleEditMode&&!archived?`<button class="schedule-remove" title="Удалить сотрудника" aria-label="Удалить ${esc(emp.name)}" onclick="archiveScheduleEmployee('${String(emp.id)}')">×</button>`:'';html+=`<tr><td class="employee-cell"><div class="schedule-employee-name"><span title="${esc(emp.name)}">${esc(emp.name)}${archived?' · архив':''}</span><b class="schedule-employee-count" title="Смен за месяц">${employeeShiftCount}</b>${removeButton}</div></td>`;
  for(let d=1;d<=days;d++){const date=scheduleDateKey(y,m,d),dow=(new Date(y,m,d).getDay()+6)%7,active=shifts.some(x=>String(x.employeeId)===String(emp.id)&&x.date===date);html+=`<td class="schedule-cell ${dow>=5?'schedule-weekend-cell':''} ${date===today?'today':''}"><button ${(!scheduleEditMode||archived)?'disabled':''} class="${active?'active':''}" aria-label="${esc(emp.name)}, ${date}, ${active?'рабочая смена':'выходной'}" title="${date}" ${scheduleEditMode&&!archived?`onclick="toggleScheduleShift('${String(emp.id)}','${date}')"`:''}>${active?'•':''}</button></td>`}
  html+='</tr>';
 }
 html+='</tbody></table></div>';gridHost.innerHTML=html;
 const screen=document.getElementById('schedule');if(screen){screen.ontouchstart=e=>{if(e.target.closest('.schedule-grid-wrap')){scheduleTouchStartX=null;return}scheduleTouchStartX=e.touches?.[0]?.clientX??null};screen.ontouchend=e=>{if(scheduleTouchStartX===null)return;const dx=(e.changedTouches?.[0]?.clientX??scheduleTouchStartX)-scheduleTouchStartX;scheduleTouchStartX=null;if(Math.abs(dx)>75)changeScheduleMonth(dx<0?1:-1)}}
}
function changeScheduleMonth(delta){scheduleMonthDate=new Date(scheduleMonthDate.getFullYear(),scheduleMonthDate.getMonth()+Number(delta),1);renderSchedule()}
function toggleScheduleEditor(){scheduleEditMode=!scheduleEditMode;renderSchedule();if(scheduleEditMode)document.getElementById('scheduleGrid')?.scrollIntoView({behavior:'smooth',block:'start'})}
function openScheduleEmployeeModal(){const modal=document.getElementById('scheduleEmployeeModal');const field=document.getElementById('scheduleEmployeeName');if(modal)modal.classList.remove('hidden');if(field){field.value='';setTimeout(()=>field.focus(),80)}}
function closeScheduleEmployeeModal(){document.getElementById('scheduleEmployeeModal')?.classList.add('hidden')}
function addScheduleEmployee(){const field=document.getElementById('scheduleEmployeeName'),name=String(field?.value||'').trim();if(!name){alert('Введи имя сотрудника.');field?.focus();return}if(scheduleEmployees().some(x=>x.name.toLocaleLowerCase('ru')===name.toLocaleLowerCase('ru'))){alert('Сотрудник с таким именем уже есть.');return}db.incomingHistory=db.incomingHistory||[];db.incomingHistory.push({id:'schedule_employee:'+crypto.randomUUID(),type:'schedule_employee',name,active:true,createdAt:new Date().toISOString()});save();closeScheduleEmployeeModal();renderSchedule();showSaveToast('Сотрудник добавлен')}
function archiveScheduleEmployee(id){const emp=scheduleEmployees().find(x=>String(x.id)===String(id));if(!emp)return;if(!confirm(`Удалить сотрудника «${emp.name}» из текущего списка? Старые графики и смены сохранятся.`))return;emp.active=false;emp.archivedAt=new Date().toISOString();save();renderSchedule();showSaveToast('Сотрудник удалён из списка')}
function toggleScheduleShift(employeeId,date){if(!scheduleEditMode)return;const emp=scheduleEmployees().find(x=>String(x.id)===String(employeeId));if(!emp)return;const grid=document.getElementById('scheduleGrid'),gridRect=grid?.getBoundingClientRect(),gridTop=gridRect?.top??null,pageY=window.scrollY,gridScroller=document.getElementById('scheduleGridScroller'),gridLeft=gridScroller?.scrollLeft??0;db.incomingHistory=db.incomingHistory||[];const shifts=scheduleShifts(),existing=shifts.find(x=>String(x.employeeId)===String(employeeId)&&x.date===date);if(existing)db.incomingHistory.splice(db.incomingHistory.indexOf(existing),1);else db.incomingHistory.push({id:'schedule_shift:'+crypto.randomUUID(),type:'schedule_shift',employeeId:String(employeeId),date,createdAt:new Date().toISOString()});save();renderSchedule();showSaveToast('Смена сохранена');requestAnimationFrame(()=>{const nextGrid=document.getElementById('scheduleGrid'),nextRect=nextGrid?.getBoundingClientRect();if(gridTop!==null&&nextRect){const delta=nextRect.top-gridTop;window.scrollTo(0,Math.max(0,window.scrollY+delta))}else window.scrollTo(0,pageY);const nextScroller=document.getElementById('scheduleGridScroller');if(nextScroller)nextScroller.scrollLeft=gridLeft})}

function show(id){if(id!=='schedule')scheduleEditMode=false;const homeBrand=document.getElementById('homeBrand');if(homeBrand)homeBrand.classList.toggle('hidden',id!=='home');document.querySelectorAll('.screen').forEach(x=>x.classList.toggle('active',x.id===id));document.querySelectorAll('.tabbar button').forEach(x=>x.classList.toggle('active',x.dataset.tab===id));if(id==='catalog')renderCatalog();if(id==='schedule')renderSchedule();if(id==='orders')renderOrders();if(id==='incoming')renderHistory('incoming');if(id==='more')renderMore();if(id==='orders')renderShopButtons();if(id==='voice')renderVoiceShopButtons();const fuelLauncher=document.getElementById('vehicleFuelLauncher');if(fuelLauncher)fuelLauncher.classList.toggle('hidden',id!=='home');const chatLauncher=document.getElementById('chatLauncher');if(chatLauncher)chatLauncher.classList.toggle('hidden',id!=='home');if(id==='home')renderHomeAlerts();if(id==='vehicle')renderVehicle();if(id==='analytics')renderAnalytics();if(id==='route')renderRoute();if(id==='service')renderVehicleService();if(id==='globalSearch')renderGlobalSearch();if(id==='dashboardSettings')renderDashboardSettings();if(id==='chat')chatOpen()}
function norm(s){return (s||'').toLowerCase().replace(/ё/g,'е').replace(/[^а-яa-z0-9 ]/gi,' ').replace(/\s+/g,' ').trim()}
function lev(a,b){let v=Array.from({length:b.length+1},(_,i)=>i);for(let i=1;i<=a.length;i++){let p=v[0];v[0]=i;for(let j=1;j<=b.length;j++){let t=v[j];v[j]=Math.min(v[j]+1,v[j-1]+1,p+(a[i-1]===b[j-1]?0:1));p=t}}return v[b.length]}
function matchProduct(raw){let n=norm(raw);if(db.aliases[n]){const p=db.products.find(p=>p.name===db.aliases[n]);if(p)return {product:p,candidates:[p]}}let exact=db.products.find(p=>norm(p.name)===n);if(exact)return {product:exact,candidates:[exact]};let scored=db.products.map(p=>({p,score:1-lev(n,norm(p.name))/Math.max(n.length,norm(p.name).length,1)})).sort((a,b)=>b.score-a.score);let top=scored.filter(x=>x.score>=Math.max(.43,scored[0].score-.17)).slice(0,4);return {product:scored[0]?.score>=.72?scored[0].p:null,candidates:top.map(x=>x.p)}}
function parseLines(text,mode){return text.split(/\n|\r/).map(line=>line.trim()).filter(Boolean).map(line=>{let checked=/☑|✓|✔|\[\s*x\s*\]/i.test(line),unchecked=/☐|□|\[\s*\]/i.test(line);let marked=checked||unchecked;let clean=line.replace(/☑|☐|□|✓|✔|\[\s*x\s*\]|\[\s*\]/gi,' ').replace(/^\s*[-*•]\s*/, '').trim();let qtyMatch=clean.match(/(?:[xх×]\s*)?(\d+)\s*(?:шт\.?|кег\.?|ящ\.?|л\.?\b)?\s*$/i);let qty=qtyMatch?Math.max(1,parseInt(qtyMatch[1],10)):1;let name=qtyMatch?clean.slice(0,qtyMatch.index).replace(/[—–,:;\-]+$/,'').trim():clean;name=name.replace(/\s*[xх×]\s*$/,'').trim();if(!name)return null;let m=matchProduct(name);return {line,name,qty,checked:mode==='import'?(marked?checked:false):true,selected:m.product?.name||'',candidates:m.candidates.map(p=>p.name)}}).filter(Boolean)}
function parseText(mode){let text=document.getElementById(mode==='import'?'importText':'incomingText').value;let rows=parseLines(text,mode);drafts[mode]=rows;let box=document.getElementById(mode==='import'?'importRows':'incomingRows');box.classList.remove('hidden');box.innerHTML=`<div class="row between"><b>Проверка распознавания</b><span class="badge">${rows.length} строк</span></div>`+(rows.length?rows.map((r,i)=>`<div class="itemline"><div><b>${esc(r.name)}</b><div class="tiny">${esc(r.line)} · ${r.qty} шт.</div>${mode==='import'?`<label class="tiny"><input type="checkbox" ${r.checked?'checked':''} onchange="toggleChecked('${mode}',${i},this.checked)"> Списать</label>`:''}</div><div>${r.candidates.length?`<select class="field" onchange="selectMatch('${mode}',${i},this.value)"><option value="">${r.selected?'✓ '+esc(r.selected):'Выбрать товар'}</option>${r.candidates.map(n=>`<option value="${esc(n)}">${esc(n)}</option>`).join('')}</select>`:`<span class="badge">Нет совпадения</span>`}</div></div>`).join(''):`<div class="empty">Строки не найдены</div>`)+`<button class="btn" onclick="applyParsed('${mode}')">${mode==='import'?'Подтвердить списание':'Оприходовать товар'}</button>`;let status=document.getElementById(mode==='import'?'importStatus':'incomingStatus');if(status)status.textContent='Проверь названия и количество. Если совпадение неверное — выбери правильный товар.'}
function toggleChecked(mode,i,v){drafts[mode][i].checked=v}function selectMatch(mode,i,v){let r=drafts[mode][i];if(!v)return;r.selected=v;db.aliases[norm(r.name)]=v;save()}
function applyParsed(mode){if(!cloudStockMutationReady())return;let rows=drafts[mode],added=[],skipped=[],changes=[],stockOps=[],projected=new Map();for(const r of rows){if(mode==='import'&&!r.checked)continue;let p=db.products.find(p=>p.name===r.selected);if(!p){skipped.push(`${r.name} (${r.qty})`);continue}let current=projected.has(String(p.id))?projected.get(String(p.id)):cloudStockNumber(p.id);if(current===null){skipped.push(`${r.name} (остаток не загружен)`);continue}if(mode==='import'){const actual=Math.min(current,Number(r.qty)||0);if(actual>0){stockOps.push({id:p.id,delta:-actual});projected.set(String(p.id),current-actual)}added.push(`${p.name} −${actual}`);changes.push({productId:String(p.id),name:p.name,qty:actual})}else{const qty=Number(r.qty)||0;if(qty>0){stockOps.push({id:p.id,delta:qty});projected.set(String(p.id),current+qty)}added.push(`${p.name} +${qty}`);changes.push({productId:String(p.id),name:p.name,qty})}}for(const op of stockOps)cloudQueueStockDelta(op.id,op.delta);let entry={id:crypto.randomUUID(),date:new Date().toISOString(),done:added,skipped,...(mode==='incoming'?{changes}:{})};(mode==='import'?db.importHistory:db.incomingHistory).unshift(entry);save();drafts[mode]=[];document.getElementById(mode==='import'?'importRows':'incomingRows').classList.add('hidden');document.getElementById(mode==='import'?'importText':'incomingText').value='';let status=document.getElementById(mode==='import'?'importStatus':'incomingStatus');if(status)status.textContent=`Готово. Обработано: ${added.length}, пропущено: ${skipped.length}`;renderHistory(mode);renderCatalog()}
function undoLastIncoming(){if(!cloudStockMutationReady())return;const entry=db.incomingHistory?.find(e=>!['revision','vehicle_fuel','vehicle_oil','schedule_employee','schedule_shift','vehicle_service','service_reminder','app_settings','delivery_route','delivery_route_archive'].includes(e?.type));if(!entry)return alert('Нет прихода для отмены');let changes=Array.isArray(entry.changes)?entry.changes:null;if(!changes){changes=[];for(const line of entry.done||[]){const m=String(line).match(/^(.*) \+(\d+(?:[.,]\d+)?)$/);if(!m)return alert('Эту старую запись нельзя безопасно отменить автоматически. Удали её вручную после проверки остатков.');const product=db.products.find(p=>p.name===m[1]);if(!product)return alert(`Товар «${m[1]}» уже отсутствует в каталоге. Отмена остановлена.`);changes.push({productId:String(product.id),name:product.name,qty:Number(m[2].replace(',','.'))})}}if(!changes.length)return alert('В этой записи нет добавленных товаров');if(!confirm(`Отменить последний приход от ${new Date(entry.date).toLocaleString('ru-RU')}?\nОстатки будут уменьшены на количество из этой записи.`))return;const ops=[];for(const c of changes){const product=db.products.find(p=>String(p.id)===String(c.productId));if(!product)return alert(`Товар «${c.name}» не найден. Остатки не изменены.`);const current=cloudStockNumber(c.productId);if(current===null)return alert(`Облачный остаток товара «${c.name}» не загружен.`);const qty=Math.min(current,Number(c.qty)||0);if(qty>0)ops.push({id:c.productId,delta:-qty})}for(const op of ops)cloudQueueStockDelta(op.id,op.delta);db.incomingHistory.splice(db.incomingHistory.indexOf(entry),1);save();renderHistory('incoming');renderCatalog();alert('Отмена прихода отправлена в облако. Остатки обновятся после подтверждения Supabase.')}

function renderHistory(mode){
 const source=mode==='import'?db.importHistory:db.incomingHistory;
 const arr=mode==='incoming'?source.filter(e=>!['revision','vehicle_fuel','vehicle_oil','schedule_employee','schedule_shift','vehicle_service','service_reminder','app_settings','delivery_route','delivery_route_archive'].includes(e?.type)):source;
 const id=mode==='import'?'importHistory':'incomingHistory';
 const ordered=arr.map(e=>({e,index:source.indexOf(e)}));
 if(mode==='incoming')ordered.sort((a,b)=>(Date.parse(b.e.date)||0)-(Date.parse(a.e.date)||0));
 const undo=mode==='incoming'?'<button class="btn small danger" onclick="undoLastIncoming()" '+(arr.length?'':'disabled')+'>Отменить последний приход</button>':'';
 document.getElementById(id).innerHTML='<div class="row between"><b>История операций</b></div>'+undo+(ordered.length?ordered.map(({e,index})=>`<details class="history-entry compact-history" data-disclosure="history:${esc(e.id||[mode,e.date,(e.done||[]).join('|')].join(':'))}"><summary class="shipment-summary"><b>${mode==='import'?'Списание':'Приход'}</b><span class="tiny">${new Date(e.date).toLocaleString('ru-RU')}</span><span class="pending-summary-arrow">⌄</span></summary><div class="history-lines">${esc((e.done||[]).join('\n')||'Нет изменений')}</div>${e.skipped?.length?`<div class="history-lines" style="color:#ff9a9a">Пропущено:\n${esc(e.skipped.join('\n'))}</div>`:''}<div class="history-actions"><button class="btn small danger" onclick="deleteHistoryEntry('${mode}',${index})">Удалить запись</button></div></details>`).join(''):'<div class="empty">История пока пуста</div>')
}
function deleteHistoryEntry(mode,index){let arr=mode==='import'?db.importHistory:mode==='incoming'?db.incomingHistory:db.shipments;if(!arr?.[index])return;if(confirm('Удалить эту запись истории?')){if(mode==='shipments'&&arr[index]?.id)photoDeleteOwner(String(arr[index].id)).catch(()=>{});arr.splice(index,1);save();if(mode==='import'||mode==='incoming')renderHistory(mode);if(mode==='incoming')renderRevisionHistory();else if(mode==='shipments')renderOrders();renderMore()}}
function clearHistory(mode){let arr=mode==='import'?db.importHistory:mode==='incoming'?db.incomingHistory:db.shipments;if(!arr?.length)return;if(confirm('Удалить всю эту историю?')){if(mode==='shipments')Promise.all(arr.map(e=>e?.id?photoDeleteOwner(String(e.id)):Promise.resolve())).catch(()=>{});arr.length=0;save();if(mode==='import'||mode==='incoming')renderHistory(mode);if(mode==='incoming')renderRevisionHistory();else if(mode==='shipments')renderOrders();renderMore()}}
let vehicleSection='fuel',vehicleModalState=null,vehicleReportText='',vehicleFuelEdit=null;
const vehicleFuelEditFields=['amount','liters','tripKm'];
function findVehicleFuelEntry(key){
 const matches=(db.incomingHistory||[]).filter(e=>e?.type==='vehicle_fuel'&&cloudOpKey('incomingHistory',e)===key);
 return key&&matches.length===1?matches[0]:null;
}
function openVehicleFuelEdit(key){
 const e=findVehicleFuelEntry(key),dialog=document.getElementById('vehicleFuelEditDialog');
 if(!e)return alert('Запись заправки не найдена.');
 vehicleFuelEdit={key,before:vehicleFuelEditFields.map(field=>e[field])};
 for(const field of vehicleFuelEditFields)dialog.querySelector('[name="'+field+'"]').value=e[field]??'';
 dialog.querySelector('.vehicle-fuel-edit-date').textContent=vehicleDate(e.date);
 dialog.showModal();
}
function saveVehicleFuelEdit(event){
 event.preventDefault();
 const edit=vehicleFuelEdit;
 if(!edit)return;
 const e=findVehicleFuelEntry(edit.key);
 if(!e||!vehicleFuelEditFields.every((field,i)=>e[field]===edit.before[i])){
  document.getElementById('vehicleFuelEditDialog').close();
  return alert('Запись изменилась на другом устройстве. Открой её заново.');
 }
 const values={};
 for(const field of vehicleFuelEditFields){
  const raw=event.currentTarget.elements.namedItem(field).value.trim();
  const value=Number(raw.replace(',','.'));
  if(!raw||!Number.isFinite(value)||value<0||(field!=='tripKm'&&value<=0))return alert('Проверь сумму, литры и пробег.');
  values[field]=value;
 }
 if(vehicleFuelEditFields.some(field=>e[field]!==values[field])){
  Object.assign(e,values);
  save();
  renderVehicle();
 }
 document.getElementById('vehicleFuelEditDialog').close();
}
function renderVehicleIfOpen(){if(document.getElementById('vehicle')?.classList.contains('active'))renderVehicle()}
function vehicleDate(value){const d=new Date(value);return Number.isNaN(d.getTime())?'—':d.toLocaleDateString('ru-RU')+' · '+d.toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'})}
function renderVehicle(){
 const host=document.getElementById('vehicleContent');if(!host)return;
 const fuel=(db.incomingHistory||[]).filter(e=>e?.type==='vehicle_fuel').slice().sort((a,b)=>(Date.parse(b.date)||0)-(Date.parse(a.date)||0));
 const oil=(db.incomingHistory||[]).filter(e=>e?.type==='vehicle_oil').slice().sort((a,b)=>(Date.parse(b.date)||0)-(Date.parse(a.date)||0));
 const tabs=`<div class="vehicle-tabs"><button class="${vehicleSection==='fuel'?'active':''}" onclick="setVehicleSection('fuel')">ЗАПРАВКА</button><button class="${vehicleSection==='oil'?'active':''}" onclick="setVehicleSection('oil')">ЗАМЕНА МАСЛА</button></div>`;
 if(vehicleSection==='fuel'){
  host.innerHTML=tabs+`<button class="btn vehicle-action" onclick="openVehicleEntry('fuel')">ЗАПРАВИТЬСЯ</button><div class="section-title">История заправок</div>`+(fuel.length?fuel.map(e=>`<div class="panel vehicle-entry vehicle-fuel-entry"><button type="button" class="vehicle-fuel-pencil" data-entry-key="${esc(cloudOpKey('incomingHistory',e))}" onclick="openVehicleFuelEdit(this.dataset.entryKey)" aria-label="Редактировать заправку: ${esc(vehicleDate(e.date))}" title="Редактировать заправку"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 5 4 4M4 20l4.5-1 11-11a2.8 2.8 0 0 0-4-4l-11 11z"/></svg></button><div class="tiny">${vehicleDate(e.date)}</div><div>Сумма: <b>${vehicleFormat(e.amount)} ₽</b></div><div>Литры: <b>${vehicleFormat(e.liters)} л</b></div><div>Пробег: <b>${vehicleFormat(e.tripKm)} км</b></div></div>`).join(''):'<div class="empty">Заправок пока нет</div>')+`<button class="btn vehicle-report" onclick="openFuelReportChoices()">СФОРМИРОВАТЬ ТОПЛИВНЫЙ ОТЧЁТ</button>`;
 }else{
  host.innerHTML=tabs+`<button class="btn vehicle-action" onclick="openVehicleEntry('oil')">ЗАМЕНИТЬ МАСЛО</button><div class="section-title">История замен масла</div>`+(oil.length?oil.map(e=>`<div class="panel vehicle-entry"><div class="tiny">${vehicleDate(e.date)}</div><div>Текущий пробег: <b>${vehicleFormat(e.currentKm)} км</b></div><div>Следующая замена: <b>${vehicleFormat(e.nextKm)} км</b></div></div>`).join(''):'<div class="empty">Замен масла пока нет</div>');
 }
}
function vehicleFormat(v){return Number(v||0).toLocaleString('ru-RU',{maximumFractionDigits:2})}
function setVehicleSection(section){vehicleSection=section;renderVehicle()}
function openVehicleEntry(type){
 vehicleModalState={type,step:0,values:{}};renderVehicleEntryModal();document.getElementById('vehicleEntryModal').classList.remove('hidden');
}
function renderVehicleEntryModal(){
 const m=vehicleModalState;if(!m)return;const host=document.getElementById('vehicleEntryModalContent');
 const fields=m.type==='fuel'?[{key:'amount',title:'Сумма заправки',hint:'Сумма в рублях',unit:'₽'},{key:'liters',title:'Количество литров',hint:'Например, 45.5',unit:'л'},{key:'tripKm',title:'Пробег по суточному счётчику',hint:'Километры с предыдущей заправки',unit:'км'}]:[{key:'currentKm',title:'Текущий пробег автомобиля',hint:'Показание общего одометра',unit:'км'},{key:'nextKm',title:'Следующая замена',hint:'Пробег, при котором менять масло',unit:'км'}];
 const f=fields[m.step];host.innerHTML=`<div class="modal-title">${m.type==='fuel'?'ЗАПРАВКА':'ЗАМЕНА МАСЛА'}</div><div class="tiny">Шаг ${m.step+1} из ${fields.length}</div><label>${f.title}</label><div class="row vehicle-input-row"><input id="vehicleEntryValue" class="field" type="number" min="0" step="0.01" inputmode="decimal" placeholder="${f.hint}" value="${m.values[f.key]??''}"><b>${f.unit}</b></div><div class="row"><button class="btn" onclick="vehicleEntryNext()">${m.step===fields.length-1?'ПРОДОЛЖИТЬ':'ДАЛЕЕ'}</button><button class="btn secondary" onclick="closeVehicleEntry()">ОТМЕНА</button></div>`;
 setTimeout(()=>document.getElementById('vehicleEntryValue')?.focus(),50);
}
function vehicleEntryNext(){
 const m=vehicleModalState;if(!m)return;const fields=m.type==='fuel'?['amount','liters','tripKm']:['currentKm','nextKm'];const key=fields[m.step],input=document.getElementById('vehicleEntryValue'),value=Number(String(input?.value||'').replace(',','.'));
 if(!input?.value.trim()||!Number.isFinite(value)||value<0)return alert('Введи корректное значение.');if(m.type==='fuel'&&value<=0&&key!=='tripKm')return alert('Значение должно быть больше нуля.');if(m.type==='oil'&&key==='nextKm'&&value<=Number(m.values.currentKm))return alert('Пробег следующей замены должен быть больше текущего.');
 m.values[key]=value;if(m.step<fields.length-1){m.step++;renderVehicleEntryModal();return}confirmVehicleEntry();
}
function confirmVehicleEntry(){
 const m=vehicleModalState;if(!m)return;const v=m.values;const summary=m.type==='fuel'?`Сумма: ${vehicleFormat(v.amount)} ₽\nЛитры: ${vehicleFormat(v.liters)}\nПробег с предыдущей заправки: ${vehicleFormat(v.tripKm)} км`:`Текущий пробег: ${vehicleFormat(v.currentKm)} км\nСледующая замена: ${vehicleFormat(v.nextKm)} км`;
 const host=document.getElementById('vehicleEntryModalContent');host.innerHTML=`<div class="modal-title">ПРОВЕРЬ ДАННЫЕ</div><div class="panel" style="white-space:pre-line">${esc(summary)}</div><div class="row"><button class="btn" onclick="saveVehicleEntry()">ПОДТВЕРДИТЬ</button><button class="btn secondary" onclick="vehicleEntryBack()">ИЗМЕНИТЬ</button><button class="btn secondary" onclick="closeVehicleEntry()">ОТМЕНА</button></div>`;
}
function vehicleEntryBack(){if(!vehicleModalState)return;vehicleModalState.step=Math.max(0,vehicleModalState.step-1);renderVehicleEntryModal()}
function closeVehicleEntry(){vehicleModalState=null;document.getElementById('vehicleEntryModal')?.classList.add('hidden')}
function saveVehicleEntry(){
 const m=vehicleModalState;if(!m)return;const entry={id:crypto.randomUUID(),date:new Date().toISOString(),type:m.type==='fuel'?'vehicle_fuel':'vehicle_oil',...m.values};
 db.incomingHistory=db.incomingHistory||[];db.incomingHistory.unshift(entry);
 save();closeVehicleEntry();renderVehicle();
}
function openFuelReportChoices(){document.getElementById('vehicleReportModal').classList.remove('hidden')}
function closeFuelReportChoices(){document.getElementById('vehicleReportModal').classList.add('hidden')}
function buildFuelReport(period){
 const now=new Date();let start=null,label='За всё время';if(period==='week'){start=new Date(now);start.setDate(start.getDate()-7);label='За последнюю неделю'}else if(period==='month'){start=new Date(now);start.setMonth(start.getMonth()-1);label='За месяц'}else if(period==='year'){start=new Date(now);start.setFullYear(start.getFullYear()-1);label='За год'}
 const all=(db.incomingHistory||[]).filter(e=>e?.type==='vehicle_fuel').slice().sort((a,b)=>(Date.parse(b.date)||0)-(Date.parse(a.date)||0));const entries=all.filter(e=>!start||new Date(e.date)>=start);const sum=key=>entries.reduce((n,e)=>n+(Number(e[key])||0),0);const lines=[`ТОПЛИВНЫЙ ОТЧЁТ — ГАЗЕЛЬ`,`Период: ${label}`, ''];
 if(entries.length){for(const e of entries){lines.push(`${vehicleDate(e.date)} — ${vehicleFormat(e.amount)} ₽, ${vehicleFormat(e.liters)} л, ${vehicleFormat(e.tripKm)} км`)} }else lines.push('Заправок за выбранный период нет.');
 lines.push('', 'ИТОГО:',`Проехано: ${vehicleFormat(sum('tripKm'))} км`,`Израсходовано: ${vehicleFormat(sum('liters'))} л`,`Потрачено: ${vehicleFormat(sum('amount'))} руб.`);vehicleReportText=lines.join('\n');closeFuelReportChoices();renderFuelReport();
}
function renderFuelReport(){const host=document.getElementById('vehicleReportContent');if(!host)return;host.innerHTML=`<div class="modal-title">ТОПЛИВНЫЙ ОТЧЁТ</div><pre class="vehicle-report-text">${esc(vehicleReportText)}</pre><div class="row"><button class="btn" onclick="shareText(vehicleReportText,'Топливный отчёт — Газель')">ПОДЕЛИТЬСЯ</button><button class="btn secondary" onclick="closeFuelReport()">ЗАКРЫТЬ</button></div>`;document.getElementById('vehicleReportModal').classList.add('hidden');document.getElementById('vehicleReportResult').classList.remove('hidden')}
function closeFuelReport(){document.getElementById('vehicleReportResult').classList.add('hidden')}
async function shareText(text,title='BAVARSKI'){if(!text.trim())return alert('Пока нечем делиться');try{if(navigator.share){await navigator.share({title,text});return}}catch(e){if(e?.name==='AbortError')return}try{if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(text);alert('Список скопирован. Теперь можешь отправить его куда нужно.');return}}catch(e){}prompt('Скопируй список:',text)}
function shareStock(){stockShareFactory=filterFactory!=='Все'?filterFactory:'Все';stockShareSelected=new Set();renderStockShareModal();document.getElementById('stockShareModal').classList.remove('hidden')}
function closeStockShare(){document.getElementById('stockShareModal').classList.add('hidden')}
function renderStockShareModal(){const groups=catalogProductGroups(db.products);let factories=[...new Set([...groups.keys(),...(db.factories||[])])];let select=document.getElementById('stockShareFactory');select.innerHTML=['Все',...factories].map(f=>`<option value="${esc(f)}" ${stockShareFactory===f?'selected':''}>${esc(f==='Все'?'Все категории':f)}</option>`).join('');let products=stockShareOrderedProducts(groups);document.getElementById('stockShareList').innerHTML=products.length?products.map(p=>`<label class="stock-share-row"><input type="checkbox" ${stockShareSelected.has(p.id)?'checked':''} onchange="toggleStockShare('${p.id}',this.checked)"><span class="stock-share-name"><b>${esc(p.name)}</b><small>${esc(p.factory)}</small></span><strong>${cloudStockLabel(p.id)} шт.</strong></label>`).join(''):'<div class="empty">В этой категории товаров нет</div>';let count=products.filter(p=>stockShareSelected.has(p.id)).length;document.getElementById('stockShareCount').textContent=`Выбрано: ${count}`;}
function changeStockShareFactory(value){stockShareFactory=value;stockShareSelected=new Set();renderStockShareModal()}
function toggleStockShare(id,checked){if(checked)stockShareSelected.add(id);else stockShareSelected.delete(id);document.getElementById('stockShareCount').textContent=`Выбрано: ${stockShareSelected.size}`}
function stockShareOrderedProducts(groups=catalogProductGroups(db.products)){
 return stockShareFactory==='Все'?Array.from(groups.values()).flat():(groups.get(stockShareFactory)||[]);
}
function buildStockShareData(){
 const source=stockShareOrderedProducts();
 if(!source.length)return null;
 /* Preserve the existing outgoing-list rules: merge case-only duplicates, keep the greatest known stock, and retain a check if any duplicate was selected. */
 let grouped=new Map();
 for(const p of source){
  const factory=p.factory||'Без категории';
  const key=norm(factory)+'::'+norm(p.name);
  let g=grouped.get(key);
  if(!g){g={factory,name:p.name,stock:cloudStockNumber(p.id),ids:[p.id]};grouped.set(key,g)}
  else{
   g.ids.push(p.id);
   g.stock=g.stock===null?cloudStockNumber(p.id):cloudStockNumber(p.id)===null?g.stock:Math.max(g.stock,cloudStockNumber(p.id));
   if(g.name===g.name.toUpperCase()&&p.name!==p.name.toUpperCase())g.name=p.name;
  }
 }
 const products=[...grouped.values()];
 const date=new Date().toLocaleDateString('ru-RU');
 const lines=[`ОСТАТКИ, ${date}`,''];
 if(stockShareFactory==='Все'){
  let last='';
  for(let p of products){
   if(p.factory!==last){last=p.factory;lines.push(last)}
   lines.push(`${p.ids.some(id=>stockShareSelected.has(id))?'☑ ':'\u00A0\u00A0\u00A0\u00A0'}${p.name} — ${p.stock===null?'—':p.stock} шт.`);
  }
 }else{
  lines.push(stockShareFactory,'');
  for(let p of products)lines.push(`${p.ids.some(id=>stockShareSelected.has(id))?'☑ ':'\u00A0\u00A0\u00A0\u00A0'}${p.name} — ${p.stock===null?'—':p.stock} шт.`);
 }
 return {products,date,lines,text:lines.join('\n'),factory:stockShareFactory};
}
function shareSelectedStock(){
 const data=buildStockShareData();
 if(!data)return alert('В выбранной категории нет товаров');
 pendingStockShare=data;
 document.getElementById('stockShareChoiceModal').classList.remove('hidden');
}
function closeStockShareChoice(){document.getElementById('stockShareChoiceModal').classList.add('hidden')}
async function shareStockAsList(){
 if(!pendingStockShare)return;
 const data=pendingStockShare;
 closeStockShareChoice();
 closeStockShare();
 await shareText(data.text,'Остатки BAVARSKI');
}
function stockImageWrap(ctx,text,maxWidth){
 const words=String(text).split(/\s+/),lines=[];let line='';
 for(const word of words){
  const test=line?line+' '+word:word;
  if(line&&ctx.measureText(test).width>maxWidth){lines.push(line);line=word}else line=test;
 }
 if(line)lines.push(line);
 return lines.length?lines:[''];
}
async function shareStockAsImage(){
 if(!pendingStockShare)return;
 const data=pendingStockShare;
 const canvas=buildStockShareCanvasV81(data,p=>p.ids.some(id=>stockShareSelected.has(id)));
 /* Build the PNG synchronously so iOS keeps the user's tap activation for the native share sheet. */
 const dataUrl=canvas.toDataURL('image/png');
 const binary=atob(dataUrl.split(',')[1]),bytes=new Uint8Array(binary.length);
 for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
 const blob=new Blob([bytes],{type:'image/png'});
 const file=new File([blob],`BAVARSKI-ostatki-${data.date.replace(/\./g,'-')}.png`,{type:'image/png'});
 closeStockShareChoice();closeStockShare();
 try{
  if(navigator.share&&(!navigator.canShare||navigator.canShare({files:[file]}))){
   await navigator.share({files:[file],title:'Остатки BAVARSKI'});
   return;
  }
 }catch(e){if(e?.name==='AbortError')return}
 const url=URL.createObjectURL(blob),a=document.createElement('a');
 a.href=url;a.download=file.name;document.body.appendChild(a);a.click();a.remove();
 setTimeout(()=>URL.revokeObjectURL(url),1500);
 alert('Изображение сформировано. Если оно не сохранилось автоматически, используй меню загрузок браузера.');
}
function setFactory(f,el){filterFactory=f;document.querySelectorAll('#factoryFilters .pill').forEach(x=>x.classList.remove('active'));el.classList.add('active');renderCatalog()}
function setFactoryIndex(i,el){let choices=['Все',...(db.factories||[])];setFactory(choices[i]||'Все',el)}
function catalogStockClass(id){const n=cloudStockNumber(id),raw=db.products.find(p=>String(p.id)===String(id))?.lowStockThreshold,t=Number(raw);return n===null?'unknown':n===0?'zero':Number.isFinite(t)&&t>0&&n<=t?'low':'ok'}
let catalogOpenGroups=new Set();
const catalogExplicitGroups=new Map();
let catalogDefaultFactory='';
function toggleCatalogGroup(name,wasOpen){catalogExplicitGroups.set(name,!wasOpen);renderCatalog();}
function catalogCategoryTotals(products){
 const totals=new Map();
 for(const product of products){
  const factory=product.factory||'Без категории';
  const stats=totals.get(factory)||{positions:0,loaded:0,units:0};
  stats.positions++;
  const stock=cloudStockNumber(product.id);
  if(stock!==null){stats.loaded++;stats.units+=stock}
  totals.set(factory,stats);
 }
 return totals;
}
// Keep display order separate from the synced product list and stock.
const catalogFactoryRanks=new Map([FIRST,SECOND].map(factory=>[factory,new Map(seed.filter(p=>p.factory===factory).flatMap((p,index)=>{
 const name=norm(p.name), keys=[name];
 if(factory===FIRST&&name.startsWith('чех '))keys.push(name.replace(/^чех /,'чешское '));
 if(factory===SECOND&&name==='бельгийское')keys.push('бавария бельгийская');
 return keys.map(key=>[key,index]);
}))]));
function catalogOrderForFactory(factory,products){
 const ranks=catalogFactoryRanks.get(factory);
 if(!ranks)return products;
 const rank=product=>product.catalogAddedV91===true?Infinity:(ranks.get(norm(product.name))??Infinity);
 return products.slice().sort((a,b)=>{
  const left=rank(a),right=rank(b);
  return left===right?0:left<right?-1:1;
 });
}
function catalogProductGroups(products){
 const groups=new Map();
 for(const product of products){
  const factory=product.factory||'Без категории';
  if(!groups.has(factory))groups.set(factory,[]);
  groups.get(factory).push(product);
 }
 for(const [factory,rows] of groups)groups.set(factory,catalogOrderForFactory(factory,rows));
 return groups;
}
function renderCatalog(){const totals=catalogCategoryTotals(db.products);db.factories=[...new Set([...(db.factories||[]),...db.products.map(p=>p.factory).filter(Boolean)])];let q=norm(document.getElementById('catalogSearch')?.value||'');let ps=db.products.filter(p=>norm(p.name).includes(q));const grouped=catalogProductGroups(ps),groups=[...grouped.keys()];if(!q&&!catalogDefaultFactory&&groups.length){catalogDefaultFactory=groups[0];if(!catalogExplicitGroups.has(groups[0]))catalogOpenGroups.add(groups[0])}document.getElementById('catalogList').innerHTML=ps.length?groups.map((factory,idx)=>{const rows=grouped.get(factory),isOpen=catalogExplicitGroups.has(factory)?catalogExplicitGroups.get(factory):(Boolean(q)||catalogOpenGroups.has(factory)||(!catalogDefaultFactory && idx===0));const stats=totals.get(factory),unitCount=!stats.loaded?'—':(stats.loaded<stats.positions?'≥':'')+String(stats.units);return `<section class="catalog-group"><button type="button" class="catalog-group-head ${isOpen?'expanded':''}" aria-expanded="${isOpen}" data-factory="${esc(factory)}" onclick="toggleCatalogGroup(this.dataset.factory,this.getAttribute('aria-expanded')==='true')"><span class="catalog-factory-icon">${factory.toLocaleLowerCase('ru').includes('вод')?'💧':'🏭'}</span><b>${esc(factory)}</b><span class="catalog-group-count" ${stats.loaded<stats.positions?'title="Часть или все остатки ещё не загружены"':''}>${stats.positions} поз. ${unitCount} шт.</span><span class="catalog-group-arrow">${isOpen?'⌃':'⌄'}</span></button><div class="catalog-group-body" ${isOpen?'':'hidden'}>${rows.map(p=>{const state=catalogStockClass(p.id),stock=cloudStockLabel(p.id);return `<div class="catalog-product swipe-product" role="button" tabindex="0" data-product-id="${esc(p.id)}" onclick="openProductCard('${esc(p.id)}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();openProductCard('${esc(p.id)}')}" ontouchstart="productTouchStart(event,'${esc(p.id)}')" ontouchend="productTouchEnd(event,'${esc(p.id)}')"><span class="catalog-stock-dot ${state}"></span><span class="catalog-product-info"><b>${esc(p.name)}</b><small>${esc(p.factory||'Без категории')}</small></span><span class="catalog-stock-value ${state}">${stock}<small>шт.</small></span><button class="catalog-edit" aria-label="Редактировать ${esc(p.name)}" onclick="event.stopPropagation();editProduct('${esc(p.id)}')">✎</button><button class="catalog-edit" aria-label="Порог и штрихкод" onclick="event.stopPropagation();editProductExtras('${esc(p.id)}')">▦</button></div>`}).join('')}</div></section>`}).join(''):'<div class="empty">Ничего не найдено</div>';renderRevisionHistory();renderHomeAlerts()}
function productCardOperations(product){const name=String(product.name||''),id=String(product.id),ops=[];const add=(date,type,qty)=>{if(!Number.isFinite(Number(qty))||Number(qty)<=0)return;ops.push({date,type,qty:Number(qty)})};for(const e of db.incomingHistory||[]){if(['revision','vehicle_fuel','vehicle_oil','schedule_employee','schedule_shift','vehicle_service','service_reminder','app_settings','delivery_route','delivery_route_archive'].includes(e?.type))continue;for(const c of e.changes||[]){if(String(c.productId)===id)add(e.date,'Приход',c.qty)}if(!e.changes?.length){for(const line of e.done||[]){const m=String(line).match(/^(.*) \+(\d+(?:[.,]\d+)?)$/);if(m&&m[1]===name)add(e.date,'Приход',m[2].replace(',','.'))}}}for(const e of db.importHistory||[]){for(const line of e.done||[]){const m=String(line).match(/^(.*) [−-](\d+(?:[.,]\d+)?)$/);if(m&&m[1]===name)add(e.date,'Расход',m[2].replace(',','.'))}}for(const e of db.shipments||[]){for(const r of e.rows||[])if(String(r.id)===id||r.name===name)add(e.date,'Отгрузка',r.qty)}return ops.sort((a,b)=>(Date.parse(b.date)||0)-(Date.parse(a.date)||0))}
function openProductCard(id){if(Date.now()<(window.__suppressProductCardClickUntil||0))return;const p=db.products.find(x=>String(x.id)===String(id));if(!p)return;const modal=document.getElementById('productCardModal');if(!modal)return;const stock=cloudStockNumber(p.id),ops=productCardOperations(p),now=new Date(),month=ops.filter(x=>{const d=new Date(x.date);return !Number.isNaN(d.getTime())&&d.getFullYear()===now.getFullYear()&&d.getMonth()===now.getMonth()}),incoming=month.filter(x=>x.type==='Приход').reduce((n,x)=>n+x.qty,0),outgoing=month.filter(x=>x.type!=='Приход').reduce((n,x)=>n+x.qty,0),status=stock===null?'Остаток не загружен':stock===0?'Нет на складе':catalogStockClass(p.id)==='low'?'Низкий остаток':'В наличии';document.getElementById('productCardContent').innerHTML=`<div class="product-card-top"><div><div class="tiny">${esc(p.factory||'Без категории')}</div><h2>${esc(p.name)}</h2></div><button class="btn small secondary" onclick="closeProductCard()">✕</button></div><div class="product-card-stock"><strong>${stock===null?'—':stock}</strong><span>ШТ.</span><b class="${catalogStockClass(p.id)}">${status}</b></div><div class="product-card-stats"><div><small>Приход за месяц</small><b>+${incoming}</b></div><div><small>Расход за месяц</small><b>−${outgoing}</b></div></div><details class="product-card-operations" data-disclosure="product:${esc(p.id)}"><summary><b>Последние операции</b><span>⌄</span></summary><div class="product-card-operations-body">${ops.length?ops.slice(0,8).map(x=>`<div class="product-card-op"><span>${x.type}</span><b class="${x.type==='Приход'?'ok':'low'}">${x.type==='Приход'?'+':'−'}${x.qty} шт.</b><small>${x.date?new Date(x.date).toLocaleString('ru-RU'):'—'}</small></div>`).join(''):'<div class="empty">История операций по товару пока пуста</div>'}</div></details><div class="v81-product-actions"><button class="btn secondary" onclick="closeProductCard();editProduct('${esc(p.id)}')">Редактировать</button><button class="btn secondary" onclick="closeProductCard();editProductExtras('${esc(p.id)}')">Порог и штрихкод</button></div><button class="btn product-card-order" onclick="addProductToOrder('${esc(p.id)}')">Добавить в заявку</button>`;modal.classList.remove('hidden')}
function closeProductCard(){document.getElementById('productCardModal')?.classList.add('hidden')}
function addProductToOrder(id){const p=db.products.find(x=>String(x.id)===String(id));if(!p)return;closeProductCard();show('orders');const field=document.getElementById('orderDraft');field.value=(field.value?field.value+'\n':'')+p.name+' 1';field.focus()}


function openRevision(){
 if(!cloudStockReady)return alert('Сначала дождись загрузки остатков из облака.');
 revisionConducted=false;revisionLoadDraft();renderRevisionModal();document.getElementById('revisionModal').classList.remove('hidden');
}
function closeRevision(){
 if(revisionCounted.size||Object.values(revisionDraft).some(v=>String(v).trim()!=='')){
  if(confirm('Сохранить черновик ревизии, чтобы продолжить позже?'))revisionSaveDraft();
  else revisionClearDraft();
 }
 document.getElementById('revisionModal').classList.add('hidden');
}
function revisionInputChanged(id,value){revisionDraft[String(id)]=value;revisionCounted.delete(String(id));revisionSaveDraft();const status=document.getElementById('revisionMark-'+id);if(status){status.textContent='Посчитано';status.classList.remove('revision-counted')}renderRevisionStats()}
function markRevisionCounted(id){const key=String(id),field=document.getElementById('revisionQty-'+id),raw=String(field?.value??revisionDraft[key]??'').trim();if(raw==='')return alert('Введи фактическое количество товара.');const value=Number(raw);if(!Number.isInteger(value)||value<0)return alert('Количество должно быть целым числом не меньше нуля.');if(cloudStockNumber(id)===null)return alert('Облачный остаток ещё не загружен.');revisionDraft[key]=String(value);if(revisionCounted.has(key))revisionCounted.delete(key);else revisionCounted.add(key);revisionSaveDraft();renderRevisionModal()}
function renderRevisionModal(){
 const host=document.getElementById('revisionCategories');if(!host)return;
 host.querySelectorAll('details.revision-category[open]').forEach(d=>revisionOpenFactories.add(d.dataset.factory||''));
 const factories=[...new Set([...(db.factories||[]),...(db.products||[]).map(p=>p.factory).filter(Boolean)])];
 host.innerHTML=factories.map(factory=>{const products=(db.products||[]).filter(p=>p.factory===factory).sort((a,b)=>a.name.localeCompare(b.name,'ru'));if(!products.length)return '';const count=products.filter(p=>revisionCounted.has(String(p.id))).length;return `<details class="revision-category" data-factory="${esc(factory)}" ${revisionOpenFactories.has(factory)?'open':''} ontoggle="if(this.open)revisionOpenFactories.add(this.dataset.factory);else revisionOpenFactories.delete(this.dataset.factory);revisionSaveDraft()"><summary><span>${esc(factory)}</span><span class="revision-category-count">${count}/${products.length} посчитано　⌄</span></summary><div class="revision-category-products">${products.map(p=>{const id=String(p.id),done=revisionCounted.has(id);return `<div class="revision-product"><div class="revision-product-name">${esc(p.name)}</div><input id="revisionQty-${esc(id)}" class="field revision-qty" type="number" min="0" step="1" inputmode="numeric" placeholder="Количество" value="${esc(revisionDraft[id]??'')}" oninput="revisionInputChanged('${esc(id)}',this.value)"><button id="revisionMark-${esc(id)}" class="btn small ${done?'revision-counted':'secondary'}" onclick="markRevisionCounted('${esc(id)}')">${done?'Посчитано ✓':'Посчитано'}</button></div>`}).join('')}</div></details>`}).join('')||'<div class="empty">Категорий с товарами нет</div>';
 renderRevisionStats();revisionSaveDraft();
}
function conductRevision(){
 if(revisionConducted)return alert('Эта ревизия уже проведена. Повторное проведение невозможно.');
 if(!cloudStockMutationReady())return;
 const selected=(db.products||[]).filter(p=>revisionCounted.has(String(p.id)));
 if(!selected.length)return alert('Пока не отмечен ни один посчитанный товар.');
 const stats=revisionStats();
 const summary=`ПРОВЕРКА РЕВИЗИИ\n\nПосчитано: ${stats.counted}\nПропущено: ${stats.skipped}\nРасхождений: ${stats.changed}\n\nОстатки будут обновлены только по посчитанным товарам. Провести ревизию?`;
 if(!confirm(summary))return;
 const results=[];
 for(const p of selected){const oldValue=cloudStockNumber(p.id);const raw=String(revisionDraft[String(p.id)]??'').trim();const newValue=Number(raw);if(oldValue===null||raw===''||!Number.isInteger(newValue)||newValue<0)return alert(`Не удалось проверить товар «${p.name}». Остатки не изменены. Повтори ввод.`);results.push({productId:String(p.id),name:p.name,factory:p.factory,oldValue,newValue,changed:oldValue!==newValue});}
 const skipped=(db.products||[]).filter(p=>!revisionCounted.has(String(p.id))).map(p=>({productId:String(p.id),name:p.name,factory:p.factory}));
 const checkedCategories=[...new Set(results.map(r=>r.factory))];
 const entry={id:crypto.randomUUID(),type:'revision',date:new Date().toISOString(),checkedCategories,results,skipped,conducted:true};
 // Mark the UI guard before queuing stock changes, so rapid repeated taps cannot enqueue duplicates.
 revisionConducted=true;
 for(const r of results)if(r.changed)cloudQueueStockSet(r.productId,r.newValue);
 db.incomingHistory=db.incomingHistory||[];db.incomingHistory.unshift(entry);save();revisionClearDraft();revisionDraft={};revisionCounted=new Set();revisionOpenFactories=new Set();document.getElementById('revisionModal').classList.add('hidden');renderCatalog();alert(`Ревизия проведена. Проверено товаров: ${results.length}. Изменено остатков: ${results.filter(r=>r.changed).length}.`);
}
function revisionPlural(n){const a=n%10,b=n%100;return a===1&&b!==11?'расхождение':a>=2&&a<=4&&(b<12||b>14)?'расхождения':'расхождений'}
function revisionCategoryBlocks(entry,html=false){
 const results=entry.results||[];
 const factories=[...new Set(results.map(r=>r.factory).filter(Boolean))];
 return factories.map(factory=>{
  const rows=results.filter(r=>r.factory===factory);
  if(!rows.length)return '';
  const diffs=rows.filter(r=>r.changed).length;
  if(html){
   return `<div class="revision-history-category"><b>${esc(factory)}</b>${rows.map(r=>`<div class="revision-history-row"><span>${esc(r.name)} -</span>${r.changed?`<span class="revision-values"><span class="revision-old">${r.oldValue}</span> &gt; <span class="revision-new">${r.newValue}</span></span>`:`<span class="revision-same">${r.newValue}</span>`}</div>`).join('')}<div class="${diffs?'revision-diff-status':'revision-no-diff'}">${diffs?`Найдено ${diffs} ${revisionPlural(diffs)}.`:'Расхождений не найдено.'}</div></div>`;
  }
  let block=`${factory}\n`;
  for(const r of rows)block+=r.changed?`${r.name} - ${r.oldValue} > ${r.newValue}\n`:`${r.name} - ${r.newValue}\n`;
  block+=diffs?`Найдено ${diffs} ${revisionPlural(diffs)}.\n`:'Расхождений не найдено.\n';
  return block;
 }).filter(Boolean);
}
function buildRevisionReport(entry){
 const date=new Date(entry.date).toLocaleString('ru-RU');
 return `РЕЗУЛЬТАТ РЕВИЗИИ\n${date}\n\n${revisionCategoryBlocks(entry,false).join('\n')}`.trim();
}
async function shareRevision(id){const entry=(db.incomingHistory||[]).find(e=>e?.type==='revision'&&String(e.id)===String(id));if(!entry)return alert('Запись ревизии не найдена.');const text=buildRevisionReport(entry),title='Результат ревизии';if(navigator.share){try{await navigator.share({title,text});return}catch(e){if(e?.name==='AbortError')return}}try{await navigator.clipboard.writeText(text);alert('Отчёт скопирован. Теперь его можно вставить в сообщение.')}catch(e){window.prompt('Скопируй отчёт:',text)}}
function renderRevisionHistory(){
 const host=document.getElementById('revisionHistory');if(!host)return;
 const opened=new Set([...host.querySelectorAll('details.revision-history-entry[open]')].map(d=>d.dataset.revisionId));
 const entries=(db.incomingHistory||[]).filter(e=>e?.type==='revision').slice().sort((a,b)=>(Date.parse(b.date)||0)-(Date.parse(a.date)||0));
 host.innerHTML='<div class="row between"><b>История ревизий</b></div>'+(entries.length?entries.map(entry=>{const grouped=revisionCategoryBlocks(entry,true).join('');const dbIndex=(db.incomingHistory||[]).indexOf(entry);return `<details class="history-entry revision-history-entry" data-revision-id="${esc(entry.id||'')}" ${opened.has(String(entry.id))?'open':''}><summary class="shipment-summary"><b>Ревизия проведена</b><span class="tiny">${new Date(entry.date).toLocaleString('ru-RU')}</span><span class="pending-summary-arrow">⌄</span></summary>${grouped}<div class="history-actions"><button class="btn small" onclick="shareRevision('${esc(entry.id)}')">Поделиться результатом ревизии</button><button class="btn small danger" onclick="deleteHistoryEntry('incoming',${dbIndex})">Удалить запись</button></div></details>`}).join(''):'<div class="empty">Ревизии пока не проводились</div>');
}

let productTouch=null;function productTouchStart(e,id){if(e.touches?.length===1)productTouch={id,x:e.touches[0].clientX,y:e.touches[0].clientY}}function productTouchEnd(e,id){if(!productTouch||productTouch.id!==id)return;let t=e.changedTouches?.[0],dx=t? t.clientX-productTouch.x:0,dy=t? t.clientY-productTouch.y:0;productTouch=null;if(dx< -75&&Math.abs(dx)>Math.abs(dy)*1.25){window.__suppressProductCardClickUntil=Date.now()+600;deleteProduct(id)}}
function deleteProduct(id){let p=db.products.find(x=>x.id===id);if(!p)return;let queued=db.pending.some(o=>(o.rows||[]).some(r=>r.id===id));if(queued)return alert(`Товар «${p.name}» есть в ожидающих заявках. Сначала заверши или удали эти заявки, затем удаляй товар из каталога.`);if(!confirm(`Удалить товар «${p.name}» из каталога?\nОстаток: ${cloudStockLabel(p.id)} шт.\nЗаписи истории останутся без изменений.`))return;db.products=db.products.filter(x=>x.id!==id);Object.keys(db.aliases||{}).forEach(k=>{if(db.aliases[k]===p.name)delete db.aliases[k]});save();renderCatalog();renderOrders();renderMore()}
function adjust(id,d){if(!cloudStockMutationReady())return;const current=cloudStockNumber(id);if(current===null)return alert('Облачный остаток ещё не загружен');const delta=Number(d);if(delta<0&&current+delta<0)return alert('Нельзя списать больше, чем есть в облаке');if(cloudQueueStockDelta(id,delta))renderCatalog()}
let pendingNewProduct=null;
function editProduct(id){let p=db.products.find(x=>x.id===id);if(p&&!cloudStockMutationReady())return;let oldName=p?.name||'';let name=prompt('Название товара',oldName);if(name===null)return;name=name.trim();if(!name)return;const current=p?cloudStockNumber(id):0;if(p&&current===null)return alert('Облачный остаток ещё не загружен');let stock=prompt('Остаток (шт.)',String(current??0));if(stock===null)return;let qty=Math.max(0,parseInt(stock)||0);if(db.products.some(x=>norm(x.name)===norm(name)&&x.id!==id))return alert('Такой товар уже есть в каталоге');if(!p){pendingNewProduct={name,stock:qty};renderProductFactoryPicker(FIRST);return}let choices=[...new Set([...(db.factories||[]),...db.products.map(x=>x.factory).filter(Boolean)])];let factory=prompt('Завод/категория товара. Введи существующий завод или название нового:',p.factory||FIRST);if(factory===null)return;let f=factory.trim();if(!f)return alert('Укажи завод или категорию');if(!choices.some(x=>norm(x)===norm(f))){if(!confirm(`Создать новую категорию «${f}»?`))return;db.factories.push(f)}else f=choices.find(x=>norm(x)===norm(f));let previous=p.name;p.name=name;p.factory=f;if(previous!==name)Object.keys(db.aliases||{}).forEach(k=>{if(db.aliases[k]===previous)db.aliases[k]=name});save();if(qty!==current)cloudQueueStockSet(id,qty);renderCatalog()}
function renderProductFactoryPicker(selected){let fs=[...new Set([...(db.factories||[]),...db.products.map(p=>p.factory).filter(Boolean)])];document.getElementById('productFactoryChoices').innerHTML=fs.map(f=>`<button class=\"pill ${f===selected?'active':''}\" onclick=\"selectNewProductFactory(this.dataset.factory)\" data-factory=\"${esc(f)}\">${esc(f)}</button>`).join('');document.getElementById('productFactoryNew').value='';document.getElementById('productFactoryModal').classList.remove('hidden')}
function selectNewProductFactory(factory){if(!pendingNewProduct)return;const initialStock=Math.max(0,Number(pendingNewProduct.stock)||0),id=crypto.randomUUID();db.products.push({id,name:pendingNewProduct.name,factory,catalogAddedV91:true});pendingNewProduct=null;save();cloudQueueStockEnsure(id,initialStock);document.getElementById('productFactoryModal').classList.add('hidden');renderCatalog()}
function createFactory(){let name=prompt('Название новой категории');if(name===null)return;name=name.trim();if(!name)return alert('Название категории не может быть пустым');let fs=[...new Set([...(db.factories||[]),...db.products.map(p=>p.factory).filter(Boolean)])];if(fs.some(f=>norm(f)===norm(name)))return alert('Такая категория уже существует');db.factories.push(name);save();renderFactoryManager();renderCatalog()}
function createFactoryForProduct(){let name=document.getElementById('productFactoryNew').value.trim();if(!name)return alert('Введи название категории');let fs=[...new Set([...(db.factories||[]),...db.products.map(p=>p.factory).filter(Boolean)])];let existing=fs.find(f=>norm(f)===norm(name));if(existing)return selectNewProductFactory(existing);db.factories.push(name);save();selectNewProductFactory(name)}
function closeProductFactoryPicker(){pendingNewProduct=null;document.getElementById('productFactoryModal').classList.add('hidden')}
function manageFactories(){renderFactoryManager();document.getElementById('factoryModal').classList.remove('hidden')}
function closeFactoryManager(){document.getElementById('factoryModal').classList.add('hidden')}
function renderFactoryManager(){let fs=[...new Set([...(db.factories||[]),...db.products.map(p=>p.factory).filter(Boolean)])];document.getElementById('factoryManagerList').innerHTML='<button class=\"btn\" onclick=\"createFactory()\">＋ Добавить категорию</button>'+ (fs.length?fs.map((f,i)=>`<div class=\"factory-manage-row\"><b>${esc(f)}</b><div><button class=\"btn small secondary\" onclick=\"renameFactory(${i})\">Переименовать</button><button class=\"btn small danger\" onclick=\"deleteFactory(${i})\">Удалить</button></div></div>`).join(''):'<div class=\"empty\">Категорий нет</div>')}
function renameFactory(i){let fs=[...new Set([...(db.factories||[]),...db.products.map(p=>p.factory).filter(Boolean)])],old=fs[i];if(!old)return;let next=prompt('Новое название категории',old);if(next===null)return;next=next.trim();if(!next)return alert('Название не может быть пустым');if(fs.some(f=>norm(f)===norm(next)&&f!==old))return alert('Такая категория уже существует');db.factories=db.factories.map(f=>f===old?next:f);db.products.forEach(p=>{if(p.factory===old)p.factory=next});if(filterFactory===old)filterFactory=next;save();renderFactoryManager();renderCatalog()}
function deleteFactory(i){let fs=[...new Set([...(db.factories||[]),...db.products.map(p=>p.factory).filter(Boolean)])],old=fs[i];if(!old)return;let used=db.products.some(p=>p.factory===old),others=fs.filter(f=>f!==old);if(used){if(!others.length)return alert('Нельзя удалить последнюю категорию, пока в ней есть товары. Сначала создай другую категорию.');let target=prompt(`В категории «${old}» есть товары. Введи точное название категории, куда их перенести:\n${others.join('\n')}`,others[0]);if(target===null)return;let found=others.find(f=>norm(f)===norm(target));if(!found)return alert('Категория не найдена. Товары не перемещены.');if(!confirm(`Перенести все товары из «${old}» в «${found}» и удалить категорию?`))return;db.products.forEach(p=>{if(p.factory===old)p.factory=found})}else if(!confirm(`Удалить пустую категорию «${old}»?`))return;db.factories=(db.factories||[]).filter(f=>f!==old);if(filterFactory===old)filterFactory='Все';save();renderFactoryManager();renderCatalog()}
let orderReviewRows=[];
function wordStem(s){return s.replace(/(иями|ями|ами|ого|ему|ому|ыми|ими|ая|яя|ое|ее|ые|ие|ой|ый|ий|ую|юю|ов|ев|ам|ям|ах|ях|а|я|ы|и|е|у|ю|о)$/,'')}
function tokenSimilarity(a,b){if(!a||!b)return 0;if(a===b)return 1;if(a.includes(b)||b.includes(a))return Math.min(a.length,b.length)/Math.max(a.length,b.length)*.92+.08;let dist=lev(a,b),edit=1-dist/Math.max(a.length,b.length);let sa=wordStem(a),sb=wordStem(b),prefix=0;while(prefix<Math.min(sa.length,sb.length)&&sa[prefix]===sb[prefix])prefix++;let stem=prefix/Math.max(sa.length,sb.length,1);let grams=x=>{let out=[];for(let i=0;i<=x.length-3;i++)out.push(x.slice(i,i+3));return out};let ga=grams(a),gb=grams(b),common=ga.filter(g=>gb.includes(g)).length,trigram=common/Math.max(ga.length,gb.length,1);return Math.max(edit,stem*.88,trigram*.9)}
function productMatchScore(raw,productName){let a=norm(raw).split(' ').filter(Boolean),b=norm(productName).split(' ').filter(Boolean);if(!a.length||!b.length)return 0;let scores=a.map(t=>Math.max(...b.map(w=>tokenSimilarity(t,w))));let useful=scores.filter(x=>x>=.48);let coverage=scores.reduce((x,y)=>x+y,0)/scores.length;let best=Math.max(...scores);let phrase=1-lev(a.join(''),b.join(''))/Math.max(a.join('').length,b.join('').length,1);return Math.max(coverage*.78+best*.22, best*.82+phrase*.18)}
function parseOrderDraft(text){return text.split(/\r?\n/).map(x=>x.trim()).filter(Boolean).map((line,index)=>{let clean=line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/,'').trim();let q=clean.match(/(?:[xх×]\s*)?(\d+)\s*(?:шт\.?|кег\.?|ящ\.?|л\.?\b)?\s*$/i);let qty=q?Math.max(1,parseInt(q[1],10)):1;let name=q?clean.slice(0,q.index).replace(/[—–,:;\-]+\s*$/,'').trim():clean;name=name.replace(/\s*[xх×]\s*$/,'').trim();if(!name)return null;let n=norm(name),exact=db.products.find(p=>norm(p.name)===n),alias=db.products.find(p=>p.name===db.aliases[n]);let scored=db.products.map(p=>({p,score:productMatchScore(name,p.name)})).sort((a,b)=>b.score-a.score);let top=scored[0],second=scored[1];let selected=exact||alias||null;let threshold=Math.max(.40,(top?.score||0)-.22);let candidates=selected?[selected]:scored.filter(x=>x.score>=threshold&&x.score>=.48).slice(0,6).map(x=>x.p);return {line,name,qty,selectedId:selected?.id||'',candidates:candidates.map(p=>p.id),newFactory:FIRST,index}}).filter(Boolean)}
const voiceNumberWords={'один':1,'одна':1,'одно':1,'два':2,'две':2,'три':3,'четыре':4,'пять':5,'шесть':6,'семь':7,'восемь':8,'девять':9,'десять':10,'одиннадцать':11,'двенадцать':12,'тринадцать':13,'четырнадцать':14,'пятнадцать':15,'шестнадцать':16,'семнадцать':17,'восемнадцать':18,'девятнадцать':19,'двадцать':20,'тридцать':30,'сорок':40,'пятьдесят':50,'шестьдесят':60,'семьдесят':70,'восемьдесят':80,'девяносто':90,'сто':100};
function strictVoiceProduct(name){const key=norm(name);if(!key)return null;const aliasTarget=db.aliases?.[key];return db.products.find(p=>norm(p.name)===key||(aliasTarget&&norm(p.name)===norm(aliasTarget)))||null}
function strictVoiceChunk(chunk){let clean=norm(chunk).replace(/^(?:добавь|закажи|нужно|надо|пожалуйста|еще|ещё)\s+/,'').trim();if(!clean)return null;clean=clean.replace(/\s+(?:шт|штук|кег|ящ|ящиков|литров)$/,'').trim();let qty=1;let q=clean.match(/(?:^|\s)(\d+)$/);if(q){qty=Math.max(1,parseInt(q[1],10));clean=clean.slice(0,q.index).trim()}else{const parts=clean.split(' '),last=parts[parts.length-1];if(Object.prototype.hasOwnProperty.call(voiceNumberWords,last)){qty=Math.max(1,voiceNumberWords[last]);clean=parts.slice(0,-1).join(' ')}}const product=strictVoiceProduct(clean);return product?{id:product.id,name:product.name,qty}:null}
function voiceNormalizeTokens(value){
 const source=norm(value).split(' ').filter(Boolean),out=[];
 const phraseMap={
  'нефиль':'нф','нефил':'нф','нефильт':'нф','не филь':'нф','энфэ':'нф','эн эфэ':'нф','эн эф':'нф','н эфэ':'нф','н эф':'нф',
  'эсвэ':'св','эс вэ':'св','эсв':'св',
  'светлое':'св','светлый':'св','светлая':'св'
 };
 for(let i=0;i<source.length;){
  let matched=false;
  for(const [phrase,replacement] of Object.entries(phraseMap).sort((a,b)=>b[0].split(' ').length-a[0].split(' ').length)){
   const parts=phrase.split(' ');
   if(parts.every((part,j)=>source[i+j]===part)){out.push(replacement);i+=parts.length;matched=true;break}
  }
  if(!matched){out.push(source[i]);i++}
 }
 return out;
}
let voiceDictionaryCache=null,voiceDictionarySignature='';
function getVoiceDictionary(){const signature=(db.products||[]).map(p=>String(p.id)+':'+p.name).join('|')+'#'+Object.entries(db.aliases||{}).map(([a,t])=>a+'>'+t).join('|');if(voiceDictionaryCache&&signature===voiceDictionarySignature)return voiceDictionaryCache;const dictionary=[],byFirst=new Map(),productsByName=new Map((db.products||[]).map(p=>[norm(p.name),p]));for(const product of db.products||[]){const key=voiceNormalizeTokens(product.name);if(key.length)dictionary.push({key,product})}for(const [alias,target] of Object.entries(db.aliases||{})){const product=productsByName.get(norm(target)),key=voiceNormalizeTokens(alias);if(product&&key.length)dictionary.push({key,product})}dictionary.sort((a,b)=>b.key.length-a.key.length);for(const item of dictionary){const first=item.key[0]||'';if(!byFirst.has(first))byFirst.set(first,[]);byFirst.get(first).push(item)}voiceDictionarySignature=signature;voiceDictionaryCache={dictionary,byFirst};return voiceDictionaryCache}
let voiceReviewQueue=[];
function voiceTranscriptItems(transcript){
 const tokens=voiceNormalizeTokens(transcript),{dictionary}=getVoiceDictionary();
 const units=new Set(['шт','штук','штуки','кег','кега','кегу','ящ','ящик','ящика','ящиков','литр','литра','литров']);
 const fillers=new Set(['добавь','закажи','нужно','надо','пожалуйста','еще','ещё','мне','дай','по','для','и']);
 function readQty(index){const token=tokens[index];let qty=null,next=index;if(token&&/^\d+$/.test(token)){qty=Math.max(1,parseInt(token,10));next=index+1}else if(token&&Object.prototype.hasOwnProperty.call(voiceNumberWords,token)){qty=voiceNumberWords[token];next=index+1;const following=tokens[next];if(qty>=20&&qty%10===0&&following&&Object.prototype.hasOwnProperty.call(voiceNumberWords,following)&&voiceNumberWords[following]<10){qty+=voiceNumberWords[following];next++}}if(qty!==null&&units.has(tokens[next]))next++;return {qty:qty===null?1:qty,next:qty===null?index:next}}
 function phraseScore(actual,expected){if(actual.length!==expected.length)return null;let scores=[];for(let j=0;j<actual.length;j++){if(actual[j]===expected[j]){scores.push(1);continue}if(Math.min(actual[j].length,expected[j].length)<3)return null;const v=tokenSimilarity(actual[j],expected[j]);if(v<.68)return null;scores.push(v)}const avg=scores.reduce((a,b)=>a+b,0)/scores.length;return avg>=.74?avg:null}
 const rows=[];let i=0;
 while(i<tokens.length){if(fillers.has(tokens[i])){i++;continue}let matches=[];
  for(const item of dictionary){if(item.key[0]!==tokens[i]&&!(item.key[0]?.length>=3&&tokens[i]?.length>=3&&tokenSimilarity(tokens[i],item.key[0])>=.68))continue;const phrase=tokens.slice(i,i+item.key.length);const score=phraseScore(phrase,item.key);if(score!==null){let old=matches.find(x=>x.product.id===item.product.id);if(!old||score>old.score){if(old)old.score=score;else matches.push({product:item.product,score,length:item.key.length})}}}
  matches.sort((a,b)=>b.score-a.score||b.length-a.length);
  if(!matches.length){
   for(let len=Math.min(4,tokens.length-i);len>=1;len--){const phraseTokens=tokens.slice(i,i+len);if(phraseTokens.some(t=>units.has(t)||/^\d+$/.test(t)||Object.prototype.hasOwnProperty.call(voiceNumberWords,t)))continue;const phrase=phraseTokens.join(' '),scored=(db.products||[]).map(product=>({product,score:productMatchScore(phrase,product.name)})).sort((a,b)=>b.score-a.score);if(scored[0]?.score>=.62){const cutoff=Math.max(.48,scored[0].score-.14);matches=scored.filter(x=>x.score>=cutoff).slice(0,4).map(x=>({product:x.product,score:x.score,length:len}));break}}
  }
  if(!matches.length){i++;continue}
  const best=matches[0],spoken=tokens.slice(i,i+best.length).join(' '),qty=readQty(i+best.length);
  const ranked=matches.filter((x,j,a)=>a.findIndex(y=>y.product.id===x.product.id)===j);
  const fuzzy=(db.products||[]).map(product=>({product,score:productMatchScore(spoken,product.name)})).sort((a,b)=>b.score-a.score);
  const alternatives=fuzzy.filter(x=>x.score>=Math.max(.48,(fuzzy[0]?.score||0)-.20)).map(x=>x.product);
  const candidateList=[...ranked.map(x=>x.product),...alternatives].filter((p,j,a)=>a.findIndex(q=>q.id===p.id)===j).slice(0,4);
  const next=ranked.find(x=>x.product.id!==best.product.id),margin=next?best.score-next.score:1;
  rows.push({id:best.product.id,name:best.product.name,qty:qty.qty,spoken,confidence:best.score,confident:best.score>=.94&&margin>=.10,candidates:candidateList});
  i=qty.next>i+best.length?qty.next:i+best.length;
 }
 return rows;
}
function appendVoiceTranscript(transcript){const rows=voiceTranscriptItems(transcript),status=document.getElementById('voiceStatus');if(!rows.length){if(status)status.textContent='Не удалось сопоставить название с каталогом. Попробуй произнести товар отдельно и чётче.';return}voiceReviewQueue.push(...rows);if(status)status.textContent=`Распознано позиций: ${rows.length}. Проверь каждую перед добавлением.`;showNextVoiceReview()}
function showNextVoiceReview(){const host=document.getElementById('voiceReviewModal');if(!host)return;const r=voiceReviewQueue[0];if(!r){host.classList.add('hidden');const s=document.getElementById('voiceStatus');if(s)s.textContent='Проверка завершена. Можно добавить заявку в очередь.';return}host.classList.remove('hidden');host.innerHTML=`<div class="voice-review-card"><div class="row between"><b>${r.confident?'Распознано уверенно':'Нужно уточнить'}</b><span class="badge">${voiceReviewQueue.length} осталось</span></div><div class="voice-spoken">Распознано: «${esc(r.spoken)}»</div><div class="voice-match-name">${r.confident?'Товар:':'Возможный товар:'} <b>${esc(r.name)}</b></div><div class="voice-match-qty">Количество: <b>${r.qty} шт.</b></div>${r.confident?'':`<label class="tiny" for="voiceCandidateSelect">Выбери правильное название</label><select id="voiceCandidateSelect" class="field">${r.candidates.map(p=>`<option value="${p.id}" ${p.id===r.id?'selected':''}>${esc(p.name)}</option>`).join('')}</select>`}<div class="voice-review-actions"><button class="btn" onclick="confirmVoiceReview()">${r.confident?'Всё верно':'Подтвердить выбор'}</button>${r.confident?'<button class="btn secondary" onclick="editVoiceReview()">Исправить</button>':''}<button class="btn secondary" onclick="skipVoiceReview()">Пропустить</button></div></div>`}
function addVoiceReviewedItem(r){const f=document.getElementById('voiceDraft');if(!f)return;const lines=f.value.split(/\r?\n/).filter(Boolean);lines.push(`${r.name} — ${r.qty}`);f.value=lines.join('\n')}
function confirmVoiceReview(){const r=voiceReviewQueue.shift();if(r)addVoiceReviewedItem(r);showNextVoiceReview()}
function editVoiceReview(){const r=voiceReviewQueue[0],host=document.getElementById('voiceReviewModal');if(!r||!host)return;host.innerHTML=`<div class="voice-review-card"><b>Исправить распознанный товар</b><div class="voice-spoken">Ты сказал: «${esc(r.spoken)}» · ${r.qty} шт.</div><select id="voiceCandidateSelect" class="field">${r.candidates.map(p=>`<option value="${p.id}" ${p.id===r.id?'selected':''}>${esc(p.name)}</option>`).join('')}</select><div class="voice-review-actions"><button class="btn" onclick="saveVoiceCorrection()">Сохранить выбор</button><button class="btn secondary" onclick="skipVoiceReview()">Пропустить</button></div></div>`}
function saveVoiceCorrection(){const r=voiceReviewQueue.shift();if(!r)return;const p=db.products.find(x=>String(x.id)===String(document.getElementById('voiceCandidateSelect')?.value));if(!p){voiceReviewQueue.unshift(r);return}r.id=p.id;r.name=p.name;const spoken=norm(r.spoken);if(spoken&&spoken!==norm(p.name)){db.aliases=db.aliases||{};db.aliases[spoken]=p.name;save()}addVoiceReviewedItem(r);showNextVoiceReview()}
function skipVoiceReview(){voiceReviewQueue.shift();showNextVoiceReview()}

function selectVoiceShop(shop){activeVoiceShop=shop;renderVoiceShopButtons()}
function renderVoiceShopButtons(){document.querySelectorAll('.voice-shop-choice').forEach(b=>b.classList.toggle('active',b.dataset.voiceShop===activeVoiceShop))}
function toggleVoiceRecognition(){const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition;if(voiceRecognition){voiceRecognition.stop();return}if(!Recognition){const status=document.getElementById('voiceStatus');if(status)status.textContent='Этот браузер не поддерживает голосовой ввод. Попробуй открыть приложение в Safari или Chrome с поддержкой распознавания речи.';return}const recognition=new Recognition();voiceRecognition=recognition;recognition.lang='ru-RU';recognition.continuous=true;recognition.interimResults=true;recognition.maxAlternatives=1;const button=document.getElementById('voiceMicButton');if(button)button.textContent='■ Остановить голосовой набор';const status=document.getElementById('voiceStatus');if(status)status.textContent='Слушаю… промежуточный текст будет появляться сразу';recognition.onresult=event=>{let interim='';for(let i=event.resultIndex;i<event.results.length;i++){const result=event.results[i];const transcript=result[0]?.transcript||'';if(result.isFinal){appendVoiceTranscript(transcript);interim=''}else interim+=transcript}if(interim&&status)status.textContent='Распознаю: '+interim};recognition.onerror=event=>{if(status)status.textContent='Ошибка голосового ввода: '+(event.error||'неизвестная ошибка')};recognition.onend=()=>{if(voiceRecognition===recognition)voiceRecognition=null;if(button)button.textContent='🎙️ Начать голосовой набор';if(status&&!status.textContent.startsWith('Ошибка голосового ввода'))status.textContent='Голосовой ввод остановлен. Проверь список и добавь заявку в очередь.'};try{recognition.start()}catch(error){voiceRecognition=null;if(button)button.textContent='🎙️ Начать голосовой набор';if(status)status.textContent='Не удалось запустить микрофон: '+(error?.message||'проверь разрешение на микрофон')}}
function clearVoiceDraft(){document.getElementById('voiceDraft').value='';voiceReviewQueue=[];document.getElementById('voiceReviewModal')?.classList.add('hidden');const status=document.getElementById('voiceStatus');if(status)status.textContent='Список очищен. Можно диктовать новую заявку.'}
function saveVoiceOrderToQueue(){if(voiceReviewQueue.length){alert('Сначала проверь распознанные позиции во всплывающих окнах.');return}const field=document.getElementById('voiceDraft');if(!field)return;const parsed=field.value.split(/\r?\n/).map(line=>strictVoiceChunk(line)).filter(Boolean);if(!parsed.length)return alert('Не распознано ни одного известного товара. Заявка не создана.');const merged=new Map();for(const row of parsed){const key=String(row.id);if(merged.has(key))merged.get(key).qty+=row.qty;else merged.set(key,{id:row.id,name:row.name,qty:row.qty})}const rows=[...merged.values()].map(row=>({row_id:crypto.randomUUID(),id:row.id,name:row.name,qty:row.qty,collected:false}));db.pending.push({id:crypto.randomUUID(),shop:activeVoiceShop,date:new Date().toISOString(),rows});save();field.value='';const shopSelect=document.getElementById('shop');if(shopSelect)shopSelect.value=activeVoiceShop;renderShopButtons();renderOrders();renderCatalog();const status=document.getElementById('voiceStatus');if(status)status.textContent=`Заявка для ${activeVoiceShop} добавлена в очередь: ${rows.length} позиций.`;alert(`Заявка для ${activeVoiceShop} добавлена в очередь отгрузки.`)}

function checkOrderDraft(){try{const field=document.getElementById('orderDraft');if(!field)return alert('Не найдено поле заявки. Обнови приложение.');const text=field.value;const rows=parseOrderDraft(text);if(!rows.length)return alert('Впиши товары — каждый с новой строки');orderReviewRows=rows;renderOrderReview()}catch(err){console.error('BAVARSKI order check:',err);alert('Не удалось проверить заявку: '+(err?.message||err))}}
function renderOrderReview(){let box=document.getElementById('orderReview');box.classList.remove('hidden');box.innerHTML='<div class="row between"><b>Проверка заявки</b><span class="badge">'+orderReviewRows.length+' позиций</span></div>'+orderReviewRows.map((r,i)=>{let opts=db.products.filter(p=>r.candidates.includes(p.id));let selected=db.products.find(p=>p.id===r.selectedId);if(selected&&r.selectedId!=='__new__')return `<div class="order-review-line"><b>${esc(selected.name)} ${r.qty} шт.</b></div>`;return `<div class="itemline order-review-uncertain"><div style="min-width:0;flex:1"><b>${esc(r.name)} ${r.qty} шт.</b><div class="tiny">Похожие товары из каталога — выбери подходящий</div></div><div style="min-width:48%;flex:1"><select class="field" onchange="resolveOrderRow(${i},this.value)"><option value="">Выбрать вариант</option>${opts.map(p=>`<option value="${p.id}" ${r.selectedId===p.id?'selected':''}>${esc(p.name)} · ${cloudStockLabel(p.id)} шт.</option>`).join('')}<option value="__new__" ${r.selectedId==='__new__'?'selected':''}>＋ Добавить новый товар</option></select>${r.selectedId==='__new__'?`<select class="field" onchange="setOrderNewFactory(${i},this.value)">${[...(db.factories||[FIRST,SECOND])].map(f=>`<option value="${esc(f)}" ${r.newFactory===f?'selected':''}>${esc(f)}</option>`).join('')}</select><input class="field" placeholder="Новый завод/категория (если нужно)" onchange="setOrderNewFactory(${i},this.value)">`:''}</div></div>`}).join('')+'<button class="btn" onclick="confirmOrderQueue()">Сохранить в очередь</button><button class="btn secondary" onclick="document.getElementById(\'orderReview\').classList.add(\'hidden\')">Вернуться к списку</button>'}
function resolveOrderRow(i,value){orderReviewRows[i].selectedId=value;if(value&&value!=='__new__'){let p=db.products.find(x=>x.id===value);if(p)db.aliases[norm(orderReviewRows[i].name)]=p.name;save()}renderOrderReview()}
function setOrderNewFactory(i,value){orderReviewRows[i].newFactory=value.trim()||FIRST}
function confirmOrderQueue(){try{let unresolved=orderReviewRows.filter(r=>!r.selectedId);if(unresolved.length)return alert('Подтверди совпадение для каждой строки. Неизвестные товары можно добавить в каталог через пункт «Добавить как новый товар».');let rows=[];for(let r of orderReviewRows){let p;if(r.selectedId==='__new__'){p={id:crypto.randomUUID(),name:r.name,factory:r.newFactory||FIRST,catalogAddedV91:true};if(!db.factories.includes(p.factory))db.factories.push(p.factory);db.products.push(p);cloudQueueStockEnsure(p.id,0);db.aliases[norm(r.name)]=r.name}else p=db.products.find(x=>x.id===r.selectedId);if(!p){alert('Не удалось подтвердить товар: '+r.name);return}rows.push({row_id:crypto.randomUUID(),id:p.id,name:p.name,qty:r.qty,collected:false})}const shop=document.getElementById('shop').value;const next={id:crypto.randomUUID(),shop,date:new Date().toISOString(),rows};if(pendingPhotoDraftRef.shop===shop&&pendingPhotoDraftRef.refs.length)next.shipmentPhotoRefs=pendingPhotoDraftRef.refs;pendingPhotoDraftRef.shop=null;pendingPhotoDraftRef.refs=[];db.pending.push(next);db.current=[];orderReviewRows=[];document.getElementById('orderDraft').value='';document.getElementById('orderReview').classList.add('hidden');save();renderOrders();renderCatalog();alert('Заявка проверена и сохранена в очереди')}catch(err){console.error('BAVARSKI queue save:',err);alert('Не удалось сохранить заявку: '+(err?.message||err))}}
function selectShop(shop){document.getElementById('shop').value=shop;renderShopButtons();renderOrders()}
function renderShopButtons(){let current=document.getElementById('shop')?.value||'БАВ 1';document.querySelectorAll('.shop-choice').forEach(b=>b.classList.toggle('active',b.dataset.shop===current))}
function clearOrderDraft(){pendingPhotoDraftRef.shop=null;pendingPhotoDraftRef.refs=[];document.getElementById('orderDraft').value='';document.getElementById('orderReview').classList.add('hidden');orderReviewRows=[]}
function renderOrders(){
 let host=document.getElementById('pendingOrders');
 let activeShop=document.getElementById('shop')?.value||'';
 let visible=db.pending.map((o,i)=>({o,i})).filter(x=>!activeShop||x.o.shop===activeShop);
 const factoryById=new Map(db.products.map(p=>[String(p.id),p.factory||'Без категории']));
 const remainingByFactory=new Map();
 for(const {o} of visible)for(const row of o.rows||[]){
  const qty=Number(row.qty);
  if(row.collected||!Number.isFinite(qty)||qty<=0)continue;
  const factory=factoryById.get(String(row.id))||'Без категории';
  remainingByFactory.set(factory,(remainingByFactory.get(factory)||0)+qty);
 }
 const unitForms={one:'штука',few:'штуки',many:'штук',other:'штуки'};
 const plurals=new Intl.PluralRules('ru');
 const factoryOrder=new Set([...factoryById.values(),...remainingByFactory.keys()]);
 const factoryRows=[...factoryOrder].filter(f=>remainingByFactory.has(f)).map(factory=>{
  const qty=remainingByFactory.get(factory);
  return `<div class="v84-assembly-factory"><span>${esc(factory)}</span><strong>${qty} ${unitForms[plurals.select(qty)]}</strong></div>`;
 }).join('');
 const shopSummary=visible.length?`<div class="v82-assembly-title v84-assembly-totals"><b>К сборке на ${esc(activeShop)}</b>${factoryRows?`<div class="v84-assembly-factories">${factoryRows}</div>`:'<small>Всё собрано</small>'}</div>`:'';
 host.innerHTML=visible.length?shopSummary+visible.map(({o,i})=>{
  let rows=(o.rows||[]).map((r,j)=>{if(typeof r.collected!=='boolean')r.collected=false;return `<div class="itemline pending-product-line v85-pending-line" data-order-id="${esc(o.id)}" data-row-id="${esc(r.row_id)}" ontouchstart="pendingQtySwipeStart(event,this)" ontouchend="pendingQtySwipeEnd(event,this)"><label class="v85-pending-check"><input type="checkbox" ${r.collected?'checked':''} onchange="toggleCollected(${i},${j},this.checked)"><span><b>${esc(r.name)}</b><small class="tiny">Остаток: ${cloudStockLabel(r.id)}</small></span></label><button class="v85-pending-qty" type="button" aria-label="Изменить количество: ${esc(r.name)}, сейчас ${esc(r.qty)} шт." onclick="openPendingQty(this)"><b>${esc(r.qty)} шт.</b><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h8M4 20l5-1 11-11-4-4L5 15zM14 6l4 4"/></svg></button></div>`}).join('');
  const done=(o.rows||[]).filter(r=>r.collected).length;let dt=new Date(o.date);
  return `<details class="pending-card" data-disclosure="pending:${esc(o.id)}"><summary><span class="pending-summary-main"><span class="pending-summary-title">${esc(o.shop)}: ${dt.toLocaleDateString('ru-RU')}, ${dt.toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'})}</span><span class="pending-summary-meta">${esc(setOrderDerivedStatus(o))} · ${(o.rows||[]).length} поз.</span></span><span class="pending-summary-arrow">⌄</span></summary><div class="tiny" style="margin-top:10px">Собрано ${done} из ${(o.rows||[]).length} позиций</div>${rows}<button class="btn small secondary order-camera-button" onclick="openOrderCamera('${o.id}')">📷 Сделать фото <span class="order-photo-count" data-order-photo-count="${o.id}">${(localOrderPhotoCounts.get(String(o.id))||0)+shipmentPhotoRefs(o).length}</span></button><button class="btn" onclick="dispatch(${i})">Отгрузить и списать</button><button class="btn small secondary" onclick="loadPending(${i})">Открыть для исправления</button><button class="btn small danger" onclick="deletePending(${i})">Удалить заявку</button></details>`
 }).join(''):`<div class="empty">Для магазина «${esc(activeShop)}» ожидающих заявок нет</div>`;
 let sh=document.getElementById('shipmentHistory');
 db.shipments.sort((a,b)=>(Date.parse(b.date)||0)-(Date.parse(a.date)||0)||String(b.id||'').localeCompare(String(a.id||'')));
 sh.innerHTML=db.shipments.length?db.shipments.map((e,i)=>{const historyId=String(e.id||`${e.shop||''}-${e.date||i}`),photoLabel=shipmentHistoryPhotoLabel(e);return `<details class="history-entry shipment-card" data-shipment-id="${esc(historyId)}" data-disclosure="shipment:${esc(historyId)}" ontoggle="if(this.open)openedShipmentIds.add(this.dataset.shipmentId);else openedShipmentIds.delete(this.dataset.shipmentId)" ${openedShipmentIds.has(historyId)?'open':''}><summary class="shipment-summary"><b>${esc(e.shop)}</b><span class="tiny">${new Date(e.date).toLocaleString('ru-RU')}</span><span class="history-toggle" aria-hidden="true">⌄</span></summary><div class="history-lines">${esc((e.rows||[]).map(r=>`${r.name} — ${r.qty} шт.`).join('\n'))}</div>${e.dispatcherName?`<div class="tiny shipment-dispatcher">Отгрузил: ${esc(e.dispatcherName)}</div>`:''}<div class="history-actions">${photoLabel?`<button class="btn small secondary" onclick="viewShipmentPhotos('${esc(historyId)}')">📷 ${photoLabel}</button>`:''}<button class="btn small" onclick="shareShipment(${i})">Поделиться</button><button class="btn small danger" onclick="deleteHistoryEntry('shipments',${i})">Удалить</button></div></details>`}).join(''):'<div class="empty">Отгрузок пока нет</div>';
}
let shipmentShareFlow=null;
function closeShipmentShareFlow(){document.getElementById('shipmentShareFlow')?.remove();shipmentShareFlow=null}
function renderShipmentShareFlow(){
 const flow=shipmentShareFlow;if(!flow)return;
 let panel=document.getElementById('shipmentShareFlow');
 if(!panel){panel=document.createElement('div');panel.id='shipmentShareFlow';panel.style.cssText='position:fixed;inset:0;z-index:10050;background:rgba(0,0,0,.78);display:flex;align-items:center;justify-content:center;padding:18px';document.body.appendChild(panel)}
 const done=flow.index>=flow.files.length;
 const missing=flow.missing||0;
 panel.innerHTML=`<div style="width:min(440px,100%);background:#242424;color:#fff;border:1px solid #555;border-radius:16px;padding:20px;box-shadow:0 12px 40px #0009"><div style="font-size:19px;font-weight:800;margin-bottom:10px">${done?'Отправка завершена':'Фотографии отгрузки'}</div><div style="color:#ccc;line-height:1.45;margin-bottom:18px">${done?'Все доступные фото переданы в меню отправки. Проверь мессенджер.':'Окно отправки текста уже закрыто. Теперь отправь фотографию '+(flow.index+1)+' из '+flow.files.length+'. Каждое фото уйдёт отдельным вложением.'}${missing?'<div style="color:#ffb66d;margin-top:8px">Недоступно фото: '+missing+'. Проверь их в истории.</div>':''}</div><div style="display:flex;gap:10px;flex-wrap:wrap"><button id="shipmentShareNext" style="flex:1;min-height:48px;border:0;border-radius:10px;background:#f28a24;color:#171717;font-weight:800;font-size:15px">${done?'ГОТОВО':'ОТПРАВИТЬ ФОТО '+(flow.index+1)}</button><button id="shipmentShareClose" style="min-height:48px;padding:0 16px;border:1px solid #777;border-radius:10px;background:#333;color:#fff;font-weight:700">${done?'ЗАКРЫТЬ':'ПОЗЖЕ'}</button></div></div>`;
 panel.querySelector('#shipmentShareClose').onclick=closeShipmentShareFlow;
 panel.querySelector('#shipmentShareNext').onclick=async()=>{
  if(!shipmentShareFlow)return;
  if(done){closeShipmentShareFlow();return}
  const current=shipmentShareFlow.files[shipmentShareFlow.index];
  const button=panel.querySelector('#shipmentShareNext');button.disabled=true;button.textContent='ОТКРЫВАЕМ…';
  try{await navigator.share({title:`Фото отгрузки ${shipmentShareFlow.shop}`,files:[current]});shipmentShareFlow.index++;renderShipmentShareFlow()}
  catch(err){if(err?.name==='AbortError'){renderShipmentShareFlow();return}console.warn('Single photo share failed:',err);alert('Не удалось открыть отправку фото: '+(err?.message||err));renderShipmentShareFlow()}
 };
}
async function shareShipment(index){
 const e=db.shipments[index];if(!e)return;
 const d=new Date(e.date),date=d.toLocaleDateString('ru-RU'),time=d.toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'});
 const lines=[`${e.shop}, ${date}, ${time}`,...(e.dispatcherName?[`Отгрузил: ${e.dispatcherName}`]:[]),...(e.rows||[]).map(r=>`${r.name} - ${r.qty}`)],text=lines.join('\n'),title=`Заявка ${e.shop}`;
 if((Array.isArray(e.shipmentPhotoRefs)&&e.shipmentPhotoRefs.length)||Number(e.photoCount)>0)return shareShipmentWithCloudPhotos(e,title,text);
 let files=[];
 try{const records=await photoGetOwner(String(e.id));files=records.sort((a,b)=>(a.createdAt||0)-(b.createdAt||0)).map((r,i)=>new File([r.blob],`BAVARSKI-${String(e.shop||'shop').replace(/[^a-z0-9а-я_-]/gi,'_')}-${i+1}.${(r.blob.type||'image/jpeg').includes('png')?'png':(r.blob.type||'').includes('heic')?'heic':'jpg'}`,{type:r.blob.type||'image/jpeg',lastModified:r.createdAt||Date.now()}))}
 catch(err){console.warn('Local shipment photos:',err)}
 if(!files.length){shareText(text,title);return}
 if(!navigator.share||!navigator.canShare?.({files:[files[0]]})){shareText(text,title);alert('Текст заявки отправлен отдельно. Этот браузер не поддерживает отправку фотографий через системное меню.');return}
 // The first native share contains text only. Each photo is shared separately after an explicit tap.
 try{await navigator.share({title,text})}
 catch(err){if(err?.name==='AbortError')return;console.warn('Order text share failed:',err);alert('Не удалось открыть отправку текста заявки: '+(err?.message||err));return}
 shipmentShareFlow={shop:e.shop,files,index:0};renderShipmentShareFlow();
}
async function shareShipmentWithCloudPhotos(shipment,title,text){
 if(!navigator.share){
  shareText(text,title);alert('Браузер не поддерживает отправку фото через системное меню. Открой фото в истории, чтобы сохранить их.');return;
 }
 // Start the unchanged text share immediately so Safari retains the click gesture.
 try{await navigator.share({title,text})}
 catch(err){if(err?.name!=='AbortError')alert('Не удалось открыть отправку текста заявки: '+(err?.message||err));return}
 const records=await loadShipmentPhotoRecords(shipment);
 const files=records.sort((a,b)=>(a.createdAt||0)-(b.createdAt||0)).map((r,i)=>{
  const mime=r.blob.type||'image/jpeg',ext=mime.includes('png')?'png':mime.includes('heic')?'heic':mime.includes('webp')?'webp':'jpg';
  return new File([r.blob],`BAVARSKI-${String(shipment.shop||'shop').replace(/[^a-z0-9а-я_-]/gi,'_')}-${i+1}.${ext}`,{type:mime,lastModified:r.createdAt||Date.now()});
 });
 const missing=Math.max(0,expectedShipmentPhotos(shipment)-files.length);
 if(!files.length){if(missing)alert('Текст передан отдельно. Фото недоступны: открой их в истории на устройстве, с которого отгружали.');return}
 if(!navigator.canShare?.({files:[files[0]]})){alert('Текст отправлен отдельно. Этот браузер не поддерживает отправку фотографий через системное меню.');return}
 shipmentShareFlow={shop:shipment.shop,files,index:0,missing};renderShipmentShareFlow();
}
function setPendingOpen(id,isOpen){if(isOpen)openedPendingId=id;else if(openedPendingId===id)openedPendingId=null}
function toggleShipmentHistory(event,button){event.preventDefault();event.stopPropagation();const detail=button?.closest('details.shipment-card');if(!detail)return;const id=detail.dataset.shipmentId;if(detail.open){detail.open=false;openedShipmentIds.delete(id)}else{detail.open=true;openedShipmentIds.add(id)}}
let shipmentPhotoUrls=[],shipmentPhotoRecords=[];
async function viewShipmentPhotos(shipmentId){
 const shipment=(db.shipments||[]).find(x=>String(x.id)===String(shipmentId));if(!shipment)return;
 try{
  const records=await loadShipmentPhotoRecords(shipment);
  if(!records.length){
   if(shipmentPhotosExpired(shipment))alert('Срок хранения фото истёк (30 дней).');
   else if(expectedShipmentPhotos(shipment))alert('Не удалось получить фото. Попробуй снова или открой фото на устройстве, с которого отгружали.');
   else alert('К этой отгрузке фотографии не прикреплены.');
   return;
  }
  const missing=Math.max(0,expectedShipmentPhotos(shipment)-records.length);
  const recoverable=records.find(r=>r.recoverable);
  const notAttached=Math.max(0,expectedShipmentPhotos(shipment)-shipmentPhotoRefs(shipment).length);
  const missingMessage=notAttached&&records.length===shipmentPhotoRefs(shipment).length&&!recoverable
   ? 'Показано '+records.length+' из '+expectedShipmentPhotos(shipment)+'. Остальные фото не прикреплены в облаке. Проверь историю на телефоне, с которого отгружали.'
   : 'Не удалось открыть фото: '+missing+'. Попробуй снова или проверь историю на телефоне, с которого отгружали.';
  const accessory=(missing?'<p role="status">'+missingMessage+'</p>':'')+(recoverable?'<p role="status">Одно фото пока только на этом устройстве.</p><button id="recoverShipmentPhoto" class="btn small secondary">Дозагрузить в облако</button>':'');
  closeShipmentPhotoViewer();shipmentPhotoRecords=records.sort((a,b)=>(a.createdAt||0)-(b.createdAt||0));
  const backdrop=document.createElement('div');backdrop.id='shipmentPhotoViewer';backdrop.className='modal-backdrop shipment-photo-backdrop';backdrop.onclick=e=>{if(e.target===backdrop)closeShipmentPhotoViewer()};
  const images=shipmentPhotoRecords.map((r,i)=>{const url=URL.createObjectURL(r.blob);shipmentPhotoUrls.push(url);return `<figure class="shipment-photo-item"><img src="${url}" alt="Фото отгрузки ${i+1}"><figcaption>Фото ${i+1} из ${shipmentPhotoRecords.length}</figcaption><button class="btn small secondary" onclick="saveShipmentPhotoToGallery(${i})">Сохранить в Фото</button></figure>`}).join('');
  backdrop.innerHTML=`<div class="modal-sheet shipment-photo-sheet"><div class="row between"><div class="modal-title">ФОТО ОТГРУЗКИ · ${shipmentPhotoRecords.length}</div><button class="btn small secondary" onclick="closeShipmentPhotoViewer()">Закрыть</button></div>${accessory}<div class="shipment-photo-gallery">${images}</div></div>`;
  document.body.appendChild(backdrop);
  const recoverButton=backdrop.querySelector('#recoverShipmentPhoto');
  if(recoverButton)recoverButton.onclick=async()=>{
   recoverButton.disabled=true;recoverButton.textContent='Дозагружаю…';
   try{await recoverLocalShipmentPhoto(shipment,recoverable);renderOrders();await viewShipmentPhotos(shipmentId)}
   catch(error){alert('Не удалось дозагрузить фото. Оригинал остался на этом устройстве. '+(error.message||error));recoverButton.disabled=false;recoverButton.textContent='Повторить дозагрузку'}
  };
 }catch(err){console.error('BAVARSKI shipment photo viewer:',err);alert('Не удалось открыть фотографии: '+(err?.message||err))}
}
function saveShipmentPhotoToGallery(index){
 const record=shipmentPhotoRecords[index];if(!record?.blob)return;
 const mime=record.blob.type||'image/jpeg',ext=mime.includes('png')?'png':mime.includes('heic')?'heic':mime.includes('webp')?'webp':'jpg';
 const file=new File([record.blob],`BAVARSKI-photo-${index+1}.${ext}`,{type:mime,lastModified:record.createdAt||Date.now()});
 if(navigator.share&&navigator.canShare?.({files:[file]})){
  try{const sharing=navigator.share({title:'Фото отгрузки BAVARSKI',files:[file]});sharing.catch(err=>{if(err?.name!=='AbortError')alert('Не удалось открыть меню сохранения: '+(err?.message||err))});return}catch(err){console.warn('Photo share sheet unavailable:',err)}
 }
 const url=URL.createObjectURL(record.blob),a=document.createElement('a');a.href=url;a.download=file.name;a.style.display='none';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1500);alert('Фото скачано. На iPhone открой файл и выбери «Сохранить изображение», чтобы добавить его в Фото.');
}
function closeShipmentPhotoViewer(){const modal=document.getElementById('shipmentPhotoViewer');if(modal)modal.remove();shipmentPhotoUrls.forEach(url=>URL.revokeObjectURL(url));shipmentPhotoUrls=[];shipmentPhotoRecords=[]}

let pendingQtyEdit=null;
function pendingQtySwipeStart(e,el){if(!e.target.closest('button'))pendingRowTouchStart(e,el.dataset.orderId,el.dataset.rowId)}
function pendingQtySwipeEnd(e,el){if(!e.target.closest('button'))pendingRowTouchEnd(e,el.dataset.orderId,el.dataset.rowId)}
function pendingQtyLookup(orderId,rowId){
 const order=(db.pending||[]).find(o=>String(o.id)===orderId);
 const row=order?.rows?.find(r=>String(r.row_id)===rowId);
 return {order,row};
}
function openPendingQty(button){
 const {orderId,rowId}=button.closest('.v85-pending-line').dataset;
 if(dispatchingOrderIds.has(orderId))return showSaveToast('Дождись завершения отгрузки');
 const {row}=pendingQtyLookup(orderId,rowId);if(!row)return;
 pendingQtyEdit={orderId,rowId,original:Number(row.qty)};
 const dlg=document.getElementById('pendingQtyDialog'), field=document.getElementById('pendingQtyInput');
 document.getElementById('pendingQtyName').textContent=row.name;
 document.getElementById('pendingQtyStock').textContent='На складе: '+cloudStockLabel(row.id);
 document.getElementById('pendingQtyStatus').textContent='';
 field.value=row.qty;
 dlg.showModal();field.focus();field.select();
}
function savePendingQty(event){
 event.preventDefault();if(!pendingQtyEdit)return;
 const dlg=document.getElementById('pendingQtyDialog'), field=document.getElementById('pendingQtyInput'), status=document.getElementById('pendingQtyStatus');
 const {orderId,rowId,original}=pendingQtyEdit;
 const {row}=pendingQtyLookup(orderId,rowId);
 if(dispatchingOrderIds.has(orderId)){status.textContent='Дождись завершения отгрузки.';return}
 if(!row){status.textContent='Товар уже убрали или отгрузили на другом устройстве.';return}
 if(Number(row.qty)!==original){
  pendingQtyEdit.original=Number(row.qty);
  field.value=row.qty;
  status.textContent='Количество уже изменилось на другом устройстве. Проверь новое значение.';
  return;
 }
 const raw=field.value.trim(),qty=Number(raw);
 if(!/^\d+$/.test(raw)||!Number.isSafeInteger(qty)||qty<1){status.textContent='Введи целое число больше нуля.';return}
 if(qty===original){dlg.close();return}
 const resetCheck=row.collected&&qty>original;
 row.qty=qty;
 if(resetCheck)row.collected=false;
 save();dlg.close();renderOrders();
 showSaveToast(resetCheck?'Количество обновлено. Отметь позицию заново.':'Количество обновлено');
}
function toggleCollected(i,j,v){let order=db.pending[i],r=order?.rows[j];if(!r)return;v=!!v;if(v){const available=cloudStockNumber(r.id);if(available===null){alert('Остаток ещё не загружен из облака.');v=false}else if(available<r.qty){if(available>0){if(!confirm(`Недостаточно товара «${r.name}» на остатке.\nВ заявке: ${r.qty} шт.\nДоступно: ${available} шт.\n\nСписать доступное количество — ${available} шт. и изменить количество в заявке?`))v=false;else r.qty=available}else{alert(`Товара «${r.name}» нет на остатке. Отметить его для отгрузки нельзя.`);v=false}}}r.collected=v;openedPendingId=order?.id||openedPendingId;save();renderOrders();}
// Local photo outbox and backup. Image blobs never enter the synchronized shipment JSON.
let orderPhotoDbPromise=null,localOrderPhotoCounts=new Map();
function orderPhotoDb(){if(orderPhotoDbPromise)return orderPhotoDbPromise;orderPhotoDbPromise=new Promise((resolve,reject)=>{if(!('indexedDB' in window))return reject(new Error('IndexedDB недоступен'));const req=indexedDB.open('bavarski-local-order-photos',1);req.onupgradeneeded=()=>{const db=req.result;if(!db.objectStoreNames.contains('photos')){const store=db.createObjectStore('photos',{keyPath:'id'});store.createIndex('ownerId','ownerId',{unique:false})}};req.onsuccess=()=>{const database=req.result;try{navigator.storage?.persist?.().catch(()=>{})}catch(e){}resolve(database)};req.onerror=()=>reject(req.error||new Error('Не удалось открыть локальное хранилище фото'))});return orderPhotoDbPromise}
async function photoPut(ownerId,file,shop,retentionUntil){const dbi=await orderPhotoDb(),record={id:crypto.randomUUID(),ownerId:String(ownerId),orderId:String(ownerId),shop:String(shop||''),shipmentId:null,blob:file,createdAt:Date.now(),retentionUntil};await new Promise((resolve,reject)=>{const tx=dbi.transaction('photos','readwrite');tx.objectStore('photos').put(record);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error)});return record}
async function photoGetOwner(ownerId){const dbi=await orderPhotoDb();return await new Promise((resolve,reject)=>{const tx=dbi.transaction('photos','readonly'),req=tx.objectStore('photos').index('ownerId').getAll(String(ownerId));req.onsuccess=()=>resolve((req.result||[]).filter(r=>!r.retentionUntil||r.retentionUntil>Date.now()));req.onerror=()=>reject(req.error)})}
async function photoMoveOwner(from,to){const records=await photoGetOwner(from);if(!records.length){localOrderPhotoCounts.delete(String(from));return 0}const dbi=await orderPhotoDb();await new Promise((resolve,reject)=>{const tx=dbi.transaction('photos','readwrite'),store=tx.objectStore('photos');records.forEach(r=>{r.ownerId=String(to);r.shipmentId=String(to);store.put(r)});tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error)});localOrderPhotoCounts.delete(String(from));return records.length}
async function photoDeleteOwner(ownerId){const records=await photoGetOwner(ownerId);if(!records.length)return;const dbi=await orderPhotoDb();await new Promise((resolve,reject)=>{const tx=dbi.transaction('photos','readwrite'),store=tx.objectStore('photos');records.forEach(r=>store.delete(r.id));tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error)})}
async function photoRefreshOrderCounts(){try{const dbi=await orderPhotoDb();const all=await new Promise((resolve,reject)=>{const req=dbi.transaction('photos','readonly').objectStore('photos').getAll();req.onsuccess=()=>resolve(req.result||[]);req.onerror=()=>reject(req.error)});localOrderPhotoCounts.clear();const pendingIds=new Set((db.pending||[]).map(o=>String(o.id))),validIds=new Set([...pendingIds,...(db.shipments||[]).map(s=>String(s.id))]);const pendingCloudPhotoIds=new Set((db.pending||[]).flatMap(o=>shipmentPhotoRefs(o).map(ref=>ref.path.split('/')[1].slice(0,-4))));const orphanIds=[];for(const r of all){if((!r.retentionUntil&&!validIds.has(String(r.ownerId)))||(r.retentionUntil&&r.retentionUntil<=Date.now()))orphanIds.push(r.id);else if(pendingIds.has(String(r.ownerId))&&!pendingCloudPhotoIds.has(r.id))localOrderPhotoCounts.set(String(r.ownerId),(localOrderPhotoCounts.get(String(r.ownerId))||0)+1)}if(orphanIds.length){const tx=dbi.transaction('photos','readwrite'),store=tx.objectStore('photos');orphanIds.forEach(id=>store.delete(id))}if(document.getElementById('orders')?.classList.contains('active'))renderOrders()}catch(e){console.warn('Local photo storage unavailable:',e)}}
function openOrderCamera(orderId){
 orderId=String(orderId);
 if(photoUploadingOrderIds.has(orderId)||dispatchingOrderIds.has(orderId))return showSaveToast('Дождись завершения текущего действия');
 if(!(db.pending||[]).some(o=>String(o.id)===orderId))return;
 const input=document.createElement('input');input.type='file';input.accept='image/*';input.capture='environment';input.style.display='none';document.body.appendChild(input);
 input.onchange=async()=>{
  const files=[...(input.files||[])].filter(f=>f.type.startsWith('image/')||/\.(?:jpe?g|png|heic|heif|webp)$/i.test(f.name));
  if(!files.length){input.remove();return}
  photoUploadingOrderIds.add(orderId);showSaveToast('Сохраняю фото…');
  try{await storeAssemblyPhotos(orderId,files)}catch(e){alert('Не удалось завершить сохранение фото: '+(e.message||e))}
  finally{photoUploadingOrderIds.delete(orderId);input.remove()}
 };
 input.oncancel=()=>input.remove();input.click();
}
const shipmentPhotoBucket='bavarski-shipment-photos';
const shipmentPhotoLifetime=30*24*60*60*1000;
const shipmentPhotoLimit=500000;
const photoUploadingOrderIds=new Set(),photoRecoveryBusy=new Set(),pendingPhotoDraftRef={shop:null,refs:[]};
const photoPathFormat=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\.jpg$/i;
function shipmentPhotoRefs(item,includeExpired=false){
 const refs=Array.isArray(item?.shipmentPhotoRefs)?item.shipmentPhotoRefs:[];
 return [...new Map(refs.filter(r=>typeof r?.path==='string'&&photoPathFormat.test(r.path)&&Number.isFinite(r.createdAt)&&(includeExpired||r.createdAt>Date.now()-shipmentPhotoLifetime)).map(r=>[r.path,r])).values()];
}
async function resizeShipmentPhoto(file){
 const url=URL.createObjectURL(file),img=new Image();
 try{
  await new Promise((ok,fail)=>{img.onload=ok;img.onerror=()=>fail(new Error('Формат фотографии не удалось открыть'));img.src=url});
  if(!img.naturalWidth||!img.naturalHeight)throw new Error('Пустое изображение');
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{alpha:false});
  let maxEdge=1450;
  for(let n=0;n<5;n++){
   const scale=Math.min(1,maxEdge/Math.max(img.naturalWidth,img.naturalHeight));
   canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
   ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
   for(const quality of [.84,.73,.60]){
    const jpg=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));
    if(jpg?.type==='image/jpeg'&&jpg.size>0&&jpg.size<=shipmentPhotoLimit)return jpg;
   }
   maxEdge=Math.round(maxEdge*.75);
  }
  throw new Error('Фото не удалось сжать до 500 КБ');
 }finally{URL.revokeObjectURL(url)}
}
function shipmentPhotosExpired(item){
 const all=shipmentPhotoRefs(item,true);
 if(all.length)return !shipmentPhotoRefs(item).length;
 const date=Date.parse(item?.date);
 return Number(item?.photoCount)>0&&Number.isFinite(date)&&date<=Date.now()-shipmentPhotoLifetime;
}
function expectedStoredShipmentPhotos(item){return Math.max(0,Number(item?.photoCount)||0,shipmentPhotoRefs(item,true).length)}
function expectedShipmentPhotos(item){
 const all=shipmentPhotoRefs(item,true),active=shipmentPhotoRefs(item);
 if(shipmentPhotosExpired(item))return 0;
 const legacyMissing=Math.max(0,expectedStoredShipmentPhotos(item)-all.length);
 const date=Date.parse(item?.date);
 return active.length+(Number.isFinite(date)&&date<=Date.now()-shipmentPhotoLifetime?0:legacyMissing);
}
function shipmentHistoryPhotoLabel(item){
 if(!expectedStoredShipmentPhotos(item))return '';
 if(shipmentPhotosExpired(item))return 'Фото (срок истёк)';
 const expected=expectedShipmentPhotos(item),attached=shipmentPhotoRefs(item).length;
 return attached<expected?'Фото ('+attached+' из '+expected+' в облаке)':'Фото ('+attached+')';
}
function photoRefId(ref){return ref.path.split('/')[1].slice(0,-4)}
async function downloadShipmentPhoto(path){
 const bucket=cloudClient?.storage?.from(shipmentPhotoBucket);
 if(!bucket)throw new Error('Склад не подключён');
 const {data,error}=await bucket.download(path);
 if(error||!data?.size)throw new Error(error?.message||'Пустая фотография');
 return data;
}
async function loadShipmentPhotoRecords(item){
 if(shipmentPhotosExpired(item))return [];
 const refs=shipmentPhotoRefs(item);
 const allRefs=shipmentPhotoRefs(item,true);
 const expiredIds=new Set(allRefs.filter(r=>!refs.some(x=>x.path===r.path)).map(r=>r.localId||photoRefId(r)));
 const local=(await photoGetOwner(String(item.id)).catch(()=>[])).filter(r=>!expiredIds.has(r.id));
 if(!refs.length)return local;
 const id=String(item.id),recoveryPath=id+'/'+id+'.jpg';
 const referenced=new Set(refs.map(r=>r.localId||photoRefId(r)));
 const unmatched=local.filter(r=>!referenced.has(r.id));
 const date=Date.parse(item.date);
 const eligible=refs.length===1&&expectedShipmentPhotos(item)===2&&unmatched.length===1&&
  unmatched[0].retentionUntil>Date.now()&&photoPathFormat.test(recoveryPath)&&
  Number.isFinite(date)&&date>Date.now()-shipmentPhotoLifetime;
 const remote=await Promise.allSettled(refs.map(async r=>({
  id:r.localId||photoRefId(r),createdAt:r.createdAt,blob:await downloadShipmentPhoto(r.path),
 })));
 const fetched=remote.filter(x=>x.status==='fulfilled').map(x=>x.value);
 const found=new Set(fetched.map(x=>x.id));
 return [...fetched,...local.filter(x=>!found.has(x.id)).map(x=>eligible&&x.id===unmatched[0].id?{...x,recoverable:true}:x)];
}
async function recoverLocalShipmentPhoto(item,record){
 const id=String(item.id),path=id+'/'+id+'.jpg';
 if(!record.recoverable||!photoPathFormat.test(path)||!cloudReady||!cloudClient)throw new Error('Склад не подключён или снимок недоступен.');
 if(photoRecoveryBusy.has(id))return;
 photoRecoveryBusy.add(id);
 try{
  const blob=await resizeShipmentPhoto(record.blob);
  await uploadShipmentPhoto(path,blob);
  const current=(db.shipments||[]).find(x=>String(x.id)===id&&x.date===item.date);
  if(!current||shipmentPhotosExpired(current))throw new Error('Отгрузка больше недоступна.');
  if(!shipmentPhotoRefs(current).some(r=>r.path===path)){
   current.shipmentPhotoRefs=[...shipmentPhotoRefs(current),{path,createdAt:record.createdAt,localId:record.id}];save();
  }
  const key=cloudOpKey('shipments',current);
  if(!await waitForPhotoMetadata('shipments',key,[path]))throw new Error('Облако ещё не подтвердило привязку.');
 }finally{photoRecoveryBusy.delete(id)}
}
async function uploadShipmentPhoto(path,blob){
 const {error}=await cloudClient.storage.from(shipmentPhotoBucket).upload(path,blob,{contentType:'image/jpeg',cacheControl:'0',upsert:false});
 if(!error)return;
 // A previous upload may have succeeded before the connection dropped. Don't overwrite it.
 if(String(error.statusCode||error.status)==='409'||/already exists|duplicate/i.test(error.message||'')){
  await downloadShipmentPhoto(path);
  return;
 }
 throw error;
}
// History uploads append attachments to the same shipment record, not a new order.
const shipmentGalleryBusy=new Set();
function canAddShipmentGalleryPhoto(id){return photoPathFormat.test(String(id)+'/'+String(id)+'.jpg')&&(db.shipments||[]).some(s=>String(s.id)===String(id))}
function openShipmentGallery(id){
 id=String(id);
 if(!canAddShipmentGalleryPhoto(id)||shipmentGalleryBusy.has(id)||photoRecoveryBusy.has(id))return;
 if(!cloudReady||!cloudClient){alert('Сначала дождись подключения к складу.');return}
 const shipment=db.shipments.find(s=>String(s.id)===id),date=shipment.date;
 const input=document.createElement('input');input.type='file';input.accept='image/*';input.multiple=true;input.style.display='none';document.body.appendChild(input);
 input.oncancel=()=>input.remove();
 input.onchange=async()=>{
  const files=[...(input.files||[])];input.remove();if(!files.length)return;
  if(shipmentGalleryBusy.has(id))return;
  shipmentGalleryBusy.add(id);renderOrders();showSaveToast('Загружаю фото…');
  try{await storeShipmentGalleryPhotos(id,date,files)}catch(error){alert('Не удалось добавить фото: '+(error?.message||error))}
  finally{shipmentGalleryBusy.delete(id);renderOrders()}
 };
 input.click();
}
async function appendShipmentGalleryRefs(id,date,refs){
 const find=()=>db.shipments.find(s=>String(s.id)===id&&s.date===date);
 const key=cloudOpKey('shipments',{id,date}),paths=refs.map(x=>x.path);
 // The existing revision protocol detects simultaneous changes. Re-read and merge
 // once after a conflict; never recreate a shipment deleted by another device.
 for(let attempt=0;attempt<2;attempt++){
  if(!await waitForPhotoMetadata('shipments',key,[]))return false;
  const current=find();if(!current)return false;
  const existing=shipmentPhotoRefs(current,true),missing=refs.filter(r=>!existing.some(x=>x.path===r.path));
  if(!missing.length)return true;
  current.photoCount=expectedStoredShipmentPhotos(current)+missing.length;
  current.shipmentPhotoRefs=[...existing,...missing];save();
  if(await waitForPhotoMetadata('shipments',key,paths))return true;
  if(cloudOpQueue.some(op=>op.collection==='shipments'&&String(op.entityId)===key))return false;
  if(!find())return false;
  await cloudReplayOperations();
 }
 return false;
}
async function storeShipmentGalleryPhotos(id,date,files){
 if(!cloudReady||!cloudClient)throw new Error('Склад не подключён');
 const find=()=>db.shipments.find(s=>String(s.id)===id&&s.date===date);
 await cloudReplayOperations();
 if(!find())throw new Error('Запись уже удалена');
 if(!await waitForPhotoMetadata('shipments',cloudOpKey('shipments',{id,date}),[]))throw new Error('Дождись завершения предыдущей синхронизации');
 const added=[];let failed=0;
 for(const file of files){
  if(!find()){failed++;continue}
  try{
   if(!file.type.startsWith('image/')&&!/\.(?:jpe?g|png|heic|heif|webp|gif|bmp)$/i.test(file.name))throw new Error('Это не фотография');
   const blob=await resizeShipmentPhoto(file),path=id+'/'+crypto.randomUUID()+'.jpg';
   if(!photoPathFormat.test(path))throw new Error('Неверный идентификатор отгрузки');
   await uploadShipmentPhoto(path,blob);
   added.push({path,createdAt:Date.now()});
  }catch(error){failed++;console.warn('History gallery photo not uploaded:',error?.message||error)}
 }
 let confirmed=false;
 if(added.length)confirmed=await appendShipmentGalleryRefs(id,date,added);
 renderOrders();
 const messages=[];
 if(confirmed){playSound('camera','ui');messages.push('Добавлено в облако на 30 дней: '+added.length+'.')}
 else if(added.length)messages.push(find()?'Загрузка завершена, но привязка к заявке ещё не подтверждена. Проверь историю после синхронизации.':'Запись удалена на другом устройстве. Фото не привязаны к заявке.');
 if(failed)messages.push('Не удалось загрузить: '+failed+'. Оригиналы остались в галерее.');
 if(messages.length)alert(messages.join('\n'));
}
async function syncPendingAssemblyPhotos(orderId,records){
 if(!records.length)return {saved:0};
 if(!cloudReady||!cloudClient||!await waitForPendingPhotoSync(orderId,[]))return {saved:0};
 const paths=[],assigned=[];
 for(const record of records){
  const current=(db.pending||[]).find(o=>String(o.id)===orderId);
  if(!current)break;
  const path=orderId+'/'+record.id+'.jpg';
  if(!photoPathFormat.test(path))continue;
  if(shipmentPhotoRefs(current).some(r=>r.path===path)){paths.push(path);continue}
  try{
   const blob=await resizeShipmentPhoto(record.blob);
   await uploadShipmentPhoto(path,blob);
   assigned.push({path,createdAt:record.createdAt});paths.push(path);
  }catch(error){console.warn('Assembly image upload could not be confirmed:',error?.message||error)}
 }
 const current=(db.pending||[]).find(o=>String(o.id)===orderId);
 if(!current)return {saved:0};
 const existing=shipmentPhotoRefs(current);
 const additions=assigned.filter(r=>!existing.some(x=>x.path===r.path));
 if(additions.length){current.shipmentPhotoRefs=[...existing,...additions];save()}
 if(paths.length&&!await waitForPendingPhotoSync(orderId,paths))return {saved:0};
 return {saved:paths.length};
}
async function storeAssemblyPhotos(orderId,files){
 let failed=0;
 const added=[];
 for(const file of files){
  const current=(db.pending||[]).find(o=>String(o.id)===orderId);
  if(!current){failed++;continue}
  try{added.push(await photoPut(orderId,file,current.shop,Date.now()+shipmentPhotoLifetime))}
  catch(error){failed++;console.warn('Assembly photo outbox:',error?.message||error)}
 }
 const {saved}=await syncPendingAssemblyPhotos(orderId,added);
 const localOnly=added.length-saved;
 await photoRefreshOrderCounts();
 playSound('camera','ui');renderOrders();
 const parts=[];
 if(saved)parts.push('В облако на 30 дней: '+saved+'. Можно сделать ещё фото.');
 if(localOnly)parts.push('На этом устройстве: '+localOnly+'. Перед отгрузкой приложение повторит загрузку.');
 if(failed)parts.push('Не удалось сохранить: '+failed+'. Сделай фото ещё раз.');
 if(parts.length)alert(parts.join('\n'));
}
async function waitForPhotoMetadata(collection,key,expectedPaths){
 for(let attempt=0;attempt<14;attempt++){
  const item=(db[collection]||[]).find(o=>cloudOpKey(collection,o)===key);
  if(!item||!expectedPaths.every(path=>shipmentPhotoRefs(item).some(r=>r.path===path)))return false;
  const waiting=cloudOpQueue.some(op=>op.collection===collection&&String(op.entityId)===key);
  if(!waiting)return true;
  if(attempt===3)void cloudDrainMetaOps();
  await new Promise(resolve=>setTimeout(resolve,300));
 }
 return false;
}
function waitForPendingPhotoSync(orderId,expectedPaths){return waitForPhotoMetadata('pending',orderId,expectedPaths)}

let dispatchingOrderIds=new Set();
async function resolveDispatchEmployee(){
 if(!chatEmployee&&cloudClient){try{const {data,error}=await cloudClient.rpc('chat_me');if(!error&&data?.id)chatEmployee=data}catch(e){console.warn('Не удалось получить профиль сотрудника для отгрузки:',e)}}
 const id=String(chatEmployee?.id||''),name=String(chatEmployee?.display_name||chatEmployee?.name||'').trim();
 if(name)return {id:id||null,name};
 const entered=prompt('Не найден профиль сотрудника. Введи имя того, кто отгружает заявку:');
 if(!entered?.trim())return null;
 return {id:null,name:entered.trim()};
}
async function dispatch(i){
 let o=db.pending[i];
 if(!o||dispatchingOrderIds.has(String(o.id)))return;
 if(photoUploadingOrderIds.has(String(o.id)))return showSaveToast('Сначала дождись сохранения фото');
 const orderId=String(o.id);
 dispatchingOrderIds.add(orderId);
 try{
  if(!cloudStockMutationReady())return;
  let selected=(o.rows||[]).filter(r=>r.collected);
  if(!selected.length){alert('Сначала отметь галочками собранные товары');return}
  const dispatcher=await resolveDispatchEmployee();
  if(!dispatcher)return;
  const localPhotos=await photoGetOwner(orderId).catch(()=>[]);
  if(localPhotos.length){
   const {saved}=await syncPendingAssemblyPhotos(orderId,localPhotos);
   if(saved!==localPhotos.length){alert('Не все фото загрузились в облако. Они остались на этом телефоне. Нажми «Отгрузить и списать» ещё раз, чтобы повторить загрузку. Товар пока не списан.');return}
  }
  o=(db.pending||[]).find(x=>String(x.id)===orderId);
  if(!o)return;
  selected=(o.rows||[]).filter(r=>r.collected);
  if(!selected.length){alert('Сначала отметь галочками собранные товары');return}
  if(!cloudStockMutationReady())return;
  const availableById=new Map(),totals=new Map();
  for(const r of selected){
   const id=String(r.id),available=cloudStockNumber(id);
   if(available===null){availableById.set(id,null);continue}
   availableById.set(id,available);totals.set(id,(totals.get(id)||0)+(Number(r.qty)||0));
  }
  const shortages=[...totals].filter(([id,total])=>availableById.get(id)===null||availableById.get(id)<total);
  if(shortages.length){
   const message=shortages.map(([id,total])=>{const row=selected.find(r=>String(r.id)===id),available=availableById.get(id);return `${row?.name||id}: в заявке ${total} шт., доступно ${available===null?'не загружено':available} шт.`}).join('\n');
   if(!confirm('После сборки остатки изменились.\n'+message+'\n\nУменьшить количество в заявке до доступного и продолжить отгрузку?'))return;
   const remaining=new Map(availableById);
   for(const r of selected){const id=String(r.id),budget=remaining.get(id);if(budget===null||budget===undefined||budget<=0){r.collected=false;continue}const qty=Math.min(Number(r.qty)||0,budget);r.qty=qty;remaining.set(id,budget-qty);if(qty<=0)r.collected=false}
   save();selected=(o.rows||[]).filter(r=>r.collected);
   if(!selected.length){renderOrders();alert('На складе нет доступного количества для отгрузки.');return}
  }
  const confirmedTotals=new Map();
  for(const r of selected){const id=String(r.id);confirmedTotals.set(id,(confirmedTotals.get(id)||0)+(Number(r.qty)||0))}
  for(const [id,total] of confirmedTotals){const available=cloudStockNumber(id);if(available===null||available<total)throw new Error(`Недостаточный или не загруженный остаток: ${selected.find(r=>String(r.id)===id)?.name||id}`)}
  const refPhotos=shipmentPhotoRefs(o);
  if(localPhotos.some(r=>!refPhotos.some(ref=>photoRefId(ref)===r.id))){alert('Фото ещё синхронизируются. Повтори отгрузку через несколько секунд.');return}
  const shipped={...o,id:crypto.randomUUID(),date:new Date().toISOString(),rows:structuredClone(selected),photoCount:refPhotos.length,dispatcherId:dispatcher.id,dispatcherName:dispatcher.name};
  if(refPhotos.length)shipped.shipmentPhotoRefs=refPhotos;else delete shipped.shipmentPhotoRefs;
  for(const [id,total] of confirmedTotals){if(!cloudQueueStockDelta(id,-total))throw new Error(`Не удалось поставить списание товара «${selected.find(r=>String(r.id)===id)?.name||id}» в очередь синхронизации.`)}
  localOrderPhotoCounts.delete(orderId);
  db.shipments.unshift(shipped);
  // Pending headers are merged in Supabase; [] explicitly clears attached photos after a partial shipment.
  if(Array.isArray(o.shipmentPhotoRefs))o.shipmentPhotoRefs=[];
  o.rows=(o.rows||[]).filter(r=>!r.collected);
  if(!o.rows.length)db.pending=db.pending.filter(x=>String(x.id)!==orderId);else o.date=new Date().toISOString();
  save();renderOrders();renderCatalog();
  if(localPhotos.length)await photoMoveOwner(orderId,String(shipped.id)).catch(error=>console.warn('Local photo backup could not be moved:',error));
  showSaveToast('Отгрузка оформлена');
  alert(o.rows.length?'Отгрузка оформлена. Списанные товары отправлены в облако; остальные позиции остались в заявке.':'Отгрузка оформлена, заявка закрыта. Списание отправлено в облако.');
 }catch(err){
  console.error('BAVARSKI dispatch failed:',err);
  alert('Не удалось завершить отгрузку: '+(err?.message||err));
 }finally{
  dispatchingOrderIds.delete(orderId);
 }
}

function loadPending(i){let o=db.pending[i];if(!o)return;pendingPhotoDraftRef.shop=o.shop;pendingPhotoDraftRef.refs=shipmentPhotoRefs(o);document.getElementById('shop').value=o.shop;renderShopButtons();document.getElementById('orderDraft').value=o.rows.map(r=>`${r.name} — ${r.qty}`).join('\n');db.pending.splice(i,1);save();renderOrders();checkOrderDraft()}
function deletePending(i){const order=db.pending[i];if(confirm('Удалить заявку из очереди?')){if(order?.id)photoDeleteOwner(String(order.id)).catch(()=>{});localOrderPhotoCounts.delete(String(order?.id||''));db.pending.splice(i,1);save();renderOrders()}}
function copyOrder(){let text=`ЗАЯВКА — ${document.getElementById('shop').value}\n\n`+document.getElementById('orderDraft').value;if(!document.getElementById('orderDraft').value.trim())return alert('Заявка пустая');if(navigator.clipboard?.writeText)navigator.clipboard.writeText(text).then(()=>alert('Текст скопирован')).catch(()=>prompt('Скопируй текст',text));else prompt('Скопируй текст',text)}
function backup(){let blob=new Blob([JSON.stringify(db,null,2)],{type:'application/json'}),a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=`BAVARSKI-backup-${new Date().toISOString().slice(0,10)}.json`;a.click();URL.revokeObjectURL(a.href)}function restore(e){let f=e.target.files[0];if(!f)return;let r=new FileReader();r.onload=()=>{try{let x=JSON.parse(r.result);if(!Array.isArray(x.products))throw Error();if(!confirm('Заменить текущие данные содержимым копии?'))return;db={...defaults,...x};save();location.reload()}catch(err){alert('Файл не похож на резервную копию BAVARSKI')}};r.readAsText(f)}
function renderMore(){soundRenderSettings()}
function resetData(){if(confirm('Точно удалить все товары, остатки, заявки и историю? Сначала сделай резервную копию.')){['bavarskiDB','bavarskiDBSavedAt','bavarskiStockQueue','bavarskiMetaOpQueue'].forEach(k=>localStorage.removeItem(k));try{const req=indexedDB.deleteDatabase('BAVARSKI_DB');req.onerror=()=>console.warn('Не удалось очистить локальную базу',req.error);req.onsuccess=()=>location.reload();req.onblocked=()=>{alert('Закрой другие вкладки BAVARSKI и повтори сброс.');location.reload()}}catch(e){location.reload()}}}
function esc(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
setCloudStatus('Ожидаем загрузку данных из облака…');hydrationPromise=hydrate();hydrationPromise.then(()=>restoreCloud().then(()=>{if(cloudReady)photoRefreshOrderCounts();chatBackgroundInit()}));window.addEventListener('online',()=>{if(!cloudReady)restoreCloud().then(()=>chatBackgroundInit());else{cloudDrainMetaOps();cloudDrainStockQueue();pollCloud()}});document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){if(!cloudReady)restoreCloud().then(()=>chatBackgroundInit());else{cloudDrainMetaOps();cloudDrainStockQueue();pollCloud()}}});if('serviceWorker'in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(()=>{}));


// BAVARSKI employee chat v2. The chat identity is separate from warehouse membership.
let chatEmployee=null,chatChannel=null,chatMessagesBusy=false,chatMessagesReloadPending=false,chatAdminEmployeesCache=[],chatReplyTarget=null,chatSearchActive=false,chatSearchTimer=null,chatTouchStart=null,chatVoiceRecorder=null,chatVoiceChunks=[],chatCurrentItems=[];
const SOUND_PREF_KEY='bavarskiSoundPrefsV2';
const SOUND_FILES={incoming:'chat-in.mp3',outgoing:'chat-out.mp3',click:'ui-click.mp3',success:'ui-success.mp3',confirm:'ui-confirm.mp3',error:'ui-error.mp3',camera:'camera.mp3',dispatch:'order-dispatch-v92.mp3'};
function soundGetPrefs(){try{const saved=localStorage.getItem(SOUND_PREF_KEY);if(saved)return {...{master:true,chat:true,ui:true,volume:0.65},...JSON.parse(saved)};return {master:true,chat:localStorage.getItem('bavarskiChatSoundV1')!=='off',ui:true,volume:0.65}}catch(e){return {master:true,chat:true,ui:true,volume:0.65}}}
function soundSavePrefs(patch){const next={...soundGetPrefs(),...patch};next.volume=Math.max(0,Math.min(1,Number(next.volume)||0));try{localStorage.setItem(SOUND_PREF_KEY,JSON.stringify(next))}catch(e){}soundRenderSettings();return next}
const SOUND_AUDIO_CACHE={},SOUND_BUFFERS={};let soundAudioContext=null,soundPreloadStarted=false,soundActiveSource=null,soundActiveAudio=null,soundLastEvents={};
function soundContext(){if(soundAudioContext)return soundAudioContext;const Ctx=window.AudioContext||window.webkitAudioContext;if(!Ctx)return null;try{soundAudioContext=new Ctx({latencyHint:'interactive'});return soundAudioContext}catch(e){return null}}
function soundPreload(){if(soundPreloadStarted)return;soundPreloadStarted=true;const ctx=soundContext();for(const [name,file] of Object.entries(SOUND_FILES)){const audio=new Audio('./sounds/'+file);audio.preload='auto';audio.load();SOUND_AUDIO_CACHE[name]=audio;if(ctx)fetch('./sounds/'+file,{cache:'force-cache'}).then(r=>r.ok?r.arrayBuffer():null).then(b=>b?ctx.decodeAudioData(b):null).then(buffer=>{if(buffer)SOUND_BUFFERS[name]=buffer}).catch(()=>{})}}
function soundUnlock(){const ctx=soundContext();if(ctx&&ctx.state!=='running')ctx.resume().catch(()=>{})}
function playSound(name,group='ui'){try{const prefs=soundGetPrefs();if(!prefs.master||(group==='chat'&&!prefs.chat)||(group==='ui'&&!prefs.ui))return;if(!SOUND_FILES[name])return;const now=Date.now();if(now-(soundLastEvents[name]||0)<180)return;soundLastEvents[name]=now;const ctx=soundContext(),buffer=SOUND_BUFFERS[name];if(ctx&&buffer&&name!=='dispatch'){const run=()=>soundPlayBuffer(ctx,buffer,prefs.volume);if(ctx.state!=='running')ctx.resume().then(()=>{if(ctx.state==='running')run()}).catch(()=>soundPlayFallback(name,prefs.volume));else run();return}soundPlayFallback(name,prefs.volume)}catch(e){}}
function soundPlayFallback(name,volume){const file=SOUND_FILES[name];if(!file)return;try{if(name==='dispatch'){const audio=SOUND_AUDIO_CACHE[name]||(SOUND_AUDIO_CACHE[name]=new Audio('./sounds/'+file));audio.currentTime=0;audio.volume=volume;audio.play()?.catch(()=>{});return}if(soundActiveSource){try{soundActiveSource.stop(0)}catch(e){}soundActiveSource=null}if(soundActiveAudio){soundActiveAudio.pause();soundActiveAudio.currentTime=0}let audio=SOUND_AUDIO_CACHE[name];if(!audio){audio=new Audio('./sounds/'+file);audio.preload='auto';SOUND_AUDIO_CACHE[name]=audio}audio.pause();audio.currentTime=0;audio.volume=volume;soundActiveAudio=audio;const result=audio.play();if(result?.catch)result.catch(()=>{})}catch(e){}}
function soundPlayBuffer(ctx,buffer,volume){try{if(soundActiveSource){try{soundActiveSource.stop(0)}catch(e){}}const source=ctx.createBufferSource(),gain=ctx.createGain();source.buffer=buffer;gain.gain.value=volume;source.connect(gain);gain.connect(ctx.destination);soundActiveSource=source;source.onended=()=>{if(soundActiveSource===source)soundActiveSource=null};source.start(0)}catch(e){}}
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){soundUnlock();if(chatEmployee&&document.getElementById('chat')?.classList.contains('active'))Promise.resolve(chatCheckHistoryGeneration()).then(()=>chatLoadMessages()).catch(()=>{})}else if(soundAudioContext?.state==='running')soundAudioContext.suspend().catch(()=>{})});
function soundRenderSettings(){const p=soundGetPrefs();const set=(id,v)=>{const el=document.getElementById(id);if(el)el.checked=!!v};set('soundMaster',p.master);set('soundChat',p.chat);set('soundUi',p.ui);const vol=document.getElementById('soundVolume');if(vol)vol.value=Math.round(p.volume*100);const val=document.getElementById('soundVolumeValue');if(val)val.textContent=Math.round(p.volume*100)+'%'}
function soundSettingsChanged(){soundSavePrefs({master:document.getElementById('soundMaster')?.checked!==false,chat:document.getElementById('soundChat')?.checked!==false,ui:document.getElementById('soundUi')?.checked!==false,volume:(Number(document.getElementById('soundVolume')?.value??65))/100})}
function chatSound(kind='receive'){playSound(kind==='send'?'outgoing':kind==='error'?'error':'incoming','chat')}
async function chatBackgroundInit(){if(!cloudClient)return;try{const {data:s}=await cloudClient.auth.getSession();if(!s?.session)return;const {data,error}=await cloudClient.rpc('chat_me');if(error||!data?.id)return;chatEmployee=data;if(!chatChannel)chatSubscribe();if(document.getElementById('chat')?.classList.contains('active')){chatShowBody();await chatLoadMessages()}}catch(e){console.warn('BAVARSKI chat background init:',e)}}
async function chatOpen(){if(!cloudClient){document.getElementById('chatLoginStatus').textContent='Модуль облака не загружен.';return}const login=document.getElementById('chatLogin'),body=document.getElementById('chatBody');login.classList.remove('hidden');body.classList.add('hidden');const {data:s}=await cloudClient.auth.getSession();if(!s?.session){document.getElementById('chatLoginStatus').textContent='Сначала подключи общую базу в разделе «Ещё».';return}try{const {data,error}=await cloudClient.rpc('chat_me');if(error)throw error;if(data?.id){chatEmployee=data;chatShowBody();await chatLoadMessages();chatSubscribe()}}catch(e){document.getElementById('chatLoginStatus').textContent='Не удалось проверить вход: '+(e.message||'ошибка')}}
function chatShowBody(){chatCheckHistoryGeneration();document.getElementById('chatLogin').classList.add('hidden');document.getElementById('chatBody').classList.remove('hidden');document.getElementById('chatMe').textContent=chatEmployee.display_name+' · '+(chatEmployee.role==='owner'?'главный администратор':chatEmployee.role==='admin'?'администратор':'сотрудник');if(!['admin','owner'].includes(chatEmployee.role))document.getElementById('chatAdmin').classList.add('hidden');document.getElementById('chatOwnerTools')?.classList.toggle('hidden',chatEmployee.role!=='owner');document.getElementById('chatAdminButton')?.classList.toggle('hidden',!['admin','owner'].includes(chatEmployee.role));const ownName=document.getElementById('chatOwnName');if(ownName)ownName.value=chatEmployee.display_name||'';if(['admin','owner'].includes(chatEmployee.role))chatAdminRefresh()}
async function chatLogin(){const name=document.getElementById('chatLoginName').value.trim(),pin=document.getElementById('chatLoginPin').value.trim(),status=document.getElementById('chatLoginStatus');if(!name||!/^[0-9]{6}$/.test(pin)){status.textContent='Введи имя и PIN из 6 цифр.';return}try{const {data,error}=await cloudClient.rpc('chat_login',{p_display_name:name,p_pin:pin});if(error)throw error;if(data?.error)throw Error(data.error);chatEmployee=data;chatShowBody();await chatLoadMessages();chatSubscribe();status.textContent=''}catch(e){status.textContent=e.message||'Ошибка входа';chatSound('error')}}
async function chatClaimOwner(){const code=document.getElementById('chatSetupCode').value.trim(),name=document.getElementById('chatOwnerName').value.trim(),pin=document.getElementById('chatOwnerPin').value.trim(),status=document.getElementById('chatLoginStatus');if(!code||!name||!/^[0-9]{6}$/.test(pin)){status.textContent='Заполни код, имя и PIN из 6 цифр.';return}try{const {data,error}=await cloudClient.rpc('chat_claim_owner',{p_setup_code:code,p_display_name:name,p_pin:pin});if(error)throw error;chatEmployee=data;chatShowBody();await chatLoadMessages();chatSubscribe();status.textContent='Главный администратор активирован.'}catch(e){status.textContent=e.message||'Не удалось активировать владельца';chatSound('error')}}
async function chatLogout(){try{await cloudClient.rpc('chat_logout')}catch(e){}if(chatChannel){await cloudClient.removeChannel(chatChannel);chatChannel=null}chatEmployee=null;chatHistoryGeneration=null;chatResetHistoryView();document.getElementById('chatBody').classList.add('hidden');document.getElementById('chatLogin').classList.remove('hidden')}

function chatOpenProfile(){const panel=document.getElementById('chatProfile');if(!panel)return;panel.open=!panel.open;if(panel.open)panel.scrollIntoView({block:'nearest',behavior:'smooth'})}
function chatToggleAdminPanel(){if(!chatEmployee||!['admin','owner'].includes(chatEmployee.role))return;const panel=document.getElementById('chatAdmin');if(!panel)return;panel.classList.toggle('hidden');if(!panel.classList.contains('hidden')){chatAdminRefresh();panel.scrollIntoView({block:'nearest',behavior:'smooth'})}}
let chatHistoryGeneration=null,chatHistoryEpoch=0,chatHistoryCheckBusy=false;
function chatResetHistoryView(closeNotifications=true){
 chatHistoryEpoch++;
 clearTimeout(chatSearchTimer);
 chatSearchActive=false;
 const search=document.getElementById('chatSearchInput');if(search)search.value='';
 const banner=document.querySelector('.v89-chat-search-banner');if(banner)banner.hidden=true;
 const preview=document.getElementById('chatReplyPreview');
 chatCancelReply();if(preview)preview.replaceChildren();
 const pinned=document.getElementById('chatPinned');
 if(pinned){pinned.replaceChildren();pinned.classList.add('hidden')}
 const host=document.getElementById('chatMessages');if(host)delete host.dataset.newMessageId;
 chatRenderMessages([]);
 if(closeNotifications&&navigator.serviceWorker?.getRegistration)navigator.serviceWorker.getRegistration()
  .then(r=>r?.getNotifications({tag:'bavarski-chat'})).then(items=>items?.forEach(n=>n.close())).catch(()=>{});
}
function chatObservedGeneration(value){
 if(!Number.isSafeInteger(value)||value<0||
    (chatHistoryGeneration!==null&&value<=chatHistoryGeneration))return false;
 const known=chatHistoryGeneration!==null;
 chatHistoryGeneration=value;
 if(value>0)chatResetHistoryView(known);return true;
}
async function chatCheckHistoryGeneration(){
 if(!chatEmployee||!cloudClient||chatHistoryCheckBusy||document.visibilityState!=='visible'||
    !document.getElementById('chat')?.classList.contains('active')||navigator.onLine===false)return;
 const employee=chatEmployee.id,epoch=chatHistoryEpoch;
 chatHistoryCheckBusy=true;
 try{
  const {data,error}=await cloudClient.rpc('chat_history_generation');
  if(!error&&chatEmployee?.id===employee&&chatHistoryEpoch===epoch&&chatObservedGeneration(data))chatLoadMessages();
 }catch(e){if(navigator.onLine)console.warn('Chat history sync:',e)}
 finally{chatHistoryCheckBusy=false}
}
setInterval(chatCheckHistoryGeneration,8000);
window.addEventListener('online',chatCheckHistoryGeneration);
async function chatLoadMessages(){if(chatMessagesBusy){chatMessagesReloadPending=true;return}chatMessagesBusy=true;const epoch=chatHistoryEpoch;try{const {data,error}=await cloudClient.rpc('chat_get_messages',{p_before:null,p_limit:80});if(error)throw error;const messages=data||[];for(const m of messages){for(const a of (m.attachments||[])){try{const signed=await cloudClient.storage.from('bavarski-chat').createSignedUrl(a.storage_path,3600);a.signed_url=signed.data?.signedUrl||''}catch(e){a.signed_url=''}}}if(document.getElementById('chat')?.classList.contains('active')){const incoming=messages.filter(m=>m.employee_id!==chatEmployee?.id).map(m=>m.id);if(incoming.length)await cloudClient.rpc('chat_mark_messages_read',{p_message_ids:incoming});await cloudClient.rpc('chat_mark_read');const allIds=messages.map(m=>m.id);if(allIds.length){const rr=await cloudClient.rpc('chat_get_readers',{p_message_ids:allIds});const map=new Map((rr.data||[]).map(x=>[x.message_id,x.readers||[]]));messages.forEach(m=>{m.readers=map.get(m.id)||[]})}}if(epoch===chatHistoryEpoch){if(!chatSearchActive)chatRenderMessages(messages);chatRenderPinned()}}catch(e){if(epoch===chatHistoryEpoch)document.getElementById('chatMessages').innerHTML='<div class="empty">Ошибка загрузки: '+esc(e.message||'')+'</div>'}finally{chatMessagesBusy=false;if(chatMessagesReloadPending){chatMessagesReloadPending=false;queueMicrotask(()=>chatLoadMessages())}}}
function chatRenderMessages(items){chatCurrentItems=items||[];const host=document.getElementById('chatMessages');if(!host)return;const oldTop=host.scrollTop,oldHeight=host.scrollHeight,nearBottom=(oldHeight-host.clientHeight-oldTop)<120;host.dataset.followBottom=nearBottom?'1':'0';host.innerHTML=items.length?items.map(m=>{const media=(m.attachments||[]).map(a=>{if(!a.signed_url)return '<div class="chat-media-expired">Файл временно недоступен</div>';const url=esc(a.signed_url),name=esc(a.file_name||'Вложение');return a.mime_type?.startsWith('image/')?`<a class="chat-media-link" href="${url}" target="_blank" rel="noopener"><img class="chat-media-image" src="${url}" alt="${name}" loading="lazy"></a>`:a.mime_type?.startsWith('video/')?`<video class="chat-media-video" controls playsinline preload="metadata" src="${url}"></video>`:a.mime_type?.startsWith('audio/')?`<audio class="chat-voice-player" controls preload="none" src="${url}"></audio>`:`<a href="${url}" target="_blank" rel="noopener">${name}</a>`}).join('');const reply=m.reply_to_id?`<button class="chat-quote-preview" onclick="chatJumpToMessage('${esc(m.reply_to_id)}')"><b>${esc(m.reply_author_name||'Сообщение')}</b><span>${esc(m.reply_body||'Исходное сообщение удалено')}</span></button>`:'';const reactions=(m.reactions||[]).map(r=>`<button class="chat-reaction ${r.mine?'mine':''}" onclick="chatReact('${m.id}','${r.emoji}')">${r.emoji} <small>${r.count}</small></button>`).join('');const readers=m.employee_id===chatEmployee?.id&&m.readers?.length?`<span class="chat-readers" title="Прочитали: ${esc(m.readers.map(x=>x.display_name).join(', '))}">✓✓ ${m.readers.length}</span>`:'';const pin=m.is_pinned?'<span class="chat-pin-mark">📌</span>':'';return `<div class="chat-message ${m.employee_id===chatEmployee?.id?'mine':''} ${m.is_pinned?'pinned':''}" id="chat-msg-${m.id}" data-message-id="${m.id}"><b>${esc(m.author_name||'Сотрудник')}</b>${pin}${reply}${m.body?`<div class="chat-message-body">${esc(m.body)}</div>`:''}${media}<div class="chat-message-tools"><button onclick="chatSetReply('${m.id}')" aria-label="Ответить">↩</button><button onclick="chatQuickReact('${m.id}')" aria-label="Реакция">☺</button>${['admin','owner'].includes(chatEmployee?.role)?`<button onclick="chatTogglePin('${m.id}',${!m.is_pinned})" aria-label="Закрепить">${m.is_pinned?'Открепить':'📌'}</button>`:''}</div>${reactions?`<div class="chat-reactions">${reactions}</div>`:''}<time>${new Date(m.created_at).toLocaleString('ru-RU',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'})} ${readers}</time></div>`}).join(''):'<div class="empty">Пока сообщений нет. Начни разговор.</div>';requestAnimationFrame(()=>{if(!host.isConnected)return;if(host.dataset.followBottom==='1')host.scrollTop=host.scrollHeight;else host.scrollTop=Math.max(0,oldTop+(host.scrollHeight-oldHeight))});if(!host.dataset.scrollStabilizer){host.dataset.scrollStabilizer='1';host.addEventListener('load',event=>{if(host.dataset.followBottom==='1'&&event.target?.matches?.('.chat-media-image'))host.scrollTop=host.scrollHeight},true);host.addEventListener('touchstart',e=>{const card=e.target.closest('.chat-message');if(card)chatTouchStart={id:card.dataset.messageId,x:e.touches[0].clientX,y:e.touches[0].clientY}}, {passive:true});host.addEventListener('touchend',e=>{if(!chatTouchStart)return;const dx=e.changedTouches[0].clientX-chatTouchStart.x,dy=e.changedTouches[0].clientY-chatTouchStart.y;if(dx>65&&Math.abs(dy)<45)chatSetReply(chatTouchStart.id);chatTouchStart=null},{passive:true})}}
function chatSetReply(id){const card=document.getElementById('chat-msg-'+id);if(!card)return;chatReplyTarget={id,author:card.querySelector('b')?.textContent||'Сотрудник',body:card.querySelector('.chat-message-body')?.textContent||'Медиафайл'};const box=document.getElementById('chatReplyPreview');if(box){box.innerHTML=`<div><b>Ответ ${esc(chatReplyTarget.author)}</b><span>${esc(chatReplyTarget.body.slice(0,180))}</span></div><button onclick="chatCancelReply()" aria-label="Отменить цитату">×</button>`;box.classList.remove('hidden')}document.getElementById('chatMessageInput')?.focus()}
function chatCancelReply(){chatReplyTarget=null;document.getElementById('chatReplyPreview')?.classList.add('hidden')}
async function chatJumpToMessage(id){const epoch=chatHistoryEpoch;let el=document.getElementById('chat-msg-'+id);if(!el){try{const {data,error}=await cloudClient.rpc('chat_get_message',{p_message_id:id});if(error)throw error;if(!data)return alert('Исходное сообщение удалено. Цитата сохранена в ответе.');for(const a of data.attachments||[]){const signed=await cloudClient.storage.from('bavarski-chat').createSignedUrl(a.storage_path,3600);a.signed_url=signed.data?.signedUrl||''}if(epoch!==chatHistoryEpoch)return;chatRenderMessages([...chatCurrentItems.filter(m=>m.id!==id),data].sort((a,b)=>new Date(a.created_at)-new Date(b.created_at)));}catch(e){return alert('Не удалось открыть исходное сообщение: '+e.message)}await new Promise(resolve=>requestAnimationFrame(resolve));el=document.getElementById('chat-msg-'+id)}if(el){el.scrollIntoView({behavior:'smooth',block:'center'});el.classList.add('chat-flash');setTimeout(()=>el.classList.remove('chat-flash'),1200)}}
async function chatReact(id,emoji){try{const {error}=await cloudClient.rpc('chat_react_message',{p_message_id:id,p_emoji:emoji});if(error)throw error;await chatLoadMessages()}catch(e){alert('Не удалось поставить реакцию: '+e.message)}}
function chatQuickReact(id){const emoji=prompt('Реакция: 👍 ❤️ 😂 🔥 👀 👏','👍');if(emoji)chatReact(id,emoji.trim())}
async function chatTogglePin(id,pinned){try{const {error}=await cloudClient.rpc('chat_pin_message',{p_message_id:id,p_is_pinned:pinned});if(error)throw error;await chatLoadMessages()}catch(e){alert('Не удалось изменить закрепление: '+e.message)}}
async function chatRenderPinned(){const host=document.getElementById('chatPinned');if(!host)return;const epoch=chatHistoryEpoch;try{const {data,error}=await cloudClient.rpc('chat_get_pinned_messages');if(error)throw error;if(epoch!==chatHistoryEpoch)return;const pinned=data||[];host.innerHTML=pinned.length?`<b>📌 Закреплено</b>${pinned.map(m=>`<button onclick="chatJumpToMessage('${m.id}')"><strong>${esc(m.author_name)}</strong> · ${esc((m.body||'Вложение').slice(0,100))}</button>`).join('')}`:'';host.classList.toggle('hidden',!pinned.length)}catch(e){console.warn('Pinned messages:',e)}}
async function chatSearch(){const q=document.getElementById('chatSearchInput')?.value.trim()||'';if(q.length<2){chatSearchActive=false;chatLoadMessages();return}const epoch=chatHistoryEpoch;try{chatSearchActive=true;const {data,error}=await cloudClient.rpc('chat_search_messages',{p_query:q});if(error)throw error;const items=data||[];for(const m of items)for(const a of m.attachments||[]){const signed=await cloudClient.storage.from('bavarski-chat').createSignedUrl(a.storage_path,3600);a.signed_url=signed.data?.signedUrl||''}if(epoch===chatHistoryEpoch&&chatSearchActive&&document.getElementById('chatSearchInput')?.value.trim()===q)chatRenderMessages(items)}catch(e){console.warn('Chat search:',e);alert('Ошибка поиска: '+e.message)}}
let chatDeleteRefreshTimer=null;
function chatSubscribe(){if(chatChannel)cloudClient.removeChannel(chatChannel);chatChannel=cloudClient.channel('bavarski-chat-live').on('postgres_changes',{event:'INSERT',schema:'public',table:'chat_messages'},payload=>{chatLoadMessages();if(payload?.new?.employee_id!==chatEmployee?.id&&document.visibilityState==='visible')chatSound('receive')}).on('postgres_changes',{event:'DELETE',schema:'public',table:'chat_messages'},()=>{
 clearTimeout(chatDeleteRefreshTimer);
 chatDeleteRefreshTimer=setTimeout(async()=>{
  if(!chatEmployee)return;
  await chatCheckHistoryGeneration();
  chatCancelReply();
  if(chatSearchActive)chatSearch();else chatLoadMessages();
 },250);
}).subscribe(status=>{const el=document.getElementById('chatConnection');if(el)el.textContent=status==='SUBSCRIBED'?'● онлайн':'● подключение…'})}
async function chatSend(){const field=document.getElementById('chatMessageInput'),body=field.value.trim();if(!body)return;field.disabled=true;try{const {data,error}=await cloudClient.rpc('chat_send_message_v2',{p_body:body,p_reply_to_id:chatReplyTarget?.id||null});if(error)throw error;field.value='';chatCancelReply();chatSound('send');await chatLoadMessages();cloudClient.functions.invoke('chat-push',{body:{messageId:data?.id}}).catch(e=>console.warn('Chat push:',e))}catch(e){alert('Не удалось отправить сообщение: '+(e.message||'ошибка'))}finally{field.disabled=false;field.focus()}}
function chatFileStatus(message){const el=document.getElementById('chatMediaStatus');if(el)el.textContent=message||''}
function chatBlobToFile(blob,name,type){const ext=type==='video/mp4'?'mp4':type==='video/webm'?'webm':'jpg';const base=String(name||'media').replace(/\.[^.]+$/,'').slice(0,70)||'media';return new File([blob],base+'.'+ext,{type,lastModified:Date.now()})}
async function chatCompressImage(file){const url=URL.createObjectURL(file);try{const img=new Image();img.src=url;await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=reject});const scale=Math.min(1,1600/Math.max(img.naturalWidth,img.naturalHeight));const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));const ctx=canvas.getContext('2d',{alpha:false});ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.78));if(!blob)throw Error('Не удалось сжать изображение');return chatBlobToFile(blob,file.name,'image/jpeg')}finally{URL.revokeObjectURL(url)}}
async function chatCompressVideo(file){if(!window.MediaRecorder||!HTMLCanvasElement.prototype.captureStream)throw Error('Сжатие видео не поддерживается этим браузером. Обнови браузер или выбери фото.');const sourceUrl=URL.createObjectURL(file),video=document.createElement('video');video.preload='auto';video.playsInline=true;video.muted=false;video.volume=0;video.src=sourceUrl;try{await new Promise((resolve,reject)=>{video.onloadedmetadata=resolve;video.onerror=()=>reject(Error('Не удалось открыть видео'))});const scale=Math.min(1,720/Math.max(video.videoWidth,video.videoHeight));const canvas=document.createElement('canvas');canvas.width=Math.max(2,Math.round(video.videoWidth*scale/2)*2);canvas.height=Math.max(2,Math.round(video.videoHeight*scale/2)*2);const ctx=canvas.getContext('2d');const stream=canvas.captureStream(24);let sourceStream=null;try{sourceStream=video.captureStream?.()||video.mozCaptureStream?.()||null}catch(e){}if(sourceStream)sourceStream.getAudioTracks().forEach(t=>stream.addTrack(t));const types=['video/mp4;codecs=avc1.42E01E,mp4a.40.2','video/mp4','video/webm;codecs=vp8,opus','video/webm'];const mime=types.find(t=>MediaRecorder.isTypeSupported?.(t))||'';if(!mime)throw Error('Этот браузер не умеет кодировать сжатое видео для отправки.');const recorder=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:950000,audioBitsPerSecond:96000});const chunks=[];const done=new Promise((resolve,reject)=>{recorder.ondataavailable=e=>{if(e.data?.size)chunks.push(e.data)};recorder.onerror=()=>reject(Error('Ошибка сжатия видео'));recorder.onstop=()=>resolve(new Blob(chunks,{type:recorder.mimeType||mime}))});let raf=0;const draw=()=>{if(video.ended||video.paused)return;ctx.drawImage(video,0,0,canvas.width,canvas.height);raf=requestAnimationFrame(draw)};recorder.start(500);await video.play();draw();await new Promise(resolve=>video.addEventListener('ended',resolve,{once:true}));if(recorder.state!=='inactive')recorder.stop();const blob=await done;cancelAnimationFrame(raf);stream.getTracks().forEach(t=>t.stop());sourceStream?.getTracks().forEach(t=>t.stop());if(!blob.size)throw Error('Видео не удалось сжать');return chatBlobToFile(blob,file.name,blob.type.includes('mp4')?'video/mp4':'video/webm')}finally{video.pause();video.src='';URL.revokeObjectURL(sourceUrl)}}
async function chatSendMedia(event){const input=event?.target,file=input?.files?.[0];if(input)input.value='';if(!file)return;if(!chatEmployee)return alert('Сначала войди в чат');if(!(file.type.startsWith('image/')||file.type.startsWith('video/')))return alert('Можно отправлять только фото и видео');if(file.size>200*1024*1024)return alert('Исходный файл больше 200 МБ. Выбери видео покороче.');try{chatFileStatus('Сжимаем файл перед отправкой…');const compressed=file.type.startsWith('image/')?await chatCompressImage(file):await chatCompressVideo(file);if(compressed.size>25000000)throw Error('После сжатия файл всё ещё больше 25 МБ. Выбери более короткое видео или фото меньшего размера.');chatFileStatus(`Загружаем ${Math.round(compressed.size/1024/1024*10)/10} МБ…`);const ext=compressed.type==='image/jpeg'?'jpg':compressed.type==='image/png'?'png':compressed.type==='image/webp'?'webp':compressed.type==='video/mp4'?'mp4':'webm';const path=chatEmployee.id+'/'+crypto.randomUUID()+'.'+ext;const {error:uploadError}=await cloudClient.storage.from('bavarski-chat').upload(path,compressed,{contentType:compressed.type,cacheControl:'3600',upsert:false});if(uploadError)throw uploadError;const {data,error}=await cloudClient.rpc('chat_send_media_message',{p_storage_path:path,p_mime_type:compressed.type,p_file_name:compressed.name,p_file_size:compressed.size});if(error){await cloudClient.storage.from('bavarski-chat').remove([path]);throw error}chatSound('send');await chatLoadMessages();chatFileStatus('');cloudClient.functions.invoke('chat-push',{body:{messageId:data?.id}}).catch(e=>console.warn('Chat media push:',e))}catch(e){chatFileStatus('');alert('Не удалось отправить файл: '+(e.message||'ошибка'))}}
function chatVoiceButtonState(recording){const b=document.getElementById('chatVoiceButton');if(!b)return;b.dataset.recording=String(recording);b.setAttribute('aria-pressed',String(recording));b.setAttribute('aria-label',recording?'Остановить запись':'Голосовое');b.title=recording?'Остановить запись':'Голосовое'}
async function chatVoiceToggle(){if(chatVoiceRecorder&&chatVoiceRecorder.state==='recording'){chatVoiceRecorder.stop();chatVoiceButtonState(false);return}if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder)return alert('Запись голоса не поддерживается этим браузером.');try{const stream=await navigator.mediaDevices.getUserMedia({audio:true});const types=['audio/mp4','audio/webm;codecs=opus','audio/webm'];const mime=types.find(t=>MediaRecorder.isTypeSupported?.(t))||'';chatVoiceChunks=[];chatVoiceRecorder=new MediaRecorder(stream,mime?{mimeType:mime}:undefined);chatVoiceRecorder.ondataavailable=e=>{if(e.data?.size)chatVoiceChunks.push(e.data)};chatVoiceRecorder.onstop=async()=>{chatVoiceButtonState(false);stream.getTracks().forEach(t=>t.stop());const voiceMime=(chatVoiceRecorder.mimeType||'audio/webm').split(';')[0];const blob=new Blob(chatVoiceChunks,{type:voiceMime});if(blob.size>15000000){alert('Голосовое больше 15 МБ. Запиши короче.');return}try{chatFileStatus('Отправляем голосовое…');const ext=blob.type.includes('mp4')?'mp4':'webm',file=new File([blob],'voice-'+Date.now()+'.'+ext,{type:blob.type}),path=chatEmployee.id+'/'+crypto.randomUUID()+'.'+ext;const {error:up}=await cloudClient.storage.from('bavarski-chat').upload(path,file,{contentType:blob.type,cacheControl:'3600',upsert:false});if(up)throw up;const {data,error}=await cloudClient.rpc('chat_send_voice_message',{p_storage_path:path,p_mime_type:blob.type,p_file_name:file.name,p_file_size:file.size});if(error){await cloudClient.storage.from('bavarski-chat').remove([path]);throw error}chatSound('send');await chatLoadMessages();cloudClient.functions.invoke('chat-push',{body:{messageId:data?.id}}).catch(()=>{})}catch(e){alert('Не удалось отправить голосовое: '+e.message)}finally{chatFileStatus('')}};chatVoiceRecorder.start();chatVoiceButtonState(true);}catch(e){alert('Нет доступа к микрофону: '+e.message)}}
async function chatEnablePush(){if(!('serviceWorker'in navigator)||!('PushManager'in window)){alert('Этот браузер не поддерживает push. На iPhone установи PWA на экран «Домой» и открой её оттуда.');return}try{const permission=await Notification.requestPermission();if(permission!=='granted')throw Error('Разрешение на уведомления не выдано');const reg=await navigator.serviceWorker.ready;const {data:sessionData}=await cloudClient.auth.getSession();const pushResponse=await fetch(CLOUD_URL+'/functions/v1/chat-push',{method:'GET',headers:{apikey:CLOUD_KEY,Authorization:'Bearer '+sessionData.session.access_token}});const data=await pushResponse.json();if(!pushResponse.ok)throw Error(data.error||'Ошибка сервера push');const key=data?.publicKey;if(!key)throw Error('Сервер не вернул ключ уведомлений');const sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:chatUrlBase64ToBytes(key)});const j=sub.toJSON();const {error:saveError}=await cloudClient.rpc('chat_register_push_subscription',{p_endpoint:j.endpoint,p_p256dh:j.keys.p256dh,p_auth_key:j.keys.auth,p_user_agent:navigator.userAgent});if(saveError)throw saveError;alert('Push-уведомления включены на этом устройстве.')}catch(e){alert('Не удалось включить уведомления: '+(e.message||'ошибка'))}}
function chatUrlBase64ToBytes(value){const p='='.repeat((4-value.length%4)%4),raw=atob((value+p).replace(/-/g,'+').replace(/_/g,'/'));return Uint8Array.from(raw,c=>c.charCodeAt(0))}

async function chatOwnerClearAll(){
 if(chatEmployee?.role!=='owner')throw Error('Только главный администратор может очистить чат.');
 const {data,error}=await cloudClient.rpc('chat_admin_clear_messages');
 if(error)throw error;
 const paths=Array.isArray(data?.storage_paths)?data.storage_paths:[];
 if(!chatObservedGeneration(data?.history_generation))chatResetHistoryView();
 chatLoadMessages();
 let mediaFailed=false;
 for(let i=0;i<paths.length;i+=100){
  const batch=paths.slice(i,i+100);
  try{
   const {data:removed,error:removeError}=await cloudClient.storage.from('bavarski-chat').remove(batch);
   if(removeError||!Array.isArray(removed)||removed.length<batch.length)mediaFailed=true;
  }catch{mediaFailed=true}
 }
 playSound('success','ui');
 return {deleted:Number(data?.deleted_messages)||0,mediaFailed};
}
async function chatAdminRefresh(){if(!chatEmployee||!['admin','owner'].includes(chatEmployee.role))return;try{const {data,error}=await cloudClient.rpc('chat_admin_list_employees');if(error)throw error;chatAdminEmployeesCache=data||[];document.getElementById('chatAdminList').innerHTML=chatAdminEmployeesCache.map(e=>`<div class="product"><div><b>${esc(e.display_name)}</b><div class="tiny">${esc(e.role)} · ${e.is_active?'активен':'заблокирован'}</div></div><div class="row"><button class="btn small secondary" onclick="chatAdminRename('${e.id}',${esc(JSON.stringify(String(e.display_name||'')))})">Имя</button><button class="btn small secondary" onclick="chatAdminResetPin('${e.id}')">PIN</button><button class="btn small ${e.is_active?'danger':'secondary'}" onclick="chatAdminToggle('${e.id}',${!e.is_active})">${e.is_active?'Блок':'Включить'}</button>${chatEmployee.role==='owner'&&e.role!=='owner'?`<button class="btn small secondary" onclick="chatAdminRole('${e.id}','${e.role==='admin'?'member':'admin'}')">${e.role==='admin'?'Снять админа':'Админ'}</button>`:''}<button class="btn small danger" onclick="chatAdminDelete('${e.id}')">Удалить</button></div></div>`).join('')||'<div class="empty">Сотрудников пока нет</div>';const select=document.getElementById('chatOwnerTarget');if(select)select.innerHTML=chatAdminEmployeesCache.filter(e=>e.is_active&&e.role!=='owner').map(e=>`<option value="${e.id}">${esc(e.display_name)} · ${esc(e.role)}</option>`).join('')||'<option value="">Нет доступных сотрудников</option>'}catch(e){alert('Ошибка списка сотрудников: '+e.message)}}
async function chatAdminCall(fn,args){try{const {error}=await cloudClient.rpc(fn,args);if(error)throw error;await chatAdminRefresh();playSound('success','ui');alert('Изменения сохранены.')}catch(e){alert('Не удалось выполнить действие: '+e.message)}}
function chatAdminCreate(){const name=document.getElementById('chatNewEmployeeName').value.trim(),pin=document.getElementById('chatNewEmployeePin').value.trim();if(!name||!/^[0-9]{6}$/.test(pin))return alert('Укажи имя и PIN из 6 цифр');chatAdminCall('chat_admin_create_employee',{p_display_name:name,p_pin:pin}).then(()=>{document.getElementById('chatNewEmployeeName').value='';document.getElementById('chatNewEmployeePin').value=''})}
function chatAdminRename(id,name){const value=prompt('Новое имя сотрудника',name);if(value)chatAdminCall('chat_admin_update_employee_name',{p_employee_id:id,p_display_name:value.trim()})}
function chatAdminResetPin(id){const pin=prompt('Новый PIN сотрудника · 6 цифр');if(pin!==null){if(!/^[0-9]{6}$/.test(pin))return alert('PIN должен содержать 6 цифр');chatAdminCall('chat_admin_reset_pin',{p_employee_id:id,p_new_pin:pin})}}
function chatAdminToggle(id,value){if(confirm(value?'Разблокировать сотрудника?':'Заблокировать сотрудника?'))chatAdminCall('chat_admin_set_active',{p_employee_id:id,p_is_active:value})}
function chatAdminRole(id,role){if(confirm(role==='admin'?'Назначить администратором?':'Снять права администратора?'))chatAdminCall('chat_admin_set_role',{p_employee_id:id,p_role:role})}
function chatAdminDelete(id){if(confirm('Удалить учётную запись сотрудника?'))chatAdminCall('chat_admin_delete_employee',{p_employee_id:id})}
async function chatSaveOwnName(){const name=document.getElementById('chatOwnName').value.trim();try{const {data,error}=await cloudClient.rpc('chat_change_own_name',{p_display_name:name});if(error)throw error;chatEmployee={...chatEmployee,...data};chatShowBody();playSound('success','ui');alert('Имя сохранено.')}catch(e){alert('Не удалось изменить имя: '+e.message)}}
async function chatChangeOwnPin(){const oldPin=document.getElementById('chatOldPin').value.trim(),newPin=document.getElementById('chatNewPin').value.trim();if(!/^[0-9]{6}$/.test(oldPin)||!/^[0-9]{6}$/.test(newPin))return alert('Оба PIN должны содержать 6 цифр');try{const {error}=await cloudClient.rpc('chat_change_own_pin',{p_old_pin:oldPin,p_new_pin:newPin});if(error)throw error;document.getElementById('chatOldPin').value='';document.getElementById('chatNewPin').value='';playSound('success','ui');alert('Личный PIN изменён.')}catch(e){alert('Не удалось изменить PIN: '+e.message)}}
async function chatTransferOwner(){const id=document.getElementById('chatOwnerTarget')?.value;if(!id)return alert('Нет сотрудника для передачи прав');if(!confirm('Передать главные права выбранному сотруднику? Ты останешься администратором, а отменить передачу сможет только новый владелец.'))return;try{const {error}=await cloudClient.rpc('chat_transfer_owner',{p_new_owner_id:id});if(error)throw error;const {data}=await cloudClient.rpc('chat_me');chatEmployee=data;chatShowBody();await chatAdminRefresh();playSound('success','ui');alert('Главные права переданы.')}catch(e){alert('Не удалось передать права: '+e.message)}}
function chatToggleSound(){const p=soundGetPrefs();soundSavePrefs({chat:!p.chat});alert(p.chat?'Звуки чата выключены':'Звуки чата включены')}
// V75 integrated feature pack. New records use the established incomingHistory operation stream
// so they synchronize through the existing Supabase collection without changing server schema.
function featureRecord(type){return (db.incomingHistory||[]).find(x=>x?.type===type)}
function featureSettings(){let x=featureRecord('app_settings');if(!x){x={id:'app_settings',type:'app_settings',hiddenHome:[],fontScale:100};db.incomingHistory.unshift(x)}return x}
function featureSave(){save();renderHomeAlerts();}
function renderHomeAlerts(){const host=document.getElementById('homeAlerts');if(!host)return;const low=(db.products||[]).filter(p=>{const t=Number(p.lowStockThreshold),n=cloudStockNumber(p.id);return Number.isFinite(t)&&t>0&&n!==null&&n<=t});host.classList.toggle('hidden',!low.length);host.innerHTML=low.length?'<b>ВНИМАНИЕ</b><div class="critical-stock-list">'+low.map(p=>`<div class="critical-stock-item">${esc(p.name)} — ${cloudStockLabel(p.id)}</div>`).join('')+'</div>':''}
function editProductExtras(id){const p=db.products.find(x=>String(x.id)===String(id));if(!p)return;const threshold=prompt('Порог предупреждения об остатке (0 — отключить)',String(p.lowStockThreshold||0));if(threshold===null)return;const n=Number(String(threshold).replace(',','.'));if(!Number.isFinite(n)||n<0)return alert('Укажи число от 0.');const barcode=prompt('Штрихкод товара (можно оставить пустым)',p.barcode||'');if(barcode===null)return;p.lowStockThreshold=n;p.barcode=barcode.trim();featureSave();renderCatalog();alert('Порог и штрихкод сохранены.')}
function renderAnalytics(){const host=document.getElementById('analyticsContent');if(!host)return;const shipments=db.shipments||[],products=db.products||[],now=Date.now(),month=shipments.filter(x=>{const d=Date.parse(x.date)||0;return d>0&&now-d<=30*86400000});const total=arr=>arr.reduce((s,x)=>s+(x.rows||[]).reduce((a,r)=>a+(Number(r.qty)||0),0),0);const factoryById=new Map(products.map(p=>[String(p.id),String(p.factory||'').toLocaleUpperCase('ru')]));const pouringNames=['ПЕРВОРЕЧЕНСКИЙ ЗАВОД','ДИНСКОЙ ЗАВОД','ХАДЫЖЕНСКИЙ ЗАВОД','ОСЕТИНСКИЙ ЗАВОД'];const groups={pouring:new Map(),pack:new Map()};for(const sh of month)for(const r of sh.rows||[]){const f=factoryById.get(String(r.id))||String(r.factory||'').toLocaleUpperCase('ru');const key=pouringNames.includes(f)?'pouring':'pack',map=groups[key];map.set(r.name,(map.get(r.name)||0)+(Number(r.qty)||0))}const renderTop=(title,map)=>{const top=[...map].sort((a,b)=>b[1]-a[1]).slice(0,8),max=top[0]?.[1]||1;return `<div class="feature-card"><b>${title}</b>${top.length?top.map(([n,v])=>`<div class="feature-row feature-chart-row"><span>${esc(n)}</span><div class="feature-bar-track"><i style="width:${Math.max(3,Math.round(v/max*100))}%"></i></div><b>${v} шт.</b></div>`).join(''):'<div class="tiny">Пока нет данных.</div>'}</div>`};const fuel=(db.incomingHistory||[]).filter(x=>x?.type==='vehicle_fuel');const km=fuel.reduce((s,x)=>s+(Number(x.tripKm)||0),0),liters=fuel.reduce((s,x)=>s+(Number(x.liters)||0),0),money=fuel.reduce((s,x)=>s+(Number(x.amount)||0),0);host.innerHTML=`<div class="feature-grid"><div class="feature-card"><div class="tiny">Отгрузок за 30 дней</div><div class="feature-number">${month.length}</div></div><div class="feature-card"><div class="tiny">Товаров отгружено</div><div class="feature-number">${total(month)}</div></div><div class="feature-card"><div class="tiny">Активных заявок</div><div class="feature-number">${(db.pending||[]).length}</div></div><div class="feature-card"><div class="tiny">Товаров в каталоге</div><div class="feature-number">${products.length}</div></div></div><div class="section-title">ТОП ОТГРУЗОК ЗА 30 ДНЕЙ</div>${renderTop('РОЗЛИВ',groups.pouring)}${renderTop('ПЭТ И СТЕКЛО',groups.pack)}<div class="feature-card"><b>ГАЗЕЛЬ · ТОПЛИВО</b><div class="feature-row"><span>Пробег по журналу</span><b>${vehicleFormat(km)} км</b></div><div class="feature-row"><span>Литры</span><b>${vehicleFormat(liters)} л</b></div><div class="feature-row"><span>Расход на 100 км</span><b>${km>0?vehicleFormat(liters/km*100)+' л':'—'}</b></div><div class="feature-row"><span>Стоимость километра</span><b>${km>0?vehicleFormat(money/km)+' ₽':'—'}</b></div></div>`}
function routeCurrent(){let x=featureRecord('delivery_route');if(!x){x={id:'delivery_route',type:'delivery_route',date:new Date().toISOString(),stops:[]};db.incomingHistory.unshift(x)}return x}
function renderRoute(){const host=document.getElementById('routeContent');if(!host)return;const route=routeCurrent();host.innerHTML=`<div class="tiny">Маршрут от ${new Date(route.date).toLocaleDateString('ru-RU')}</div>`+(route.stops||[]).map((s,i)=>`<div class="route-stop"><input type="checkbox" ${s.done?'checked':''} onchange="routeToggle(${i},this.checked)"><b>${esc(s.shop)}</b><button class="btn small secondary" onclick="routeRemove(${i})">Удалить</button><input class="field route-note" placeholder="Комментарий" value="${esc(s.note||'')}" onchange="routeNote(${i},this.value)"></div>`).join('')||'<div class="empty">Добавь магазины в маршрут.</div>'}
function routeAddStop(){const name=prompt('Название магазина / точки доставки');if(!name?.trim())return;const r=routeCurrent();r.stops.push({id:crypto.randomUUID(),shop:name.trim(),done:false,note:''});featureSave();renderRoute()}
function routeToggle(i,v){const r=routeCurrent();if(r.stops[i])r.stops[i].done=!!v;featureSave()}
function routeNote(i,v){const r=routeCurrent();if(r.stops[i])r.stops[i].note=v;featureSave()}
function routeRemove(i){const r=routeCurrent();if(!r.stops[i]||!confirm('Удалить точку маршрута?'))return;r.stops.splice(i,1);featureSave();renderRoute()}
function routeReset(){if(!confirm('Создать новый маршрут? Текущий останется в истории операций.'))return;const old=routeCurrent();old.id='delivery_route_archive:'+crypto.randomUUID();old.type='delivery_route_archive';const fresh={id:'delivery_route',type:'delivery_route',date:new Date().toISOString(),stops:[]};db.incomingHistory.unshift(fresh);featureSave();renderRoute()}
function renderVehicleService(){const host=document.getElementById('serviceContent');if(!host)return;const list=(db.incomingHistory||[]).filter(x=>['vehicle_service','service_reminder'].includes(x?.type)).sort((a,b)=>(Date.parse(b.date)||0)-(Date.parse(a.date)||0));host.innerHTML=list.length?list.map((x,i)=>`<div class="vehicle-service-entry"><div class="tiny">${vehicleDate(x.date)}</div><b>${esc(x.title||x.kind||'Обслуживание')}</b><div>${esc(x.note||'')}</div>${x.mileage?`<div>Пробег: ${vehicleFormat(x.mileage)} км</div>`:''}${x.cost?`<div>Стоимость: ${vehicleFormat(x.cost)} ₽</div>`:''}<div class="row">${x.type==='vehicle_service'?`<button class="btn small secondary" onclick="vehicleEditService('${esc(x.id)}')">Изменить</button>`:''}<button class="btn small danger" onclick="vehicleDeleteService('${esc(x.id)}')">Удалить</button></div></div>`).join(''):'<div class="empty">Записей пока нет.</div>'}
function vehicleAddService(){const title=prompt('Что обслуживали? Например: замена масла, тормоза');if(!title?.trim())return;const mileage=Number(prompt('Пробег автомобиля, км','0')||0),cost=Number(prompt('Стоимость, ₽','0')||0),note=prompt('Комментарий (необязательно)','')||'';db.incomingHistory.unshift({id:crypto.randomUUID(),type:'vehicle_service',date:new Date().toISOString(),title:title.trim(),mileage:Number.isFinite(mileage)?mileage:0,cost:Number.isFinite(cost)?cost:0,note});featureSave();renderVehicleService()}
function vehicleAddReminder(){const title=prompt('Напоминание: страховка, техосмотр, масло…');if(!title?.trim())return;const date=prompt('Дата напоминания в формате ГГГГ-ММ-ДД',new Date(Date.now()+30*86400000).toISOString().slice(0,10));if(!date||!/^\d{4}-\d{2}-\d{2}$/.test(date))return alert('Нужна дата ГГГГ-ММ-ДД');db.incomingHistory.unshift({id:crypto.randomUUID(),type:'service_reminder',title:title.trim(),date:new Date(date+'T09:00:00').toISOString()});featureSave();renderVehicleService()}
function vehicleEditService(id){const x=(db.incomingHistory||[]).find(e=>String(e.id)===String(id)&&e.type==='vehicle_service');if(!x)return;const title=prompt('Что обслуживали?',x.title||'');if(title===null)return;if(!title.trim())return alert('Название работы не может быть пустым.');const date=prompt('Дата выполнения (ГГГГ-ММ-ДД)',String(x.date||'').slice(0,10));if(date===null)return;if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||Number.isNaN(new Date(date+'T09:00:00').getTime()))return alert('Некорректная дата.');const mileage=prompt('Пробег автомобиля, км',String(x.mileage??0));if(mileage===null)return;const cost=prompt('Стоимость, ₽',String(x.cost??0));if(cost===null)return;const note=prompt('Комментарий',x.note||'');if(note===null)return;const km=Number(String(mileage).replace(',','.')),price=Number(String(cost).replace(',','.'));if(!Number.isFinite(km)||km<0||!Number.isFinite(price)||price<0)return alert('Пробег и стоимость должны быть неотрицательными числами.');const oldTime=new Date(x.date||date);x.title=title.trim();x.date=new Date(date+'T'+(Number.isNaN(oldTime.getTime())?'09:00':oldTime.toTimeString().slice(0,5))+':00').toISOString();x.mileage=km;x.cost=price;x.note=note.trim();featureSave();renderVehicleService();playSound('success','ui')}
function vehicleDeleteService(id){if(!confirm('Удалить запись?'))return;db.incomingHistory=db.incomingHistory.filter(x=>String(x.id)!==String(id));featureSave();renderVehicleService()}
function renderGlobalSearch(){const q=(document.getElementById('globalSearchInput')?.value||'').trim().toLocaleLowerCase('ru');const host=document.getElementById('globalSearchResults');if(!host)return;if(!q){host.innerHTML='<div class="tiny">Начни вводить название товара, магазина или операции.</div>';return}const out=[];for(const p of db.products||[])if((p.name+' '+p.factory+' '+(p.barcode||'')).toLocaleLowerCase('ru').includes(q))out.push({title:p.name,sub:`Каталог · ${p.factory} · остаток ${cloudStockLabel(p.id)} шт.`,action:`openProductCard('${esc(p.id)}')`});for(const o of db.pending||[])if((o.shop+' '+(o.rows||[]).map(r=>r.name).join(' ')).toLocaleLowerCase('ru').includes(q))out.push({title:`Заявка ${o.shop}`,sub:`${new Date(o.date).toLocaleDateString('ru-RU')} · ${(o.rows||[]).length} поз.`,action:"show('orders')"});for(const s of db.shipments||[])if((s.shop+' '+(s.rows||[]).map(r=>r.name).join(' ')).toLocaleLowerCase('ru').includes(q))out.push({title:`Отгрузка ${s.shop}`,sub:new Date(s.date).toLocaleString('ru-RU'),action:"show('orders')"});host.innerHTML=out.length?out.slice(0,40).map(x=>`<div class="search-result" onclick="${x.action}"><b>${esc(x.title)}</b><div class="tiny">${esc(x.sub)}</div></div>`).join(''):'<div class="empty">Ничего не найдено.</div>'}
function renderDashboardSettings(){const s=featureSettings(),host=document.getElementById('dashboardOptions');if(!host)return;const options=[['orders','Создать заявку'],['incoming','Приход товара'],['catalog','Каталог товаров'],['schedule','График'],['voice','Голосовое распознавание'],['shipmentHistory','История отгрузок']];host.innerHTML=options.map(([id,label])=>`<label class="feature-row"><span>${label}</span><input type="checkbox" data-home-item="${id}" ${!(s.hiddenHome||[]).includes(id)?'checked':''}></label>`).join('');const scale=Number(s.fontScale)||100;document.getElementById('fontScale').value=scale;document.getElementById('fontScaleLabel').textContent=scale+'%';setFontScale(scale)}
function setFontScale(value){const n=Math.max(90,Math.min(125,Number(value)||100));document.body.style.setProperty('--user-font-scale',String(n/100));document.documentElement.style.fontSize=(17*n/100)+'px';document.getElementById('fontScaleLabel')&&(document.getElementById('fontScaleLabel').textContent=n+'%')}
function saveDashboardSettings(){const s=featureSettings();s.hiddenHome=[...document.querySelectorAll('[data-home-item]')].filter(x=>!x.checked).map(x=>x.dataset.homeItem);s.fontScale=Number(document.getElementById('fontScale').value)||100;document.querySelectorAll('#home [data-home-shortcut]').forEach(b=>b.classList.toggle('hidden',s.hiddenHome.includes(b.dataset.homeShortcut)));featureSave();alert('Настройки главного экрана сохранены.')}
let barcodeStream=null,barcodeTimer=null;
async function startBarcodeScan(){const modal=document.getElementById('barcodeModal');modal.classList.remove('hidden');document.getElementById('barcodeStatus').textContent='Запрашиваю доступ к камере…';if(!('BarcodeDetector'in window)||!navigator.mediaDevices?.getUserMedia){document.getElementById('barcodeStatus').textContent='Автосканирование в этом браузере не поддерживается. Введи код вручную.';return}try{const detector=new BarcodeDetector({formats:['ean_13','ean_8','upc_a','upc_e','code_128','code_39','qr_code']});barcodeStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});const video=document.getElementById('barcodeVideo');video.srcObject=barcodeStream;await video.play();document.getElementById('barcodeStatus').textContent='Наведи камеру на штрихкод.';const scan=async()=>{if(!barcodeStream)return;try{const codes=await detector.detect(video);if(codes.length){document.getElementById('barcodeManual').value=codes[0].rawValue;barcodeManualSubmit();return}}catch(e){}barcodeTimer=setTimeout(scan,350)};scan()}catch(e){document.getElementById('barcodeStatus').textContent='Нет доступа к камере. Введи код вручную.'}}
function stopBarcodeScan(){clearTimeout(barcodeTimer);if(barcodeStream)barcodeStream.getTracks().forEach(t=>t.stop());barcodeStream=null;document.getElementById('barcodeVideo').srcObject=null;document.getElementById('barcodeModal').classList.add('hidden')}
function barcodeManualSubmit(){const code=document.getElementById('barcodeManual').value.trim();if(!code)return alert('Введи или отсканируй код.');const p=(db.products||[]).find(x=>String(x.barcode||'')===code);if(p){stopBarcodeScan();show('catalog');openProductCard(p.id);return}const name=prompt('Товар с таким штрихкодом не найден. Введи название товара для привязки к коду:');if(name?.trim()){const match=db.products.find(x=>x.name.toLocaleLowerCase('ru')===name.trim().toLocaleLowerCase('ru'));if(match){match.barcode=code;featureSave();alert('Штрихкод привязан к '+match.name)}else alert('Товар не найден. Сначала добавь его в каталог.')}stopBarcodeScan()}
function pendingRowTouchStart(event,orderId,rowId){const t=event.touches?.[0];if(!t)return;event.currentTarget.dataset.swipeX=String(t.clientX);event.currentTarget.dataset.swipeY=String(t.clientY);event.currentTarget.dataset.swipeRow=String(rowId);event.currentTarget.dataset.swipeOrder=String(orderId)}
function pendingRowTouchEnd(event,orderId,rowId){const el=event.currentTarget,x=Number(el.dataset.swipeX),y=Number(el.dataset.swipeY),t=event.changedTouches?.[0];if(!t)return;const dx=t.clientX-x,dy=t.clientY-y;if(dx<-65&&Math.abs(dx)>Math.abs(dy)*1.3){event.preventDefault();event.stopPropagation();const order=db.pending.find(o=>String(o.id)===String(orderId));const row=order?.rows?.find(r=>String(r.row_id)===String(rowId));if(row&&confirm(`Удалить «${row.name}» из заявки?`)){order.rows=order.rows.filter(r=>String(r.row_id)!==String(rowId));if(!order.rows.length)db.pending=db.pending.filter(o=>String(o.id)!==String(orderId));save();renderOrders()}}}
function updatePendingStatus(id,status){const o=db.pending.find(x=>String(x.id)===String(id));if(!o)return;o.status=status;save();renderOrders()}
function setOrderDerivedStatus(o){if(!o.status){const rows=o.rows||[],done=rows.filter(r=>r.collected).length;o.status=done===0?'Новая':done===rows.length?'Готова':'Собирается'}return o.status}
// Show existing product-level stock alerts whenever the app returns to the home screen.

// Predecode short effects and unlock Web Audio on the first real touch, before click dispatch.
soundPreload();document.addEventListener('pointerdown',soundUnlock,{capture:true,passive:true});document.addEventListener('touchstart',soundUnlock,{capture:true,passive:true});
// Global interface clicks, with chat compose and the dedicated dispatch signal excluded.
document.addEventListener('pointerdown',()=>soundUnlock(),{passive:true});document.addEventListener('touchstart',()=>soundUnlock(),{passive:true,once:true});document.addEventListener('click',event=>{const button=event.target?.closest?.('button');if(!button||button.dataset.sound==='none'||button.closest('.chat-compose'))return;if(button.matches('[onclick^="dispatch("]')){playSound('dispatch','ui');return;}playSound('click','ui');try{if(navigator.vibrate)navigator.vibrate(12)}catch(e){}},true);
const nativeConfirm=window.confirm.bind(window);window.confirm=(message)=>{const result=nativeConfirm(message);if(result)playSound('confirm','ui');return result};
const nativeAlert=window.alert.bind(window);window.alert=(message)=>{if(/ошиб|не удалось|невер|недостат|не загруз|не подключ|не поддерж|не найден|не удалось/i.test(String(message||'')))playSound('error','ui');return nativeAlert(message)};
if('serviceWorker'in navigator)navigator.serviceWorker.addEventListener('message',event=>{if(event.data?.type==='BAVARSKI_OPEN_CHAT')show('chat');if(event.data?.type==='BAVARSKI_PUSH_CHECK_CHAT'&&event.ports?.[0])event.ports[0].postMessage({chatOpen:document.visibilityState==='visible'&&document.getElementById('chat')?.classList.contains('active')===true})});

try{const _s=featureRecord('app_settings');if(_s){document.querySelectorAll('#home .menu button').forEach((b,i)=>{const ids=['orders','incoming','catalog','schedule','voice'];b.classList.toggle('hidden',(_s.hiddenHome||[]).includes(ids[i]))});setFontScale(_s.fontScale||100)}}catch(e){}
