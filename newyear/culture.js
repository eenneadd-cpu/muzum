/* MUZUM 2.1: каталог культурных площадок.
   Поиск OSM только по выбранному городу (координаты центра, не координаты пользователя).
   Данные OSM: © OpenStreetMap contributors, ODbL 1.0; https://www.openstreetmap.org/copyright */
window.MUZUMCulture=(()=>{
 'use strict';
 const categories={museum:'Музеи',gallery:'Галереи и выставочные залы',space:'Арт-пространства и центры культуры',theatre:'Театры',cinema:'Кинотеатры',concert:'Концертные залы и филармонии',library:'Библиотеки и культурные пространства'};
 const singular={museum:'Музей',gallery:'Галерея / выставочный зал',space:'Культурное пространство',theatre:'Театр',cinema:'Кинотеатр',concert:'Концертная площадка',library:'Библиотека'};
 const ownLabels={private:'Частные',public:'Государственные и муниципальные',other:'Другие формы',unknown:'Не указана'};
 const ownSingle={private:'Частное',public:'Государственное / муниципальное',other:'Другая форма',unknown:'Форма собственности не указана'};
 const queryWords={museum:'музеи, включая частные и небольшие',gallery:'галереи выставочные залы',space:'арт пространства культурные центры дома культуры',theatre:'театры',cinema:'кинотеатры',concert:'концертные залы филармонии',library:'библиотеки'};
 const storeKey='muzum-culture-osm-v1-', savedKey='muzum-culture-pinned-v1';
 const maxCacheAge=7*86400000, maxCacheCities=8;
 let db,meta, centers, api, curCity='', box, cultureKind='all', own='all', page=24, pendingCity='', messageByCity={}, localRows={}, pinned={}, cityCache={};
 const el=(id)=>document.getElementById(id)||box?.querySelector('#'+id);
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 function read(k,fallback){try{return JSON.parse(localStorage.getItem(k))??fallback}catch{return fallback}}
 function write(k,x){try{localStorage.setItem(k,JSON.stringify(x));return true}catch{return false}}
 function norm(s){return String(s??'').toLowerCase().replace(/ё/g,'е').replace(/[^а-яa-z0-9]+/g,' ').trim()}
 function hash(s){let h=2166136261;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619)}return (h>>>0).toString(36)}
 function url(s){try{const u=new URL(String(s||''));return ['https:','http:'].includes(u.protocol)?u.href:''}catch{return ''}}
 function txt(s,n=240){return typeof s==='string'?s.trim().slice(0,n):''}
 function cityName(key){return meta[key]?.[0]||key}
 function mapSearch(title,key){return 'https://yandex.ru/maps/?text='+encodeURIComponent(title+' '+cityName(key))}
 function searchType(key,kind){return mapSearch(queryWords[kind]||'музеи театры кинотеатры арт пространства',key)}
 function ownFromTags(t){const v=String(t['operator:type']||t.ownership||'').toLowerCase();if(/^(government|public|municipal|state|national|regional)$/.test(v))return 'public';if(/^(private|commercial|business)$/.test(v))return 'private';if(/^(ngo|non_profit|religious|community|cooperative|charity)$/.test(v))return 'other';return 'unknown'}
 function makeRecord(key,r){
   const kind=categories[r.kind]?r.kind:null,title=txt(r.title);if(!kind||!title||!meta[key])return null;
   let id=txt(r.id,90);if(!/^culture-(seed-[a-z0-9]+|osm-(node|way|relation)-\d+)$/.test(id))return null;
   let osm=!!r.osm&&/^culture-osm-/.test(id),coord=Array.isArray(r.coord)&&r.coord.length===2&&r.coord.every(Number.isFinite)&&Math.abs(r.coord[0])<=90&&Math.abs(r.coord[1])<=180?r.coord:null;
   let address=txt(r.address)|| (coord?coord.map(n=>n.toFixed(5)).join(', '):title+', '+cityName(key));
   return {id,title,kind,group:'culture',categories:['culture',kind],type:singular[kind],ownership:ownLabels[r.ownership]?r.ownership:'unknown',
     address,coord,source:url(r.source),official:url(r.official),osm,operator:txt(r.operator),detail:txt(r.detail,500)||'Постоянная культурная площадка. Актуальную афишу, посещение и условия проверяйте у организатора.',
     price:'Стоимость и льготы уточнить',estimate:null,hours:txt(r.hours,180)||'График уточнить у площадки',dates:'Круглогодичный каталог учреждений',status:'check',warm:true,culture:true,verified:!!r.verified,scope:txt(r.scope)};
 }
 function seedRecord(key,line,items){
   const [kind,title,source='',ownership='unknown']=line.split('|');if(!kind||!title)return null;
   const titleN=norm(title);const match=items.find(p=>p.group!=='food'&&norm(p.title.split(' · ')[0])===titleN&&p.address&&p.group!=='light');
   const r=makeRecord(key,{kind,title,id:'culture-seed-'+hash(key+'|'+kind+'|'+title),source:source||match?.source,verified:!!source||!!match?.source,ownership:ownership==='unknown'&&/государственн|муниципальн/i.test(title)?'public':ownership,address:match?.address,detail:'Редакционный ориентир. Актуальные программы, билеты, льготы и часы уточняйте перед посещением.'});
   return r
 }
 function add(key,record){
   const item=makeRecord(key,record);if(!item)return;
   const list=localRows[key]??(localRows[key]=new Map());
   if(list.has(item.id)){
     const prev=list.get(item.id);if(!prev.osm||item.osm){Object.assign(prev,item);return prev;}return prev;
   }
   list.set(item.id,item);db[key].items.push(item);return item;
 }
 function prepare(data,cityMeta,c){
   db=data;meta=cityMeta;centers=c||{};
   pinned=read(savedKey,{});if(!pinned||Array.isArray(pinned)||typeof pinned!=='object')pinned={};
   for(const key of Object.keys(db)){
     const original=db[key].items.slice();let raw=window.MUZUM_CULTURE_SEED?.[key]||'';
     if(typeof raw==='string')raw.split('\n').filter(Boolean).forEach(line=>{const r=seedRecord(key,line,original);if(r)add(key,r)});
     const cache=read(storeKey+key,null);if(cache&&Array.isArray(cache.rows)&&Number.isFinite(cache.time)){
       cityCache[key]=cache;cache.rows.slice(0,2000).forEach(row=>add(key,row));
     }
     if(Array.isArray(pinned[key]))pinned[key].slice(0,250).forEach(row=>add(key,row));
   }
   // Only public place metadata deliberately shared by the route owner; validate all fields.
   try{
     const params=new URLSearchParams(location.search),key=params.get('city'),raw=params.get('culture');
     if(meta[key]&&raw&&raw.length<=18000){let list=JSON.parse(raw);if(Array.isArray(list))list.slice(0,10).forEach(r=>{if(r.osm)add(key,r)})}
   }catch{}
 }
 function compact(r){return {id:r.id,title:r.title,kind:r.kind,ownership:r.ownership,address:r.address,coord:r.coord,source:r.source,official:r.official,operator:r.operator,hours:r.hours,osm:r.osm,verified:r.verified,detail:r.detail,scope:r.scope}}
 function pinSelected(key,ids,lookup){
   const fresh=ids.map(id=>lookup[id]).filter(r=>r?.culture&&r.osm).map(compact);
   const existing=Array.isArray(pinned[key])?pinned[key]:[];
   pinned[key]=[...new Map([...fresh,...existing].map(r=>[r.id,r])).values()].slice(0,250);write(savedKey,pinned)
 }
 function share(u,key,ids,lookup){
   const rows=ids.map(id=>lookup[id]).filter(r=>r?.culture&&r.osm).map(compact);
   if(rows.length)u.searchParams.set('culture',JSON.stringify(rows));else u.searchParams.delete('culture')
 }
 function typeFor(t){
   if(t.tourism==='museum')return 'museum';if(t.tourism==='gallery'||t.amenity==='exhibition_centre')return 'gallery';
   if(t.amenity==='theatre')return 'theatre';if(t.amenity==='cinema')return 'cinema';
   if(t.amenity==='concert_hall'||t.leisure==='music_venue')return 'concert';
   if(t.amenity==='library')return 'library';
   if(['arts_centre','community_centre','events_venue','cultural_centre'].includes(t.amenity))return 'space';
   return null;
 }
 function osmRows(key,result){
   if(!Array.isArray(result?.elements))throw Error('Неверный формат источника');
   const rows=[];for(const e of result.elements){
     const t=e.tags||{},kind=typeFor(t),title=txt(t['name:ru']||t.name||t['name:be']||t.brand);if(!kind||!title||!['node','way','relation'].includes(e.type)||!Number.isSafeInteger(e.id)||e.id<=0)continue;
     if(['private','no'].includes(t.access)&&!['yes','permissive','customers'].includes(t['access:conditional']))continue;
     if(t.disused==='yes'||t.abandoned==='yes'||t.demolished==='yes'||t.closed==='yes')continue;
     const lat=e.lat??e.center?.lat,lon=e.lon??e.center?.lon;if(!Number.isFinite(lat)||!Number.isFinite(lon))continue;
     const addr=[t['addr:street']||t['addr:place'],t['addr:housenumber']].filter(Boolean).join(', ');
     rows.push({id:'culture-osm-'+e.type+'-'+e.id,kind,title,address:addr?addr+', '+cityName(key):'',coord:[lat,lon],osm:true,source:'https://www.openstreetmap.org/'+e.type+'/'+e.id,official:url(t.website||t['contact:website']),operator:txt(t.operator),ownership:ownFromTags(t),hours:t.opening_hours?'По OpenStreetMap: '+txt(t.opening_hours,120)+'. Проверьте у площадки':'График уточнить',detail:'Объект отмечен на OpenStreetMap. Наличие действующих мероприятий, условия посещения и билеты необходимо подтвердить.',scope:'OSM'});
   }
   return rows;
 }
 function dedup(rows){
   const found=new Map(),output=[];for(const p of rows){
     let key=p.kind+'|'+norm(p.title),prev=found.get(key);
     if(prev&&prev.osm&&p.osm&&prev.coord&&p.coord&&Math.hypot((prev.coord[0]-p.coord[0])*111000,(prev.coord[1]-p.coord[1])*70000)>180){output.push(p);continue}
     if(prev){
       // Prefer the curated ID for durable route sharing; enrich the display when OSM has precise data.
       const preferred=prev.osm&&!p.osm?p:prev;
       const other=preferred===prev?p:prev;
       let idx=output.indexOf(prev);
       if(idx>=0)output[idx]=preferred;
       if(preferred.osm===false&&other.osm){
         preferred.coord=other.coord||preferred.coord;if(other.coord)preferred.address=other.address;
         preferred.official=other.official||preferred.official;preferred.operator=other.operator||preferred.operator;
         if(preferred.ownership==='unknown')preferred.ownership=other.ownership;
       }
       found.set(key,preferred);continue;
     }found.set(key,p);output.push(p)
   }return output;
 }
 function radius(key){
   const large=['spb','moscow'];const major=['kazan','nizhny','ekb','perm','chelyabinsk','tyumen','novosibirsk','krasnoyarsk','omsk','irkutsk','vladivostok','khabarovsk','minsk'];
   if(large.includes(key))return 28000;if(major.includes(key))return 17000;
   return ['vyborg','kronstadt','suzdal','zelenogradsk','svetlogorsk','myshkin','tarusa','gorokhovets','nerchinsk','nesvizh','kyakhta'].includes(key)?4500:9000
 }
 const endpoints=['https://overpass-api.de/api/interpreter','https://overpass.kumi.systems/api/interpreter'];
 function osmQuery(key){const c=centers[key],around='(around:'+radius(key)+','+c[0]+','+c[1]+')';return '[out:json][timeout:35];(nwr["tourism"~"^(museum|gallery)$"]'+around+';nwr["amenity"~"^(theatre|cinema|arts_centre|community_centre|exhibition_centre|concert_hall|library|events_venue|cultural_centre)$"]'+around+';nwr["leisure"="music_venue"]'+around+';);out center tags;'}
 function trimCache(){
   const keys=Object.keys(cityCache).sort((a,b)=>cityCache[b].time-cityCache[a].time);for(const k of keys.slice(maxCacheCities)){try{localStorage.removeItem(storeKey+k)}catch{};delete cityCache[k]}
 }
 async function loadMore(key){
   if(!centers[key]||pendingCity)return;
   if(cityCache[key]&&Date.now()-cityCache[key].time<maxCacheAge){messageByCity[key]='Используются сохранённые данные OpenStreetMap; обновление доступно через 7 дней.';render();return}
   pendingCity=key;messageByCity[key]='Загружаем культурные места из OpenStreetMap…';render();
   try{
     let data=null,lastError=null;
     for(const endpoint of endpoints){
       const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),25000);
       try{
         const resp=await fetch(endpoint+'?data='+encodeURIComponent(osmQuery(key)),{signal:controller.signal,headers:{Accept:'application/json'},cache:'no-store'});
         if(!resp.ok)throw Error('HTTP '+resp.status);
         const v=await resp.json();if(v.remark)throw Error('Неполный ответ источника');data=v;break
       }catch(e){lastError=e}finally{clearTimeout(timer)}
     }
     if(!data)throw lastError||Error('Сервис недоступен');
     const rows=osmRows(key,data);const cache={time:Date.now(),rows};cityCache[key]=cache;
     for(const r of rows)add(key,r);trimCache();const persisted=write(storeKey+key,cache);
     messageByCity[key]='Получено '+rows.length+' записей OpenStreetMap в городе и его окрестностях. Дубли объединяются по названию. '+(persisted?'Данные доступны при следующем открытии.':'Сохранить кеш не удалось; онлайн-данные доступны до закрытия страницы.');
     if(api&&api.changed)api.changed();
   }catch(e){messageByCity[key]='Картографический источник сейчас недоступен. Стартовый каталог не потерян; можно открыть поиск на карте или повторить позже.';}
   finally{pendingCity='';render()}
 }
 function create(container,options){
   api=options;centers=options.centers;box=document.createElement('section');box.id='culture';box.className='panel culture-panel';box.hidden=true;
   box.innerHTML='<div class="sectionhead"><div><h2 id="cultureTitle">Культура</h2><p class="muted" id="cultureCount" aria-live="polite"></p></div></div>'+
     '<div class="culture-filters"><label class="control"><span>Что ищем</span><input id="cultureSearch" type="search" placeholder="Название места, адрес, вид искусства…"></label><label class="control"><span>Форма собственности</span><select id="cultureOwnership"><option value="all">Любая</option>'+Object.entries(ownLabels).map(([v,k])=>'<option value="'+v+'">'+esc(k)+'</option>').join('')+'</select></label></div>'+
     '<div class="chips culture-categories" aria-label="Категории культуры">'+[['all','Все'],...Object.entries(categories)].map(([key,title])=>'<button type="button" data-culture-kind="'+key+'" aria-pressed="'+(key==='all')+'">'+esc(title)+'</button>').join('')+'</div>'+
     '<div class="culture-source"><button type="button" class="primary" id="cultureExpand">Найти больше мест</button><a id="cultureMap" target="_blank" rel="noopener noreferrer">Искать на карте ↗</a><p class="muted" id="cultureStatus" role="status"></p><small>Стартовая подборка и данные <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors (ODbL)</a>. Это каталог площадок, не расписание сеансов или спектаклей.</small></div>'+
     '<div id="cultureCards" class="cards"></div><button id="cultureMore" type="button" style="width:100%;margin-top:12px">Показать ещё</button>';
   container.append(box);
   el('cultureSearch').addEventListener('input',()=>{page=24;render()});
   el('cultureOwnership').addEventListener('change',()=>{own=el('cultureOwnership').value;page=24;render()});
   el('cultureMore').onclick=()=>{page+=24;render()};
   el('cultureExpand').onclick=()=>loadMore(api.city());
   box.addEventListener('click',e=>{const b=e.target.closest('[data-culture-kind]');if(b){cultureKind=b.dataset.cultureKind;page=24;render()}});
   return box
 }
 function render(){
   if(!box||box.hidden||!api)return;
   const key=api.city();if(curCity!==key){curCity=key;page=24;el('cultureSearch').value=''}
   let items=dedup([...((localRows[key]||new Map()).values())]), term=norm(el('cultureSearch').value);
   const counts={};for(const p of items)counts[p.kind]=(counts[p.kind]||0)+1;
   let results=items.filter(p=>(cultureKind==='all'||cultureKind===p.kind)&&(own==='all'||own===p.ownership)&&(!term||norm([p.title,p.address,p.type,p.operator].join(' ')).includes(term)));
   results.sort((a,b)=>Number(b.verified)-Number(a.verified)||Number(a.osm)-Number(b.osm)||a.title.localeCompare(b.title,'ru'));
   el('cultureTitle').textContent='Культура · '+cityName(key);
   el('cultureCount').textContent='Показано '+Math.min(page,results.length)+' из '+results.length+' · всего '+items.length+' мест в каталоге';
   box.querySelectorAll('[data-culture-kind]').forEach(b=>{let k=b.dataset.cultureKind;b.setAttribute('aria-pressed',String(k===cultureKind));b.textContent=(categories[k]||'Все')+' · '+(k==='all'?items.length:counts[k]||0)});
   el('cultureMap').href=searchType(key,cultureKind);
   el('cultureExpand').disabled=!!pendingCity;
   el('cultureExpand').textContent=pendingCity===key?'Идёт поиск…':cityCache[key]?'Обновить данные карты':'Найти больше мест';
   el('cultureStatus').textContent=messageByCity[key]||(cityCache[key]?'Есть сохранённая подборка OpenStreetMap от '+new Date(cityCache[key].time).toLocaleDateString('ru-RU')+'.':'Название и форма собственности указаны только при наличии сведений. Для небольших площадок, частных музеев и кинотеатров нажмите «Найти больше мест».');
   const selected=api.selected();
   el('cultureCards').innerHTML=results.slice(0,page).map(p=>'<article class="card culture-card"><span class="badge">'+esc(p.type)+'</span><h3>'+esc(p.title)+'</h3><p class="muted">'+esc(p.coord&&!p.address.includes(cityName(key))?'Местоположение отмечено на карте':p.address)+'</p><p class="culture-meta">'+esc(ownSingle[p.ownership])+'</p><p class="muted">'+esc(p.operator?'Организатор: '+p.operator:p.osm?'Данные OpenStreetMap':'Редакционный ориентир · детали уточнить')+'</p>'+
      '<details><summary>Посещение, билеты и афиша</summary><p>'+esc(p.hours)+'</p><p>Цены, льготы, возраст и билеты: уточнить у площадки.</p><p>'+esc(p.detail)+'</p></details><div class="inline"><button type="button" data-add="'+esc(p.id)+'" aria-pressed="'+selected.includes(p.id)+'">'+(selected.includes(p.id)?'✓ В маршруте':'+ В маршрут')+'</button><a href="'+esc(p.coord?'https://yandex.ru/maps/?ll='+p.coord[1]+','+p.coord[0]+'&z=16&text='+encodeURIComponent(p.title):mapSearch(p.title,key))+'" target="_blank" rel="noopener noreferrer">Карта ↗</a>'+(p.official?'<a href="'+esc(p.official)+'" target="_blank" rel="noopener noreferrer">Сайт ↗</a>':'')+(p.source?'<a href="'+esc(p.source)+'" target="_blank" rel="noopener noreferrer">Источник ↗</a>':'')+'</div></article>').join('')||'<div class="empty">В стартовой базе нет совпадений. Это не означает, что таких заведений в городе нет. Попробуйте поиск на карте или загрузите дополнительные места.</div>';
   el('cultureMore').hidden=results.length<=page;el('cultureMore').textContent='Показать ещё '+Math.min(24,Math.max(0,results.length-page));
 }
 return {prepare,create,render,pinSelected,share};
})();
