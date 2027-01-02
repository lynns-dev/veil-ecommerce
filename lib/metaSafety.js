const productIds=new Set(['original','citron','grand-jar','violette','scent-trio','puff','tassel']);
export function ordinaryMetaPath(path){return /^\/(?:$|shop\/?$|scent\/?$|offer[23]?\/?$|switch-to-veil\/?$|checkout(?:-square|-qb)?\/?$|success\/?$)/.test(path)||(path.startsWith('/product/')&&productIds.has(path.slice(9).replace(/\/$/,'')));}
export function safeMetaBrowserUrl(location){
 try{const u=new URL(location.href);if(!ordinaryMetaPath(u.pathname)||u.hash)return false;const campaign=new Set(['utm_source','utm_medium','utm_campaign','utm_content','utm_term','utm_id','adset_id','ad_id','placement','fbclid']);
 for(const [key,value] of u.searchParams){if(!campaign.has(key)||!value||value.length>512||!/^[A-Za-z0-9 _.,|+~()\-]+$/.test(value))return false;if(/(?:email|phone|password|secret|session|token|health|medical|sexual|intimate|minor|child|pregnan|diagnos)/i.test(value))return false;if(['adset_id','ad_id','utm_id'].includes(key)&&!/^\d{1,30}$/.test(value))return false;}return true;}catch{return false;}
}
const allowedEvents=new Set(['PageView','ViewContent','AddToCart','InitiateCheckout','Purchase','Lead']);
export function safeMetaEventName(name){return allowedEvents.has(name);}
export function safeMetaProductEvent(name,input={}){
 if(input?.content_ids!==undefined&&!Array.isArray(input.content_ids)||input?.contents!==undefined&&!Array.isArray(input.contents))return false;
 const ids=[...(input?.content_ids||[]),...(input?.contents||[]).map(x=>x?.id)];
 return ids.every(id=>productIds.has(id))&&(name!=='Purchase'||ids.length>0);
}
export function safeMetaParams(input={}){input=input||{};const out={};
 for(const k of ['value','num_items'])if(Number.isFinite(Number(input[k]))&&input[k]!==undefined&&Number(input[k])>=0)out[k]=Number(input[k]);
 if(input.currency==='USD')out.currency='USD';if(input.content_type==='product')out.content_type='product';
 if(Array.isArray(input.content_ids))out.content_ids=input.content_ids.filter(id=>productIds.has(id));
 if(Array.isArray(input.contents))out.contents=input.contents.filter(x=>productIds.has(x?.id)).map(x=>({id:x.id,...(Number.isFinite(Number(x.quantity))?{quantity:Number(x.quantity)}:{}),...(Number.isFinite(Number(x.item_price))?{item_price:Number(x.item_price)}:{})}));
 if(typeof input.order_id==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(input.order_id))out.order_id=input.order_id;return out;
}
