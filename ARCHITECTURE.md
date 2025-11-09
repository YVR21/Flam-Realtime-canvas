# Architecture Overview
- Server: Express + Socket.io hosting static client and real-time events.
- Rooms: in-memory room store (server/rooms.js) with ops, partials, users, redoStack, nextSeq.
- Client: vanilla JS, Canvas drawing, socket.io client for sync.
- Undo/Redo: server picks highest seq visible op for undo, emits op:hide for immediate hide; inverse op recorded for history.
