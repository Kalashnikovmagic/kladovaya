'use strict';
/* Кладовая 4.1 */
/* Кладовая 3.0.6 — покупки, ручной контроль запасов и каталог. */
const STORAGE_KEY = 'kladovaya:v3';
const CATEGORIES = [
  'Молочные продукты','Мясо и птица','Рыба и морепродукты','Овощи и фрукты',
  'Бакалея','Хлеб и выпечка','Напитки','Заморозка','Сладости и снеки',
  'Бытовая химия','Гигиена и косметика','Для дома','Прочее'
];
const $ = (s, root=document) => root.querySelector(s);
const uid = () => crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36)+Math.random().toString(36).slice(2);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const dateNow = () => new Date().toISOString();
const defaultDB = () => ({version:3, products:[], items:[], settings:{theme:'system'}, categoryOrder:[...CATEGORIES]});
function normalize(data) {
  const products = Array.isArray(data.products) ? data.products : [];
  const items = Array.isArray(data.items) ? data.items : [];
  return {
    version:3,
    products:products.filter(p=>p && p.id && p.name).map(p=>({
      id:String(p.id), name:String(p.name), category:CATEGORIES.includes(p.category)?p.category:'Прочее',
      unit:String(p.unit||''), tracked:!!p.tracked,simple:!!p.simple,link:typeof p.link?.name==='string'&&Number.isInteger(p.link.portion)&&p.link.portion>0?p.link:undefined, stockStatus:p.stockStatus==='low'?'low':'available', balance:Number.isInteger(p.balance)&&p.balance>=0?p.balance:null,
      favorite:!!p.favorite, purchaseCount:Math.max(0,Number(p.purchaseCount)||0), min:Number.isInteger(p.min)&&p.min>0?p.min:0, expiry:validDate(p.expiry)?p.expiry:'', lastQty:String(p.lastQty||''),
      createdAt:p.createdAt||dateNow(), updatedAt:p.updatedAt||dateNow()
    })),
    items:items.filter(i=>i && i.id && i.productId).map(i=>({
      id:String(i.id), productId:String(i.productId), quantity:String(i.quantity||''),
      note:String(i.note||''), done:!!i.done, createdAt:i.createdAt||dateNow(), doneAt:i.doneAt||null, credited:Number(i.credited)||0, auto:!!i.auto, previousLow:!!i.previousLow, wasEmpty:!!i.wasEmpty,priorUnknown:!!i.priorUnknown,
    })),
    settings:{theme:['system','light','dark'].includes(data.settings?.theme)?data.settings.theme:'system'},
    categoryOrder:[...CATEGORIES]
  };
}
function mapLegacyCategory(p){
  const guessed=guessCategory(String(p.name||''));
  if(guessed!=='Прочее') return guessed;
  return ({'Молочное':'Молочные продукты','Мясо и рыба':'Мясо и птица','Сладкое':'Сладости и снеки','Бытовое':'Бытовая химия','Другое':'Прочее','Спортпит':'Бакалея'})[p.category]||'Прочее';
}
function migrateLegacyDB(legacy){
  const migrated=defaultDB();
  const byLegacyId=new Map();
  (Array.isArray(legacy.products)?legacy.products:[]).forEach(old=>{
    if(!old||!old.name)return;
    const tracked=Number(old.stock)>0||Number(old.minQty)>0;
    const p={id:String(old.id||uid()),name:String(old.name),category:mapLegacyCategory(old),unit:String(old.unit||''),tracked,stockStatus:(Number(old.minQty)>0&&Number(old.stock)<Number(old.minQty))?'low':'available',favorite:false,purchaseCount:0,createdAt:dateNow(),updatedAt:dateNow()};
    migrated.products.push(p);
    if(old.id!=null)byLegacyId.set(String(old.id),p);
  });
  (Array.isArray(legacy.list)?legacy.list:[]).forEach(old=>{
    const name=String(old?.name||'').trim(); if(!name)return;
    let p=old.productId!=null?byLegacyId.get(String(old.productId)):null;
    if(!p)p=migrated.products.find(x=>x.name.toLocaleLowerCase('ru')===name.toLocaleLowerCase('ru'));
    if(!p){p={id:uid(),name,category:guessCategory(name),unit:'',tracked:false,stockStatus:'available',favorite:false,purchaseCount:0,createdAt:dateNow(),updatedAt:dateNow()};migrated.products.push(p);}
    const legacyProduct=(legacy.products||[]).find(x=>String(x.id)===String(old.productId));
    const amount=Number(old.qty);
    const quantity=Number.isFinite(amount)&&amount>0?(Number(legacyProduct?.pack)>1?amount+' уп.':amount+(p.unit?' '+p.unit:'')):String(old.qty||'');
    if(p.tracked)p.stockStatus='low';
    migrated.items.push({id:uid(),productId:p.id,quantity,note:'',done:false,createdAt:dateNow(),doneAt:null});
  });
  return normalize(migrated);
}
function loadDB(){
  try {
    const raw=localStorage.getItem(STORAGE_KEY);
    let current=raw?normalize(JSON.parse(raw)):defaultDB();
    const legacyRaw=localStorage.getItem('kladovaya:v2');
    const migrationDone=localStorage.getItem('kladovaya:v3:migration-done')==='1';
    if(legacyRaw&&!migrationDone){
      const imported=migrateLegacyDB(JSON.parse(legacyRaw));
      const ids=new Map();
      imported.products.forEach(oldProduct=>{
        const existing=current.products.find(p=>p.name.trim().toLocaleLowerCase('ru')===oldProduct.name.trim().toLocaleLowerCase('ru'));
        if(existing)ids.set(oldProduct.id,existing.id);
        else {current.products.push(oldProduct);ids.set(oldProduct.id,oldProduct.id);}
      });
      imported.items.forEach(oldItem=>{
        const productId=ids.get(oldItem.productId)||oldItem.productId;
        if(!current.items.some(i=>i.productId===productId&&!i.done)){
          current.items.push({...oldItem,productId});
        }
      });
      current=normalize(current);
      localStorage.setItem(STORAGE_KEY,JSON.stringify(current));
      localStorage.setItem('kladovaya:v3:migration-done','1');
      return current;
    }
    return current;
  } catch(e){console.error('Не удалось прочитать локальные данные',e);}
  return defaultDB();
}
function mode(p){return !p?.tracked?'once':p.simple?'simple':'count'}
function modes(p){return `<label>Как учитывать<select name="method">${[['count','По количеству'],['simple','Есть / Мало / Нет'],['once','Только в покупках']].map(([k,t])=>`<option value="${k}" ${mode(p)===k?'selected':''}>${t}</option>`).join('')}</select></label>`}
function applyMode(p,m){
  p.tracked=m!=='once';p.simple=m==='simple';
  if(m!=='count')delete p.link;
  if(p.simple&&p.balance===0)p.stockStatus='low';
}
function refreshFields(form){
  const m=form.elements.method?.value;
  for(const name of ['balance','min','foodName','portion','expiry']){
    const el=form.elements[name];if(!el)continue;
    el.disabled=name==='expiry'?m==='once':m!=='count';el.closest('label').hidden=el.disabled;
  }
}
function diary(){
  try{
    const w=JSON.parse(localStorage.getItem('zh_weeks'));if(!w)return null;
    const rows=[];
    for(const week of Object.values(w))for(const [date,day] of Object.entries(week.days||{}))
      for(const row of day.food||[])if(row.id&&row.n)rows.push({key:date+'|'+row.id,name:row.n});
    return rows;
  }catch{return null}
}
function matches(rows,name){
  const seen=new Map();
  return rows.filter(r=>keyName(r.name)===keyName(name)).map(r=>{
    const n=(seen.get(r.key)||0)+1;seen.set(r.key,n);return r.key+'|'+n
  })
}
function connect(p,name,portion){
  if(!name||mode(p)!=='count'){delete p.link;return}
  if(p.link?.name===name&&p.link.portion===portion)return;
  const rows=diary();
  p.link={name,portion,ledger:rows?Object.fromEntries(matches(rows,name).map(k=>[k,0])):null}
}
function syncFood(){
  if(!db.products.some(p=>p.link)||document.querySelector('dialog[open]'))return;
  const rows=diary();if(!rows)return;
  let changed=false,net=0;
  for(const p of db.products){
    const l=p.link;if(!l||mode(p)!=='count'||p.balance==null)continue;
    const keys=new Set(matches(rows,l.name));
    if(!l.ledger){l.ledger=Object.fromEntries([...keys].map(k=>[k,0]));changed=true;continue}
    const before=p.balance;
    for(const [k,n] of Object.entries(l.ledger))if(!keys.has(k)){p.balance+=n;delete l.ledger[k];changed=true}
    for(const k of keys)if(!Object.hasOwn(l.ledger,k)){
      const n=Math.min(p.balance,l.portion);p.balance-=n;l.ledger[k]=n;changed=true
    }
    if(before!==p.balance){net+=before-p.balance;p.stockStatus=need(p)?'low':'available';reconcile(p)}
  }
  if(changed&&save()){render();if(net)toast('Kalashnikov · '+(net>0?'списано ':'возвращено ')+Math.abs(net)+' шт.')}
}
function validDate(v){return typeof v==='string'&&/^\d{4}-\d\d-\d\d$/.test(v)&&Number.isFinite(Date.parse(v))}
function days(p){
  if(!validDate(p.expiry)||p.balance===0)return Infinity;
  const n=new Date();
  return (Date.parse(p.expiry)-Date.UTC(n.getFullYear(),n.getMonth(),n.getDate()))/86400000
}
function expiryText(p){
  const n=days(p);if(!Number.isFinite(n))return '';
  return n<0?'Срок истёк':n===0?'Срок до сегодня':n===1?'Срок до завтра':'До '+p.expiry.split('-').reverse().join('.');
}
function pendingFor(p){return activeItems().find(i=>i.productId===p.id)}
function need(p){return !p.simple&&p.balance!=null&&p.balance<=(p.min||0)}
function reconcile(p,request=true){
  const row=pendingFor(p);
  if(p.tracked&&p.stockStatus==='low'){
    if(request&&!row)db.items.unshift({id:uid(),productId:p.id,quantity:p.lastQty||'1 шт',auto:true,done:false,note:'',createdAt:dateNow()});
  }else if(row?.auto)db.items=db.items.filter(i=>i!==row);
}
let stockFilter='all', inStore=false, trip=new Set();
let db=loadDB();
let activeTab='shopping';
let query='';
let suggestionOpen=false;
let collapsedDone=true;
const collapsedCategories=new Set();
function save(){
  try { localStorage.setItem(STORAGE_KEY,JSON.stringify(db)); return true; }
  catch(e){ toast('Не удалось сохранить данные. Сделай резервную копию.'); console.error(e); }
}
function toast(message){
  const el=$('#toast'); el.textContent=message; el.classList.add('visible');
  clearTimeout(toast.timer); toast.timer=setTimeout(()=>el.classList.remove('visible'),2200);
}
function product(id){return db.products.find(p=>p.id===id);}
function activeItems(){return db.items.filter(i=>!i.done);}
function doneItems(){return db.items.filter(i=>i.done);}
function keyName(s){return s.trim().replace(/\s+/g,' ').toLowerCase().replaceAll('ё','е')}
function findProduct(name){return db.products.find(p=>keyName(p.name)===keyName(name))}
function guessCategory(name){
  const n=name.toLocaleLowerCase('ru');
  const rules=[
    [/молок|кефир|йогурт|творог|сыр|сливк|масл.*слив|сметан|яйц/,'Молочные продукты'],
    [/куриц|индейк|говядин|свинин|фарш|мяс|колбас|сосиск|ветчин/,'Мясо и птица'],
    [/рыб|лосос|форел|кревет|тунец|морепродукт/,'Рыба и морепродукты'],
    [/яблок|банан|помидор|томат|огурц|картоф|морков|лук|зелень|фрукт|овощ|ягод|лимон/,'Овощи и фрукты'],
    [/рис|греч|булгур|макарон|мук|сахар|соль|круп|овсян|масло олив|соус|консерв|фасол/,'Бакалея'],
    [/хлеб|лаваш|тортиль|батон|булоч|выпеч|хлебц/,'Хлеб и выпечка'],
    [/вода|сок|кофе|чай|напит|лимонад/,'Напитки'],
    [/заморож|морожен|пельмен|вареник/,'Заморозка'],
    [/шоколад|конфет|печень|чипс|снек|торт|сладост/,'Сладости и снеки'],
    [/порош|губк|средство для посуд|моющ|чистящ|отбелив|кондиционер для белья/,'Бытовая химия'],
    [/шампун|гель для душ|зубн|паст|дезодоран|мыло|крем|бритв|туалетн.*бумаг/,'Гигиена и косметика']
  ];
  return rules.find(([re])=>re.test(n))?.[1]||'Прочее';
}
function addProduct(name, options={}){
  const clean=name.trim().replace(/\s+/g,' ');
  if(!clean) return null;
  const existing=findProduct(clean);
  if(existing){
    if(options.track) existing.tracked=true;
    existing.updatedAt=dateNow();
    return existing;
  }
  const p={id:uid(),name:clean,category:options.category||guessCategory(clean),unit:options.unit||'',
    tracked:!!options.track,stockStatus:'available',favorite:!!options.favorite,purchaseCount:0,
    createdAt:dateNow(),updatedAt:dateNow()};
  db.products.unshift(p); return p;
}
function addToList(p, quantity='', note=''){
  if(!p) return false;
  const existing=activeItems().find(i=>i.productId===p.id);
  if(existing){toast('Уже есть в списке покупок');return false;}
  db.items.unshift({id:uid(),productId:p.id,quantity:String(quantity||p.lastQty||''),note:String(note||''),done:false,createdAt:dateNow(),doneAt:null});
  save(); return true;
}
function markDone(item, done){
  const p=product(item.productId);
  if(!p||item.done===done)return;
  if(!done&&pendingFor(p))return toast('Уже есть в покупках');
  if(done){
    item.priorUnknown=p.balance==null;item.previousLow=p.stockStatus==='low';
    item.auto=false;
    const m=item.quantity.trim().match(/^(\d{1,6})\s*(?:шт|уп|пач(?:ка|ки|ек)|упаков(?:ка|ки|ок))?\.?$/i);
    item.wasEmpty=p.balance===0;
    if(p.simple)p.balance=null;
    item.credited=p.tracked&&!p.simple?(m?Number(m[1]):item.quantity.trim()?0:1):0;
    p.lastQty=item.quantity||'1 шт';
    if(item.credited)p.balance=(p.balance??0)+item.credited;
    if(inStore)trip.add(item.id);
  }else{
    if(p.simple&&item.wasEmpty)p.balance=0;
    if(item.credited&&p.balance!=null)p.balance=Math.max(0,p.balance-item.credited);
    if(item.priorUnknown&&p.balance===0)p.balance=null;trip.delete(item.id);
  }
  item.done=done; item.doneAt=done?dateNow():null;
  if(p.tracked&&(!done||item.credited||p.balance==null))p.stockStatus=(need(p)||(!done&&item.previousLow))?'low':'available';
  if(p) p.purchaseCount=Math.max(0,p.purchaseCount+(done?1:-1));
  const saved=save();render();
  if(done&&saved)offerUndo(item,p.tracked&&!p.simple&&!item.credited?'Куплено · уточни остаток':'Куплено');
}
function offerUndo(item,label){
  toast(label);const el=$('#toast'),b=document.createElement('button');b.textContent='Отменить';el.append(b);
  b.onclick=()=>{el.classList.remove('visible');if(db.items.includes(item))markDone(item,false)};
  clearTimeout(toast.timer);toast.timer=setTimeout(()=>el.classList.remove('visible'),5000)
}
function markLow(id){
  const p=product(id); if(!p||!p.tracked)return;
  if(p.simple){
    p.balance=p.balance===0?null:p.stockStatus==='low'?0:null;
    p.stockStatus=p.balance===0||p.stockStatus==='available'?'low':'available';
    if(p.balance===0)p.expiry='';
    reconcile(p);save();render();return
  }
  if(need(p)){openEditProduct(p);return}
  p.stockStatus=p.stockStatus==='low'?'available':'low';reconcile(p);save();






  render();
}
function removeFromList(id){db.items=db.items.filter(i=>i.id!==id);save();render();}
function showDialog(html, onSubmit){
  const dlg=$('#dialog'), old=$('#dialogForm'), form=old.cloneNode(false); old.replaceWith(form);
  form.innerHTML=html;refreshFields(form);
  if(form.elements.foodName)form.elements.foodName.onfocus=()=>{
    const rows=diary();
    form.querySelector('#meals').innerHTML=[...new Set((rows||[]).map(r=>r.name))].slice(-100).map(n=>`<option value="${esc(n)}"></option>`).join('');
    if(!rows)form.elements.foodName.nextElementSibling.textContent='Дневник здесь не виден. Открой оба приложения в одном браузере. До подключения списаний не будет.';
  };form.onchange=()=>refreshFields(form);
  form.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.tagName==='INPUT'&&e.target.type!=='file'){e.preventDefault();form.requestSubmit(form.querySelector('.button.primary'))}});
  form.addEventListener('submit',e=>{
    e.preventDefault(); const action=e.submitter?.value||'save';
    if(action==='cancel'){dlg.close();return;}
    if(!form.reportValidity())return;
    if(form.elements.namedItem('name')&&!form.elements.namedItem('name').value.trim()){form.elements.namedItem('name').focus();return}
    dlg.close();onSubmit?.(action,form);
  });
  dlg.showModal();
  const firstInput=form.querySelector('input:not([type="checkbox"]), select, textarea');
  if(firstInput) firstInput.focus();
}
function productFields(p=null, initialName=''){
  const selectedCategory=p?.category||guessCategory(initialName);
  return `<div class="dialog-head"><div><span class="eyebrow">${p?'КАТАЛОГ':'НОВЫЙ ТОВАР'}</span><h2>${p?'Изменить товар':'Добавить товар'}</h2></div><button class="close-dialog" value="cancel" formnovalidate aria-label="Закрыть">×</button></div>
  <label>Название<input name="name" required maxlength="150" value="${esc(p?.name||initialName)}" placeholder="Например, молоко" autocomplete="off"></label>
    <label>Категория<select name="category">${CATEGORIES.map(c=>`<option ${c===selectedCategory?'selected':''}>${esc(c)}</option>`).join('')}</select></label>
  <input type="hidden" name="unit" value="${esc(p?.unit)}">
  ${modes(p)}
  <label>Остаток в штуках или упаковках<input name="balance" type="number" min="0" max="999999" step="1" inputmode="numeric" placeholder="Не считаю" value="${p?.balance??''}"></label>
  <label>Добавлять в покупки, когда осталось<input type="number" name="min" min="0" max="99999" inputmode="numeric" value="${p?.min||0}"><small>0 — когда закончится. Считаем в штуках или упаковках.</small></label>
  <label>Ближайший срок годности<input type="date" name="expiry" value="${esc(p?.expiry)}"></label>
  <label>Kalashnikov · точное название записи<input name="foodName" maxlength="250" list="meals" placeholder="Без связи" value="${esc(p?.link?.name)}"><small>Новые записи в этом браузере будут списываться при открытии Кладовой. Введи текущий остаток.</small></label>
  <label>Штук на одну запись<input name="portion" type="number" min="1" max="999" value="${p?.link?.portion||1}"></label>
  <datalist id="meals">${p?.link?[...new Set((diary()||[]).map(r=>r.name))].slice(-100).map(n=>`<option value="${esc(n)}"></option>`).join(''):''}</datalist>
  <label class="switch-line"><span><b>В избранное</b><small>Быстрое добавление в покупки</small></span><input type="checkbox" name="favorite" ${p?.favorite?'checked':''}></label>
  <div class="dialog-actions"><button class="button secondary" value="cancel" formnovalidate>Отмена</button><button class="button primary" value="save">Сохранить</button></div>`;
}
function saveProductForm(form,p=null,addAfter=false){
  const name=form.elements.name.value.trim(); const existing=findProduct(name);
  if(existing && existing.id!==p?.id){toast('Такой товар уже есть в каталоге');return;}
  if(p){Object.assign(p,{name,category:form.elements.category.value,unit:form.elements.unit.value.trim(),tracked:form.elements.method.value!=='once',favorite:form.elements.favorite.checked,updatedAt:dateNow()});}
  else {
    p=addProduct(name,{category:form.elements.category.value,unit:form.elements.unit.value.trim(),track:form.elements.method.value!=='once',favorite:form.elements.favorite.checked});
    if(addAfter) addToList(p);
  }
  const f=form.elements;applyMode(p,f.method.value);
  connect(p,f.foodName.value.trim(),Number(f.portion.value)||1);
  const old=p.balance,oldMin=p.min||0;
  p.min=Number(f.min.value);p.expiry=f.expiry.value;
  p.balance=f.balance.value===''?(p.link?0:null):Number(f.balance.value);
  const changed=(old??null)!==p.balance||oldMin!==p.min;

  if(!p.simple&&changed&&p.balance!=null)p.stockStatus=need(p)?'low':'available';
  if(p.balance===0)p.expiry='';
  reconcile(p,changed);
  save();render();toast(p.name+' сохранён');
}
function openNewProduct(name='',addAfter=false){
  showDialog(productFields(null,name),(action,form)=>saveProductForm(form,null,addAfter));
}
function openEditProduct(p){
  showDialog(productFields(p),(action,form)=>saveProductForm(form,p));
}
function openAddItem(name=''){
  const match=findProduct(name);
  const options=match?match:{name,category:guessCategory(name),tracked:false,favorite:false};
  showDialog(`<div class="dialog-head"><div><span class="eyebrow">ПОКУПКИ</span><h2>Добавить покупку</h2></div><button class="close-dialog" value="cancel" formnovalidate>×</button></div>
    <label>Товар<input name="name" required maxlength="150" value="${esc(options.name)}" list="productOptions" autocomplete="off"><datalist id="productOptions">${db.products.map(p=>`<option value="${esc(p.name)}"></option>`).join('')}</datalist></label>
    <label>Количество <span class="optional">необязательно</span><input name="quantity" maxlength="50" value="${esc(match?.lastQty)}" placeholder="Например, 2 шт"></label>
    <label>Комментарий <span class="optional">необязательно</span><input name="note" maxlength="120" placeholder="Марка, вкус, уточнение"></label>
    ${modes(options)}
    <label>Категория<select name="category">${CATEGORIES.map(c=>`<option ${c===options.category?'selected':''}>${esc(c)}</option>`).join('')}</select></label>
    <div class="dialog-actions"><button class="button secondary" value="cancel" formnovalidate>Отмена</button><button class="button primary" value="save">Добавить</button></div>`,
    (action,form)=>{
      const name=form.elements.name.value.trim();let p=findProduct(name);
      if(p&&pendingFor(p)){editListItem(pendingFor(p));return}
      if(!p)p=addProduct(name,{category:form.elements.category.value,track:form.elements.method.value!=='once'});
      else {p.category=form.elements.category.value;p.tracked=form.elements.method.value!=='once';if(!p.tracked)reconcile(p,false);p.updatedAt=dateNow();}
      applyMode(p,form.elements.method.value);
      addToList(p,form.elements.quantity.value,form.elements.note.value);save();render();
    });
  const input=$('#dialogForm [name="name"]');
  input?.addEventListener('input',()=>{
    const p=findProduct(input.value);const cat=p?.category||guessCategory(input.value);
    const category=$('#dialogForm [name="category"]');if(category)category.value=p?.category||cat;
    $('#dialogForm [name=method]').value=mode(p);refreshFields($('#dialogForm'));
    $('#dialogForm [name=quantity]').value=p?.lastQty||'';
  });
}
function editListItem(item){
  const p=product(item.productId);if(!p)return;
  showDialog(`<div class="dialog-head"><div><span class="eyebrow">ПОКУПКА</span><h2>${esc(p.name)}</h2></div><button class="close-dialog" value="cancel" formnovalidate>×</button></div>
    <label>Количество<input name="quantity" maxlength="50" value="${esc(item.quantity)}" placeholder="Например, 2 шт."></label>
    <label>Комментарий<input name="note" maxlength="120" value="${esc(item.note)}" placeholder="Уточнение"></label>
    ${modes(p)}
    <div class="dialog-actions split"><button class="button danger" type="button" data-remove-item="${item.id}" formnovalidate>Удалить</button><span></span><button class="button secondary" value="cancel" formnovalidate>Отмена</button><button class="button primary" value="save">Сохранить</button></div>`,
    (action,form)=>{if(action==='delete')removeFromList(item.id);else{item.auto=false;applyMode(p,form.elements.method.value);item.quantity=form.elements.quantity.value.trim();item.note=form.elements.note.value.trim();save();render();}});
}
function categoryGroups(items){
  const groups=new Map();
  items.forEach(i=>{const p=product(i.productId);if(!p)return;const c=p.category||'Прочее';if(!groups.has(c))groups.set(c,[]);groups.get(c).push(i);});
  return [...groups.entries()].sort((a,b)=>CATEGORIES.indexOf(a[0])-CATEGORIES.indexOf(b[0]));
}
function renderShopping(){
  const pending=activeItems(),done=doneItems().filter(i=>!inStore||trip.has(i.id));
  const count=pending.length;
  const suggestions=db.products.filter(p=>p.favorite&&!pendingFor(p)).slice(0,8);
  $('#app').innerHTML=`
    <section class="welcome"><div><h1>${inStore?'В магазине':'Покупки'} <span class="count-bubble">${count}</span></h1>
    ${inStore?`<p class="muted">Взято ${done.length} из ${count+done.length}</p><progress value="${done.length}" max="${count+done.length||1}"></progress>`:''}</div></section>
    ${inStore?'':`
    <form id="quickAdd" class="quick-add"><input id="quickInput" name="name" autocomplete="off" placeholder="Что нужно купить?" aria-label="Название покупки"><button class="add-button" aria-label="Добавить">+</button></form>
    <div id="quickSuggestions" class="suggestions" hidden></div>
    <div class="tools"><button data-batch>＋ Добавить списком</button><button data-copy>Копировать</button></div>
    ${suggestions.length? `<section class="shortcut-section"><div class="section-heading"><h2>Избранное</h2></div><div class="favorite-chips">${suggestions.map(p=>`<button class="favorite-chip" data-add-product="${p.id}">＋ ${esc(p.name)}</button>`).join('')}</div></section>`:''}`}
    ${pending.length?categoryGroups(pending).map(([cat,items])=>`<section class="list-section"><button class="category-heading" data-collapse="${esc(cat)}"><span>${esc(cat)}</span><span class="category-meta">${items.length} <span>${collapsedCategories.has(cat)?'＋':'−'}</span></span></button>${collapsedCategories.has(cat)?'':`<div class="item-list">${items.map(renderListRow).join('')}</div>`}</section>`).join(''):`<div class="empty-state"><div class="empty-icon">✓</div><h2>${inStore?"Всё взяли":"Список пуст"}</h2><p>${inStore?"Можно завершить покупки.":"Добавь товар выше или выбери его в каталоге."}</p></div>`}
    ${done.length?`<section class="done-section"><button class="done-heading" id="toggleDone"><span>Куплено</span><span class="done-count">${done.length} <span>${collapsedDone?'＋':'−'}</span></span></button>${collapsedDone?'':`<div class="item-list done-list">${done.sort((a,b)=>(b.doneAt||'').localeCompare(a.doneAt||'')).map(renderListRow).join('')}</div>${inStore?'':'<button class="text-button clear-done" id="clearDone">Очистить купленное</button>'}`}</section>`:''}
    `;
  $('#quickAdd')?.addEventListener('submit',e=>{e.preventDefault();const name=$('#quickInput').value.trim();if(name){const p=findProduct(name);if(p&&pendingFor(p))editListItem(pendingFor(p));else openAddItem(name);}});
  $('#quickInput')?.addEventListener('input',showQuickSuggestions);
  $('#toggleDone')?.addEventListener('click',()=>{collapsedDone=!collapsedDone;render();});
  $('#clearDone')?.addEventListener('click',()=>{if(confirm('Убрать купленные товары из списка? Каталог и запасы останутся без изменений.')){db.items=db.items.filter(i=>!i.done);save();render();}});
}
function renderListRow(item){
  const p=product(item.productId);if(!p)return '';
  return `<article class="shopping-row ${item.done?'is-done':''}"><button class="check-button" data-toggle-item="${item.id}" aria-label="${item.done?'Вернуть в покупки':'Отметить купленным'}">${item.done?'✓':''}</button><button class="item-main" data-edit-item="${item.id}"><span class="item-name">${esc(p.name)}</span><span class="item-detail">${[item.quantity,item.note,item.auto?"Из запасов":""].filter(Boolean).map(esc).join(' · ')}</span></button></article>`;
}
function showQuickSuggestions(){
  const input=$('#quickInput'), box=$('#quickSuggestions');if(!input||!box)return;
  const q=input.value.trim().toLocaleLowerCase('ru');
  if(!q){box.hidden=true;return;}
  const matches=db.products.filter(p=>p.name.toLocaleLowerCase('ru').includes(q)).slice(0,5);
  box.innerHTML=matches.map(p=>`<button data-add-product="${p.id}"><span>${esc(p.name)}</span><small>${esc(p.category)}</small></button>`).join('')+
    (findProduct(input.value)?'':`<button class="create-suggestion" data-create-name="${esc(input.value.trim())}">＋ Создать «${esc(input.value.trim())}»</button>`);
  box.hidden=false;
}
function renderStock(){
  const tracked=db.products.filter(p=>p.tracked).sort((a,b)=>days(a)-days(b)||(a.stockStatus==='low'?-1:1)-(b.stockStatus==='low'?-1:1)||a.name.localeCompare(b.name,'ru'));
  const low=tracked.filter(p=>p.stockStatus==='low');
  const soon=tracked.filter(p=>days(p)<=3),rows=stockFilter==='low'?low:stockFilter==='soon'?soon:tracked;
  $('#app').innerHTML=`<section class="welcome"><h1>Запасы</h1><button class="button primary" data-home>＋ Товар</button></section>
  <div class="filters">${[['all','Все',tracked],['low','Мало',low],['soon','Срок ≤ 3 дн.',soon]].map(([k,t,list])=>`<button data-filter="${k}" aria-pressed="${stockFilter===k}">${t} · ${list.length}</button>`).join('')}</div>
    <form id="stockSearch" class="search-bar"><span>⌕</span><input name="q" placeholder="Найти в запасах" value="${esc(query)}"></form>
    <div class="stock-list">${rows.map(p=>`<article class="stock-row">
    <button class="item-main" data-edit-product="${p.id}"><span class="item-name">${esc(p.name)}</span><span class="item-detail">${esc(p.category)}${p.min?' · мин. '+p.min:''}</span>
    ${expiryText(p)?`<small class="${days(p)<=3?'urgent':''}">${expiryText(p)}</small>`:''}</button>
    <button class="status-pill ${p.stockStatus==='low'?'low':'ok'}" data-toggle-stock="${p.id}">${p.balance===0?'Нет':p.stockStatus==='low'?'Мало':'Есть'}</button>
    <div class="counter">${p.simple?`<small>Нажми статус для смены</small>`:`<button aria-label="Уменьшить" data-step="-1" data-id="${p.id}" ${!p.balance?'disabled':''}>−</button><button class="amount" data-edit-product="${p.id}">${p.balance==null?'Указать':p.balance+' шт.'}</button><button aria-label="Увеличить" data-step="1" data-id="${p.id}">＋</button>`}
    ${pendingFor(p)?`<button data-edit-item="${pendingFor(p).id}">В списке</button>`:`<button data-buy="${p.id}">В покупки</button>`}</div></article>`).join('')}</div>
    ${rows.length?'':`<div class="empty-state">${stockFilter==='all'?'Добавь товар и укажи, сколько осталось дома.':stockFilter==='soon'?'Нет отмеченных сроков, которые истекли или наступят в ближайшие три дня.':'Нет товаров с низким остатком.'}</div>`}`;
  $('#stockSearch').addEventListener('submit',e=>e.preventDefault());
  $('#stockSearch [name="q"]').addEventListener('input',e=>{
    query=e.target.value.toLocaleLowerCase('ru');
    const rows=[...$('#app').querySelectorAll('.stock-row')];
    let shown=0;
    rows.forEach(row=>{const match=row.querySelector('.item-name').textContent.toLocaleLowerCase('ru').includes(query);row.hidden=!match;if(match)shown++;});
    let empty=$('#stockNoResults');
    if(!empty){empty=document.createElement('p');empty.id='stockNoResults';empty.className='muted';empty.textContent='Ничего не найдено';$('#app').append(empty);}
    empty.hidden=shown>0||rows.length===0;
  });
  if(query)$('#stockSearch [name=q]').dispatchEvent(new Event('input'));
}
function renderCatalog(){
  const q=query.toLocaleLowerCase('ru');
  const filtered=[...db.products].sort((a,b)=>Number(b.favorite)-Number(a.favorite)||b.purchaseCount-a.purchaseCount||a.name.localeCompare(b.name,'ru'));


  $('#app').innerHTML=`<section class="welcome"><div><h1>Каталог</h1><p class="muted">${db.products.length} товаров</p></div><button class="button primary" id="newProduct">＋ Новый</button></section>
    <label class="search-bar"><span>⌕</span><input id="catalogSearch" placeholder="Поиск по каталогу" value="${esc(query)}"></label>

    ${filtered.length?categoryGroups(filtered.map(p=>({productId:p.id}))).map(([cat,items])=>`<section class="list-section"><div class="category-heading static"><span>${esc(cat)}</span><span class="category-meta">${items.length}</span></div><div class="item-list">${items.map(({productId})=>{const p=product(productId);return `<article class="catalog-row"><button class="item-main" data-edit-product="${p.id}"><span class="item-name">${p.favorite?'★ ':''}${esc(p.name)}</span><span class="item-detail">${p.tracked?'Отслеживается в запасах':'Не отслеживается'}</span></button><button class="small-add" aria-label="${pendingFor(p)?'В покупках':'Добавить в покупки'}" data-add-product="${p.id}">${pendingFor(p)?'✓':'＋'}</button></article>`;}).join('')}</div></section>`).join(''):`<div class="empty-state"><h2>Товаров пока нет</h2><p>Создай первый товар — он сохранится в каталоге.</p></div>`}`;
  $('#newProduct')?.addEventListener('click',()=>openNewProduct());

  $('#catalogSearch')?.addEventListener('input',e=>{
    query=e.target.value.toLocaleLowerCase('ru');
    let shown=0;
    $('#app').querySelectorAll('.list-section').forEach(section=>{
      const rows=[...section.querySelectorAll('.catalog-row')];
      let sectionShown=0;
      const category=section.querySelector('.category-heading')?.textContent.toLocaleLowerCase('ru')||'';
      rows.forEach(row=>{
        const text=(row.querySelector('.item-main')?.textContent||'').toLocaleLowerCase('ru')+' '+category;
        const match=text.includes(query);
        row.hidden=!match;
        if(match)sectionShown++;
      });
      section.hidden=sectionShown===0;
      shown+=sectionShown;
    });
    const shortcuts=$('#app .catalog-shortcuts');if(shortcuts)shortcuts.hidden=!!query;
    let empty=$('#catalogNoResults');
    if(!empty){empty=document.createElement('div');empty.id='catalogNoResults';empty.className='empty-state';empty.textContent='Ничего не найдено';$('#app').append(empty);}
    empty.hidden=!query||shown>0;
  });
  if(query)$('#catalogSearch').dispatchEvent(new Event('input'));
}
function renderSettings(){
  $('#app').innerHTML=`<section class="welcome"><div><h1>Настройки</h1><p class="muted">Данные хранятся на этом устройстве.</p></div></section>
    <section class="settings-card"><h2>Внешний вид</h2><p>Тема приложения</p><div class="theme-options">${[['system','Как на телефоне'],['light','Светлая'],['dark','Тёмная']].map(([v,t])=>`<button class="${db.settings.theme===v?'selected':''}" data-theme="${v}">${t}</button>`).join('')}</div></section>
    <section class="settings-card"><h2>Резервная копия</h2><p>Сохрани файл, чтобы перенести каталог, запасы и список на другой телефон или восстановить их позже.</p><button class="settings-action" id="exportBackup">↓ Скачать резервную копию</button><button class="settings-action" id="importBackup">↑ Восстановить из файла</button></section>
    <section class="settings-card"><h2>Данные приложения</h2><p>Кладовая не отправляет данные на сервер. Удаление данных браузера может стереть локальную базу — регулярно сохраняй резервную копию.</p><button class="settings-action danger-text" id="resetData">Сбросить данные приложения</button></section>
    <p class="version-note">Кладовая · версия 4.2.0</p>`;
}
function render(){
  const titles={shopping:'Покупки',stock:'Запасы',catalog:'Каталог',settings:'Настройки'};
  $('#pageTitle').textContent='Кладовая';
  const mode=$('#settingsShortcut');mode.hidden=activeTab!=='shopping';mode.textContent=inStore?'Завершить':'В магазин';mode.setAttribute('aria-label',mode.textContent);
  $('#app').classList.toggle('store',activeTab==='shopping'&&inStore);
  document.querySelectorAll('.nav-item').forEach(b=>b.classList.toggle('active',b.dataset.tab===activeTab));
  document.documentElement.dataset.theme=db.settings.theme;
  document.querySelectorAll('.nav-item').forEach(b=>b.setAttribute('aria-current',b.dataset.tab===activeTab?'page':'false'));
  ({shopping:renderShopping,stock:renderStock,catalog:renderCatalog,settings:renderSettings}[activeTab])();
}
function exportBackup(){
  const payload={app:'kladovaya',version:3,exportedAt:dateNow(),data:db};
  const blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json'});
  const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='kladovaya-backup-'+new Date().toISOString().slice(0,10)+'.json';a.click();URL.revokeObjectURL(url);toast('Резервная копия подготовлена');
}
function importBackup(file){
  const reader=new FileReader();reader.onload=()=>{
    try{const payload=JSON.parse(reader.result);const src=payload.data||payload;if(!Array.isArray(src.products)||!Array.isArray(src.items))throw Error();const ids=new Set(src.products.map(p=>p.id));if(ids.size!==src.products.length||src.products.some(p=>typeof p.name!=="string"||!p.name.trim()||!p.id||!/^[a-z0-9_-]+$/i.test(p.id))||src.items.some(i=>!i.id||!ids.has(i.productId)||!/^[a-z0-9_-]+$/i.test(i.id)))throw Error();const incoming=normalize(payload.data||payload);if(!Array.isArray(incoming.products)||!Array.isArray(incoming.items))throw new Error('bad');
      if(!confirm('Заменить текущие данные содержимым резервной копии?'))return;
      db=incoming;save();render();toast('Данные восстановлены');
    }catch(e){toast('Не удалось прочитать эту копию');}
  };reader.readAsText(file);
}
/* iOS: передаём фокус поиску в конце обычного касания, не перехватывая начало жеста. */
function activateSearchOnTouch(event){
  const field=event.target.closest?.('.search-bar input');
  if(field && document.activeElement!==field) field.focus();
}
document.addEventListener('touchend',activateSearchOnTouch,{capture:true,passive:true});

