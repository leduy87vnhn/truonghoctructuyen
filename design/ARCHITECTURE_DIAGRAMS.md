# F09 & F10 Architecture Diagrams

## System Architecture Overview

```
┌─────────────────────────────────────────────────────────────────┐
│                        CLIENT (Browser)                         │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│  ┌──────────────────────┐         ┌──────────────────────┐    │
│  │  F09 Widget          │         │  F10 Chat Page       │    │
│  │  ┌────────────────┐  │         │  ┌────────────────┐  │    │
│  │  │ Question Input │  │         │  │ Room Sidebar   │  │    │
│  │  └────────────────┘  │         │  └────────────────┘  │    │
│  │  ┌────────────────┐  │         │  ┌────────────────┐  │    │
│  │  │ Chat History   │  │         │  │ Messages       │  │    │
│  │  │ (Auto-scroll)  │  │         │  │ (Seq ordered)  │  │    │
│  │  └────────────────┘  │         │  └────────────────┘  │    │
│  │  ┌────────────────┐  │         │  ┌────────────────┐  │    │
│  │  │ Feedback BTN   │  │         │  │ Input + Send   │  │    │
│  │  │ (👍 👎)       │  │         │  └────────────────┘  │    │
│  │  └────────────────┘  │         │                      │    │
│  └────────────────────────────────────────────────────────┘    │
│                                                                 │
│  ┌──────────────────────────────────────────────────────────┐  │
│  │              Shared UI Components                        │  │
│  │  - AppLayout (topbar, sidebar, bottom nav)             │  │
│  │  - Navigation (icons, routing)                         │  │
│  │  - Design system (colors, spacing, fonts)             │  │
│  └──────────────────────────────────────────────────────────┘  │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
              │                                    │
              │ REST API (fetch)                  │ WebSocket (ws://)
              │ POST /api/web-assistant/*         │ ws://host/ws/chat
              │                                    │
              ▼                                    ▼
┌─────────────────────────────────────────────────────────────────┐
│                      SERVER (Express)                           │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│  ┌──────────────────────┐         ┌──────────────────────┐    │
│  │  F09 Router          │         │  F10 Router          │    │
│  │  /web-assistant/*    │         │  /chat/*             │    │
│  └──────────────────────┘         └──────────────────────┘    │
│           │                                   │                │
│           ▼                                   ▼                │
│  ┌──────────────────────┐         ┌──────────────────────┐    │
│  │ webAssistant.js      │         │ chat.js              │    │
│  │ - Session CRUD       │         │ - Room mgmt          │    │
│  │ - Turn creation      │         │ - Message CRUD       │    │
│  │ - Feedback rating    │         │ - Block/report       │    │
│  └──────────────────────┘         └──────────────────────┘    │
│           │                                   │                │
│           ▼                                   ▼                │
│  ┌──────────────────────┐         ┌──────────────────────┐    │
│  │ webAssistantProvider │         │ chatWs.js            │    │
│  │ - AI routing         │         │ - Auth (JWT)         │    │
│  │   LOCAL_FIRST        │         │ - Subscribe/unsub    │    │
│  │   → OpenAI           │         │ - Event broadcast    │    │
│  │   → FAQ              │         │ - Membership check   │    │
│  │ - Circuit breaker    │         │ - In-memory pub/sub  │    │
│  │ - KB search          │         └──────────────────────┘    │
│  └──────────────────────┘                     │                │
│           │                                   │                │
│           ▼                                   ▼                │
│  ┌──────────────────────────────────────────────────────────┐  │
│  │              PostgreSQL Database                        │  │
│  │                                                         │  │
│  │  F09 Tables:                 F10 Tables:              │  │
│  │  - wa_config_versions        - chat_rooms            │  │
│  │  - wa_articles               - chat_members          │  │
│  │  - wa_article_versions       - chat_messages         │  │
│  │  - wa_sessions               - chat_dm_pairs         │  │
│  │  - wa_turns                  - chat_blocks           │  │
│  │  - wa_runs (circuit)         - chat_reports          │  │
│  │  - wa_feedback               - chat_audit            │  │
│  │                                                        │  │
│  └──────────────────────────────────────────────────────────┘  │
│                                                                 │
│  ┌──────────────────────┐         ┌──────────────────────┐    │
│  │  External AI         │         │  Optional: Redis     │    │
│  │  - Local Ollama      │         │  (for multi-instance)│    │
│  │  - OpenAI API        │         │                      │    │
│  │                      │         │  Current: in-memory  │    │
│  │  http://10.0.50.2    │         │  subscriptions       │    │
│  │  :11434/v1           │         │                      │    │
│  └──────────────────────┘         └──────────────────────┘    │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
```

