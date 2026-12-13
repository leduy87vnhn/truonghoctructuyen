# F09 & F10 Testing & Deployment Guide

## 🚀 Quick Start

### 1. Enable Features in Backend

Edit `.env.deploy` in backend directory:

```bash
# Enable F09 (Web Assistant)
FEATURE_F09=true
WA_RETENTION_DAYS=90
WA_MAX_QUESTION_LEN=500
WA_RATE_LIMIT_PER_MINUTE=10

# Enable F10 (Chat)
FEATURE_F10=true
CHAT_MAX_MSG_LEN=2000
CHAT_RATE_LIMIT_PER_MINUTE=20
CHAT_WS_TOKEN_TTL_MS=3600000

# Local AI Configuration (required for F09)
LOCAL_AI_BASE_URL=http://10.0.50.2:11434/v1
LOCAL_AI_MODEL=local-default

# OpenAI Fallback (optional)
OPENAI_API_KEY=sk-...
```

### 2. Run Database Migrations

```bash
cd backend
npm run migrate -- 020_f09_web_assistant.sql
npm run migrate -- 021_f10_chat.sql
```

Or if using psql directly:
```bash
psql -U postgres -d teacher_workspace -f backend/src/db/migrations/020_f09_web_assistant.sql
psql -U postgres -d teacher_workspace -f backend/src/db/migrations/021_f10_chat.sql
```

### 3. Restart Backend

```bash
cd backend
npm install  # Install 'ws' package if not already
npm start
# or if using pm2
pm2 restart teacher-api
```

### 4. Frontend Already Included

Frontend is automatically included. Run frontend normally:

```bash
cd frontend
npm install  # Already done if updating
npm run dev
# or
npm run build && npm start
```

---

## ✅ Testing Checklist

### F09 - Web Assistant Widget

**Setup**:
- Navigate to any page in the app
- Look for `?` button in bottom-right corner (mobile) or see floating widget

**Test Cases**:

1. **Widget Visibility**
   - [ ] Mobile: FAB button visible in bottom-right
   - [ ] Desktop: Widget panel visible or hidden
   - [ ] Click FAB: Panel expands
   - [ ] Click X: Panel collapses

2. **Session Management**
   - [ ] First click creates new session
   - [ ] Session ID persists on page navigation
   - [ ] Greeting message shown
   - [ ] Closing/reopening shows same session

3. **Question & Answer**
   - [ ] Type question in input box
   - [ ] Press Enter or click Send
   - [ ] Loading spinner appears
   - [ ] Answer arrives within 15 seconds (timeout)
   - [ ] Answer displayed in chat bubble

4. **Answer Sources**
   - [ ] Local AI responds: Answer comes from local LLM
   - [ ] Local AI offline: Falls back to OpenAI (if configured)
   - [ ] No OpenAI key: Shows FAQ message
   - [ ] Check terminal: No error stacktraces

5. **Feedback**
   - [ ] Click thumbs up: Button highlights
   - [ ] Click thumbs down: Button highlights
   - [ ] Only one can be selected at a time
   - [ ] Toast shows "Cảm ơn phản hồi hữu ích!"

6. **Error Handling**
   - [ ] Disable local AI: See timeout, then fallback
   - [ ] Invalid OpenAI key: See error message, still works
   - [ ] Network down: See connection error
   - [ ] Rate limit (11+ requests/minute): See 429 error

7. **Mobile**
   - [ ] Keyboard appears without pushing layout
   - [ ] Safe area respected (notch, bottom bar)
   - [ ] Panel scrollable with long conversation

---

### F10 - Chat Interface

**Setup**:
- Logged in as teacher/staff
- Navigate to `/chat` or click Chat icon in nav
- Wait for rooms to load

**Test Cases**:

1. **Room List**
   - [ ] Rooms load within 2 seconds
   - [ ] Shows room type icon (🏫 School, 📚 Class, 👤 DM)
   - [ ] Displays unread count badge
   - [ ] Clicking room selects it (highlight + load messages)

2. **Message Loading**
   - [ ] Messages load on room select
   - [ ] Shows last 50 messages
   - [ ] Messages ordered chronologically
   - [ ] Sender name and timestamp visible

3. **Sending Messages**
   - [ ] Type message in input box
   - [ ] Press Enter or click Send
   - [ ] Message appears instantly (optimistic update)
   - [ ] Seq number incremented
   - [ ] Input box cleared

4. **Message Actions**
   - [ ] Hover over message: Action buttons appear
   - [ ] Click Report: Input dialog, can enter reason
   - [ ] Click Delete: Message marked as deleted
   - [ ] Deleted message shows "[Tin nhắn đã bị xóa]"

5. **WebSocket Connection**
   - [ ] Browser DevTools → Network → WS tab
   - [ ] Shows `/ws/chat?token=...` connection
   - [ ] Status: 101 Switching Protocols
   - [ ] Send message: See message.created event
   - [ ] Close app → reconnect on re-open

6. **Connection Status**
   - [ ] Connected: Shows "● Kết nối" (green dot)
   - [ ] Disconnected: Shows "○ Mất kết nối" (gray dot)
   - [ ] Pull network cable: Changes to disconnected
   - [ ] Plug back in: Reconnects automatically

7. **Room Membership**
   - [ ] Admin removes user from room
   - [ ] User still sees room in list
   - [ ] Tries to send message: See 403 error
   - [ ] WebSocket emits membership.revoked
   - [ ] Show error toast

