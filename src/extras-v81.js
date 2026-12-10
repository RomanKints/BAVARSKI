/* V81 additional screens: presentation only; existing controls and storage callbacks remain authoritative. */
(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const el = (tag, cls, label) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (label) n.textContent = label;
    return n;
  };
  const button = (label, cls, fn) => {
    const b = el('button', cls, label);
    b.type = 'button';
    if (fn) b.addEventListener('click', fn);
    return b;
  };
  const watch = (node, fn, options = {childList:true}) => {
    if (!node) return;
    new MutationObserver(fn).observe(node, options);
    fn();
  };
  const heads = {
    schedule:['График смен','Листай календарь и меняй смены только в режиме заполнения.'],
    voice:['Голосовая заявка','Выбери магазин, продиктуй позиции и проверь список.'],
    incoming:['Приход товара','Проверь распознавание перед обновлением остатков.'],
    vehicle:['Газель','Заправки, замены масла и отчёт по топливу.'],
    service:['Обслуживание Газели','Работы, затраты и напоминания.'],
    analytics:['Аналитика','Отгрузки за 30 дней, текущие заявки и топливо.'],
    globalSearch:['Поиск по приложению','Товары, заявки и операции.'],
    dashboardSettings:['Главный экран','Выбери разделы и размер текста.'],
    more:['Ещё','Инструменты, настройки и подключение склада.']
  };
  for (const [id,[title,desc]] of Object.entries(heads)) {
    const host = document.getElementById(id);
    const old = host && $(':scope > .section-title',host);
    if (old) {
      host.classList.add('v81-extra');
      const heading = el('div','v81-extra-head');
      heading.append(el('h1','v81-extra-title',title),el('p','v81-extra-desc',desc));
      old.replaceWith(heading);
    }
  }

  const incoming = $('#incoming');
  const incomingRows = $('#incomingRows');
  const incomingHistory = $('#incomingHistory');
  const incomingField = $('#incomingText');
  if (incoming && incomingRows && incomingHistory && incomingField) {
    const form = incomingField.closest('.panel');
    const label = el('label','v81-extra-label','Список поступления');
    label.htmlFor = incomingField.id;
    incomingField.before(label);
    incomingField.rows = 6;
    $('#incomingStatus')?.setAttribute('role','status');
    const chooser = el('div','v81-extra-switch');
    chooser.setAttribute('role','group');
    chooser.setAttribute('aria-label','Раздел прихода');
    const progress = el('ol','v81-extra-progress');
    progress.setAttribute('aria-label','Шаги прихода');
    ['Ввод','Проверка','Подтверждение'].forEach(s=>progress.append(el('li','',s)));
    let historyOn = false;
    function updateView() {
      const review = !incomingRows.classList.contains('hidden');
      chooser.children[0].setAttribute('aria-pressed',String(!historyOn));
      chooser.children[1].setAttribute('aria-pressed',String(historyOn));
      progress.hidden = historyOn;
      form.hidden = historyOn;
      incomingRows.hidden = historyOn;
      incomingHistory.hidden = !historyOn;
      for (let i=0;i<progress.children.length;i++) {
        if (i===(review?1:0)) progress.children[i].setAttribute('aria-current','step');
        else progress.children[i].removeAttribute('aria-current');
      }
    }
    chooser.append(button('Новый приход','',()=>{historyOn=false;updateView();}),button('История','',()=>{historyOn=true;updateView();}));
    form.before(chooser,progress);
    watch(incomingRows,updateView,{attributes:true,attributeFilter:['class']});
    watch(incomingHistory,() => {
      const undo = $('button[onclick^="undoLastIncoming"]',incomingHistory);
      const latest = $('details.history-entry',incomingHistory);
      if (undo && latest && undo.parentElement===incomingHistory && !undo.disabled) {
        undo.classList.add('v81-extra-undo');
        latest.append(undo);
      }
    });
  }

  const voice = $('#voice');
  if (voice) {
    const mic = $('#voiceMicButton',voice);
    const voiceField = $('#voiceDraft',voice);
    const voiceLabel = $('label[for="voiceDraft"]',voice);
    const voiceStatus = $('#voiceStatus',voice);
    if (mic && voiceField && voiceLabel && voiceStatus) {
      voiceField.rows=5;
      voiceLabel.before(mic,voiceStatus);
      voiceStatus.textContent='Диктуй по одной позиции. Без количества будет 1. Проверь распознавание перед сохранением.';
      mic.setAttribute('aria-controls',voiceField.id);
      const voiceChoices = $('.voice-shop-choices',voice);
      if (voiceChoices) {
        const state = () => $$('.voice-shop-choice',voiceChoices).forEach(b=>b.setAttribute('aria-pressed',String(b.classList.contains('active'))));
        watch(voiceChoices,state,{subtree:true,attributes:true,attributeFilter:['class']});
      }
    }
  }

  const schedule = $('#schedule');
  const grid = $('#scheduleGrid');
  if (schedule && grid) {
    const staff = $('.schedule-employee-btn',schedule);
    const fill = $('#scheduleFillButton',schedule);
    if (staff && fill) {
      const actions=el('div','v81-extra-schedule-actions');
      staff.before(actions);
      actions.append(fill,staff);
      staff.textContent='＋ Сотрудник';
    }
    const chooser=el('div','v81-extra-switch');
    chooser.setAttribute('role','group');
    chooser.setAttribute('aria-label','Период графика');
    const weeks=el('div','v81-extra-week');
    const label=el('span','');
    label.setAttribute('role','status');
    let weekMode=false;
    let start=null;
    const scheduleMonth=$('#scheduleMonth');
    let currentTitle='';
    const offset=-7;
    const left=button('‹','',()=>{start=Math.max(1,start+offset);reflow();});
    left.setAttribute('aria-label','Предыдущая неделя');
    const right=button('›','',()=>{start+=7;reflow();});
    right.setAttribute('aria-label','Следующая неделя');
    weeks.append(left,label,right);
    chooser.append(button('Месяц','',()=>{weekMode=false;reflow();}),button('Неделя','',()=>{weekMode=true;reflow();}));
    grid.before(chooser,weeks);
    function reflow() {
      const title=scheduleMonth?.textContent || '';
      const table=$('.schedule-grid',grid);
      const dateHeaders=table ? [...table.tHead.rows[0].cells].slice(1) : [];
      const days=dateHeaders.length;
      const todayAt=table ? [...table.querySelector('tbody tr')?.cells||[]].slice(1).findIndex(c=>c.classList.contains('today'))+1 : 0;
      if (title!==currentTitle) {currentTitle=title;start=null;}
      if (days) start=Math.min(Math.max(1,start??(todayAt?1+7*Math.floor((todayAt-1)/7):1)),1+7*Math.floor((days-1)/7));
      const end=Math.min((start||1)+6,days);
      chooser.children[0].setAttribute('aria-pressed',String(!weekMode));
      chooser.children[1].setAttribute('aria-pressed',String(weekMode));
      weeks.hidden=!weekMode||!days;
      chooser.hidden=!days;
      if (days && weekMode) label.textContent='Дни '+start+'–'+end;
      left.disabled=(start||1)<=1;
      right.disabled=end>=days;
      if (!table) return;
      grid.classList.toggle('v81-week-mode',weekMode);
      for (const row of table.rows) {
        [...row.cells].forEach((cell,i) => {
          if (i) cell.hidden = weekMode && (i<start||i>end);
        });
      }
    }
    watch(grid,reflow);
  }

  const more=$('#more');
  if (more) {
    const panels=$$(':scope > .panel',more);
    const groups=[
      [panels[1],'Звуки','Чат, интерфейс и громкость'],
      [panels[2],'Облачный склад','Подключение и синхронизация'],
      [panels[3],'Резервные копии','Экспорт и восстановление']
    ];
    const tools=panels[0] && $('b',panels[0]);
    if (tools) tools.textContent='Рабочие инструменты';
    groups.forEach(([panel,title,desc],i)=>{
      if (!panel) return;
      const section=el('details','v81-extra-disclosure');
      const summary=el('summary','');
      const text=el('span','');
      text.append(el('b','',title),el('small','',desc));
      summary.append(text,el('span','v81-extra-arrow','›'));
      section.append(summary);
      panel.before(section);
      section.append(panel);
      $(':scope > b',panel)?.remove();
      if (i===2 && panels[4]) section.append(panels[4]);
    });
    const pin=$('#cloudPin',more);
    if (pin) {
      const label=el('label','v81-extra-label','Общий PIN склада');
      label.htmlFor=pin.id;pin.before(label);
    }
  }

  const search = $('#globalSearchInput');
  if (search) {
    const label=el('label','v81-extra-label','Поисковый запрос');
    label.htmlFor=search.id;
    search.before(label);
    search.type='search';
    search.autocomplete='off';
    search.enterKeyHint='search';
    $('#globalSearchResults')?.setAttribute('aria-live','polite');
  }

  const scale = $('#fontScale');
  if (scale) {
    const sample=el('output','v81-extra-font-sample','Пример: Бойлерное светлое · 12 шт.');
    sample.htmlFor=scale.id;
    const resize=()=>{sample.style.fontSize=String(16*Number(scale.value||100)/100)+'px';};
    $('#fontScaleLabel')?.after(sample);
    scale.addEventListener('input',resize);
    watch($('#fontScaleLabel'),resize,{childList:true,subtree:true});
  }

  const revision = $('#revisionModal');
  if (revision) {
    revision.setAttribute('role','dialog');
    revision.setAttribute('aria-modal','true');
    const title=$('.modal-title',revision);
    if (title) {title.id='v81RevisionTitle';revision.setAttribute('aria-labelledby',title.id);}
    const help=$('.revision-help',revision);
    if (help) help.textContent='Введи фактическое количество и нажми «Посчитано». Остатки изменятся только по отмеченным товарам после подтверждения. Черновик сохраняется.';
    watch($('#revisionCategories',revision),()=>{
      $$('.revision-product',revision).forEach(row=>{
        const field=$('input',row), product=$('.revision-product-name',row);
        if (field && product) field.setAttribute('aria-label','Фактическое количество: '+product.textContent);
      });
    });
  }

  for (const id of ['vehicleEntryModal','vehicleReportModal','scheduleEmployeeModal']) {
    const modal=document.getElementById(id);
    if (!modal) continue;
    modal.classList.add('v81-extra-modal');
    modal.setAttribute('role','dialog');
    modal.setAttribute('aria-modal','true');
    const label={'vehicleEntryModal':'Заправка или замена масла','vehicleReportModal':'Топливный отчёт','scheduleEmployeeModal':'Добавить сотрудника'}[id];
    modal.setAttribute('aria-label',label);
  }
  watch($('#vehicleContent'),()=>{
    $$('.vehicle-tabs button').forEach(b=>b.setAttribute('aria-pressed',String(b.classList.contains('active'))));
  });
  watch($('#vehicleEntryModalContent'),()=>{
    const field=$('#vehicleEntryValue');
    const label=$('#vehicleEntryModalContent label');
    if (field&&label) label.htmlFor=field.id;
  });

  // One form collects the same parameters as the existing synchronous confirmations.
  // The domain callbacks below still validate / save / render exactly as before.
  const service=$('#service');
  if (service && typeof HTMLDialogElement!=='undefined' && HTMLDialogElement.prototype.showModal) {
    const dialog=el('dialog','v81-service-dialog');
    const form=el('form','');
    form.method='dialog';
    const title=el('h2','v81-extra-title');
    title.id='v81ServiceTitle';
    dialog.setAttribute('aria-labelledby',title.id);
    form.append(title);
    dialog.append(form);
    document.body.append(dialog);
    let intent=null;
    const field=(key,label,type,value,required=false)=>{
      const labelNode=el('label','v81-extra-label',label);
      const input=el(type==='textarea'?'textarea':'input','field');
      if (type!=='textarea') input.type=type;
      input.name=key;input.value=value??'';input.required=required;
      if (type==='number') {input.min='0';input.step='any';input.inputMode='decimal';}
      if (type==='textarea') input.rows=2;
      labelNode.append(input);form.append(labelNode);
    };
    function open(action,id,trigger) {
      if (dialog.open) return;
      const record=action==='edit'?(db.incomingHistory||[]).find(x=>String(x.id)===id&&x.type==='vehicle_service'):null;
      if (action==='edit'&&!record) return;
      intent={action,id,trigger};
      title.textContent={add:'Обслуживание',reminder:'Напоминание',edit:'Изменить обслуживание'}[action];
      form.replaceChildren(title);
      field('title',action==='reminder'?'О чём напомнить':'Что обслуживали','text',record?.title||'',true);
      if (action!=='add') field('date','Дата','date',record?String(record.date||'').slice(0,10):new Date(Date.now()+30*86400000).toISOString().slice(0,10),true);
      if (action!=='reminder') {
        field('mileage','Пробег, км','number',record?.mileage??'',action==='edit');
        field('cost','Стоимость, ₽','number',record?.cost??'',action==='edit');
        field('note','Комментарий','textarea',record?.note||'');
      }
      const actions=el('div','v81-extra-dialog-actions');
      const submit=el('button','btn','Сохранить');
      submit.type='submit';
      actions.append(submit,button('Отмена','btn secondary',()=>dialog.close()));
      form.append(actions);dialog.showModal();
    }
    service.addEventListener('click',e=>{
      const trigger=e.target.closest('button[onclick]');
      if (!trigger) return;
      const code=trigger.getAttribute('onclick')||'';
      const edit=code.match(/^vehicleEditService\('([^']+)'\)$/);
      const action=code==='vehicleAddService()'?'add':code==='vehicleAddReminder()'?'reminder':edit?'edit':null;
      if (!action) return;
      e.preventDefault();e.stopImmediatePropagation();
      open(action,edit?.[1],trigger);
    },true);
    form.addEventListener('submit',e=>{
      e.preventDefault();
      if (!intent || !form.reportValidity()) return;
      const data=new FormData(form);
      const name=String(data.get('title')||'').trim();
      if (!name) {form.elements.title.setCustomValidity('Введи название');form.elements.title.reportValidity();return;}
      const val=(key)=>String(data.get(key)||'');
      const {action,id}=intent;
      const values=action==='reminder'?[name,val('date')]:action==='edit'?[name,val('date'),val('mileage'),val('cost'),val('note')]:[name,val('mileage'),val('cost'),val('note')];
      const native=window.prompt;
      window.prompt=()=>values.length?values.shift():null;
      try {
        if (action==='reminder') vehicleAddReminder();
        else if (action==='edit') vehicleEditService(id);
        else vehicleAddService();
      } finally {window.prompt=native;dialog.close();}
    });
    form.addEventListener('input',e=>e.target.setCustomValidity?.(''));
    dialog.addEventListener('close',()=>{
      if (dialog.open) return;
      const trigger=intent?.trigger;
      intent=null;
      if (trigger?.isConnected) trigger.focus();
      else service.querySelector('button[onclick^="vehicleAddService"]')?.focus();
    });
  }
})();
