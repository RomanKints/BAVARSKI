/* V81 stock export. Synchronous on purpose: iOS file share needs the originating tap. */
function buildStockShareCanvasV81(data,isChecked,{demo=false}={}){
 const canvas=document.createElement('canvas'), ctx=canvas.getContext('2d');
 if(!ctx)throw new Error('Canvas 2D недоступен');
 const W=900,P=46,R=W-P,colors={bg:'#111313',panel:'#1a1d1c',line:'#343936',text:'#f4f3ec',muted:'#a9b0a9',orange:'#ffab69',rust:'#3a261c',zero:'#ced3ca',unknown:'#f9d199'};
 const font=(size,bold=false)=>{ctx.font=(bold?'700 ':'400 ')+size+'px system-ui, -apple-system, Arial, sans-serif'};
 const lines=(value,width)=>{
  let result=[],line='';
  for(const word of String(value??'').trim().split(/\s+/)){
   const combined=line?line+' '+word:word;
   if(ctx.measureText(combined).width<=width){line=combined;continue}
   if(line)result.push(line);
   line='';
   for(const letter of Array.from(word)){if(line&&ctx.measureText(line+letter).width>width){result.push(line);line=''}line+=letter;}
  }
  if(line||!result.length)result.push(line);
  return result;
 };
 const groups=new Map();
 for(const product of data.products??[]){
  const name=String(product.factory||((data.factory&&data.factory!=='Все')?data.factory:'Без категории'));
  if(!groups.has(name))groups.set(name,[]);
  groups.get(name).push(product);
 }
 let y=381;
 const groupsBox=Array.from(groups,([name,items])=>{
  font(33,true);
  const title=lines(name,580);
  const header=Math.max(97,title.length*40+44);
  const rows=items.map(product=>{
   font(34);
   const name=lines(product.name,540);
   return {name,height:Math.max(72,name.length*42+27),stock:product.stock==null?null:product.stock,checked:typeof isChecked==='function'&&Boolean(isChecked(product))};
  });
  const h=header+rows.reduce((s,row)=>s+row.height,0)+10;
  const section={title,header,h,y,rows};
  y+=h+22;
  return section;
 });
 const footer=y+5,H=footer+(demo?96:74);
 // A 4096px-height canvas remains supported on mobile Safari. Long lists scale
 // proportionally instead of disappearing or losing their bottom rows.
 const scale=Math.min(1,4096/H);
 canvas.width=Math.max(1,Math.floor(W*scale));
 canvas.height=Math.max(1,Math.floor(H*scale));
 ctx.scale(canvas.width/W,canvas.height/H);
 const color=value=>colors[value]||value;
 const fill=(v)=>{ctx.fillStyle=color(v)};
 const text=(x,y,s,size,c='text',bold=false,align='left',maxWidth)=>{
  font(size,bold);fill(c);ctx.textAlign=align;ctx.textBaseline='top';
  if(maxWidth===undefined)ctx.fillText(String(s),x,y);else ctx.fillText(String(s),x,y,maxWidth);
 };
 const rounded=(x,y,w,h,r,c,stroke)=>{
  ctx.beginPath();
  const rr=Math.min(r,w/2,h/2);
  ctx.moveTo(x+rr,y);ctx.lineTo(x+w-rr,y);ctx.quadraticCurveTo(x+w,y,x+w,y+rr);
  ctx.lineTo(x+w,y+h-rr);ctx.quadraticCurveTo(x+w,y+h,x+w-rr,y+h);
  ctx.lineTo(x+rr,y+h);ctx.quadraticCurveTo(x,y+h,x,y+h-rr);
  ctx.lineTo(x,y+rr);ctx.quadraticCurveTo(x,y,x+rr,y);ctx.closePath();
  fill(c);ctx.fill();
  if(stroke){ctx.strokeStyle=color(stroke);ctx.lineWidth=2;ctx.stroke()}
 };
 const rule=(x,y,right)=>{fill('line');ctx.fillRect(x,y,right-x,2)};
 const check=(x,y,selected)=>{
  rounded(x,y,28,28,7,selected?'orange':'panel',selected?'orange':'#555e57');
  if(!selected)return;
  ctx.beginPath();ctx.moveTo(x+6,y+14);ctx.lineTo(x+11,y+20);ctx.lineTo(x+22,y+8);ctx.strokeStyle='#28180e';ctx.lineWidth=4;ctx.lineCap='round';ctx.lineJoin='round';ctx.stroke();
 };
 fill('bg');ctx.fillRect(0,0,W,H);
 rounded(P,45,65,65,17,'orange');text(P+32.5,53,'B',42,'#28180e',true,'center');
 text(130,56,'BAVARSKI',34,'text',true);
 if(demo){rounded(663,54,191,46,22,'rust','#704931');text(758.5,62,'ПРИМЕР',23,'orange',true,'center')}
 text(P,144,'Остатки склада',67,'text',true);
 text(P+2,238,data.date||'',29,'muted',false,'left',R-P-4);
 rule(P,309,R);text(P+2,331,'ТОВАР',23,'muted',true);text(R-3,331,'ОСТАТОК, ШТ.',23,'muted',true,'right');
 for(const section of groupsBox){
  rounded(P,section.y,R-P,section.h,24,'panel','line');
  rounded(P+25,section.y+31,9,38,4,'orange');
  for(const [i,s] of section.title.entries())text(P+54,section.y+25+40*i,s,33,'text',true);
  text(R-27,section.y+34,section.rows.length+' поз.',25,'muted',false,'right');
  let yy=section.y+section.header;
  for(const row of section.rows){
   rule(P+27,yy,R-27);
   check(P+28,yy+(row.height-28)/2,row.checked);
   const base=yy+(row.height-(row.name.length*42))/2-1;
   row.name.forEach((s,i)=>text(P+72,base+i*42,s,34));
   text(R-30,yy+(row.height-46)/2-2,row.stock===null?'—':String(row.stock),40,row.stock===null?'unknown':row.stock===0?'zero':'text',true,'right',119);
   yy+=row.height;
  }
 }
 rule(P,footer,R);
 text(P+2,footer+19,'0 — нет в наличии',23,'zero');
 text(R-2,footer+19,'—  нет данных',23,'unknown',false,'right');
 if(demo)text(P+2,footer+58,'Демонстрационные остатки',19,'muted');
 return canvas;
}
