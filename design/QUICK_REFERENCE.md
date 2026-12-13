# F09 & F10 Quick Reference

## 🎯 At a Glance

| Component | Backend | Frontend | WebSocket | Status |
|-----------|---------|----------|-----------|--------|
| **F09 Web Assistant** | ✅ | ✅ | ❌ (REST only) | 🟢 Ready |
| **F10 Chat** | ✅ | ✅ | ✅ | 🟢 Ready |

## 📂 Files Summary

### Frontend Files Created (3 files)
```
frontend/src/pages/WebAssistant.jsx      (5.9 KB) - F09 floating widget
frontend/src/pages/Chat.jsx              (10.4 KB) - F10 chat page
frontend/src/styles.css                  (+170 lines) - F09/F10 styling
```

### Frontend Files Modified (3 files)
```
frontend/src/App.jsx                     - Add Chat route
frontend/src/layout/AppLayout.jsx        - Import WebAssistant, add nav icon, integrate widget
frontend/src/api.js                      - No changes needed
```

### Backend Files (Already Complete)
```
backend/src/db/migrations/020_f09_web_assistant.sql
backend/src/db/migrations/021_f10_chat.sql
backend/src/lib/webAssistantProvider.js
backend/src/lib/chatWs.js
backend/src/modules/webAssistant.js
backend/src/modules/chat.js
backend/src/app.js
backend/src/server.js
backend/src/config.js
backend/.env.deploy
```

## 🔗 Routes & Navigation

### New Routes
```javascript
/chat                  → Chat page (teacher/staff)
/ws/chat              → WebSocket endpoint (authenticated)
```

### Bottom Nav Items (Mobile)
```
📱 Chat (teacher items)
```

### Sidebar Items (Desktop)
```
📱 Tin nhắn (Chat) - Under reports, before AI
❓ F09 Widget - Floating FAB anywhere
```

## 🔧 Configuration

### Enable Features
```env
# .env.deploy
FEATURE_F09=true
FEATURE_F10=true
LOCAL_AI_BASE_URL=http://10.0.50.2:11434/v1
LOCAL_AI_MODEL=local-default
```

### Disable Features (Default)
```env
FEATURE_F09=false    # F09 disabled
FEATURE_F10=false    # F10 disabled
```

## 🧪 Quick Test

### F09 Widget (1 min)
```
1. Open any page
2. Look for ❓ button (bottom-right on mobile)
3. Click → panel opens
4. Type "How to use this?"
5. See answer within 5-15 seconds
6. Click 👍 or 👎 to rate
```

### F10 Chat (1 min)
```
1. Click Chat icon in nav (📱) or sidebar
2. Load rooms (should show 1+ rooms)
3. Click room → load messages
4. Type message → press Enter
5. See message appear instantly
6. Check DevTools Network → WS tab for WebSocket
```

## 🚨 Common Issues

| Issue | Solution |
|-------|----------|
| Widget not showing | Check FEATURE_F09=true, page includes AppLayout |
| Chat page 404 | Check /chat route in App.jsx |
| WebSocket won't connect | Verify FEATURE_F10=true, JWT token valid |
| Local AI timeout | Check LOCAL_AI_BASE_URL reachable from server |
| Rate limit 429 | Wait 1 minute, limit is 10 req/min per user |
| Message not sending | Check room membership (user in room members) |

## 📊 API Endpoints

### F09 Web Assistant
```bash
# Create session
POST /api/web-assistant/sessions {}

# Send question
POST /api/web-assistant/sessions/:id/turns {
  request_id: string,
  question: string
}

# Rate answer
POST /api/web-assistant/turns/:id/feedback {
  helpful: boolean
}
```

### F10 Chat
```bash
# List rooms
GET /api/chat/rooms

# Get messages
GET /api/chat/rooms/:room_id/messages?limit=50

# Send message
POST /api/chat/rooms/:room_id/messages {
  client_msg_id: string,
  text: string
}

# Delete message
DELETE /api/chat/messages/:msg_id

# Report message
POST /api/chat/messages/:msg_id/report {
  reason: string
}

# WebSocket
ws://host/ws/chat?token=JWT
{ type: 'subscribe', room_id: uuid }
```

## 🧠 Architecture