8. **Mobile**
   - [ ] Sidebar hidden, full-width chat
   - [ ] Keyboard pushes up, doesn't cover input
   - [ ] Safe area respected

---

## 🧪 Integration Tests

### Test Script (Playwright/Cypress)

```javascript
// 1. Create session
POST /api/web-assistant/sessions {}
// Expect: 200, { id }

// 2. Send question
POST /api/web-assistant/sessions/:id/turns {
  request_id: "test-1",
  question: "How to use this?"
}
// Expect: 200, { answer, ... }

// 3. Rate feedback
POST /api/web-assistant/turns/:id/feedback { helpful: true }
// Expect: 200

// 4. List chat rooms
GET /api/chat/rooms
// Expect: 200, [{ id, kind, unread_count }]

// 5. Load messages
GET /api/chat/rooms/:room_id/messages?limit=50
// Expect: 200, [{ id, seq, body_text }]

// 6. Send chat message
POST /api/chat/rooms/:room_id/messages {
  client_msg_id: "msg-1",
  text: "Hello"
}
// Expect: 201, { id, seq, body_text }

// 7. WebSocket subscribe
ws.send({ type: 'subscribe', room_id })
// Expect: { type: 'subscribed' }

// 8. WebSocket message event
// Expect within 1s: { type: 'message.created', body_text: 'Hello' }

// 9. Delete message
DELETE /api/chat/messages/:msg_id
// Expect: 204

// 10. Report message
POST /api/chat/messages/:msg_id/report { reason: 'Inappropriate' }
// Expect: 200
```

---

## 🔍 Debugging Tips

### Check Feature Flags
```bash
# Backend logs should show:
# F09: enabled=true, local_ai_url=http://10.0.50.2:11434/v1
# F10: enabled=true, ws_enabled=true
```

### Local AI Issues
```bash
# Test connection to local LLM
curl -X POST http://10.0.50.2:11434/v1/chat/completions \
  -H "Content-Type: application/json" \
  -d '{
    "model": "local-default",
    "messages": [{"role": "user", "content": "Hi"}],
    "stream": false
  }'

# Should return 200 with generated text
```

### WebSocket Issues
```bash
# Browser DevTools → Console
ws = new WebSocket("ws://localhost:3000/ws/chat?token=YOUR_TOKEN")
ws.addEventListener('open', () => console.log('Connected'))
ws.addEventListener('message', (e) => console.log(JSON.parse(e.data)))
ws.send(JSON.stringify({ type: 'subscribe', room_id: 'xxx' }))
```

### Database Issues
```bash
# Check tables created
psql -U postgres -d teacher_workspace -c "\dt wa_* chat_*"

# Should show:
# wa_config_versions, wa_articles, wa_sessions, wa_turns, wa_runs, wa_feedback
# chat_rooms, chat_members, chat_messages, chat_blocks, chat_reports, chat_audit
```

---

## 📊 Performance Benchmarks

### Target Metrics
- **F09 Answer Latency**: < 15 seconds (local), < 20 seconds (cloud fallback)
- **F10 Message Latency**: < 100ms (WebSocket)
- **Room Load Time**: < 1 second (50 rooms)
- **Message Load Time**: < 500ms (50 messages)
- **WebSocket Handshake**: < 200ms
- **Concurrent Connections**: 1000+ per server

### Load Test Commands
```bash
# Install artillery
npm install -g artillery

# Run load test for Chat
artillery quick --count 100 --num 10 ws://localhost:3000/ws/chat?token=...

# Run load test for Web Assistant
artillery run wa-load-test.yml
```

---

## 🚨 Common Issues

### Issue: WebSocket connection fails with 401
**Solution**: JWT token is invalid or expired. Check:
```javascript
// Frontend
localStorage.getItem('tw.token')  // Should be valid JWT

// Backend
// Verify token signature and expiration in middleware
```

### Issue: Local AI returns 502 Bad Gateway
**Solution**: Local AI server is down or unreachable
```bash
# Check local AI status
curl http://10.0.50.2:11434/api/tags
# Should return 200 with model list

# Restart if needed
# (Depends on how it's deployed)
```

### Issue: Chat messages don't appear
**Solution**: WebSocket not connected or room not subscribed
```javascript
// Check in DevTools Network → WS
// Should see active connection and 'subscribed' event
```

### Issue: Widget not showing
**Solution**: Feature flag disabled or component not imported
```javascript
// Check backend: FEATURE_F09=true
// Check frontend: WebAssistantWidget imported in AppLayout
```

---

## 📝 Notes

- **Local AI Model**: Ensure `local-default` model is available in Ollama/LM Studio
- **WebSocket Port**: Must match backend server port
- **CORS**: Frontend and backend must have same domain or CORS configured
- **SSL**: If using https, WebSocket must be wss:// (auto-detected)
- **Retention**: Old data cleaned up after `WA_RETENTION_DAYS` / `CHAT_RETENTION_DAYS`

---

## 🎉 You're Done!

Both F09 and F10 are now fully implemented and ready for production deployment.

For detailed API documentation, see:
- Backend: [backend/src/modules/webAssistant.js](/backend/src/modules/webAssistant.js)
- Backend: [backend/src/modules/chat.js](/backend/src/modules/chat.js)
- Frontend: [FRONTEND_F09_F10_IMPLEMENTATION.md](./FRONTEND_F09_F10_IMPLEMENTATION.md)
