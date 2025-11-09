(function(){
  const socket = io();
  const canvas = document.getElementById('canvas');
  const app = CanvasApp.create(canvas);
  const nameInput = document.getElementById('name');
  const joinBtn = document.getElementById('joinBtn');
  const btnBrush = document.getElementById('btnBrush');
  const btnEraser = document.getElementById('btnEraser');
  const clearBtn = document.getElementById('clearBtn');
  const colorInp = document.getElementById('color');
  const widthInp = document.getElementById('width');
  const widthLabel = document.getElementById('widthLabel');
  const undoBtn = document.getElementById('undoBtn');
  const redoBtn = document.getElementById('redoBtn');
  const usersDiv = document.getElementById('users');
  const themeToggle = document.getElementById('themeToggle');

  let room='default', me={id:null,name:'',color:colorInp.value,cursorColor:null};
  let oplog=[], inProgressRemote={}, usersMap=new Map(), hiddenSet=new Set();
  let tool='brush', strokeColor=colorInp.value, strokeWidth=+widthInp.value;
  let drawing=false, tempId=null, fullStroke=[], batch=[], BATCH=8;
  // added for cursor throttling (small, non-invasive)
  let lastCursor = null, cursorMoving = false, CURSOR_INTERVAL_MS = 60;

  function applyTheme(t){ const DARK='#071126', LIGHT='#ffffff'; document.documentElement.style.setProperty('--canvas-bg', t==='dark'?DARK:LIGHT); canvas.style.backgroundColor = t==='dark'?DARK:LIGHT; document.body.classList.toggle('dark', t==='dark'); document.body.classList.toggle('light', t!=='dark'); app.resize(); render(); }

  window.addEventListener('resize', ()=>{ app.resize(); render(); });
  app.resize();

  btnBrush.addEventListener('click', ()=>{ tool='brush'; btnBrush.classList.add('selected'); btnEraser.classList.remove('selected'); });
  btnEraser.addEventListener('click', ()=>{ tool='eraser'; btnEraser.classList.add('selected'); btnBrush.classList.remove('selected'); });
  colorInp.addEventListener('input', e=>{ strokeColor=e.target.value; me.color=strokeColor; socket.emit('user:update',{ room, color: strokeColor }); });
  widthInp.addEventListener('input', e=>{ strokeWidth=+e.target.value; widthLabel.textContent=strokeWidth; });
  clearBtn.addEventListener('click', ()=> socket.emit('clear',{ room }));
  undoBtn.addEventListener('click', ()=> socket.emit('undo',{ room }));
  redoBtn.addEventListener('click', ()=> socket.emit('redo',{ room }));
  themeToggle.addEventListener('change', e=>{ const t = e.target.checked ? 'dark' : 'light'; applyTheme(t); socket.emit('theme:update',{ room, theme: t }); });
  joinBtn.addEventListener('click', ()=>{ me.name = nameInput.value || 'Anon'; socket.emit('join',{ room, name: me.name }); socket.emit('requestState',{ room }); joinBtn.disabled=true; });

  function posFromEvent(e){ const r=canvas.getBoundingClientRect(); return { x: (e.clientX - r.left), y: (e.clientY - r.top), t: Date.now() }; }
  canvas.addEventListener('pointerdown', e=>{ e.preventDefault(); canvas.setPointerCapture(e.pointerId); drawing=true; tempId='t-'+Date.now()+'-'+Math.random().toString(36).slice(2,6); const p=posFromEvent(e); fullStroke=[p]; batch=[p]; render(); socket.emit('stroke:start',{ room, tempId, payload:{ points:[p], tool, color: strokeColor, width: strokeWidth } }); });

  // updated pointermove: keep drawing logic intact, but store cursor pos and mark moving for throttled emitter
  canvas.addEventListener('pointermove', e=>{
    if(!drawing) return;
    const p=posFromEvent(e);
    fullStroke.push(p);
    batch.push(p);
    render();
    if(batch.length>=BATCH){
      socket.emit('stroke:update',{ room, tempId, payload:{ points: batch.slice() } });
      batch=[ batch[batch.length-1] ];
    }

    // store cursor for throttled emission (more reliable than Date.now()%100===0)
    lastCursor = { x: p.x, y: p.y };
    cursorMoving = true;
  });

  window.addEventListener('pointerup', ()=>{ if(!drawing) return; drawing=false; if(batch.length) socket.emit('stroke:update',{ room, tempId, payload:{ points: batch.slice() } }); const payload={ points: fullStroke.slice(), tool, color: strokeColor, width: strokeWidth }; socket.emit('stroke:end',{ room, tempId, payload }); fullStroke=[]; batch=[]; tempId=null; render(); });

  socket.on('connect', ()=>{ me.id = socket.id; joinBtn.disabled=false; socket.emit('requestState',{ room }); });
  socket.on('oplog:snapshot', data=>{ oplog = Array.isArray(data.ops)? data.ops.slice() : []; usersMap.clear(); (data.users||[]).forEach(u=> usersMap.set(u.id,u)); refreshUsers(); applyTheme(data.canvasBg||'light'); render(); });
  socket.on('op:append', op=>{ if(op && op.type==='clear'){ inProgressRemote={}; fullStroke=[]; batch=[]; tempId=null; drawing=false; } oplog.push(op); render(); });
  socket.on('stroke:partial', d=>{ inProgressRemote[d.tempId] = { payload: d.payload, ts:Date.now(), userId: d.userId }; for(const k in inProgressRemote) if(Date.now()-inProgressRemote[k].ts>4000) delete inProgressRemote[k]; render(); });
  socket.on('op:hide', d=>{ if(!d || !d.targetOpId) return; hiddenSet.add(d.targetOpId); render(); });
  socket.on('cursor', d=>{ if(!d) return; const prev = usersMap.get(d.userId) || {}; usersMap.set(d.userId, { id:d.userId, name:d.name||prev.name||'Anon', cursorColor: d.cursorColor || prev.cursorColor || '#000' }); refreshUsers(); showCursor(d.userId,d.x,d.y); });
  socket.on('user-joined', u=>{ usersMap.set(u.id,u); refreshUsers(); });
  socket.on('user-updated', u=>{ usersMap.set(u.id,u); refreshUsers(); });
  socket.on('user-left', id=>{ usersMap.delete(id); refreshUsers(); const cur=document.getElementById('cursor-'+id); if(cur) cur.remove(); });
  socket.on('undo:state', s=>{ undoBtn.disabled = !s.canUndo; redoBtn.disabled = !s.canRedo; });

  function computeVisible(){ const hiddenFromInverse = new Set(oplog.filter(o=>o.type==='inverse').map(i=>i.payload&&i.payload.targetOpId)); const hidden = new Set([...hiddenFromInverse, ...Array.from(hiddenSet)]); return oplog.filter(op=> (op.type==='stroke' || op.type==='clear') && !hidden.has(op.opId)); }

  function render(){
    app.resize();
    const ctx = canvas.getContext('2d');
    ctx.save(); ctx.setTransform(1,0,0,1,0,0); ctx.clearRect(0,0,canvas.width,canvas.height); ctx.restore();
    const visible = computeVisible();
    for(const op of visible){
      if(op.type==='clear'){ ctx.save(); ctx.setTransform(1,0,0,1,0,0); ctx.clearRect(0,0,canvas.width,canvas.height); ctx.restore(); continue; }
      if(op.type==='stroke') app.drawStroke(op.payload);
    }
    for(const k in inProgressRemote){ const p = inProgressRemote[k] && inProgressRemote[k].payload; if(p) app.drawStroke(p); }
    if(Array.isArray(fullStroke) && fullStroke.length) app.drawStroke({ points: fullStroke, color: strokeColor, width: strokeWidth, tool });
  }

  function refreshUsers(){ usersDiv.innerHTML=''; for(const u of usersMap.values()){ const el = document.createElement('div'); el.className='user-dot'; const dot=document.createElement('div'); dot.className='user-color'; dot.style.background = u.cursorColor || '#000'; el.appendChild(dot); const txt=document.createElement('div'); txt.textContent = u.name||'Anon'; el.appendChild(txt); usersDiv.appendChild(el); } }

  function showCursor(id,x,y){ const stored = usersMap.get(id) || {}; const color = stored.cursorColor || '#000'; const name = stored.name || '?'; const initial = name.trim()[0] ? name.trim()[0].toUpperCase() : '?'; let el = document.getElementById('cursor-'+id); if(!el){ el = document.createElement('div'); el.id = 'cursor-'+id; el.className='cursor'; el.textContent = initial; document.body.appendChild(el); } el.style.background = color; const rect = canvas.getBoundingClientRect(); el.style.left = (rect.left + x) + 'px'; el.style.top = (rect.top + y) + 'px'; }

  // --- cursor emitter (throttled) ---
  setInterval(() => {
    if (!cursorMoving || !lastCursor) return;
    // include name so other clients can render initials immediately
    socket.emit('cursor', { room, x: lastCursor.x, y: lastCursor.y, name: me.name || 'Anon' });
    cursorMoving = false;
  }, CURSOR_INTERVAL_MS);

})();
