window.CanvasApp = (function(){
  function create(canvas){
    const ctx = canvas.getContext('2d');
    function clear(){ ctx.save(); ctx.setTransform(1,0,0,1,0,0); ctx.clearRect(0,0,canvas.width,canvas.height); ctx.restore(); }
    function resize(){ const dpr = window.devicePixelRatio || 1; const rect = canvas.getBoundingClientRect(); canvas.width = Math.max(1, Math.floor(rect.width * dpr)); canvas.height = Math.max(1, Math.floor(rect.height * dpr)); ctx.setTransform(1,0,0,1,0,0); ctx.scale(dpr,dpr); }
    function drawStroke(payload){ if(!payload||!payload.points) return; strokeToContext(ctx,payload); }
    return { clear, resize, drawStroke };
  }
  function strokeToContext(ctx,payload){
    const pts = payload.points||[]; if(pts.length===0) return; const color = payload.color||'#000'; const width = payload.width||4; const tool = payload.tool||'brush';
    if(tool==='eraser'){ ctx.save(); ctx.globalCompositeOperation='destination-out'; ctx.lineWidth=width; ctx.lineCap='round'; ctx.lineJoin='round'; ctx.beginPath(); ctx.moveTo(pts[0].x,pts[0].y); for(let i=1;i<pts.length;i++){ const prev=pts[i-1], cur=pts[i]; const mx=(prev.x+cur.x)/2, my=(prev.y+cur.y)/2; ctx.quadraticCurveTo(prev.x,prev.y,mx,my); } ctx.lineTo(pts[pts.length-1].x, pts[pts.length-1].y); ctx.stroke(); ctx.restore(); return; }
    ctx.save(); ctx.globalCompositeOperation='source-over'; ctx.strokeStyle=color; ctx.lineWidth=width; ctx.lineCap='round'; ctx.lineJoin='round';
    if(pts.length===1){ ctx.beginPath(); ctx.arc(pts[0].x,pts[0].y,width/2,0,Math.PI*2); ctx.fillStyle=color; ctx.fill(); ctx.restore(); return; }
    ctx.beginPath(); ctx.moveTo(pts[0].x,pts[0].y); for(let i=1;i<pts.length;i++){ const prev=pts[i-1], cur=pts[i]; const mx=(prev.x+cur.x)/2, my=(prev.y+cur.y)/2; ctx.quadraticCurveTo(prev.x,prev.y,mx,my); } const last=pts[pts.length-1]; ctx.lineTo(last.x,last.y); ctx.stroke(); ctx.restore();
  }
  return { create };
})();
