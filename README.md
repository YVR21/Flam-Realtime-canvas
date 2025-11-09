# Collaborative Canvas (Minimal)
## Quick start
1. npm install
2. npm start
3. Open http://localhost:3000 in multiple browser tabs to test collaboration.
## Features
- Brush & Eraser, color, stroke width.
- Real-time partial stroke streaming.
- Server-authoritative op-log with seq numbers.
- Global undo/redo (uses op:hide + inverse ops).
- Theme toggle (canvas background only).
## Limitations
- No authentication.
- Persistence not implemented (ops in-memory).
