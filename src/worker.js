const J=(d,s=200,h={})=>new Response(JSON.stringify(d),{status:s,headers:{'content-type':'application/json',...h}});
const enc=new TextEncoder();
const hex=b=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');
const sha=async s=>hex(await crypto.subtle.digest('SHA-256',enc.encode(s)));
export async function hashPw(pw,salt=crypto.getRandomValues(new Uint8Array(16))){const k=await crypto.subtle.importKey('raw',enc.encode(pw),'PBKDF2',false,['deriveBits']);return hex(salt)+':'+hex(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt,iterations:100000},k,256))}
export async function checkPw(pw,st){const salt=new Uint8Array(st.split(':')[0].match(/../g).map(h=>parseInt(h,16)));return(await hashPw(pw,salt))===st}
export const round=n=>Math.round((n+Number.EPSILON*Math.abs(n))*100)/100;
const num=(v,d=0)=>{const n=Number(v);return Number.isFinite(n)?n:d};
const str=(v,m=500)=>String(v??'').trim().slice(0,m);
const FP=`COALESCE((SELECT new_price FROM offers o WHERE o.product_id=p.id AND o.is_active=1 AND (o.starts_at IS NULL OR o.starts_at<=datetime('now')) AND (o.ends_at IS NULL OR o.ends_at>=datetime('now'))),p.price)`;
const PSEL=`SELECT p.id,p.name,p.description,p.price,p.compare_price,p.category_id,p.sku,p.sale_method,p.unit,p.min_qty,p.max_qty,p.step,p.image_id,p.track_stock,p.is_active,p.is_featured,${FP} AS final_price,COALESCE(i.qty,0) AS stock FROM products p LEFT JOIN inventory i ON i.product_id=p.id`;
async function rl(env,req,key,max){const k=`rl:${key}:${req.headers.get('cf-connecting-ip')||'x'}:${Math.floor(Date.now()/60000)}`;const c=num(await env.IMAGES.get(k))+1;if(c>max)return false;await env.IMAGES.put(k,String(c),{expirationTtl:120});return true}
async function session(env,req){const m=(req.headers.get('cookie')||'').match(/sid=([a-f0-9]{64})/);if(!m)return null;return await env.DB.prepare(`SELECT role,customer_id FROM admin_sessions WHERE token_hash=?1 AND expires_at>datetime('now')`).bind(await sha(m[1])).first()}
async function login(env,role,cid){const t=hex(crypto.getRandomValues(new Uint8Array(32)));await env.DB.prepare(`INSERT INTO admin_sessions(token_hash,role,customer_id,expires_at) VALUES(?1,?2,?3,datetime('now','+7 days'))`).bind(await sha(t),role,cid).run();return{'set-cookie':`sid=${t}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=604800`}}
async function body(req){try{return await req.json()}catch{return null}}
const ORDER_FLOW=['new','confirmed','preparing','shipping','delivered','cancelled'];