### Frontend Flow
```
App.jsx
  ↓
AppLayout.jsx
  ├─→ WebAssistantWidget (F09)
  │    ├─→ POST /api/web-assistant/sessions
  │    ├─→ POST /api/web-assistant/sessions/:id/turns
  │    └─→ POST /api/web-assistant/turns/:id/feedback
  │
  └─→ Chat.jsx (F10 page)
       ├─→ GET /api/chat/rooms
       ├─→ GET /api/chat/rooms/:id/messages
       ├─→ POST /api/chat/rooms/:id/messages
       └─→ WebSocket (/ws/chat)
            ├─→ subscribe
            ├─→ message.created
            ├─→ message.hidden
            └─→ membership.revoked
```

### Backend Flow
```
Express App
  ├─→ /api/web-assistant/* → webAssistant.js
  │    ├─→ AI routing: LOCAL → OpenAI → FAQ
  │    └─→ Database: wa_sessions, wa_turns, wa_feedback
  │
  └─→ /api/chat/* → chat.js
  │    ├─→ Database: chat_rooms, chat_messages, chat_members
  │    └─→ WebSocket: chatWs.js
  │
  └─→ /ws/chat → WebSocket handler
       ├─→ Auth via JWT
       ├─→ Subscribe to room
       └─→ Broadcast events
```

## ✅ Deployment Steps

```bash
# 1. Database
psql -U postgres -d teacher_workspace \
  -f backend/src/db/migrations/020_f09_web_assistant.sql
psql -U postgres -d teacher_workspace \
  -f backend/src/db/migrations/021_f10_chat.sql

# 2. Backend
cd backend
npm install  # Install 'ws'
export FEATURE_F09=true FEATURE_F10=true
pm2 restart teacher-api

# 3. Frontend
cd frontend
npm run build
cp -r dist/* /var/www/teacher-workspace/

# 4. Verify
curl http://localhost:3000/api/health
# Should show: { status: 'ok', features: { f09: true, f10: true } }
```

## 📱 Responsive Breakpoints

| Device | Behavior | Notes |
|--------|----------|-------|
| Mobile | FAB F09, sidebar hidden | Full-width chat, bottom nav |
| Tablet | FAB F09, sidebar hidden | Full-width chat, bottom nav |
| Desktop (< 1024px) | FAB F09, sidebar hidden | Full-width chat, bottom nav |
| Desktop (≥ 1024px) | Panel F09, sidebar visible | 280px sidebar, desktop nav |

## 🎨 Design System

### Colors Used
```css
--primary: #5b5bf6          /* Blue - buttons, highlights */
--primary-50: #efefff       /* Light blue - backgrounds */
--surface: #ffffff          /* White - cards, text areas */
--surface-2: #f8f9fd        /* Light gray - hover states */
--muted: #6b7186            /* Gray - secondary text */
--red: #ef4444              /* Red - errors, delete */
--green: #12b886            /* Green - success, online status */
```

### UI Components
```css
.card                      /* White container with shadow */
.btn / .btn-primary        /* Button variants */
.input / .textarea         /* Form inputs */
.badge                     /* Unread count pill */
.spinner                   /* Loading indicator */
.row / .col / .stack       /* Layout helpers */
```

## 🔒 Security Checklist

- ✅ JWT authentication on all endpoints
- ✅ Rate limiting: 10 req/min (F09), 20 req/min (F10)
- ✅ XSS protection: HTML escaping
- ✅ SQL injection prevention: Parameterized queries
- ✅ Message validation: Length limits (500 F09, 2000 F10)
- ✅ Membership check: 403 on unauthorized send
- ✅ Soft delete: Messages marked DELETED, not removed
- ✅ Audit log: chat_audit tracks who deleted/hid messages

## 📈 Monitoring

### Logs to Check
```bash
# Backend
pm2 logs teacher-api | grep -E 'F09|F10|WebSocket|circuit'

# Frontend (Browser Console)
localStorage.getItem('tw.token')    # JWT present?
ws = new WebSocket(...)             # WebSocket connects?
```

### Metrics to Track
```
F09:
  - Answer latency (target < 15s)
  - Local AI availability (uptime %)
  - Fallback rate (should be < 10%)

F10:
  - WebSocket connections (concurrent)
  - Message delivery latency (target < 100ms)
  - Room load time (target < 1s)
```

## 🎓 Learning Resources

- [React Hooks](https://react.dev/reference/react)
- [WebSocket API](https://developer.mozilla.org/en-US/docs/Web/API/WebSocket)
- [Express.js Guide](https://expressjs.com/)
- [PostgreSQL JSON](https://www.postgresql.org/docs/current/datatype-json.html)
- [JWT Auth](https://jwt.io/)

---

**Last Updated**: Dec 6, 2026 | **Status**: Production Ready ✅