document.addEventListener('click',e=>{
  const nav=e.target.closest('[data-tab]');if(nav){activeTab=nav.dataset.tab;query='';render();window.scrollTo(0,0);return;}
  const toggle=e.target.closest('[data-toggle-item]');if(toggle){const i=db.items.find(x=>x.id===toggle.dataset.toggleItem);if(i)markDone(i,!i.done);return;}
  const edit=e.target.closest('[data-edit-item]');if(edit){const i=db.items.find(x=>x.id===edit.dataset.editItem);if(i)i.done?openEditProduct(product(i.productId)):editListItem(i);return;}
  const low=e.target.closest('[data-toggle-stock]');if(low){markLow(low.dataset.toggleStock);return;}
  const editP=e.target.closest('[data-edit-product]');if(editP){const p=product(editP.dataset.editProduct);if(p)openEditProduct(p);return;}
  const add=e.target.closest('[data-add-product]');if(add){const p=product(add.dataset.addProduct);if(!p)return;if(pendingFor(p)){editListItem(pendingFor(p));return}addToList(p);render();toast('Добавлено в покупки');return}
  const create=e.target.closest('[data-create-name]');if(create){openAddItem(create.dataset.createName);$('#quickSuggestions').hidden=true;return;}
  const collapse=e.target.closest('[data-collapse]');if(collapse){const c=collapse.dataset.collapse;collapsedCategories.has(c)?collapsedCategories.delete(c):collapsedCategories.add(c);render();return;}
  if(e.target.closest('[data-go-catalog]')){activeTab='catalog';render();return;}
  const theme=e.target.closest('button[data-theme]');if(theme){db.settings.theme=theme.dataset.theme;save();render();return;}
});
$('#settingsShortcut').addEventListener('click',()=>{inStore=!inStore;trip.clear();collapsedDone=true;collapsedCategories.clear();render();window.scrollTo(0,0)});
$('#app').addEventListener('click',e=>{
  if(e.target.id==='exportBackup')exportBackup();
  if(e.target.id==='importBackup')$('#backupFile').click();
  if(e.target.id==='resetData'&&confirm('Удалить каталог, запасы и список покупок на этом устройстве? Сначала сохрани резервную копию, если данные могут понадобиться.')){db=defaultDB();save();render();toast('Данные очищены');}
});
$('#backupFile').addEventListener('change',e=>{const file=e.target.files[0];if(file)importBackup(file);e.target.value='';});
function mergeList(raw){
  const rows=raw.trim().split(/\r?\n/).filter(x=>x.trim()).map(line=>{
    let [name,quantity='',category='']=line.split('|').map(v=>v.trim());
    return {name,quantity,category};
  });
  if(!rows.length||rows.length>500||rows.some(r=>!r.name||r.name.length>150||r.quantity.length>50))return toast('Проверь список и названия');
  let count=0;
  for(const r of rows){
    let p=findProduct(r.name);
    if(!p){p=addProduct(r.name,{track:true,category:CATEGORIES.includes(r.category)?r.category:guessCategory(r.name)});p.balance=0;p.stockStatus='low'}
    const prev=pendingFor(p);if(prev){if(prev.auto){prev.auto=false;prev.quantity=r.quantity||prev.quantity;count++}continue;}
    db.items.push({id:uid(),productId:p.id,quantity:r.quantity,note:'',done:false,createdAt:dateNow(),doneAt:null});count++;
  }
  if(save()){render();toast('Добавлено: '+count+' · Пропущено: '+(rows.length-count))}
}
document.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;
  const d=b.dataset;
  if(d.removeItem){$('#dialog').close();removeFromList(d.removeItem);return}
  if('batch' in d){
    showDialog('<h2>Добавить списком</h2><label>Открыть файл .txt<input type="file" accept=".txt,text/plain" id="listFile"></label><label>Или вставить по одному товару на строку<textarea required rows="6" name="lines" placeholder="Молоко | 2 шт | Молочные продукты"></textarea></label><p class="muted">Новые товары будут отслеживаться. Совпадения в покупках пропустим.</p><div class="dialog-actions"><button value="cancel" class="button secondary" formnovalidate>Отмена</button><button class="button primary">Добавить</button></div>',(_,f)=>mergeList(f.elements.lines.value));
    $('#listFile').onchange=async ev=>{const file=ev.target.files[0];if(file)$('#dialogForm textarea').value=await file.text()};
  }
  if('copy' in d)navigator.clipboard.writeText(activeItems().map(i=>[product(i.productId).name,i.quantity,product(i.productId).category].join(' | ')).join('\n')).then(()=>toast('Список скопирован'),()=>toast('Нет доступа к буферу'));
  if('home' in d){openNewProduct();$('#dialogForm [name=method]').value='count';refreshFields($('#dialogForm'))}
  if(d.filter){stockFilter=d.filter;query='';render();return}
  if(d.buy){const p=product(d.buy);addToList(p,p.lastQty||'1 шт');render()}
  if(d.step){
    const p=product(d.id);p.balance=Math.max(0,(p.balance??0)+Number(d.step));p.stockStatus=need(p)?'low':'available';
    if(!p.balance)p.expiry='';
    reconcile(p);
    save();render()
  }
});
render();syncFood();
window.addEventListener('storage',e=>{if(e.key==='zh_weeks')syncFood()});
window.addEventListener('focus',syncFood);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)syncFood()});

