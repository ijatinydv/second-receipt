// Draw at a low, fixed resolution to keep the ridge lines and window lights crisp.
export function paint(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')!;
  canvas.width = 600; canvas.height = 138;
  let seed = 9821;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  function box(x:number,y:number,w:number,h:number,color:string) {
    ctx.fillStyle = color;
    ctx.fillRect(Math.floor(x),Math.floor(y),Math.ceil(w),Math.ceil(h));
  }
  const sky = ctx.createLinearGradient(0,0,0,138);
  ['#171643','#443591','#8363d6','#ee9ebf','#8550a6','#241951'].forEach((c,i)=>sky.addColorStop([0,.31,.52,.67,.78,1][i]!,c));
  ctx.fillStyle=sky; ctx.fillRect(0,0,600,138);
  for(let i=0;i<360;i++) {
    const x=random()*600, y=random()*78;
    box(x,y,1,1,random()<.25?'#fff5df':'#c6c8ff88');
    if(i%24===0) {
      box(x-1,y,3,1,'#d5c4ff'); box(x,y-2,1,5,'#d5c4ff'); box(x,y,1,1,'#fff');
    }
  }
  for(let i=0;i<100;i++){
    const x=200+random()*420,y=30+random()*58;
    for(let j=0;j<6;j++)box(x+j*4,y+Math.floor(random()*3),random()*23,1,'#ffbbeb22');
  }
  for(const [x,y] of [[368,30],[525,18],[312,46]] as const){
    for(let i=0;i<22;i++)box(x+i,y-i*.42,2,1,'rgba(255,241,221,'+(1-i/22)+')');
  }
  const halo=ctx.createRadialGradient(451,39,5,451,39,53);
  halo.addColorStop(0,'#ffdfbe88'); halo.addColorStop(1,'#ffdbca00');
  ctx.fillStyle=halo; ctx.fillRect(395,0,112,96);
  for(let y=-16;y<=16;y++)for(let x=-16;x<=16;x++){
    if(x*x+y*y<245 && (x-7)**2+(y+6)**2>196)box(451+x,39+y,1,1,'#fff3cf');
  }
  function ridge(points:number[],color:string,rough:number){
    for(let x=0;x<600;x++) {
      const k=x/600*(points.length-1),a=Math.floor(k);
      const h=points[a]!+(points[a+1]!-points[a]!)*(k-a)+Math.sin(x/5)*1.3+random()*rough;
      box(x,h,1,138,color);
    }
  }
  ridge([66,52,70,54,76,49,65,76,57,72,83,70,81,54,74,52,48], '#8353a8',3);
  ridge([80,70,65,84,60,88,71,64,81,88,95,82,88,75,68,78,66], '#54398d',3);
  for(let x=280;x<542;){
    const w=2+Math.floor(random()*8),h=Math.floor(2+random()**3*19),y=100-h;
    box(x,y,w,h,'#44327c');
    if(h>15)box(x+2,y-3,1,4,'#46316d');
    for(let j=x+1;j<x+w-1;j+=2)for(let k=y+2;k<100;k+=3)if(random()<.42)box(j,k,1,1,random()<.45?'#ffc684':'#c08bec');
    x+=w;
  }
  box(0,100,600,38,'#5741a0');
  for(let i=0;i<650;i++){
    const x=250+random()*300,y=100+random()*38;
    box(x,y,random()*12,1, Math.abs(x-445)<18+random()*17?'#ffa6bda8':random()<.5?'#986ccc99':'#382e7c');
  }
  function pine(x:number,y:number,h:number,color:string) {
    box(x,y-h,1,h,color);
    for(let i=3;i<h*.91;i++){
      const r=Math.floor(i*.22*(.5+random()*.5));
      box(x-r,y-h+i,1+2*r,1,color);
      if(i%3===0) box(x-r-1,y-h+i+1,r*2+3,1,color);
    }
  }
  for(let x=482;x<610;x+=3)pine(x,104-(x-482)*.15,random()*31+9,'#302367');
  for(let x=140;x<390;x+=3)pine(x,100+(x-315)*.22,random()*34+9,'#29205a');
  ridge([85,74,88,91,89,104,121,140,144,116,94,102,83],'#22184b',2);
  for(let x=493;x<590;x+=1)box(x,99+(x<539?(539-x)*.23:0),1,14,'#271a46');
  // A small lakeside observatory and its lit porch.
  box(502,87,56,16,'#322053'); box(501,100,59,3,'#110f32');
  box(510,67,4,15,'#211443');
  for(let i=0;i<16;i++){
    box(530-i,71+i,26+2*i,2,'#251747');
    box(513-i,71+i,22,2,'#493078');
    box(513-i,71+i,2,1,'#9c6ac7');
    box(534-i,71+i,2,2,'#f6b98e');
    box(536+i,71+i,2,2,'#e6999d');
  }
  box(497,86,29,2,'#150e33'); box(538,87,15,13,'#21133a');
  for(const x of [505,512,521,530,540,547]) {
    box(x,89,5,9,'#fb914b'); box(x,90,4,5,'#ffe09a'); box(x,92,5,1,'#a84749'); box(x+2,89,1,9,'#ae574d');
    box(x,99,5,1,'#e57656');
  }
  box(533,80,4,4,'#ffca70');
  for(let i=0;i<8;i++)box(492+i*2,106-i*.65,19,1,'#ed9179');
  for(const [x,y,h] of [[333,122,59],[313,123,85],[348,127,45],[365,128,35],[475,129,39],[490,117,55],[568,119,79],[588,120,108],[600,120,65]] as const)pine(x,y,h,'#130e32');
  ridge([91,88,105,115,107,128,139,143,123,115,107,117,98],'#120f30',4);
  for(let i=0;i<140;i++){
    const x=467+random()*160,y=117+random()*24;
    box(x,y,random()*3,1,random()<.16?'#ea8c81':'#45327f');
  }
}