async function createOrder(env,b,cid){
 if(!b||!Array.isArray(b.items)||!b.items.length||b.items.length>100)return J({error:'سلة غير صالحة'},400);
 const name=str(b.name,100),phone=str(b.phone,20),address=str(b.address,300);
 if(!name||!/^[0-9+\s-]{7,20}$/.test(phone)||!address)return J({error:'بيانات الاسم/الهاتف/العنوان غير صالحة'},400);
 const pays=JSON.parse((await env.DB.prepare(`SELECT value FROM settings WHERE key='payments'`).first()).value||'[]');
 if(!pays.includes(b.payment))return J({error:'طريقة الدفع غير متاحة'},400);
 const fee=num((await env.DB.prepare(`SELECT value FROM settings WHERE key='delivery_fee'`).first()).value);
 const st=[],items=[];let sub=0;const no='ORD-'+Date.now().toString(36).toUpperCase()+hex(crypto.getRandomValues(new Uint8Array(2))).toUpperCase();
 for(const it of b.items){const q=round(num(it.qty));if(!(q>0)||q>10000)return J({error:'كمية غير صالحة'},400);
  const p=await env.DB.prepare(PSEL+` WHERE p.id=?1 AND p.is_active=1`).bind(num(it.id)).first();
  if(!p)return J({error:'منتج غير متاح'},400);
  if(q<p.min_qty)return J({error:`أقل كمية لمنتج ${p.name} هي ${p.min_qty} ${p.unit}`},400);\n  if(p.max_qty>0&&q>p.max_qty)return J({error:`أقصى كمية لمنتج ${p.name} هي ${p.max_qty} ${p.unit}`},400);\n  if(Math.abs(q/p.step-Math.round(q/p.step))>1e-6)return J({error:`الكمية لـ ${p.name} يجب أن تكون من مضاعفات ${p.step}`},400);
  if(p.track_stock&&p.stock<q)return J({error:`المخزون غير كافٍ: ${p.name}`},409);
  const lt=round(p.final_price*q);sub+=lt;items.push({p,q,lt});}
 sub=round(sub);const total=round(sub+fee);
 st.push(env.DB.prepare(`INSERT INTO orders(order_no,customer_id,name,phone,phone2,address,area,notes,payment,subtotal,delivery_fee,total) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12)`).bind(no,cid,name,phone,str(b.phone2,20),address,str(b.area,100),str(b.notes,500),b.payment,sub,fee,total));
 st.push(env.DB.prepare(`INSERT INTO order_status_log(order_id,status) SELECT id,'new' FROM orders WHERE order_no=?1`).bind(no));
 for(const{p,q,lt}of items){
  st.push(env.DB.prepare(`INSERT INTO order_items(order_id,product_id,name,unit,price,qty,line_total) SELECT id,?2,?3,?4,?5,?6,?7 FROM orders WHERE order_no=?1`).bind(no,p.id,p.name,p.unit,p.final_price,q,lt));
  if(p.track_stock){st.push(env.DB.prepare(`UPDATE inventory SET qty=qty-?1 WHERE product_id=?2`).bind(q,p.id));
   st.push(env.DB.prepare(`INSERT INTO inventory_movements(product_id,delta,reason,ref) VALUES(?1,?2,'order',?3)`).bind(p.id,-q,no));}}
 try{await env.DB.batch(st)}catch(e){return J({error:'تعذر إتمام الطلب (قد يكون المخزون تغيّر)، حاول مجددًا'},409)}
 return J({order_no:no,total,subtotal:sub,delivery_fee:fee},201)}

async function setStatus(env,id,status){
 const o=await env.DB.prepare(`SELECT order_no,status FROM orders WHERE id=?1`).bind(id).first();
 if(!o||!ORDER_FLOW.includes(status))return J({error:'غير صالح'},400);
 if(o.status==='cancelled'||o.status==='delivered')return J({error:'لا يمكن تغيير حالة هذا الطلب'},409);
 const st=[env.DB.prepare(`UPDATE orders SET status=?1 WHERE id=?2`).bind(status,id),env.DB.prepare(`INSERT INTO order_status_log(order_id,status) VALUES(?1,?2)`).bind(id,status)];
 if(status==='cancelled'){const its=await env.DB.prepare(`SELECT oi.product_id,oi.qty FROM order_items oi JOIN products p ON p.id=oi.product_id WHERE oi.order_id=?1 AND p.track_stock=1`).bind(id).all();
  for(const r of its.results){st.push(env.DB.prepare(`UPDATE inventory SET qty=qty+?1 WHERE product_id=?2`).bind(r.qty,r.product_id));st.push(env.DB.prepare(`INSERT INTO inventory_movements(product_id,delta,reason,ref) VALUES(?1,?2,'cancel',?3)`).bind(r.product_id,r.qty,o.order_no))}}
 await env.DB.batch(st);return J({ok:true})}

