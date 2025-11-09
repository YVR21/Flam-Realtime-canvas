// server/server.js - minimal, optimized server
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const { ensureRoom, rooms } = require('./rooms');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, '..', 'client')));

function randomColor(){ return '#'+Math.floor(Math.random()*0xffffff).toString(16).padStart(6,'0'); }

function emitUndoState(roomId){
  const room = ensureRoom(roomId);
  const hidden = new Set(room.ops.filter(o=>o.type==='inverse').map(i=>i.payload && i.payload.targetOpId));
  const canUndo = room.ops.some(op=> (op.type==='stroke' || op.type==='clear') && !hidden.has(op.opId));
  const canRedo = Array.isArray(room.redoStack) && room.redoStack.length>0;
  io.to(roomId).emit('undo:state',{canUndo,canRedo});
}

io.on('connection', socket=>{
  socket.on('join', data=>{
    const roomId = (data&&data.room) || 'default';
    const room = ensureRoom(roomId);
    const used = new Set(Array.from(room.users.values()).map(u=>u.cursorColor).filter(Boolean));
    let cursorColor = randomColor();
    while(used.has(cursorColor)){ cursorColor = randomColor(); }
    const user = { id: socket.id, name: data.name||'Anon', color:'#000000', cursorColor };
    socket.join(roomId);
    room.users.set(socket.id, user);
    io.to(roomId).emit('user-joined', user);
    socket.emit('oplog:snapshot', { ops: room.ops, users: Array.from(room.users.values()) , nextSeq: room.nextSeq, canvasBg: room.canvasBg || 'light' });
    emitUndoState(roomId);
  });

  socket.on('requestState', d=>{
    const room = ensureRoom((d&&d.room)||'default');
    socket.emit('oplog:snapshot',{ ops: room.ops, users: Array.from(room.users.values()), nextSeq: room.nextSeq, canvasBg: room.canvasBg || 'light' });
    emitUndoState((d&&d.room)||'default');
  });

  socket.on('user:update', d=>{
    const room = ensureRoom((d&&d.room)||'default');
    const rec = room.users.get(socket.id) || { id: socket.id };
    if(d.name) rec.name = d.name;
    if(d.color) rec.color = d.color;
    room.users.set(socket.id, rec);
    io.to((d&&d.room)||'default').emit('user-updated', rec);
  });

  socket.on('stroke:start', d=>{
    const room = ensureRoom((d&&d.room)||'default');
    if(!d || !d.tempId) return;
    const partial = { points: (d.payload&&d.payload.points)||[], tool:d.payload.tool||'brush', color:d.payload.color||'#000', width:d.payload.width||4, author: socket.id, lastTs:Date.now() };
    room.partials.set(d.tempId, partial);
    socket.to((d&&d.room)||'default').emit('stroke:partial',{ tempId:d.tempId, userId:socket.id, payload: partial });
  });

  socket.on('stroke:update', d=>{
    const room = ensureRoom((d&&d.room)||'default');
    if(!d||!d.tempId) return;
    const existing = room.partials.get(d.tempId) || { points:[], tool:'brush', color:'#000', width:4, author:socket.id };
    if(d.payload && Array.isArray(d.payload.points) && d.payload.points.length) existing.points.push(...d.payload.points);
    room.partials.set(d.tempId, existing);
    socket.to((d&&d.room)||'default').emit('stroke:partial',{ tempId:d.tempId, userId:socket.id, payload: existing });
  });

  socket.on('stroke:end', d=>{
    const room = ensureRoom((d&&d.room)||'default');
    if(!d||!d.tempId) return;
    let payload = (d.payload && Array.isArray(d.payload.points) && d.payload.points.length) ? d.payload : null;
    if(!payload){
      const partial = room.partials.get(d.tempId);
      if(partial && partial.points && partial.points.length) payload = { points: partial.points.slice(), tool: partial.tool, color: partial.color, width: partial.width };
    }
    if(!payload) { room.partials.delete(d.tempId); return; }
    const op = { opId: uuidv4(), seq: room.nextSeq++, type:'stroke', author:socket.id, timestamp:Date.now(), payload };
    room.ops.push(op);
    room.partials.delete(d.tempId);
    room.redoStack = [];
    io.to((d&&d.room)||'default').emit('op:append', op);
    emitUndoState((d&&d.room)||'default');
  });

  socket.on('clear', d=>{
    const room = ensureRoom((d&&d.room)||'default');
    const op = { opId: uuidv4(), seq: room.nextSeq++, type:'clear', author:socket.id, timestamp:Date.now(), payload:{} };
    room.ops.push(op);
    if(room.partials && room.partials.clear) room.partials.clear();
    room.redoStack = [];
    io.to((d&&d.room)||'default').emit('op:append', op);
    emitUndoState((d&&d.room)||'default');
  });

  socket.on('undo', d=>{
    const room = ensureRoom((d&&d.room)||'default');
    const hiddenFromInverse = new Set(room.ops.filter(o=>o.type==='inverse').map(i=>i.payload && i.payload.targetOpId));
    const candidates = room.ops.filter(op=> (op.type==='stroke' || op.type==='clear') && !hiddenFromInverse.has(op.opId));
    if(!candidates.length){ socket.emit('undo:failed',{reason:'nothing-to-undo'}); emitUndoState((d&&d.room)||'default'); return; }
    candidates.sort((a,b)=> (b.seq||0)-(a.seq||0));
    const target = candidates[0];
    const inverse = { opId: uuidv4(), seq: room.nextSeq++, type:'inverse', author:socket.id, timestamp:Date.now(), payload:{ targetOpId: target.opId, targetSeq: target.seq } };
    room.ops.push(inverse);
    room.redoStack.push(target);
    io.to((d&&d.room)||'default').emit('op:append', inverse);
    io.to((d&&d.room)||'default').emit('op:hide', { targetOpId: target.opId, targetSeq: target.seq, by: socket.id });
    emitUndoState((d&&d.room)||'default');
  });

  socket.on('redo', d=>{
    const room = ensureRoom((d&&d.room)||'default');
    room.redoStack = room.redoStack || [];
    const tgt = room.redoStack.pop();
    if(!tgt){ socket.emit('redo:failed',{reason:'nothing-to-redo'}); emitUndoState((d&&d.room)||'default'); return; }
    const copy = Object.assign({}, tgt, { opId: uuidv4(), seq: room.nextSeq++, timestamp: Date.now() });
    room.ops.push(copy);
    io.to((d&&d.room)||'default').emit('op:append', copy);
    emitUndoState((d&&d.room)||'default');
  });

  socket.on('cursor', d=>{
    const room = ensureRoom((d&&d.room)||'default');
    const user = room.users.get(socket.id) || { cursorColor:'#000000', name:'' };
    socket.to((d&&d.room)||'default').emit('cursor', { userId: socket.id, x: d.x, y: d.y, name: user.name, color: user.color, cursorColor: user.cursorColor });
  });

  socket.on('theme:update', d=>{
    const room = ensureRoom((d&&d.room)||'default');
    room.canvasBg = d.theme || 'light';
    io.to((d&&d.room)||'default').emit('theme:update', { theme: room.canvasBg });
  });

  socket.on('disconnect', ()=>{
    for(const [rid, room] of rooms.entries()){
      if(room.users && room.users.has(socket.id)){ room.users.delete(socket.id); io.to(rid).emit('user-left', socket.id); }
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, ()=>console.log('listening on', PORT));