---

## F09 (Web Assistant) Flow Diagram

```
┌─────────────────────────────────────────────────────────────────┐
│                     User Interaction                            │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│     Click ❓ FAB              Load Page                         │
│        │                        │                              │
│        ▼                        ▼                              │
│   ┌──────────────┐      ┌──────────────┐                      │
│   │ Open Widget  │      │ Check if has │                      │
│   │              │      │ sessionId    │                      │
│   │ Show greeting│      │ in state     │                      │
│   └──────────────┘      └──────────────┘                      │
│        │                     │      │                         │
│        │ No session          │ Has session                    │
│        │                     │      │                         │
│        └─────────┬───────────┘      │                        │
│                  ▼                  ▼                         │
│            ┌──────────────┐    ┌────────────┐               │
│            │ POST /ws     │    │ Reuse it   │               │
│            │ sessions     │    │ (persist)  │               │
│            └──────────────┘    └────────────┘               │
│                  │                  │                        │
│                  └────┬─────────────┘                        │
│                       ▼                                      │
│            ┌──────────────────────┐                         │
│            │ User types question  │                         │
│            └──────────────────────┘                         │
│                       │                                      │
│                       ▼                                      │
│            ┌──────────────────────┐                         │
│            │ POST /turns/:id      │                         │
│            │ { question: "..." }  │                         │
│            └──────────────────────┘                         │
│                       │                                      │
│                       ▼                                      │
│            ┌──────────────────────┐                         │
│            │ Show spinner         │                         │
│            │ "Đang xử lý…"        │                         │
│            └──────────────────────┘                         │
│                       │                                      │
└───────────────────────┼──────────────────────────────────────┘
                        │
              Backend Processing
                        │
┌───────────────────────▼──────────────────────────────────────────┐
│                                                                 │
│          ┌────────────────────────────┐                        │
│          │ webAssistantProvider.route │                        │
│          └────────────────────────────┘                        │
│                       │                                        │
│    ┌──────────────────┼──────────────────┐                    │
│    │                  │                  │                    │
│    ▼                  ▼                  ▼                    │
│ ┌────────┐      ┌──────────┐      ┌──────────┐              │
│ │ Try    │      │ Try      │      │ Use FAQ  │              │
│ │ LOCAL  │─────▶│ OpenAI   │─────▶│ from KB  │              │
│ │ AI     │      │ (if fall)│      │          │              │
│ │        │      │          │      │          │              │
│ │POST to │      │Call API  │      │Full-text │              │
│ │Ollama  │      │          │      │search    │              │
│ │        │      │          │      │          │              │
│ └────────┘      └──────────┘      └──────────┘              │
│    │ 503/           │ Success        │ 1-5 results           │
│    │ timeout        │                │                       │
│    └────────┐       │                │                       │
│             │       │                │                       │
│    ┌────────▼───────▼────────────────▼──────┐               │
│    │   Return answer to frontend            │               │
│    │   { answer: "...", sources: [...] }   │               │
│    └────────────────────────────────────────┘               │
│                                                             │
└─────────────────────────────────────────────────────────────┘
                        │
              Frontend Display
                        │
┌───────────────────────▼──────────────────────────────────────────┐
│                                                                 │
│            ┌──────────────────────────┐                        │
│            │ Hide spinner             │                        │
│            │ Show answer bubble       │                        │
│            │ Scroll to bottom         │                        │
│            └──────────────────────────┘                        │
│                       │                                        │
│                       ▼                                        │
│            ┌──────────────────────────┐                        │
│            │ User clicks 👍 or 👎    │                        │
│            │ POST /turns/:id/feedback │                        │
│            │ { helpful: true/false }  │                        │
│            └──────────────────────────┘                        │
│                       │                                        │
│                       ▼                                        │
│            ┌──────────────────────────┐                        │
│            │ Toast: "Cảm ơn!"         │                        │
│            │ Button highlights        │                        │
│            └──────────────────────────┘                        │
│                                                                │
└─────────────────────────────────────────────────────────────────┘
```

---

## F10 (Chat) Flow Diagram