async function saveProduct(env,b,id){
 const name=str(b?.name,200);if(!name||!(num(b.price,-1)>=0))return J({error:'الاسم والسعر مطلوبان'},400);
 const f=[name,str(b.description,3000),num(b.price),b.compare_price?num(b.compare_price):null,b.category_id?num(b.category_id):null,str(b.sku,60)||null,['weight','piece','pack'].includes(b.sale_method)?b.sale_method:'piece',str(b.unit,30)||'قطعة',Math.max(0,num(b.min_qty,1)),Math.max(0,num(b.max_qty,0)),num(b.step,1)>0?num(b.step,1):1,str(b.image_id,40)||null,b.track_stock===0?0:1,b.is_active===0?0:1,b.is_featured?1:0];
 try{
  if(!id){const r=await env.DB.prepare(`INSERT INTO products(name,description,price,compare_price,category_id,sku,sale_method,unit,min_qty,max_qty,step,image_id,track_stock,is_active,is_featured) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15)`).bind(...f).run();id=r.meta.last_row_id;await env.DB.prepare(`INSERT INTO inventory(product_id,qty) VALUES(?1,?2)`).bind(id,Math.max(0,num(b.stock))).run();}
  else{await env.DB.prepare(`UPDATE products SET name=?1,description=?2,price=?3,compare_price=?4,category_id=?5,sku=?6,sale_method=?7,unit=?8,min_qty=?9,max_qty=?10,step=?11,image_id=?12,track_stock=?13,is_active=?14,is_featured=?15 WHERE id=?16`).bind(...f,id).run();
   const cur=(await env.DB.prepare(`SELECT qty FROM inventory WHERE product_id=?1`).bind(id).first())?.qty??0,nq=Math.max(0,num(b.stock,cur));
   if(nq!==cur)await env.DB.batch([env.DB.prepare(`INSERT OR REPLACE INTO inventory(product_id,qty) VALUES(?1,?2)`).bind(id,nq),env.DB.prepare(`INSERT INTO inventory_movements(product_id,delta,reason) VALUES(?1,?2,'admin')`).bind(id,nq-cur)]);}
  if(num(b.offer_price,-1)>=0&&b.offer_price!==''&&b.offer_price!==null)await env.DB.prepare(`INSERT INTO offers(product_id,new_price,starts_at,ends_at,is_active) VALUES(?1,?2,?3,?4,1) ON CONFLICT(product_id) DO UPDATE SET new_price=?2,starts_at=?3,ends_at=?4,is_active=1`).bind(id,num(b.offer_price),b.offer_start||null,b.offer_end||null).run();
  else await env.DB.prepare(`DELETE FROM offers WHERE product_id=?1`).bind(id).run();
 }catch(e){return J({error:'تعذر الحفظ (تحقق من تكرار SKU)'},400)}
 return J({id})}

