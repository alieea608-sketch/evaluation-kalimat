const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,6);
const today=()=>{const d=new Date();return new Date(d-d.getTimezoneOffset()*6e4).toISOString().slice(0,10)};
const data={emp:{},depts:{},pins:{},requests:{},leaves:{},ann:{}};
const DEPTS={acc:{name:'الإكسسوارات'},hall:{name:'الصالة'},pc:{name:'الحاسبات'},fix:{name:'الصيانة'}};
firebase.initializeApp(firebaseConfig);
const auth=firebase.auth(),db=firebase.firestore();
const KINDS={good:'عمل جيد',bad:'خطأ',absent:'غياب',late:'تأخير',leave:'إجازة'},DEF={good:5,bad:5,absent:5,late:2,leave:0};
const kind=n=>KINDS[n.kind]?n.kind:n.good?'good':'bad';
const tag=n=>KINDS[kind(n)]+(Number(n.pts)?(n.good?' +':' −')+Number(n.pts):'');
let dep=null,one='',user=null,stops=[],view='emp',cur=null,month=today().slice(0,7),ready=false,armed='',loginOpen=false,taps=0,tapTimer;

async function save(col,id,val){
  try{
    const r=db.collection(col).doc(id);
    val?await r.set(val):await r.delete();
    val?data[col][id]=val:delete data[col][id];$('#msg').textContent='';render();return true;
  }catch(e){$('#msg').textContent='تعذّر الحفظ. تحقق من الاتصال وحاول مرة أخرى.';return false}
}
// عند أول دخول فقط: يضيف الأقسام الافتراضية وينقل أي بيانات قديمة محفوظة في هذا المتصفح
async function seed(){
  let old={};try{old=JSON.parse(localStorage.getItem('km'))||{}}catch(e){}
  const flag=db.collection('meta').doc('seeded');
  await db.runTransaction(async t=>{
    if((await t.get(flag)).exists)return;
    for(const [id,d] of Object.entries(old.depts||DEPTS))t.set(db.collection('depts').doc(id),d);
    for(const [id,e] of Object.entries(old.emp||{}))t.set(db.collection('emp').doc(id),e);
    t.set(flag,{at:Date.now()});
  });
}
// Firebase يحتاج بريداً، فنكمل الاسم تلقائياً
const NAMES={'اداره':'idara'};
const toEmail=n=>{n=NAMES[norm(n)]||n.trim().toLowerCase();return n.includes('@')?n:n+'@kalimat-hr.com'};
const SKEL='<span class="skel" role="img" aria-label="جارٍ تحميل البيانات"><i></i><i></i><i></i><i></i><i></i><i></i><i></i></span>';
function fail(e){
  const m=e.code==='permission-denied'?'لا تملك صلاحية الوصول. تأكد من قواعد Firestore.':'تعذّر تحميل البيانات. تحقق من الاتصال وأعد فتح الصفحة.';
  $('#msg').textContent=$('#lsub').textContent=m;
  if(user)auth.signOut().then(()=>$('#lerr').textContent=m);
}
function start(){
  auth.onAuthStateChanged(async u=>{
    stops.forEach(s=>s());stops=[];user=u;ready=false;data.emp={};data.depts={};data.pins={};data.requests={};data.leaves={};data.ann={};cur=null;
    $('#app').innerHTML='';$('#msg').innerHTML=SKEL;armed='';view='emp';gate();
    if(u){try{await seed()}catch(e){return fail(e)}}
    if(user!==u)return;
    const got=new Set();
    stops=['emp','depts'].map(c=>db.collection(c).onSnapshot(q=>{
      data[c]={};q.docs.forEach(d=>data[c][d.id]=d.data());got.add(c);
      if(got.size===2){const first=!ready;ready=true;
        // لا نعيد الرسم أثناء الكتابة
        if(first||!document.activeElement.matches('#app input,#app select,#app textarea'))render()}
    },fail));
    // حالة الطلبات يقرؤها الجميع، وخطؤها لا يعطّل الموقع
    stops.push(db.collection('leaves').onSnapshot(q=>{
      data.leaves={};q.docs.forEach(d=>data.leaves[d.id]=d.data());
      if(ready&&!document.activeElement.matches('#app input,#app select,#app textarea'))render();
    },()=>$('#msg').textContent='تعذّر تحميل طلبات الإجازة. حدّث قواعد Firestore.'));
    stops.push(db.collection('ann').onSnapshot(q=>{
      data.ann={};q.docs.forEach(d=>data.ann[d.id]=d.data());
      if(ready&&!document.activeElement.matches('#app input,#app select,#app textarea'))render();
    },()=>$('#msg').textContent='تعذّر تحميل الإعلانات. حدّث قواعد Firestore.'));
    if(u)for(const c of ['pins','requests'])stops.push(db.collection(c).onSnapshot(q=>{
      data[c]={};q.docs.forEach(d=>data[c][d.id]=d.data());badge();
      if(ready&&!document.activeElement.matches('#app input,#app select,#app textarea'))render();
    },()=>$('#msg').textContent='تعذّر تحميل طلبات الإجازة. حدّث قواعد Firestore.'));
  });
}
const newPin=()=>String(10000000+crypto.getRandomValues(new Uint32Array(1))[0]%90000000);
const range=r=>r.from===r.to?r.from:r.from+' إلى '+r.to;
const STATUS={pending:['wait','⏳ جارٍ مراجعة الطلب'],ok:['ok','✅ تمت الموافقة'],no:['no','❌ تم رفض الطلب']};
// عرض الإعلانات: واحد في كل مرة ويتغير كل 5 ثوانٍ
let slide=0,slideTimer;
// موضع البطاقة: الأمامية، اليمنى، اليسرى، أو مخفية خلفها
const pos=(k,n)=>{const d=(k-slide+n)%n;return d===0?'on':d===1?'next':d===n-1?'prev':'back'};
function showSlide(i){
  const items=document.querySelectorAll('.ann');if(!items.length)return;
  slide=(i+items.length)%items.length;
  items.forEach((el,k)=>el.className='ann '+pos(k,items.length));
  document.querySelectorAll('.dot').forEach((el,k)=>el.setAttribute('aria-current',k===slide));
}
function autoSlide(){
  clearInterval(slideTimer);
  // يتوقف أثناء تأكيد الحذف
  slideTimer=setInterval(()=>{if(!armed.startsWith('ann:'))showSlide(slide+1)},5000);
}
autoSlide();
function annBox(){
  const form=user?'<form id="fa" class="row"><input name="text" placeholder="اكتب خبراً أو موعد اجتماع" aria-label="نص الإعلان" maxlength="500" required><input name="when" type="datetime-local" aria-label="الموعد (اختياري)"><button class="p">نشر الإعلان</button></form>':'';
  const list=Object.entries(data.ann).sort((a,b)=>b[1].at-a[1].at);
  if(!list.length)return form;
  slide%=list.length;
  return form+`<section class="slider" aria-label="إعلانات الإدارة"><div class="stage">${list.map(([id,a],k)=>`<div class="ann ${pos(k,list.length)}" data-slide="${k}"><span aria-hidden="true">📣</span><b>${esc(a.text)}</b>${a.when?`<small>🗓️ الموعد: ${esc(a.when.replace('T',' الساعة '))}</small>`:''}${user?del('ann:'+id,'حذف'):''}</div>`).join('')}</div>${list.length>1?`<div class="ctl"><button data-step="-1" aria-label="الإعلان السابق">❯</button>${list.map((x,k)=>`<button class="dot" data-slide="${k}" aria-label="الإعلان ${k+1}" aria-current="${k===slide}"></button>`).join('')}<button data-step="1" aria-label="الإعلان التالي">❮</button></div>`:''}</section>`;
}
function badge(){
  const n=user?Object.keys(data.requests).length:0;
  $('#menu').innerHTML='☰ القائمة'+(n?`<b class="nb" aria-label="طلبات جديدة">${n}</b>`:'');
}
function dates(from,to){const l=[];for(let t=Date.parse(from);t<=Date.parse(to)&&l.length<31;t+=864e5)l.push(new Date(t).toISOString().slice(0,10));return l}
const span=(e,d)=>d.slice(0,e.period==='year'?4:7);
// الرصيد الافتراضي يومان في الشهر، وللأدمن تغييره لكل موظف
const quota=e=>e.quota??2;
const taken=(e,prefix)=>(e.notes||[]).filter(n=>kind(n)==='leave'&&n.date.startsWith(prefix)).length;
const balance=(e,d)=>`رصيد الإجازات: المتبقي ${Math.max(0,quota(e)-taken(e,span(e,d)))} من ${quota(e)} يوم (${e.period==='year'?'سنة '+d.slice(0,4):'شهر '+d.slice(0,7)})`;
// ما يراه المسؤول عند اتخاذ القرار: لكل شهر يشمله الطلب
function monthInfo(e,r){
  const want=dates(r.from,r.to);
  const info=[...new Set(want.map(d=>d.slice(0,7)))].map(m=>`<small>أخذ في شهر ${m}: <b>${taken(e,m)}</b> يوم</small>`).join('');
  const over=want.some(d=>taken(e,span(e,d))+want.filter(x=>span(e,x)===span(e,d)).length>quota(e));
  return info+(over?`<small class="bad">⚠️ الطلب يتجاوز الرصيد (${quota(e)} يوم)</small>`:'');
}
function leaveBox(e,admin){
  const code=admin?`<h2>رمز الإجازة</h2><div class="row" style="align-items:center"><b>${esc(data.pins[cur]?.pin||'لا يوجد رمز بعد')}</b><button data-pin>${data.pins[cur]?'تغيير الرمز':'إنشاء رمز'}</button></div><form id="fq" class="row"><input name="quota" type="number" min="0" max="365" value="${e.quota??''}" placeholder="الرصيد (الافتراضي يومان)" aria-label="رصيد الإجازات بالأيام"><select name="period" aria-label="مدة الرصيد"><option value="month">كل شهر</option><option value="year" ${e.period==='year'?'selected':''}>كل سنة</option></select><button class="p">حفظ الرصيد</button></form>`:'';
  const bal=`<div class="win">${admin?`أيام الإجازة المأخوذة هذا الشهر: <b>${taken(e,today().slice(0,7))}</b><br>`:''}${balance(e,today())}</div>`;
  const list=Object.entries(data.leaves).map(([id,r])=>({...r,id})).filter(r=>r.emp===cur).sort((a,b)=>b.at-a.at).slice(0,5);
  return code+bal+(list.length?'<h2>طلبات الإجازة</h2>'+list.map(r=>{const [c,t]=STATUS[r.status]||STATUS.pending;const cx=!admin&&r.status==='pending'?`<form class="row cx" data-cx="${r.id}"><input name="pin" type="password" inputmode="numeric" placeholder="رمزك السري" aria-label="رمزك السري" autocomplete="off" required><button class="bad">سحب الطلب</button></form>`:'';return `<div class="item lst ${c}"><div><b>${esc(e.name)}</b><small>إجازة ${esc(range(r))}</small></div><b>${t}</b>${admin?del('leave:'+r.id,'حذف'):''}${cx}</div>`}).join(''):'');
}
async function decide(id,ok){
  const r=data.requests[id],e=r&&data.emp[r.emp];if(!e)return;
  const add=[];
  if(ok)for(const date of dates(r.from,r.to))add.push({id:uid(),kind:'leave',good:false,text:'',pts:0,date});
  const batch=db.batch();
  if(ok)batch.set(db.collection('emp').doc(r.emp),{...e,notes:[...(e.notes||[]),...add]});
  batch.set(db.collection('leaves').doc(id),{emp:r.emp,from:r.from,to:r.to,at:r.at,status:ok?'ok':'no'});
  batch.delete(db.collection('requests').doc(id));
  try{await batch.commit()}catch(x){$('#msg').textContent='تعذّر حفظ القرار. تحقق من قواعد Firestore.';render()}
}
const notes=e=>(e.notes||[]).filter(n=>n.date.startsWith(month));
// كل موظف يبدأ الشهر من 80 درجة
const score=e=>Math.max(0,Math.min(100,notes(e).reduce((s,n)=>s+(n.good?n.pts:-n.pts),80)));
const grade=s=>s>=90?'ممتاز':s>=80?'جيد جداً':s>=70?'جيد':s>=50?'مقبول':'ضعيف';
const emps=()=>Object.entries(data.emp).sort((a,b)=>a[1].name.localeCompare(b[1].name,'ar'));
const row=([id,e])=>`<div class="item"><div class="who">${av(e)}<div><b>${esc(e.name)}</b><small>${esc(e.title)} ${esc(data.depts[e.dept]?.name||'بدون قسم')}</small><span class="bar"><i class="${lv(score(e))}" style="width:${score(e)}%"></i></span></div></div><div class="row" style="margin:0;align-items:center"><span class="score ${lv(score(e))}">${score(e)}</span><button data-open="${id}">${user?'فتح الكشف':'عرض التقييم'}</button></div></div>`;
const opts=sel=>Object.entries(data.depts).map(([id,d])=>`<option value="${id}" ${id===sel?'selected':''}>${esc(d.name)}</option>`).join('');
const del=(k,label)=>`<button class="bad" data-del="${k}">${armed===k?'اضغط مرة أخرى للتأكيد':label}</button>`;
const monthBox=()=>`<div class="row"><label>الشهر <input type="month" id="month" value="${month}"></label></div>`;

