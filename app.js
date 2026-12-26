const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,6);
const today=()=>{const d=new Date();return new Date(d-d.getTimezoneOffset()*6e4).toISOString().slice(0,10)};
const data={emp:{},depts:{}};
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
function fail(e){
  const m=e.code==='permission-denied'?'لا تملك صلاحية الوصول. تأكد من قواعد Firestore.':'تعذّر تحميل البيانات. تحقق من الاتصال وأعد فتح الصفحة.';
  $('#msg').textContent=$('#lsub').textContent=m;
  if(user)auth.signOut().then(()=>$('#lerr').textContent=m);
}
function start(){
  auth.onAuthStateChanged(async u=>{
    stops.forEach(s=>s());stops=[];user=u;ready=false;data.emp={};data.depts={};cur=null;
    $('#app').innerHTML='';$('#msg').textContent='';armed='';view='emp';gate();
    if(u){try{await seed()}catch(e){return fail(e)}}
    if(user!==u)return;
    const got=new Set();
    stops=['emp','depts'].map(c=>db.collection(c).onSnapshot(q=>{
      data[c]={};q.docs.forEach(d=>data[c][d.id]=d.data());got.add(c);
      if(got.size===2){const first=!ready;ready=true;
        // لا نعيد الرسم أثناء الكتابة
        if(first||!document.activeElement.matches('#app input,#app select,#app textarea'))render()}
    },fail));
  });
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
try{const t=localStorage.getItem('km-theme');if(t)document.documentElement.dataset.theme=t}catch(e){}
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
  const admin=!!user;
  if(!admin&&(view==='dep'||view==='print'))view='emp';
  $('#nav').innerHTML=[['emp','الموظفون'],['rep','التقييم الشهري'],...(admin?[['dep','الأقسام']]:[])].map(([k,t])=>`<button data-view="${k}" class="${view===k?'p':''}">${t}</button>`).join('')+(admin?'<button data-logout>تسجيل الخروج</button>':'');
  let h='';const e=data.emp[cur];
  if(view==='sheet'&&e){
    const head=`<button class="back" data-view="emp" data-dep="${data.depts[e.dept]?e.dept:'none'}">→ رجوع إلى القسم</button><section class="prof ${lv(score(e))}">${av(e)}${admin?'<label class="cam">📷 تغيير الصورة<input type="file" id="photo" accept="image/*"></label>':''}<h2>${esc(e.name)}</h2><p>قسم ${esc(data.depts[e.dept]?.name||'غير محدد')}${e.title?'<br>'+esc(e.title):''}</p><div class="badge"><b>${score(e)}</b> / 100، ${grade(score(e))}</div></section>`;
    h=head+`<div class="tiles">${['good','bad','absent','late','leave'].map(k=>`<div><b>${notes(e).filter(n=>kind(n)===k).length}</b>${KINDS[k]}</div>`).join('')}</div>`+monthBox();
    if(admin)h+=`<button data-view="print" data-one="${cur}">تقرير الموظف للطباعة</button><h2>تسجيل ملاحظة</h2><form id="fn" class="row"><select name="kind" id="kind">${Object.entries(KINDS).map(([k,t])=>`<option value="${k}">${t}</option>`).join('')}</select><input name="text" placeholder="ماذا حدث؟ (اختياري للحضور)"><input name="pts" type="number" min="0" max="50" value="5" aria-label="النقاط" style="flex:0;min-width:80px"><input name="date" type="date" value="${today()}" required style="flex:0"><button class="p">تسجيل</button></form>`;
    const recs=e.recs||[];
    h+='<h2>التوصيات</h2>'+(admin?'<form id="fr" class="row"><textarea name="rec" rows="3" aria-label="توصية جديدة" placeholder="اكتب توصية جديدة" required></textarea><button class="p">حفظ التوصية</button></form>':'')+([...recs].reverse().map(r=>`<div class="item"><div style="white-space:pre-wrap">${esc(r.text)}<small>${esc(r.date)}</small></div>${admin?del('rec:'+r.id,'حذف'):''}</div>`).join('')||'<p>لا توجد توصيات بعد.</p>');
    h+=`<h2>ملاحظات الشهر</h2>${notes(e).sort((a,b)=>b.date.localeCompare(a.date)).map(n=>`<div class="item"><div><b class="${n.good?'good':'bad'}">${tag(n)}</b> ${esc(n.text)}<small>${esc(n.date)}</small></div>${admin?del('note:'+n.id,'حذف'):''}</div>`).join('')||'<p>لا توجد ملاحظات في هذا الشهر.</p>'}`;
    if(admin)h+=`<h2>بيانات الموظف</h2><form id="fu" class="row"><input name="name" value="${esc(e.name)}" aria-label="اسم الموظف" required><input name="title" value="${esc(e.title)}" aria-label="الوظيفة" placeholder="الوظيفة"><button class="p">حفظ التعديل</button></form><div class="row"><select id="move"><option value="">بدون قسم</option>${opts(e.dept)}</select>${del('emp','حذف الموظف')}</div>`;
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
      const card=(id,name,n)=>`<button class="dept" data-view="emp" data-dep="${id}">${esc(name)}<small>عدد الموظفين: ${n}</small></button>`;
      const rest=emps().filter(([,e])=>!data.depts[e.dept]).length;
      h=`<input type="search" id="q" placeholder="🔍 ابحث عن موظف بالاسم" aria-label="ابحث عن موظف" value="${esc(q)}"><div id="found">${found()}</div>`+latest()+hero()+Object.entries(data.depts).map(([id,d])=>card(id,d.name,emps().filter(x=>x[1].dept===id).length)).join('')+(rest?card('none','بدون قسم',rest):'');
    }else{
    h=`<button data-view="emp">رجوع إلى الأقسام</button>`+(!admin?'':`<form id="fe" class="row"><input name="name" placeholder="اسم الموظف" required><input name="title" placeholder="الوظيفة"><select name="dept"><option value="">بدون قسم</option>${opts(dep)}</select><button class="p">إضافة موظف</button></form>`);
    const list=emps().filter(([,e])=>dep==='none'?!data.depts[e.dept]:e.dept===dep);
    h+=`<h2>${esc(data.depts[dep]?.name||'بدون قسم')} (${list.length})</h2>${list.map(row).join('')||'<p>لا يوجد موظفون في هذا القسم بعد.</p>'}`;
    }
  }
  if(view!=='sheet'&&view!=='print'){const l=emps(),avg=l.length?Math.round(l.reduce((t,x)=>t+score(x[1]),0)/l.length):'–';
    h=`<div class="stats"><div><b>${l.length}</b>موظف</div><div><b>${Object.keys(data.depts).length}</b>قسم</div><div><b>${avg}</b>متوسط التقييم</div></div>`+h}
  $('#app').innerHTML=h;
}
// تصدير التقييم الشهري: ملخص، ثم ورقة لكل قسم، ثم الملاحظات
async function exportXl(){
  if(!window.ExcelJS){$('#msg').textContent='تعذّر تحميل أداة Excel. تحقق من الاتصال وحدّث الصفحة.';return}
  const wb=new ExcelJS.Workbook(),used=new Set();
  const fill=c=>({type:'pattern',pattern:'solid',fgColor:{argb:c}});
  const line={style:'thin',color:{argb:'FFD3ECF6'}},border={top:line,left:line,bottom:line,right:line};
  const center={horizontal:'center',vertical:'middle',wrapText:true};
  const color=s=>s>=80?'FF1C8C4A':s>=50?'FFD97706':'FFD32F2F';
  function sheet(name,title,heads,widths,rows){
    const base=name.replace(/[\\\/?*\[\]:']/g,' ').trim().slice(0,28)||'قسم';
    let n=base,i=2;while(used.has(n.toLowerCase()))n=base+' '+i++;
    used.add(n.toLowerCase());
    const ws=wb.addWorksheet(n,{views:[{rightToLeft:true,state:'frozen',ySplit:3}],pageSetup:{paperSize:9,orientation:'landscape',fitToPage:true,fitToWidth:1,fitToHeight:0}});
    ws.columns=widths.map(width=>({width}));
    const band=(r,text,size,bg,fg,height)=>{ws.mergeCells(r,1,r,heads.length);const c=ws.getCell(r,1);c.value=text;c.font={size,bold:true,color:{argb:fg}};c.fill=fill(bg);c.alignment=center;ws.getRow(r).height=height};
    band(1,title,18,'FF0B8582','FFFFFFFF',34);
    band(2,'كلمات المصطفى، شهر '+month,12,'FFA8E0F8','FF08313F',22);
    [heads,...rows].forEach((values,k)=>{
      const r=ws.getRow(k+3);r.height=k?22:26;
      values.forEach((v,j)=>{const c=r.getCell(j+1);c.value=v;c.border=border;c.alignment=center;
        if(!k){c.font={bold:true,color:{argb:'FFFFFFFF'}};c.fill=fill('FF2FB8E0')}
        else if(k%2===0)c.fill=fill('FFF0F9FD')});
    });
    if(!rows.length)band(4,'لا توجد بيانات',12,'FFFFFFFF','FF4F707D',22);
    return ws;
  }
  const mark=(ws,col,count)=>{for(let r=4;r<4+count;r++){const c=ws.getCell(r,col);if(typeof c.value==='number'){c.font={bold:true,color:{argb:'FFFFFFFF'}};c.fill=fill(color(c.value))}}};
  const groups=Object.entries(data.depts).map(([id,d])=>[d.name,emps().filter(x=>x[1].dept===id).map(x=>x[1])]);
  const rest=emps().map(x=>x[1]).filter(e=>!data.depts[e.dept]);
  if(rest.length)groups.push(['بدون قسم',rest]);
  const summary=groups.map(([name,list])=>{
    const top=Math.max(...list.filter(e=>notes(e).some(n=>kind(n)!=='leave')).map(score));
    return [name,list.length,list.length?Math.round(list.reduce((t,e)=>t+score(e),0)/list.length):'–',
      list.filter(e=>score(e)===top&&notes(e).some(n=>kind(n)!=='leave')).map(e=>e.name).join('، ')||'–'];
  });
  mark(sheet('الملخص','ملخص التقييم الشهري',['القسم','عدد الموظفين','متوسط التقييم','الأفضل'],[24,16,18,40],summary),3,summary.length);
  const log=[];
  for(const [name,list] of groups){
    const sorted=[...list].sort((a,b)=>score(b)-score(a));
    const rows=sorted.map((e,i)=>[i+1,e.name,e.title||'',...Object.keys(KINDS).map(k=>notes(e).filter(n=>kind(n)===k).length),score(e),grade(score(e))]);
    mark(sheet(name,'قسم '+name,['ت','اسم الموظف','الوظيفة',...Object.values(KINDS),'التقييم','التقدير'],[6,26,18,12,10,10,10,10,11,13],rows),9,rows.length);
    sorted.forEach(e=>notes(e).sort((a,b)=>a.date.localeCompare(b.date)).forEach(n=>log.push([name,e.name,n.date,tag(n),n.text||''])));
  }
  sheet('الملاحظات','تفاصيل الملاحظات',['القسم','اسم الموظف','التاريخ','النوع','الملاحظة'],[20,26,14,16,60],log);
  const url=URL.createObjectURL(new Blob([await wb.xlsx.writeBuffer()],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
  const a=document.createElement('a');a.href=url;a.download='تقييم-'+month+'.xlsx';document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function showPass(on){
  $('#fl [name=pass]').type=on?'text':'password';
  const b=$('#eye');b.textContent=on?'🙈':'👁️';b.setAttribute('aria-pressed',on);b.setAttribute('aria-label',on?'إخفاء كلمة المرور':'إظهار كلمة المرور');
}
document.addEventListener('click',ev=>{
  if(ev.target.closest('#lclose')){loginOpen=false;$('#fl').reset();showPass(false);$('#lerr').textContent='';return gate()}
  if(ev.target.closest('#eye'))return showPass($('#fl [name=pass]').type==='password');
  if(ev.target.closest('[data-logout]')){view='emp';dep=null;q='';return auth.signOut()}
  if(ev.target.closest('#theme')){
    const r=document.documentElement,dark=r.dataset.theme?r.dataset.theme==='dark':matchMedia('(prefers-color-scheme:dark)').matches;
    r.dataset.theme=dark?'light':'dark';try{localStorage.setItem('km-theme',r.dataset.theme)}catch(e){}
    return;
  }
  if(ev.target.closest('#menu'))return $('#nav').classList.add('open');
  // أي ضغطة على زر في القائمة أو خارجها تغلقها
  if(ev.target.id!=='nav')$('#nav').classList.remove('open');
  if(ev.target.id==='xl')return exportXl();
  if(ev.target.id==='print')return window.print();
  const b=ev.target.closest('button[data-view],button[data-open],button[data-del]');if(!b)return;
  const {view:v,open,del:k}=b.dataset;
  if(v){view=v;armed='';if(v==='emp')dep=b.dataset.dep??null;one=b.dataset.one||''}
  else if(open){view='sheet';cur=open;armed=''}
  else if(armed!==k){armed=k}
  else{
    armed='';const [t,id]=k.split(':');
    if(t==='dep')return save('depts',id,null);
    if(t==='emp'){view='emp';return save('emp',cur,null)}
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