/* Обновление PWA: как в Kalashnikov — заметная плашка и явная кнопка. */
if ('serviceWorker' in navigator) {
  let waitingWorker = null;
  let reloading = false;
  const notice = $('#updateNotice');
  const updateButton = $('#updateButton');

  function showUpdate(worker) {
    if (!worker) return;
    waitingWorker = worker;
    notice.querySelector('span').textContent = 'Вышло обновление';
    notice.hidden = false;
  }

  function inspectRegistration(registration) {
    if (registration.waiting && navigator.serviceWorker.controller) {
      showUpdate(registration.waiting);
    }
  }

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading) return;
    reloading = true;
    // Пользовательские данные хранятся в localStorage; перезагружаем только интерфейс.
    window.location.reload();
  });

  navigator.serviceWorker.register('./sw.js').then(registration => {
    inspectRegistration(registration);

    const checkForUpdate = () => {
      if (document.visibilityState === 'visible') registration.update().catch(() => {});
    };

    registration.addEventListener('updatefound', () => {
      const installing = registration.installing;
      if (!installing) return;
      installing.addEventListener('statechange', () => {
        if (installing.state === 'installed' && navigator.serviceWorker.controller) {
          showUpdate(registration.waiting || installing);
        }
      });
    });

    // Проверяем при запуске, возвращении в приложение и регулярно во время использования.
    window.addEventListener('focus', checkForUpdate);
    window.addEventListener('pageshow', checkForUpdate);
    document.addEventListener('visibilitychange', checkForUpdate);
    checkForUpdate();
    window.setInterval(checkForUpdate, 2 * 60 * 1000);
  }).catch(error => console.warn('Не удалось зарегистрировать Service Worker:', error));

  updateButton.addEventListener('click', () => {
    if (!waitingWorker) return;
    updateButton.disabled = true;
    updateButton.textContent = 'Обновляем…';
    waitingWorker.postMessage({ type: 'SKIP_WAITING' });
  });
}