```
┌─────────────────────────────────────────────────────────────────┐
│                     Page Load & Connection                      │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│     Open /chat route                                           │
│        │                                                       │
│        ▼                                                       │
│   ┌───────────────────┐                                       │
│   │ Load rooms        │                                       │
│   │ GET /chat/rooms   │                                       │
│   └───────────────────┘                                       │
│        │                                                       │
│        ▼                                                       │
│   ┌───────────────────┐                                       │
│   │ Display room list │                                       │
│   │ with badges       │                                       │
│   └───────────────────┘                                       │
│        │                                                       │
│        ▼                                                       │
│   ┌───────────────────┐                                       │
│   │ User clicks room  │                                       │
│   └───────────────────┘                                       │
│        │                                                       │
│        ▼                                                       │
│   ┌───────────────────────────────────────┐                  │
│   │ Parallel actions:                     │                  │
│   │  1. GET messages (last 50)            │                  │
│   │  2. Connect WebSocket                 │                  │
│   └───────────────────────────────────────┘                  │
│        │                │                                     │
│        │                │                                     │
└────────┼────────────────┼─────────────────────────────────────┘
         │                │
         ▼                ▼
    HTTP                WebSocket
    
┌─────────────────────────────────────────────────────────────────┐
│                   Message Load (HTTP)                           │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│  GET /chat/rooms/:id/messages?limit=50                         │
│           │                                                     │
│           ▼                                                     │
│  ┌────────────────────────────┐                               │
│  │ Query last 50 messages     │                               │
│  │ Order by seq DESC, LIMIT 50│                               │
│  └────────────────────────────┘                               │
│           │                                                     │
│           ▼                                                     │
│  ┌────────────────────────────┐                               │
│  │ Reverse array (oldest→new) │                               │
│  │ Render in chat area        │                               │
│  │ Scroll to bottom           │                               │
│  └────────────────────────────┘                               │
│                                                                │
└─────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────┐
│                   WebSocket Connection                          │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│  ws://host/ws/chat?token=JWT_TOKEN                            │
│           │                                                     │
│           ▼                                                     │
│  ┌────────────────────────────┐                               │
│  │ Client: Connect            │                               │
│  │ Server: Auth via JWT       │                               │
│  │         Verify valid       │                               │
│  └────────────────────────────┘                               │
│           │  (200 OK)                                          │
│           ▼                                                     │
│  ┌────────────────────────────┐                               │
│  │ Client: Send               │                               │
│  │ { type: 'subscribe',       │                               │
│  │   room_id: 'xxx' }         │                               │
│  └────────────────────────────┘                               │
│           │                                                     │
│           ▼                                                     │
│  ┌────────────────────────────┐                               │
│  │ Server: Check membership   │                               │
│  │ WHERE left_at IS NULL      │                               │
│  │ Verify user in room        │                               │
│  └────────────────────────────┘                               │
│           │  (OK)                                              │
│           ▼                                                     │
│  ┌────────────────────────────┐                               │
│  │ Server: Send               │                               │
│  │ { type: 'subscribed',      │                               │
│  │   room_id: 'xxx' }         │                               │
│  │ Show "● Kết nối"           │                               │
│  └────────────────────────────┘                               │
│                                                                │
└─────────────────────────────────────────────────────────────────┘
```

---

## F10 (Chat) Message Flow Diagram