async function handle(req,env){
 const u=new URL(req.url),p=u.pathname,m=req.method;let x;
 if(m!=='GET'&&m!=='HEAD'){
  const origin=req.headers.get('origin'),site=req.headers.get('sec-fetch-site');
  if(origin&&new URL(origin).host!==u.host)return J({error:'مصدر الطلب غير موثوق'},403);
  if(site==='cross-site')return J({error:'مصدر الطلب غير موثوق'},403);
  if(req.headers.get('x-requested-with')!=='fetch'&&!p.startsWith('/api/media'))return J({error:'طلب غير مسموح'},403);
 }
 if(p==='/api/settings'&&m==='GET'){const r=await env.DB.prepare(`SELECT key,value FROM settings`).all();return J(Object.fromEntries(r.results.map(r=>[r.key,r.value])))}
 if(p==='/api/categories'&&m==='GET')return J((await env.DB.prepare(`SELECT * FROM categories WHERE is_active=1 ORDER BY sort_order,id`).all()).results);
 if(p==='/api/products'&&m==='GET'){const w=['p.is_active=1'],a=[];const q=u.searchParams.get('q'),c=u.searchParams.get('cat'),f=u.searchParams.get('filter'),id=u.searchParams.get('id');
  if(id){w.push('p.id=?');a.push(num(id))}if(q){w.push(`p.name LIKE ? ESCAPE '\\'`);a.push('%'+q.replace(/[%_\\]/g,'\\$&').slice(0,60)+'%')}if(c){w.push('p.category_id=?');a.push(num(c))}
  let ord='p.id DESC';if(f==='featured')w.push('p.is_featured=1');if(f==='offers')w.push(`${FP}<p.price`);if(f==='best')ord=`(SELECT COALESCE(SUM(qty),0) FROM order_items oi WHERE oi.product_id=p.id) DESC`;
  const r=await env.DB.prepare(PSEL+` WHERE ${w.join(' AND ')} ORDER BY ${ord} LIMIT 100`).bind(...a).all();return J(r.results)}
 if(p.startsWith('/api/media/')&&m==='GET'){const id=p.slice(11);const{value,metadata}=await env.IMAGES.getWithMetadata('img:'+id,'arrayBuffer');if(!value)return new Response('not found',{status:404});return new Response(value,{headers:{'content-type':metadata?.mime||'image/webp','cache-control':'public,max-age=31536000,immutable'}})}
 if(p==='/api/orders'&&m==='POST'){if(!await rl(env,req,'ord',10))return J({error:'محاولات كثيرة'},429);const s=await session(env,req);return createOrder(env,await body(req),s?.role==='customer'?s.customer_id:null)}
 if(p==='/api/track'&&m==='GET'){const o=await env.DB.prepare(`SELECT id,order_no,status,total,created_at FROM orders WHERE order_no=?1 AND phone=?2`).bind(str(u.searchParams.get('no'),40),str(u.searchParams.get('phone'),20)).first();if(!o)return J({error:'لم يُعثر على الطلب'},404);o.log=(await env.DB.prepare(`SELECT status,created_at FROM order_status_log WHERE order_id=?1 ORDER BY id`).bind(o.id).all()).results;delete o.id;return J(o)}
 if(p==='/api/customer/register'&&m==='POST'){if(!await rl(env,req,'reg',5))return J({error:'محاولات كثيرة'},429);const b=await body(req);if(!str(b?.name)||!/^[0-9+\s-]{7,20}$/.test(str(b?.phone,20))||str(b?.password,100).length<8)return J({error:'بيانات غير صالحة (كلمة المرور 8 أحرف على الأقل)'},400);
  try{const r=await env.DB.prepare(`INSERT INTO customers(name,phone,password_hash) VALUES(?1,?2,?3)`).bind(str(b.name,100),str(b.phone,20),await hashPw(b.password)).run();return J({ok:true},201,await login(env,'customer',r.meta.last_row_id))}catch{return J({error:'الهاتف مسجل مسبقًا'},409)}}
 if(p==='/api/customer/login'&&m==='POST'){if(!await rl(env,req,'cl',8))return J({error:'محاولات كثيرة'},429);const b=await body(req);const c=await env.DB.prepare(`SELECT id,password_hash FROM customers WHERE phone=?1`).bind(str(b?.phone,20)).first();if(!c||!await checkPw(str(b.password,100),c.password_hash))return J({error:'بيانات الدخول غير صحيحة'},401);return J({ok:true},200,await login(env,'customer',c.id))}
 if(p==='/api/admin/login'&&m==='POST'){if(!await rl(env,req,'al',5))return J({error:'محاولات كثيرة'},429);const b=await body(req);if(!env.ADMIN_PASSWORD||await sha(str(b?.password,200))!==await sha(env.ADMIN_PASSWORD))return J({error:'كلمة المرور غير صحيحة'},401);return J({ok:true},200,await login(env,'admin',null))}
 if(p==='/api/logout'&&m==='POST')return J({ok:true},200,{'set-cookie':'sid=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0'});
 const s=await session(env,req);
 if(p==='/api/me'&&m==='GET')return s?J(s.role==='customer'?await env.DB.prepare(`SELECT id,name,phone FROM customers WHERE id=?1`).bind(s.customer_id).first():{role:'admin'}):J({error:'غير مسجل'},401);
 if(p==='/api/my/orders'&&m==='GET'){if(s?.role!=='customer')return J({error:'غير مسجل'},401);return J((await env.DB.prepare(`SELECT order_no,status,total,created_at FROM orders WHERE customer_id=?1 ORDER BY id DESC LIMIT 50`).bind(s.customer_id).all()).results)}

 if(p==='/api/my/addresses'&&m==='GET'){if(s?.role!=='customer')return J({error:'غير مسجل'},401);return J((await env.DB.prepare(`SELECT id,area,address FROM customer_addresses WHERE customer_id=?1 ORDER BY id DESC`).bind(s.customer_id).all()).results)}
 if(p==='/api/my/addresses'&&m==='POST'){if(s?.role!=='customer')return J({error:'غير مسجل'},401);const b=await body(req);if(!str(b?.address,300))return J({error:'العنوان مطلوب'},400);await env.DB.prepare(`INSERT INTO customer_addresses(customer_id,area,address) VALUES(?1,?2,?3)`).bind(s.customer_id,str(b.area,100),str(b.address,300)).run();return J({ok:true},201)}
 if(p.startsWith('/api/my/addresses/')&&m==='DELETE'){if(s?.role!=='customer')return J({error:'غير مسجل'},401);await env.DB.prepare(`DELETE FROM customer_addresses WHERE id=?1 AND customer_id=?2`).bind(num(p.split('/').pop()),s.customer_id).run();return J({ok:true})}
 if(p.startsWith('/api/product-images/')&&m==='GET')return J((await env.DB.prepare(`SELECT image_id,sort_order FROM product_images WHERE product_id=?1 ORDER BY sort_order,id`).bind(num(p.split('/').pop())).all()).results);
 if(p==='/api/banners'&&m==='GET')return J((await env.DB.prepare(`SELECT id,title,subtitle,image_id,link FROM banners WHERE is_active=1 ORDER BY sort_order,id`).all()).results);

 if(!p.startsWith('/api/admin/'))return J({error:'غير موجود'},404);
 if(s?.role!=='admin')return J({error:'غير مصرح'},401);
 const a=p.slice(11).split('/'),id=num(a[1]);
 if(a[0]==='media'&&m==='GET')return J((await env.DB.prepare(`SELECT id,mime,size,created_at FROM media ORDER BY created_at DESC LIMIT 300`).all()).results);
 if(a[0]==='media'&&m==='POST'){const mime=req.headers.get('content-type')||'';if(!['image/webp','image/jpeg','image/png'].includes(mime))return J({error:'نوع الملف غير مدعوم'},415);const buf=await req.arrayBuffer();if(!buf.byteLength||buf.byteLength>5*1024*1024)return J({error:'الحجم يتجاوز 5MB'},413);
  const iid=hex(crypto.getRandomValues(new Uint8Array(10)));await env.IMAGES.put('img:'+iid,buf,{metadata:{mime}});await env.DB.prepare(`INSERT INTO media(id,mime,size) VALUES(?1,?2,?3)`).bind(iid,mime,buf.byteLength).run();return J({id:iid},201)}
 if(a[0]==='media'&&m==='DELETE'){const mid=a[1];const used=await env.DB.prepare(`SELECT (SELECT COUNT(*) FROM products WHERE image_id=?1)+(SELECT COUNT(*) FROM categories WHERE image_id=?1)+(SELECT COUNT(*) FROM banners WHERE image_id=?1)+(SELECT COUNT(*) FROM product_images WHERE image_id=?1) n`).bind(mid).first();if(used?.n)return J({error:'لا يمكن حذف صورة مستخدمة في المتجر'},409);await env.IMAGES.delete('img:'+mid);await env.DB.prepare(`DELETE FROM media WHERE id=?1`).bind(mid).run();return J({ok:true})}
 if(a[0]==='settings'&&m==='PUT'){const b=await body(req)||{};const ok=['store_name','primary','accent','dark','delivery_fee','payments','hero_title','hero_text','hero_btn','hero_image','hero_image_mobile','logo','phone','welcome','privacy'];
  await env.DB.batch(Object.entries(b).filter(([k])=>ok.includes(k)).map(([k,v])=>env.DB.prepare(`INSERT INTO settings(key,value) VALUES(?1,?2) ON CONFLICT(key) DO UPDATE SET value=?2`).bind(k,str(v,4000))));return J({ok:true})}
 if(a[0]==='categories'){if(m==='GET')return J((await env.DB.prepare(`SELECT * FROM categories ORDER BY sort_order,id`).all()).results);
  if(m==='DELETE'){await env.DB.prepare(`DELETE FROM categories WHERE id=?1`).bind(id).run();return J({ok:true})}
  const b=await body(req);if(!str(b?.name))return J({error:'الاسم مطلوب'},400);const f=[str(b.name,100),str(b.image_id,40)||null,num(b.sort_order),b.is_active===0?0:1];
  if(m==='POST'){await env.DB.prepare(`INSERT INTO categories(name,image_id,sort_order,is_active) VALUES(?1,?2,?3,?4)`).bind(...f).run();return J({ok:true},201)}
  await env.DB.prepare(`UPDATE categories SET name=?1,image_id=?2,sort_order=?3,is_active=?4 WHERE id=?5`).bind(...f,id).run();return J({ok:true})}

 if(a[0]==='banners'){if(m==='GET')return J((await env.DB.prepare(`SELECT * FROM banners ORDER BY sort_order,id`).all()).results);
  if(m==='DELETE'){await env.DB.prepare(`DELETE FROM banners WHERE id=?1`).bind(id).run();return J({ok:true})}
  const b=await body(req)||{};let link=str(b.link,500);if(link&&!link.startsWith('/')&&!/^https:\/\//i.test(link))return J({error:'رابط البنر يجب أن يكون رابطًا آمنًا'},400);const v=[str(b.title,150),str(b.subtitle,300),str(b.image_id,40)||null,link,num(b.sort_order),b.is_active===0?0:1];
  if(m==='POST'){await env.DB.prepare(`INSERT INTO banners(title,subtitle,image_id,link,sort_order,is_active) VALUES(?1,?2,?3,?4,?5,?6)`).bind(...v).run();return J({ok:true},201)}
  if(m==='PUT'){await env.DB.prepare(`UPDATE banners SET title=?1,subtitle=?2,image_id=?3,link=?4,sort_order=?5,is_active=?6 WHERE id=?7`).bind(...v,id).run();return J({ok:true})}}
 if(a[0]==='product-images'){const b=await body(req)||{};if(m==='GET')return J((await env.DB.prepare(`SELECT id,image_id,sort_order FROM product_images WHERE product_id=?1 ORDER BY sort_order,id`).bind(id).all()).results);
  if(m==='POST'){if(!num(b.product_id)||!str(b.image_id,40))return J({error:'بيانات الصورة غير صالحة'},400);await env.DB.prepare(`INSERT INTO product_images(product_id,image_id,sort_order) VALUES(?1,?2,?3)`).bind(num(b.product_id),str(b.image_id,40),num(b.sort_order)).run();return J({ok:true},201)}
  if(m==='DELETE'){await env.DB.prepare(`DELETE FROM product_images WHERE id=?1`).bind(id).run();return J({ok:true})}}

 if(a[0]==='products'){if(m==='GET')return J((await env.DB.prepare(PSEL+` ORDER BY p.id DESC`).all()).results);
  if(m==='DELETE'){await env.DB.prepare(`DELETE FROM products WHERE id=?1`).bind(id).run();return J({ok:true})}
  return saveProduct(env,await body(req),m==='PUT'?id:0)}
 if(a[0]==='orders'){if(a[2]==='status'&&m==='PUT')return setStatus(env,id,(await body(req))?.status);
  if(id&&m==='GET'){const o=await env.DB.prepare(`SELECT * FROM orders WHERE id=?1`).bind(id).first();if(!o)return J({error:'غير موجود'},404);o.items=(await env.DB.prepare(`SELECT * FROM order_items WHERE order_id=?1`).bind(id).all()).results;o.log=(await env.DB.prepare(`SELECT status,created_at FROM order_status_log WHERE order_id=?1 ORDER BY id`).bind(id).all()).results;return J(o)}
  const q=u.searchParams.get('q'),stt=u.searchParams.get('status');return J((await env.DB.prepare(`SELECT id,order_no,name,phone,total,status,created_at FROM orders WHERE (?1 IS NULL OR name LIKE ?1 OR phone LIKE ?1 OR order_no LIKE ?1) AND (?2 IS NULL OR status=?2) ORDER BY id DESC LIMIT 200`).bind(q?'%'+q.slice(0,40)+'%':null,stt||null).all()).results)}
 if(a[0]==='customers')return J((await env.DB.prepare(`SELECT c.id,c.name,c.phone,COUNT(o.id) orders,COALESCE(SUM(CASE WHEN o.status!='cancelled' THEN o.total END),0) spent FROM customers c LEFT JOIN orders o ON o.customer_id=c.id GROUP BY c.id ORDER BY c.id DESC`).all()).results);
 if(a[0]==='stats'){const q=async s=>(await env.DB.prepare(s).first()),all=async s=>(await env.DB.prepare(s).all()).results;
  return J({sales:(await q(`SELECT COALESCE(SUM(total),0) v FROM orders WHERE status!='cancelled'`)).v,today:(await q(`SELECT COALESCE(SUM(total),0) v FROM orders WHERE status!='cancelled' AND date(created_at)=date('now')`)).v,orders:(await q(`SELECT COUNT(*) v FROM orders`)).v,new_orders:(await q(`SELECT COUNT(*) v FROM orders WHERE status='new'`)).v,cancelled:(await q(`SELECT COUNT(*) v FROM orders WHERE status='cancelled'`)).v,products:(await q(`SELECT COUNT(*) v FROM products`)).v,customers:(await q(`SELECT COUNT(*) v FROM customers`)).v,out_of_stock:(await q(`SELECT COUNT(*) v FROM products p JOIN inventory i ON i.product_id=p.id WHERE p.track_stock=1 AND i.qty<=0`)).v,
   monthly:await all(`SELECT strftime('%Y-%m',created_at) m,SUM(total) v FROM orders WHERE status!='cancelled' GROUP BY m ORDER BY m DESC LIMIT 12`),top_products:await all(`SELECT oi.name,SUM(oi.qty) q FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE o.status!='cancelled' GROUP BY oi.name ORDER BY q DESC LIMIT 10`),top_categories:await all(`SELECT COALESCE(c.name,'بدون قسم') name,SUM(oi.line_total) v FROM order_items oi JOIN orders o ON o.id=oi.order_id LEFT JOIN products p ON p.id=oi.product_id LEFT JOIN categories c ON c.id=p.category_id WHERE o.status!='cancelled' GROUP BY c.id ORDER BY v DESC LIMIT 10`)})}
 return J({error:'غير موجود'},404)}

export default{async fetch(req,env){try{return await handle(req,env)}catch(e){console.error(e);return J({error:'خطأ في الخادم'},500)}}};