const att=e=>['absent','late','leave'].map(k=>KINDS[k]+': '+notes(e).filter(n=>kind(n)===k).length).join('، ');
function winner(label,list){
  const c=list.filter(([,e])=>notes(e).some(n=>kind(n)!=='leave'));
  const top=Math.max(...c.map(x=>score(x[1])));
  return `<div class="win"><b>${esc(label)}:</b> ${c.length?c.filter(x=>score(x[1])===top).map(x=>esc(x[1].name)).join('، ')+' ('+top+' / 100)':'لا توجد ملاحظات هذا الشهر'}</div>`;
}
// بطاقة القسم: أيقونة ولون حسب القسم، وصورة المسؤول وعدد الموظفين
const HUES=[195,265,35,150,340,220];
const ICON=[[/اكسسوار/,'🎧'],[/صال/,'🛍️'],[/حاسب|كمبيوتر|لابتوب/,'💻'],[/صيانه|تصليح/,'🛠️'],[/محاسب|مالي/,'💰'],[/مخزن|مستودع/,'📦'],[/توصيل|نقل/,'🚚'],[/تسويق|اعلام|تصميم/,'📣'],[/هاتف|موبايل/,'📱'],[/اداره/,'🗂️']];
function deptCard(id,name,list,i){
  const icon=(ICON.find(([r])=>r.test(norm(name)))||[0,'🏢'])[1];
  const boss=list.find(([,e])=>/مسؤول|مسئول|مدير|مشرف/.test(e.title||'')&&!/معاون|مساعد|نائب/.test(e.title))?.[1];
  return `<button class="dcard" style="--h:${i<0?200:HUES[i%HUES.length]}" data-view="emp" data-dep="${id}"><span class="dicon" aria-hidden="true">${icon}</span><strong>${esc(name)}</strong><span class="dboss">${boss?av(boss)+`<span><small>المسؤول</small>${esc(boss.name)}</span>`:'<small>لم يحدد مسؤول</small>'}</span><span class="dcount">👥 عدد الموظفين: ${list.length}</span></button>`;
}
// عنوان صفحة القسم بنفس لون وأيقونة بطاقته
function deptTitle(id,n){
  const i=Object.keys(data.depts).indexOf(id),name=data.depts[id]?.name||'بدون قسم';
  const icon=(ICON.find(([r])=>r.test(norm(name)))||[0,'🏢'])[1];
  return `<h2 class="dtitle" style="--h:${i<0?200:HUES[i%HUES.length]}"><span class="dicon" aria-hidden="true">${icon}</span><span>${esc(name)} (${n})</span></h2>`;
}
const winners=()=>winner('🏆 موظف الشهر',emps())+Object.entries(data.depts).map(([id,d])=>winner('الأفضل في '+d.name,emps().filter(x=>x[1].dept===id))).join('');
const report=e=>`<section class="rep ${lv(score(e))}">
<div class="rhead"><img class="replogo" src="${$('.logo img').src}" alt=""><div><h2>التقرير الشهري للموظف</h2>شهر ${esc(month)}</div></div>
<div class="rwho">${av(e)}<div class="rname"><b>${esc(e.name)}</b>قسم ${esc(data.depts[e.dept]?.name||'غير محدد')}${e.title?'، '+esc(e.title):''}</div><div class="ring"><b>${score(e)}</b>${grade(score(e))}</div></div>
<div class="tiles">${['good','bad','absent','late','leave'].map(k=>`<div><b>${notes(e).filter(n=>kind(n)===k).length}</b>${KINDS[k]}</div>`).join('')}</div>
<table><tr><th>التاريخ</th><th>النوع</th><th>الملاحظة</th></tr>${notes(e).sort((a,b)=>a.date.localeCompare(b.date)).map(n=>`<tr><td>${esc(n.date)}</td><td class="${n.good?'good':kind(n)==='leave'?'':'bad'}">${tag(n)}</td><td>${esc(n.text)}</td></tr>`).join('')||'<tr><td colspan="3">لا توجد ملاحظات في هذا الشهر</td></tr>'}</table>
<div class="sign"><div>توقيع المدير</div><div>توقيع الموظف</div></div></section>`;
const lv=n=>n>=80?'lv-g':n>=50?'lv-o':'lv-r';
const av=e=>e.photo?.startsWith('data:image/')?`<img class="av" src="${esc(e.photo)}" alt="">`:`<span class="av">${esc(e.name.charAt(0))}</span>`;
// بانر آخر ثلاث إضافات لكل الموظفين في الصفحة الرئيسية
const ICONS={good:'🌟',bad:'⚠️',absent:'🚫',late:'⏰',leave:'🌴'};
function latest(){
  // المعرّف يبدأ بوقت الإضافة، فيرتّب إضافات اليوم الواحد
  const l=emps().flatMap(([id,e])=>(e.notes||[]).map(n=>({id,e,n}))).sort((a,b)=>b.n.date.localeCompare(a.n.date)||b.n.id.localeCompare(a.n.id)).slice(0,3);
  if(!l.length)return '';
  return `<section class="news"><h2>📢 آخر الإعلانات</h2><div>${l.map(({id,e,n})=>`<button class="k-${kind(n)}" data-open="${id}"><span aria-hidden="true">${ICONS[kind(n)]}</span><span><strong>${esc(e.name)}</strong><b>${tag(n)}</b>${n.text?`<span>${esc(n.text)}</span>`:''}<small>${esc(n.date)}</small></span></button>`).join('')}</div></section>`;
}
function hero(){
  const c=emps().filter(([,e])=>notes(e).some(n=>kind(n)!=='leave'));
  if(!c.length)return '';
  const top=Math.max(...c.map(x=>score(x[1])));
  return `<div class="hero">${c.filter(x=>score(x[1])===top).map(([,e])=>`<div>${av(e)}<b>${esc(e.name)}</b></div>`).join('')}<div><b>🏆 موظف الشهر</b>${top} / 100</div></div>`;
}
// توحيد أشكال الحروف العربية حتى يجد البحث «احمد» و«أحمد»
const norm=t=>String(t).toLowerCase().replace(/[أإآ]/g,'ا').replace(/ة/g,'ه').replace(/ى/g,'ي').replace(/[\u064B-\u0652]/g,'').trim();
let q='';
const found=()=>norm(q)?emps().filter(([,e])=>norm(e.name).includes(norm(q))).map(row).join('')||'<p>لا يوجد موظف بهذا الاسم.</p>':'';
function gate(){
  if(user&&ready)loginOpen=false;
  document.body.classList.toggle('locked',loginOpen);
  $('#ltitle').textContent='أهلاً بك';
  $('#lsub').textContent=user?'جارٍ تحميل البيانات…':'دخول الإدارة';
}
function render(){
  gate();
  if(!ready)return;
  if($('#msg .skel'))$('#msg').textContent='';
  const admin=!!user;
  if(!admin&&['dep','print','req'].includes(view))view='emp';
  $('#nav').innerHTML=[['emp','الموظفون'],['rep','التقييم الشهري'],...(admin?[['dep','الأقسام'],['req',`طلبات الإجازة (${Object.keys(data.requests).length})`]]:[])].map(([k,t])=>`<button data-view="${k}" class="${view===k?'p':''}">${t}</button>`).join('')+'<button data-install>📲 تنزيل التطبيق</button>'+(admin?'<button data-logout>تسجيل الخروج</button>':'');
  let h='';const e=data.emp[cur];
  if(view==='sheet'&&e){
    const head=`<button class="back" data-view="emp" data-dep="${data.depts[e.dept]?e.dept:'none'}">→ رجوع إلى القسم</button><section class="prof ${lv(score(e))}">${av(e)}${admin?'<label class="cam">📷 تغيير الصورة<input type="file" id="photo" accept="image/*"></label>':''}<h2>${esc(e.name)}</h2><p>قسم ${esc(data.depts[e.dept]?.name||'غير محدد')}${e.title?'<br>'+esc(e.title):''}</p><div class="badge"><b>${score(e)}</b> / 100، ${grade(score(e))}</div></section>`;
    h=head+leaveBox(e,admin)+`<div class="tiles">${['good','bad','absent','late','leave'].map(k=>`<div><b>${notes(e).filter(n=>kind(n)===k).length}</b>${KINDS[k]}</div>`).join('')}</div>`+monthBox();
    if(admin)h+=`<button data-view="print" data-one="${cur}">تقرير الموظف للطباعة</button><h2>تسجيل ملاحظة</h2><form id="fn" class="row"><select name="kind" id="kind">${Object.entries(KINDS).filter(([k])=>k!=='leave').map(([k,t])=>`<option value="${k}">${t}</option>`).join('')}</select><input name="text" placeholder="ماذا حدث؟ (اختياري للحضور)"><input name="pts" type="number" min="0" max="50" value="5" aria-label="النقاط" style="flex:0;min-width:80px"><input name="date" type="date" value="${today()}" required style="flex:0"><button class="p">تسجيل</button></form>`;
    const recs=e.recs||[];
    h+='<h2>التوصيات</h2>'+(admin?'<form id="fr" class="row"><textarea name="rec" rows="3" aria-label="توصية جديدة" placeholder="اكتب توصية جديدة" required></textarea><button class="p">حفظ التوصية</button></form>':'')+([...recs].reverse().map(r=>`<div class="item"><div style="white-space:pre-wrap">${esc(r.text)}<small>${esc(r.date)}</small></div>${admin?del('rec:'+r.id,'حذف'):''}</div>`).join('')||'<p>لا توجد توصيات بعد.</p>');
    h+=`<h2>ملاحظات الشهر</h2>${notes(e).sort((a,b)=>b.date.localeCompare(a.date)).map(n=>`<div class="item"><div><b class="${n.good?'good':'bad'}">${tag(n)}</b> ${esc(n.text)}<small>${esc(n.date)}</small></div>${admin?del('note:'+n.id,'حذف'):''}</div>`).join('')||'<p>لا توجد ملاحظات في هذا الشهر.</p>'}`;
    if(admin)h+=`<h2>بيانات الموظف</h2><form id="fu" class="row"><input name="name" value="${esc(e.name)}" aria-label="اسم الموظف" required><input name="title" value="${esc(e.title)}" aria-label="الوظيفة" placeholder="الوظيفة"><button class="p">حفظ التعديل</button></form><div class="row"><select id="move"><option value="">بدون قسم</option>${opts(e.dept)}</select>${del('emp','حذف الموظف')}</div>`;
  }else if(view==='req'){
    h=Object.entries(data.requests).filter(([,r])=>data.emp[r.emp]).map(([id,r])=>`<div class="item"><div><b>${esc(data.emp[r.emp].name)}</b><small>${esc(range(r))} (${dates(r.from,r.to).length} يوم)</small>${esc(r.reason)}${monthInfo(data.emp[r.emp],r)}</div><div class="row" style="margin:0"><button class="p" data-ok="${id}">قبول</button><button class="bad" data-no="${id}">رفض</button></div></div>`).join('')||'<p>لا توجد طلبات إجازة جديدة.</p>';
  }else if(view==='rep'){
    h=monthBox()+(admin?'<button class="p" id="xl">📊 تصدير Excel</button><button data-view="print">تقارير الطباعة لجميع الموظفين</button>':'')+winners()+'<h2>الترتيب</h2>'+(emps().sort((a,b)=>score(b[1])-score(a[1])).map(x=>`<small>${grade(score(x[1]))}: ${notes(x[1]).filter(n=>kind(n)==='good').length} جيد، ${notes(x[1]).filter(n=>kind(n)==='bad').length} خطأ، ${att(x[1])}</small>${row(x)}`).join('')||'<p>لا يوجد موظفون بعد.</p>');
  }else if(view==='print'){
    const list=one&&data.emp[one]?[data.emp[one]]:emps().map(x=>x[1]);
    h=`<div class="noprint"><button class="back" ${one&&data.emp[one]?`data-open="${one}"`:'data-view="rep"'}>→ رجوع</button>${monthBox()}${window.claude?'<p>للطباعة أو الحفظ PDF: من قائمة الصفحة اختر Export ثم PDF.</p>':'<button class="p" id="print">طباعة / حفظ PDF</button>'}</div>`+(list.map(report).join('')||'<p>لا يوجد موظفون بعد.</p>');
  }else if(view==='dep'){
    h=`<form id="fd" class="row"><input name="name" placeholder="اسم القسم، مثل: المحاسبة" required><button class="p">إضافة قسم</button></form>`+Object.entries(data.depts).map(([id,d])=>`<div class="item"><b>${esc(d.name)}</b>${del('dep:'+id,'حذف القسم')}</div>`).join('');
  }else{
    view='emp';
    if(dep&&!data.depts[dep]&&dep!=='none')dep=null;
    if(!dep){
      const card=deptCard;
      const rest=emps().filter(([,e])=>!data.depts[e.dept]).length;
      h=`<input type="search" id="q" placeholder="🔍 ابحث عن موظف بالاسم" aria-label="ابحث عن موظف" value="${esc(q)}"><div id="found">${found()}</div>`+latest()+hero()+`<div class="depts">${Object.entries(data.depts).map(([id,d],i)=>card(id,d.name,emps().filter(x=>x[1].dept===id),i)).join('')+(rest?card('none','بدون قسم',emps().filter(([,e])=>!data.depts[e.dept]),-1):'')}</div>`;
    }else{
    h=`<button data-view="emp">رجوع إلى الأقسام</button>`+(!admin?'':`<form id="fe" class="row"><input name="name" placeholder="اسم الموظف" required><input name="title" placeholder="الوظيفة"><select name="dept"><option value="">بدون قسم</option>${opts(dep)}</select><button class="p">إضافة موظف</button></form>`);
    const list=emps().filter(([,e])=>dep==='none'?!data.depts[e.dept]:e.dept===dep);
    // المسؤول أولاً، ثم المعاون، ثم باقي الموظفين حسب الاسم
    const rank=([,e])=>!/مسؤول|مسئول|مدير|مشرف/.test(e.title||'')?2:/معاون|مساعد|نائب/.test(e.title)?1:0;
    const boss=list.filter(x=>rank(x)===0),others=list.filter(x=>rank(x)>0).sort((a,b)=>rank(a)-rank(b));
    h+=deptTitle(dep,list.length)
      +(boss.length?`<h3 class="grp">👑 مسؤول القسم</h3>`+boss.map(x=>`<div class="boss">${row(x)}</div>`).join(''):'')
      +(boss.length&&others.length?'<h3 class="grp">👥 الموظفون</h3>':'')
      +others.map(row).join('')+(list.length?'':'<p>لا يوجد موظفون في هذا القسم بعد.</p>');
    }
  }
  if(view!=='sheet'&&view!=='print'){const l=emps(),avg=l.length?Math.round(l.reduce((t,x)=>t+score(x[1]),0)/l.length):'–';
    h=`<div class="stats"><div><b>${l.length}</b>موظف</div><div><b>${Object.keys(data.depts).length}</b>قسم</div><div><b>${avg}</b>متوسط التقييم</div></div>`+h}
  if(view==='emp'&&!dep)h=annBox()+h;
  $('#app').innerHTML=h;
  badge();
  $('#leaveBtn').hidden=admin||view!=='sheet'||!data.emp[cur];
}
// تصدير Excel: الملخص، كل الموظفين، ورقة لكل قسم، تقرير لكل موظف، ثم السجل الكامل
async function exportXl(){
  if(!window.ExcelJS){$('#msg').textContent='تعذّر تحميل أداة Excel. تحقق من الاتصال وحدّث الصفحة.';return}
  const wb=new ExcelJS.Workbook(),used=new Set();
  const C={dark:'FF07313F',teal:'FF0B8582',blue:'FF2FB8E0',pale:'FFEAF7FD',white:'FFFFFFFF',line:'FFCBE7F3',muted:'FF4F707D',g:'FF1C8C4A',o:'FFD97706',r:'FFD32F2F'};
  const fill=c=>({type:'pattern',pattern:'solid',fgColor:{argb:c}});
  const edge={style:'thin',color:{argb:C.line}},border={top:edge,left:edge,bottom:edge,right:edge};
  const color=s=>s>=80?C.g:s>=50?C.o:C.r;
  const fx=(formula,result)=>({formula,result});
  const val=v=>v&&typeof v==='object'&&'result' in v?v.result:v;
  const col=n=>String.fromCharCode(64+n);
  const sheetName=name=>{const base=String(name).replace(/[\\\/?*\[\]:']/g,' ').trim().slice(0,27)||'ورقة';let n=base,i=2;while(used.has(n.toLowerCase()))n=base+' '+i++;used.add(n.toLowerCase());return n};
  const link=(c,sheet,text)=>{c.value={text,hyperlink:`#'${sheet}'!A1`};c.font={name:'Arial',bold:true,underline:true,color:{argb:C.teal}}};
  function paint(c,v,o={}){
    c.value=v;c.border=border;
    c.alignment={horizontal:o.align||'center',vertical:'middle',wrapText:true,readingOrder:'rtl'};
    c.font={name:'Arial',size:o.size||11,bold:!!o.bold,color:{argb:o.fg||C.dark}};
    if(o.bg)c.fill=fill(o.bg);
  }
  function merged(ws,r,from,to,v,o,height){
    ws.mergeCells(r,from,r,to);paint(ws.getCell(r,from),v,o);
    if(height)ws.getRow(r).height=height;
  }
  function page(name,widths,title,sub,tab){
    const ws=wb.addWorksheet(name,{properties:{tabColor:{argb:tab||C.blue}},views:[{rightToLeft:true,showGridLines:false}],pageSetup:{paperSize:9,orientation:'landscape',fitToPage:true,fitToWidth:1,fitToHeight:0,horizontalCentered:true,margins:{left:.3,right:.3,top:.4,bottom:.4,header:0,footer:0}}});
    ws.columns=widths.map(width=>({width}));
    merged(ws,1,1,widths.length,title,{size:20,bold:true,fg:C.white,bg:C.teal},42);
    merged(ws,2,1,widths.length,sub,{size:12,bold:true,bg:'FFA8E0F8'},24);
    return ws;
  }
  const section=(ws,r,text,n)=>merged(ws,r,1,n,text,{size:13,bold:true,fg:C.white,bg:C.dark,align:'right'},26);
  // يعيد رقم الصف التالي بعد الجدول
  function table(ws,r,heads,rows,empty){
    heads.forEach((h,j)=>paint(ws.getCell(r,j+1),h,{bold:true,fg:C.white,bg:C.blue}));
    ws.getRow(r).height=28;
    if(!rows.length){merged(ws,r+1,1,heads.length,empty||'لا توجد بيانات',{fg:C.muted},24);return r+2}
    rows.forEach((values,i)=>{
      values.forEach((v,j)=>paint(ws.getCell(r+1+i,j+1),v,{bg:i%2?C.pale:C.white}));
      const long=Math.max(...values.map((v,j)=>Math.ceil(String(val(v)??'').length/((ws.getColumn(j+1).width||12)*1.1))||1));
      ws.getRow(r+1+i).height=Math.max(23,long*17);
    });
    return r+1+rows.length;
  }
  const badge=(c,score)=>{c.fill=fill(color(score));c.font={name:'Arial',bold:true,color:{argb:C.white}}};

  const allNotes=e=>[...(e.notes||[])].sort((a,b)=>a.date.localeCompare(b.date));
  const points=n=>(n.good?1:-1)*(Number(n.pts)||0);
  const count=(list,k)=>list.filter(n=>kind(n)===k).length;
  const calc=list=>Math.max(0,Math.min(100,list.reduce((s,n)=>s+points(n),80)));
  const status={pending:'قيد المراجعة',ok:'تمت الموافقة',no:'مرفوض'};
  const groups=Object.entries(data.depts).map(([id,d])=>({name:d.name,list:emps().filter(x=>x[1].dept===id)}));
  const rest=emps().filter(x=>!data.depts[x[1].dept]);
  if(rest.length)groups.push({name:'بدون قسم',list:rest});
  let no=0;
  const people=groups.flatMap(g=>[...g.list].sort((a,b)=>score(b[1])-score(a[1])).map(([id,e])=>({id,e,dept:g.name,no:++no})));
  const kinds=Object.keys(KINDS),labels=Object.values(KINDS);

  // أسماء الأوراق تُحجز مسبقاً حتى تعمل الروابط والمعادلات
  const SUM=sheetName('الملخص'),ALL=sheetName('كل الموظفين'),LOG=sheetName('السجل الكامل');
  groups.forEach(g=>g.sheet=sheetName(g.name));
  people.forEach(p=>p.sheet=sheetName(p.no+'- '+p.e.name));

  const sum=page(SUM,[26,18,18,18,40],'كلمات المصطفى','التقرير الشامل للتقييم، شهر '+month,C.teal);
  const all=page(ALL,[6,24,18,18,11,9,9,9,9,11,12,14],'جميع الموظفين','تقييم شهر '+month,C.teal);
  const depts=groups.map(g=>page(g.sheet,[6,26,20,11,9,9,9,9,11,12],'قسم '+g.name,'تقييم شهر '+month));
  const reports=people.map(p=>page(p.sheet,[16,18,14,14,42],p.e.name,'تقرير الموظف التفصيلي، شهر '+month,C.o));

  // السجل الكامل: كل الملاحظات لكل الأشهر، وتعتمد عليه المعادلات
  const log=page(LOG,[8,20,24,14,12,14,10,60],'السجل الكامل','جميع الملاحظات لكل الأشهر',C.muted);
  const entries=people.flatMap(p=>allNotes(p.e).map(n=>[p.no,p.dept,p.e.name,n.date,n.date.slice(0,7),KINDS[kind(n)],points(n),n.text||'']));
  const end=table(log,4,['رقم','القسم','الموظف','التاريخ','الشهر','النوع','النقاط','الملاحظة'],entries,'لا توجد ملاحظات')-1;
  log.views=[{rightToLeft:true,showGridLines:false,state:'frozen',ySplit:4}];
  if(entries.length)log.autoFilter={from:'A4',to:'H'+end};
  const ref=c=>`'${LOG}'!$${c}$5:$${c}$${Math.max(5,end)}`;

  const allRows=people.map((p,i)=>{
    const r=5+i,list=notes(p.e),s=score(p.e),crit=`${ref('A')},${p.no},${ref('E')},"${month}"`;
    const left=Math.max(0,quota(p.e)-taken(p.e,span(p.e,month+'-01')));
    return [p.no,p.e.name,p.dept,p.e.title||'',
      ...kinds.map(k=>fx(`COUNTIFS(${crit},${ref('F')},"${KINDS[k]}")`,count(list,k))),
      fx(`MAX(0,MIN(100,80+SUMIFS(${ref('G')},${crit})))`,s),
      fx(`IF(J${r}>=90,"ممتاز",IF(J${r}>=80,"جيد جداً",IF(J${r}>=70,"جيد",IF(J${r}>=50,"مقبول","ضعيف"))))`,grade(s)),
      left];
  });
  table(all,4,['ت','الموظف','القسم','الوظيفة',...labels,'التقييم','التقدير','رصيد الإجازة المتبقي'],allRows,'لا يوجد موظفون');
  people.forEach((p,i)=>{link(all.getCell(5+i,2),p.sheet,p.e.name);badge(all.getCell(5+i,10),score(p.e))});
  all.views=[{rightToLeft:true,showGridLines:false,state:'frozen',ySplit:4,xSplit:2}];
  if(people.length)all.autoFilter={from:'A4',to:'L'+(4+people.length)};
  const from=(p,c)=>`'${ALL}'!${c}${4+p.no}`;

  // لوحة الملخص
  const last=Math.max(5,4+people.length),range=c=>`'${ALL}'!$${c}$5:$${c}$${last}`;
  const avg=people.length?people.reduce((t,p)=>t+score(p.e),0)/people.length:0;
  ['عدد الأقسام','عدد الموظفين','متوسط التقييم','مجموع الغياب'].forEach((t,j)=>paint(sum.getCell(4,j+1),t,{fg:C.muted,bg:C.pale,bold:true}));
  [Object.keys(data.depts).length,fx(`COUNTA(${range('B')})`,people.length),
   fx(`IFERROR(ROUND(AVERAGE(${range('J')}),0),0)`,Math.round(avg)),fx(`SUM(${range('G')})`,people.reduce((t,p)=>t+count(notes(p.e),'absent'),0))]
    .forEach((v,j)=>paint(sum.getCell(5,j+1),v,{size:24,bold:true,fg:C.teal,bg:C.pale}));
  sum.getRow(5).height=44;
  const active=people.filter(p=>notes(p.e).some(n=>kind(n)!=='leave'));
  const best=list=>{const c=list.filter(p=>active.includes(p)),top=Math.max(...c.map(p=>score(p.e)));return c.length?c.filter(p=>score(p.e)===top).map(p=>p.e.name).join('، '):'–'};
  merged(sum,6,1,5,'🏆 موظف الشهر: '+best(people),{size:15,bold:true,bg:'FFFFF2C2'},34);
  section(sum,8,'الأقسام (اضغط على اسم القسم لفتحه)',5);
  table(sum,9,['القسم','عدد الموظفين','متوسط التقييم','إجمالي الأخطاء','الأفضل'],groups.map((g,i)=>{
    const mine=people.filter(p=>p.dept===g.name),crit=`${range('C')},A${10+i}`;
    return [g.name,fx(`COUNTIF(${crit})`,mine.length),
      fx(`IFERROR(ROUND(AVERAGEIF(${crit},${range('J')}),0),"–")`,mine.length?Math.round(mine.reduce((t,p)=>t+score(p.e),0)/mine.length):"–"),
      fx(`SUMIF(${crit},${range('F')})`,mine.reduce((t,p)=>t+count(notes(p.e),'bad'),0)),best(mine)];
  }),'لا توجد أقسام');
  groups.forEach((g,i)=>link(sum.getCell(10+i,1),g.sheet,g.name));

  groups.forEach((g,gi)=>{
    const ws=depts[gi],mine=people.filter(p=>p.dept===g.name);
    table(ws,4,['ت','الموظف','الوظيفة',...labels,'التقييم','التقدير'],mine.map((p,i)=>[i+1,p.e.name,p.e.title||'',
      ...['E','F','G','H','I','J','K'].map((c,j)=>fx(from(p,c),j<5?count(notes(p.e),kinds[j]):j===5?score(p.e):grade(score(p.e))))]),'لا يوجد موظفون في هذا القسم');
    mine.forEach((p,i)=>{link(ws.getCell(5+i,2),p.sheet,p.e.name);badge(ws.getCell(5+i,9),score(p.e))});
  });

  people.forEach((p,i)=>{
    const ws=reports[i],e=p.e,s=score(e),list=notes(e);
    link(ws.getCell('A3'),SUM,'→ الملخص');
    [['القسم',p.dept],['الوظيفة',e.title||'–'],['رصيد الإجازة',quota(e)+' يوم / '+(e.period==='year'?'سنة':'شهر')]].forEach(([k,v],j)=>{
      paint(ws.getCell(4+j,1),k,{bold:true,bg:C.pale});merged(ws,4+j,2,4,v,{},26);
    });
    ws.mergeCells('E4:E6');
    if(e.photo?.startsWith('data:image/')){
      const type=e.photo.slice(11,e.photo.indexOf(';'));
      if(['png','jpeg','gif'].includes(type))ws.addImage(wb.addImage({base64:e.photo,extension:type}),{tl:{col:4.35,row:3.05},ext:{width:92,height:92}});
    }
    labels.forEach((t,j)=>paint(ws.getCell(8,j+1),t,{bold:true,fg:C.muted,bg:C.pale}));
    kinds.forEach((k,j)=>paint(ws.getCell(9,j+1),fx(from(p,col(5+j)),count(list,k)),{size:20,bold:true,fg:C.teal,bg:C.pale}));
    ws.getRow(9).height=38;
    paint(ws.getCell(10,1),'التقييم النهائي',{bold:true,bg:C.pale});
    merged(ws,10,2,3,fx(from(p,'J'),s),{size:22,bold:true,fg:C.white,bg:color(s)},40);
    merged(ws,10,4,5,fx(from(p,'K'),grade(s)),{size:16,bold:true,fg:C.white,bg:color(s)});

    let r=12;
    // دمج الأعمدة الأخيرة ليأخذ النص عرضاً كافياً
    const block=(title,heads,rows,empty)=>{
      section(ws,r,title,5);
      const start=r+1;r=table(ws,start,heads,rows,empty)+1;
    };
    block('ملاحظات شهر '+month,['التاريخ','النوع','النقاط','اليوم','الملاحظة'],
      list.slice().sort((a,b)=>a.date.localeCompare(b.date)).map(n=>[n.date,KINDS[kind(n)],points(n),new Date(n.date+'T12:00').toLocaleDateString('ar-IQ',{weekday:'long'}),n.text||'–']),'لا توجد ملاحظات في هذا الشهر');
    const months=[...new Set(allNotes(e).map(n=>n.date.slice(0,7)))].sort().reverse();
    block('التقييم عبر الأشهر',['الشهر','التقييم','التقدير','عدد الغياب','ملخص الشهر'],months.map(m=>{
      const l=allNotes(e).filter(n=>n.date.startsWith(m));
      return [m,calc(l),grade(calc(l)),count(l,'absent'),kinds.map(k=>KINDS[k]+': '+count(l,k)).join('، ')];
    }),'لا يوجد سجل بعد');
    const leaves=Object.entries(data.leaves).filter(([,l])=>l.emp===p.id).sort((a,b)=>b[1].from.localeCompare(a[1].from));
    block('طلبات الإجازة',['من','إلى','عدد الأيام','الحالة','السبب'],leaves.map(([id,l])=>[l.from,l.to,dates(l.from,l.to).length,status[l.status]||status.pending,data.requests[id]?.reason||'–']),'لا توجد طلبات إجازة');
    section(ws,r++,'التوصيات',5);
    const recs=e.recs||[];
    if(!recs.length)merged(ws,r++,1,5,'لا توجد توصيات بعد',{fg:C.muted},24);
    [...recs].reverse().forEach(x=>{
      paint(ws.getCell(r,1),x.date,{bold:true,bg:C.pale});
      merged(ws,r++,2,5,x.text,{align:'right'},Math.max(26,(Math.ceil(x.text.length/85)+x.text.split('\n').length-1)*17));
    });
    r+=2;
    merged(ws,r,1,2,'توقيع المدير: ________________',{},36);
    merged(ws,r,4,5,'توقيع الموظف: ________________',{});
    ws.pageSetup.orientation='portrait';
  });

  const url=URL.createObjectURL(new Blob([await wb.xlsx.writeBuffer()],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
  const a=document.createElement('a');a.href=url;a.download='تقرير-شامل-'+month+'.xlsx';document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function showPass(on){
  $('#fl [name=pass]').type=on?'text':'password';
  const b=$('#eye');b.textContent=on?'🙈':'👁️';b.setAttribute('aria-pressed',on);b.setAttribute('aria-label',on?'إخفاء كلمة المرور':'إظهار كلمة المرور');
}
document.addEventListener('click',ev=>{
  if(ev.target.closest('[data-install]')){$('#nav').classList.remove('open');return installCard(true)}
  const sl=ev.target.closest('[data-slide],[data-step]');
  if(sl&&!ev.target.closest('[data-del]')){showSlide(sl.dataset.step?slide+ +sl.dataset.step:+sl.dataset.slide);return autoSlide()}
  if(ev.target.closest('#leaveBtn')){
    const f=$('#lr');f.reset();$('#lmsg').textContent='';
    $('#names').innerHTML=emps().map(([,e])=>`<option value="${esc(e.name)}">`).join('');
    // الاسم هو صاحب الصفحة ولا يمكن تغييره
    f.elements.who.value=data.emp[cur].name;
    f.elements.from.min=f.elements.to.min=today();$('#lbal').textContent=balance(data.emp[cur],today());
   return $('#leaveDlg').showModal();
  }
  if(ev.target.closest('#lx'))return $('#leaveDlg').close();
  if(ev.target.closest('#lclose')){loginOpen=false;$('#fl').reset();showPass(false);$('#lerr').textContent='';return gate()}
  if(ev.target.closest('#eye'))return showPass($('#fl [name=pass]').type==='password');
  if(ev.target.closest('[data-logout]')){view='emp';dep=null;q='';return auth.signOut()}
  if(ev.target.closest('#menu'))return $('#nav').classList.add('open');
  // أي ضغطة على زر في القائمة أو خارجها تغلقها
  if(ev.target.id!=='nav')$('#nav').classList.remove('open');
  if(ev.target.id==='xl')return exportXl();
  if(ev.target.id==='print')return window.print();
  const d=ev.target.closest('[data-ok],[data-no]');
  if(d){d.disabled=true;return decide(d.dataset.ok||d.dataset.no,!!d.dataset.ok)}
  if(ev.target.closest('[data-pin]'))return save('pins',cur,{pin:newPin()});
  const b=ev.target.closest('button[data-view],button[data-open],button[data-del]');if(!b)return;
  const {view:v,open,del:k}=b.dataset;
  if(v){view=v;armed='';if(v==='emp')dep=b.dataset.dep??null;one=b.dataset.one||''}
  else if(open){view='sheet';cur=open;armed=''}
  else if(armed!==k){armed=k}
  else{
    armed='';const [t,id]=k.split(':');
    if(t==='leave'){const batch=db.batch();batch.delete(db.collection('leaves').doc(id));batch.delete(db.collection('requests').doc(id));return batch.commit().then(()=>render(),()=>{$('#msg').textContent='تعذّر الحذف. تحقق من الاتصال وقواعد Firestore.'})}
    if(t==='ann')return save('ann',id,null);
    if(t==='dep')return save('depts',id,null);
    if(t==='emp'){view='emp';if(data.pins[cur])save('pins',cur,null);return save('emp',cur,null)}
    const e=data.emp[cur];if(t==='rec')return save('emp',cur,{...e,recs:e.recs.filter(r=>r.id!==id)});return save('emp',cur,{...e,notes:e.notes.filter(n=>n.id!==id)});
  }
  render();
});
document.addEventListener('submit',async ev=>{
  ev.preventDefault();const f=ev.target,v=Object.fromEntries(new FormData(f));
  if(f.id==='fl'){
    $('#lerr').textContent='';
    try{await auth.signInWithEmailAndPassword(toEmail(v.email),v.pass);f.reset();showPass(false)}
    catch(e){$('#lerr').textContent=e.code==='auth/network-request-failed'?'لا يوجد اتصال بالإنترنت.':e.code==='auth/too-many-requests'?'محاولات كثيرة. انتظر قليلاً ثم حاول.':'خطأ في اسم المستخدم أو الرمز.'}
    return;
  }
  document.activeElement.blur();
  if(f.id==='lr'){
    const say=m=>$('#lmsg').textContent=m,days=(Date.parse(v.to)-Date.parse(v.from))/864e5;
    const hit=emps().filter(([,e])=>norm(e.name)===norm(v.who));
    if(!hit.length)return say('لم نجد هذا الاسم. اختره من القائمة.');
    if(!(days>=0&&days<31))return say('تأكد من التاريخين. أقصى مدة 31 يوماً.');
    say('جارٍ الإرسال…');
    const id=hit[0][0],ref=db.collection('requests').doc(),at=Date.now(),batch=db.batch();
    batch.set(ref,{emp:id,pin:v.pin.trim(),from:v.from,to:v.to,reason:v.reason.trim(),at});
    batch.set(db.collection('leaves').doc(ref.id),{emp:id,from:v.from,to:v.to,at,status:'pending'});
    try{await batch.commit();$('#leaveDlg').close();view='sheet';cur=id;render();scrollTo(0,0)}
    catch(e){say(e.code==='permission-denied'?'الرمز غير صحيح. اطلب رمزك من الإدارة.':'تعذّر الإرسال. تحقق من الاتصال.')}
    return;
  }
  if(f.dataset.cx){
    const id=f.dataset.cx,batch=db.batch(),say=m=>{$('#msg').textContent=m;scrollTo(0,0)};
    batch.set(db.collection('cancels').doc(id),{pin:v.pin.trim()});
    batch.delete(db.collection('requests').doc(id));batch.delete(db.collection('leaves').doc(id));
    try{await batch.commit();say('تم سحب الطلب.')}
    catch(e){say(e.code==='permission-denied'?'الرمز غير صحيح، أو صدر القرار على الطلب.':'تعذّر السحب. تحقق من الاتصال.')}
    return;
  }
  if(f.id==='fq'){const n=v.quota===''?null:Math.max(0,Math.min(365,Math.floor(+v.quota)));save('emp',cur,{...data.emp[cur],quota:n,period:v.period}).then(ok=>{if(ok)$('#msg').textContent='تم حفظ الرصيد.'})}
  if(f.id==='fa'&&v.text.trim())save('ann',uid(),{text:v.text.trim(),when:v.when,at:Date.now()});
  if(f.id==='fe')save('emp',uid(),{name:v.name.trim(),title:v.title.trim(),dept:v.dept,notes:[]});
  if(f.id==='fu'&&v.name.trim())save('emp',cur,{...data.emp[cur],name:v.name.trim(),title:v.title.trim()}).then(ok=>{if(ok)$('#msg').textContent='تم حفظ التعديل.'});
  if(f.id==='fr'&&v.rec.trim()){const e=data.emp[cur];save('emp',cur,{...e,recs:[...(e.recs||[]),{id:uid(),text:v.rec.trim(),date:today()}]}).then(ok=>{if(ok)$('#msg').textContent='تم حفظ التوصية.'})}
  if(f.id==='fd')save('depts',uid(),{name:v.name.trim()});
  if(f.id==='fn'){const e=data.emp[cur];month=v.date.slice(0,7);
    save('emp',cur,{...e,notes:[...(e.notes||[]),{id:uid(),kind:v.kind,good:v.kind==='good',text:v.text.trim(),pts:v.kind==='leave'?0:Math.max(0,Math.min(50,+v.pts||0)),date:v.date}]})}
});
document.addEventListener('input',ev=>{
  if(ev.target.id==='q'){q=ev.target.value;$('#found').innerHTML=found()}
});
document.addEventListener('change',ev=>{
  const t=ev.target;
  if(t.id==='month'&&t.value){month=t.value;render()}
  if(t.id==='photo'&&t.files[0]){
    const id=cur,img=new Image(),url=URL.createObjectURL(t.files[0]);
    img.onload=()=>{const c=document.createElement('canvas'),m=Math.min(img.width,img.height);c.width=c.height=360;
      c.getContext('2d').drawImage(img,(img.width-m)/2,(img.height-m)/2,m,m,0,0,360,360);URL.revokeObjectURL(url);
      save('emp',id,{...data.emp[id],photo:c.toDataURL('image/jpeg',.8)})};
    img.onerror=()=>$('#msg').textContent='تعذّرت قراءة الصورة. جرّب ملف JPG أو PNG.';
    img.src=url;
  }
  if(t.name==='from'&&t.form.id==='lr'&&t.value&&data.emp[cur])$('#lbal').textContent=balance(data.emp[cur],t.value);
  if(t.id==='kind')t.form.pts.value=DEF[t.value];
  if(t.id==='move')save('emp',cur,{...data.emp[cur],dept:t.value});
});
// الدخول السري: المستمع على الشعار مباشرة حتى يعمل على الهاتف
$('header .logo').addEventListener('click',()=>{
  clearTimeout(tapTimer);tapTimer=setTimeout(()=>taps=0,3000);
  if(++taps>=6){taps=0;if(!user){loginOpen=true;gate();scrollTo(0,0)}}
});
$('#llogo').src=$('.logo img').src;
start();
// نافذة تنزيل التطبيق: تظهر 5 ثوانٍ عند دخول الموقع
let installEvent=null;
addEventListener('beforeinstallprompt',e=>{e.preventDefault();installEvent=e});
function installCard(manual){
  const installed=matchMedia('(display-mode:standalone)').matches||navigator.standalone;
  if(installed||(user&&!manual))return;
  document.querySelector('#inst')?.remove();
  const phone=/android|iphone|ipad|ipod/i.test(navigator.userAgent);
  const ios=/iphone|ipad|ipod/i.test(navigator.userAgent);
  const box=document.createElement('aside');
  box.id='inst';box.setAttribute('aria-label','تنزيل التطبيق');
  box.innerHTML=`<button id="ix" aria-label="إغلاق">✕</button><img src="icon-192.png" alt=""><h2>نزّل تطبيق كلمات المصطفى</h2><p>افتح تقييمك بضغطة واحدة من ${phone?'شاشة هاتفك':'سطح المكتب'}</p><button class="p" id="igo">📲 تنزيل التطبيق</button><p id="ihelp" role="status"></p><i></i>`;
  document.body.append(box);
  let timer=manual?0:setTimeout(()=>box.remove(),5000);
  if(manual)box.classList.add('stay');
  box.querySelector('#ix').onclick=()=>box.remove();
  box.querySelector('#igo').onclick=async()=>{
    clearTimeout(timer);box.classList.add('stay');
    if(installEvent){installEvent.prompt();await installEvent.userChoice;installEvent=null;return box.remove()}
    box.querySelector('#ihelp').textContent=ios?'في Safari: اضغط زر المشاركة ثم «إضافة إلى الشاشة الرئيسية».':phone?'من قائمة المتصفح ⋮ اختر «إضافة إلى الشاشة الرئيسية» أو «تثبيت التطبيق».':'في Chrome أو Edge: اضغط أيقونة التثبيت في شريط العنوان. في Safari على Mac: قائمة File ثم Add to Dock.';
  };
}
// ننتظر ظهور الأقسام أولاً
const waitReady=setInterval(()=>{if(ready){clearInterval(waitReady);installCard()}},300);

// انتقال ناعم: بطاقة القسم تكبر لتصبح عنوان الصفحة، وتعود عند الرجوع
let morphing=false;
document.addEventListener('click',ev=>{
  const b=ev.target.closest('#app [data-view="emp"]');
  if(morphing||!b||!document.startViewTransition||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  const open=b.classList.contains('dcard'),title=document.querySelector('.dtitle');
  if(!open&&(!title||b.dataset.dep))return;
  ev.stopPropagation();ev.preventDefault();
  const from=open?b:title,prev=dep;
  from.style.viewTransitionName='dept';
  document.startViewTransition(()=>{
    morphing=true;b.click();morphing=false;
    const to=open?document.querySelector('.dtitle'):document.querySelector(`.dcard[data-dep="${prev}"]`);
    if(to){to.style.viewTransitionName='dept';to.scrollIntoView({block:'nearest'})}
  }).finished.finally(()=>document.querySelectorAll('.dcard,.dtitle').forEach(el=>el.style.viewTransitionName=''));
},true);