```
┌─────────────────────────────────────────────────────────────────┐
│                     Send Message                                │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│    User types & presses Enter                                  │
│           │                                                     │
│           ▼                                                     │
│    ┌──────────────────────┐                                    │
│    │ POST /rooms/:id/      │                                   │
│    │ messages             │                                    │
│    │ {                    │                                    │
│    │  client_msg_id: X,   │                                   │
│    │  text: "Hello"       │                                   │
│    │ }                    │                                   │
│    └──────────────────────┘                                    │
│           │                                                     │
│           ▼                                                     │
│    ┌──────────────────────┐                                    │
│    │ Check rate limit     │                                    │
│    │ 20 req/min per user  │                                    │
│    └──────────────────────┘                                    │
│           │                                                     │
│    ┌──────┴──────┐                                             │
│    │ (OK)        │ (429)                                       │
│    ▼             ▼                                              │
│    │        "Rate limited"                                     │
│    │        Show toast error                                   │
│    │                                                            │
│    ▼                                                            │
│    ┌──────────────────────┐                                    │
│    │ Check membership     │                                    │
│    │ left_at IS NULL      │                                   │
│    └──────────────────────┘                                    │
│           │                                                     │
│    ┌──────┴────────┐                                           │
│    │ (OK)          │ (403)                                     │
│    ▼               ▼                                            │
│    │          "Not in room"                                    │
│    │          Revoke membership                                │
│    │          Redirect                                         │
│    │                                                            │
│    ▼                                                            │
│    ┌──────────────────────┐                                    │
│    │ Allocate seq number  │                                   │
│    │ UPDATE room          │                                   │
│    │ SET next_seq=seq+1   │                                   │
│    │ RETURNING seq        │                                   │
│    └──────────────────────┘                                    │
│           │                                                     │
│           ▼                                                     │
│    ┌──────────────────────┐                                    │
│    │ INSERT message       │                                   │
│    │ chat_messages        │                                   │
│    │ {                    │                                   │
│    │  id, seq, room_id,   │                                   │
│    │  sender_id,          │                                   │
│    │  body_text, ...      │                                   │
│    │ }                    │                                   │
│    └──────────────────────┘                                    │
│           │                                                     │
│           ▼                                                     │
│    ┌──────────────────────┐                                    │
│    │ Return message to    │                                   │
│    │ client               │                                   │
│    │ { id, seq, body_text,│                                   │
│    │   created_at, ... }  │                                   │
│    └──────────────────────┘                                    │
│           │                                                    │
└───────────┼──────────────────────────────────────────────────────┘
            │
      Frontend
            │
┌───────────▼──────────────────────────────────────────────────────┐
│                                                                  │
│    ┌───────────────────────────┐                                │
│    │ Optimistic update:        │                                │
│    │ Append to messages array  │                                │
│    │ Clear input, scroll down  │                                │
│    └───────────────────────────┘                                │
│           │                                                      │
│           ▼                                                      │
│    ┌───────────────────────────┐                                │
│    │ Broadcast event:          │                                │
│    │ { type: 'message.created',│                                │
│    │   id, seq, body_text,     │                                │
│    │   sender_name, ... }      │                                │
│    │ All subscribers in room   │                                │
│    │ receive instantly         │                                │
│    └───────────────────────────┘                                │
│           │                                                      │
│           ▼                                                      │
│    ┌───────────────────────────┐                                │
│    │ Other clients:            │                                │
│    │ Receive message.created   │                                │
│    │ Append to their threads   │                                │
│    │ Increment unread count    │                                │
│    └───────────────────────────┘                                │
│                                                                  │
└──────────────────────────────────────────────────────────────────┘
```

---

## Database Schema Overview

### F09 Tables
```
wa_config_versions (append-only KB config)
├─ id (uuid)
├─ routing_strategy (LOCAL_FIRST|OPENAI_ONLY|LOCAL_ONLY)
├─ local_url
└─ published_at

wa_articles (KB articles)
├─ id (uuid)
├─ workspace_id
├─ title, slug
└─ created_at, updated_at

wa_article_versions (versioned KB content)
├─ id (uuid)
├─ article_id (FK)
├─ version
├─ body (full-text search index)
└─ published_at

wa_sessions (user Q&A sessions)
├─ id (uuid)
├─ account_id
├─ workspace_id
└─ created_at, deleted_at

wa_turns (questions & answers)
├─ id (uuid)
├─ session_id (FK)
├─ question
├─ answer
├─ route_used (LOCAL|OPENAI|FAQ)
└─ created_at

wa_runs (circuit breaker state)
├─ provider (LOCAL|OPENAI)
├─ last_error_at
├─ error_count
└─ open (boolean)

wa_feedback (user ratings)
├─ turn_id (FK)
├─ account_id
├─ helpful (boolean)
└─ created_at
```

### F10 Tables
```
chat_rooms (School, Class, DM rooms)
├─ id (uuid)
├─ workspace_id
├─ kind (SCHOOL|CLASS|DIRECT_MESSAGE)
├─ scope_id
├─ next_seq (atomic seq allocation)
└─ created_at

chat_members (room membership)
├─ id (uuid)
├─ room_id (FK)
├─ account_id
├─ joined_seq
├─ left_at (soft delete)
└─ muted_until

chat_messages (actual messages)
├─ id (uuid)
├─ room_id (FK)
├─ seq (unique per room)
├─ sender_id
├─ body_text
├─ status (ACTIVE|HIDDEN|DELETED)
└─ created_at

chat_dm_pairs (ensure DM uniqueness)
├─ account_low
├─ account_high (always low < high)
├─ room_id (FK)

chat_blocks (user blocks)
├─ blocker_id
├─ blocked_id
├─ created_at

chat_reports (message reports)
├─ id (uuid)
├─ message_id
├─ reporter_id
├─ reason
└─ status (PENDING|REVIEWED|DISMISSED)

chat_audit (moderation log)
├─ id (uuid)
├─ room_id
├─ action (MESSAGE_HIDDEN|MESSAGE_DELETED|USER_REMOVED)
├─ actor_id (admin/moderator)
├─ target_id (message or user)
└─ reason, created_at
```

---

**Note**: These diagrams show high-level flows. For detailed API contracts, see the respective module files in backend/src/modules/.
