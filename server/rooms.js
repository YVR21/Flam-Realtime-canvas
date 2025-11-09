// server/rooms.js - minimal room store with nextSeq
const rooms = new Map();
function makeRoom(id){ return { id, users: new Map(), ops: [], partials: new Map(), redoStack: [], nextSeq: 1, canvasBg: 'light' }; }
function ensureRoom(id){ if(!rooms.has(id)) rooms.set(id, makeRoom(id)); const r=rooms.get(id); if(typeof r.nextSeq!=='number') r.nextSeq=1; if(!r.partials) r.partials=new Map(); if(!r.users) r.users=new Map(); if(!Array.isArray(r.ops)) r.ops=[]; if(!Array.isArray(r.redoStack)) r.redoStack=[]; return r; }
module.exports = { ensureRoom, rooms };
