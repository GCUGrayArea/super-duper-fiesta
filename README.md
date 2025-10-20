```mermaid
graph TB
    subgraph ClientApplication["Client Application"]
        subgraph ReactComponents["React Components"]
            APP[App.tsx<br/>Main Application]
            AUTH_PAGE[Auth Pages<br/>Login/Signup]
            CANVAS[Canvas Component<br/>Main Workspace]
            TOOLBAR[Toolbar Component<br/>Top Controls]
            NOTIF[Notification Component<br/>Auto-fade Messages]
            CURSOR[Cursor Component<br/>Other Users' Cursors]
            USER_LIST[User List Component<br/>Online Users]
            EMPTY_STATE[Empty State<br/>Getting Started]
        end
        
        subgraph ReduxStore["Redux Store - Redux Toolkit"]
            AUTH_SLICE[Auth Slice<br/>User Profile & Session]
            CANVAS_SLICE[Canvas Slice<br/>Objects Array]
            VIEWPORT_SLICE[Viewport Slice<br/>Pan/Zoom State]
            SELECTION_SLICE[Selection Slice<br/>Selected Object ID]
            PRESENCE_SLICE[Presence Slice<br/>Online Users]
            LOCK_SLICE[Lock Slice<br/>Object Locks]
            CURSOR_SLICE[Cursor Slice<br/>User Cursors]
        end
        
        subgraph FabricLayer["Fabric.js Layer"]
            FABRIC_CANVAS[Fabric.js Canvas<br/>5000x5000px]
            FABRIC_RECT[Rectangle Objects<br/>Interactive Shapes]
            FABRIC_EVENTS[Event Handlers<br/>Mouse/Touch Events]
        end
        
        subgraph UtilsHelpers["Utils & Helpers"]
            COLOR_HASH[Color Hash Util<br/>Email to Color Mapping]
            ID_GEN[ID Generator<br/>UUID Creation]
            THRESHOLD[Threshold Detector<br/>5px Movement Check]
            OVERLAP[Overlap Detector<br/>Rectangle Collision]
            SERIALIZER[Object Serializer<br/>Redux to Firestore]
            ZINDEX[Z-Index Calculator<br/>Layer Management]
        end
        
        subgraph FirebaseSDK["Firebase SDK"]
            FB_CONFIG[Firebase Config<br/>Dev/Prod Switch]
            FB_AUTH_SDK[Firebase Auth SDK]
            FB_FIRESTORE_SDK[Firestore SDK]
            FB_RTDB_SDK[Realtime DB SDK]
        end
        
        subgraph SyncLayer["Sync Layer"]
            SYNC_MANAGER[Sync Manager<br/>Firestore Listener]
            CURSOR_SYNC[Cursor Sync<br/>Throttled Updates]
            PRESENCE_SYNC[Presence Sync<br/>User Online/Offline]
            LOCK_SYNC[Lock Sync<br/>Object Locking]
            STATE_RECONCILE[State Reconciler<br/>Merge Local+Remote]
        end
    end
    
    subgraph FirebaseBackend["Firebase Backend"]
        subgraph FirebaseAuthentication["Firebase Authentication"]
            FB_AUTH[Firebase Auth<br/>Email/Password<br/>Anonymous]
        end
        
        subgraph FirestoreDatabase["Firestore Database"]
            CANVAS_DOC[canvases/main<br/>Document]
            OBJECTS_ARRAY[objects Array<br/>All Rectangles]
            USER_PROFILES[users/userId<br/>Profile Data]
        end
        
        subgraph RealtimeDatabase["Realtime Database"]
            PRESENCE_NODE[presence/userId<br/>Online Status]
            CURSOR_NODE[cursors/userId<br/>x, y, timestamp]
            LOCK_NODE[locks/objectId<br/>userId, displayName]
            CONNECTION_NODE[.info/connected<br/>Connection Status]
        end
    end
    
    subgraph VercelHosting["Vercel Hosting"]
        VERCEL[Vercel Platform<br/>Static Hosting]
        ENV_VARS[Environment Variables<br/>Firebase Config]
    end

    APP --> AUTH_PAGE
    APP --> CANVAS
    APP --> TOOLBAR
    CANVAS --> FABRIC_CANVAS
    CANVAS --> CURSOR
    CANVAS --> NOTIF
    CANVAS --> EMPTY_STATE
    TOOLBAR --> USER_LIST
    FABRIC_CANVAS --> FABRIC_RECT
    FABRIC_CANVAS --> FABRIC_EVENTS

    AUTH_PAGE --> AUTH_SLICE
    CANVAS --> CANVAS_SLICE
    CANVAS --> VIEWPORT_SLICE
    CANVAS --> SELECTION_SLICE
    TOOLBAR --> CANVAS_SLICE
    USER_LIST --> PRESENCE_SLICE
    CURSOR --> CURSOR_SLICE
    FABRIC_EVENTS --> SELECTION_SLICE
    FABRIC_EVENTS --> CANVAS_SLICE
    FABRIC_EVENTS --> LOCK_SLICE

    FABRIC_EVENTS -.->|Pan/Zoom| VIEWPORT_SLICE
    FABRIC_EVENTS -.->|Drag/Resize| CANVAS_SLICE
    FABRIC_EVENTS -.->|Click Select| SELECTION_SLICE
    FABRIC_RECT -.->|Render from| CANVAS_SLICE

    AUTH_PAGE --> COLOR_HASH
    CANVAS --> ID_GEN
    CANVAS --> OVERLAP
    CANVAS --> ZINDEX
    SYNC_MANAGER --> SERIALIZER
    FABRIC_EVENTS --> THRESHOLD

    AUTH_PAGE --> FB_AUTH_SDK
    SYNC_MANAGER --> FB_FIRESTORE_SDK
    CURSOR_SYNC --> FB_RTDB_SDK
    PRESENCE_SYNC --> FB_RTDB_SDK
    LOCK_SYNC --> FB_RTDB_SDK
    FB_AUTH_SDK --> FB_CONFIG
    FB_FIRESTORE_SDK --> FB_CONFIG
    FB_RTDB_SDK --> FB_CONFIG

    SYNC_MANAGER --> CANVAS_SLICE
    CURSOR_SYNC --> CURSOR_SLICE
    PRESENCE_SYNC --> PRESENCE_SLICE
    LOCK_SYNC --> LOCK_SLICE
    STATE_RECONCILE --> CANVAS_SLICE

    CANVAS_SLICE -.->|Create/Update/Delete| SYNC_MANAGER
    CURSOR_SLICE -.->|Position Update| CURSOR_SYNC
    PRESENCE_SLICE -.->|Join/Leave| PRESENCE_SYNC
    LOCK_SLICE -.->|Acquire/Release| LOCK_SYNC

    FB_AUTH_SDK -->|Authenticate| FB_AUTH
    FB_AUTH_SDK -->|Create Profile| USER_PROFILES
    FB_FIRESTORE_SDK -->|Read/Write| CANVAS_DOC
    FB_FIRESTORE_SDK -->|Listen| CANVAS_DOC
    FB_FIRESTORE_SDK -->|Write| USER_PROFILES
    FB_RTDB_SDK -->|Write/Listen| PRESENCE_NODE
    FB_RTDB_SDK -->|Write/Listen| CURSOR_NODE
    FB_RTDB_SDK -->|Write/Listen| LOCK_NODE
    FB_RTDB_SDK -->|Listen| CONNECTION_NODE

    CANVAS_DOC --> OBJECTS_ARRAY

    VERCEL --> APP
    ENV_VARS --> FB_CONFIG

    classDef reactClass fill:#61dafb,stroke:#333,stroke-width:2px,color:#000
    classDef reduxClass fill:#764abc,stroke:#333,stroke-width:2px,color:#fff
    classDef fabricClass fill:#ff6b6b,stroke:#333,stroke-width:2px,color:#fff
    classDef firebaseClass fill:#ffca28,stroke:#333,stroke-width:2px,color:#000
    classDef utilClass fill:#4ecdc4,stroke:#333,stroke-width:2px,color:#000
    classDef syncClass fill:#95e1d3,stroke:#333,stroke-width:2px,color:#000
    classDef deployClass fill:#a8e6cf,stroke:#333,stroke-width:2px,color:#000

    class APP,AUTH_PAGE,CANVAS,TOOLBAR,NOTIF,CURSOR,USER_LIST,EMPTY_STATE reactClass
    class AUTH_SLICE,CANVAS_SLICE,VIEWPORT_SLICE,SELECTION_SLICE,PRESENCE_SLICE,LOCK_SLICE,CURSOR_SLICE reduxClass
    class FABRIC_CANVAS,FABRIC_RECT,FABRIC_EVENTS fabricClass
    class FB_CONFIG,FB_AUTH_SDK,FB_FIRESTORE_SDK,FB_RTDB_SDK,FB_AUTH,CANVAS_DOC,OBJECTS_ARRAY,USER_PROFILES,PRESENCE_NODE,CURSOR_NODE,LOCK_NODE,CONNECTION_NODE firebaseClass
    class COLOR_HASH,ID_GEN,THRESHOLD,OVERLAP,SERIALIZER,ZINDEX utilClass
    class SYNC_MANAGER,CURSOR_SYNC,PRESENCE_SYNC,LOCK_SYNC,STATE_RECONCILE syncClass
    class VERCEL,ENV_VARS deployClass
```

## AI Agent (Phase 6) – Overview

This project includes a client-side AI agent that can create and manipulate canvas objects via natural language. The current implementation runs entirely on the client (no Cloud Function queue processor yet) and uses a Vercel serverless proxy for OpenAI chat replies.

### Key Features
- Shared chat (`chats/{canvasId}/messages`) with AI responses after command execution using tool-calling confirmations.
- Command queue (`commandQueue/{canvasId}/commands`) processed on the client (FIFO).
- AI tool wrappers for:
  - Creation: rectangle, circle, text
  - Manipulation: move, resize, rotate, delete
  - Layout: arrange horizontal/vertical/grid, distribute evenly
  - Queries: get canvas state, select by description, get viewport center
- AI-only undo (client-side): undo last / undo last N using per-command snapshots in `aiCommands`.
 - Proxy-only OpenAI usage: all calls route through `/api/openai-proxy` with `gpt-4-turbo`.

#### PR5 Enhancements
- Typing indicator driven by meta doc: `chats/{canvasId}/meta/typing` with `isTyping` set while the queue is executing.
- Auto-removal policy: completed commands removed after 5s; failed after 10s.
- Viewport-aware defaults: tool-created objects center on the current Redux viewport when x/y are omitted.
- Failure logging: all tool wrapper failures are recorded in `aiCommands` with `status: 'failed'` and `errorMessage`; text parameters are redacted as `[redacted]`.
- Ellipse support: `createEllipse` exposed to the agent (width/height-based circle variant).
- Undo UX: when there are no commands to undo, the agent posts "No previous commands to undo." in chat.
- Complex command defaults: login form, navigation bar, and card layout prompts auto-stack vertically if no explicit layout hint is present.

#### PR6 Enhancements
- Failure logging coverage: create wrappers now log failures to `aiCommands` with `status: 'failed'` and `errorMessage`.
- Minimal complex templates: deterministic login form and card layout generation rely on default sizes/colors and are arranged/centered.
- Navigation bar item counts: "nav bar with N items" supported; items arranged horizontally with spacing extraction.
- Viewport-centered defaults tests: asserts objects are centered on Redux viewport when x/y omitted.
- Error handling policy: out-of-bounds and invalid params are rejected with clear errors (no clamping).
- Text auto-size QoL: double-click a selected text’s selection box to auto-size to content.
- Dev performance guardrails: debug warnings if simple commands >2s or complex >5s (desktop Chrome). Implemented by `startQueueProcessor` posting a `(dev) Slow command: ...ms` message when thresholds are exceeded.
- Complex default spacing: when generating complex components (login form, nav bar, card layout) and spacing is not specified, default to 24px between elements (otherwise 16px for general arrangements).

### Validation & Arrangement Scope
- Resize validation: minimum geometry sizes enforced (`MIN_GEOMETRY_SIZE`), and world-bounds checks prevent sizes/positions exceeding 5000x5000.
- Circle resize: radius translated to diameter with the same validations.
- Text resize: font size scales bounding box proportionally while staying within world bounds.
- Arrangement scope: arrange/distribute defaults to objects created by the last AI command; include existing by saying “include existing/all/everything”.

### Firestore Collections (AI)
- `chats/{canvasId}/messages/{messageId}`
- `commandQueue/{canvasId}/commands/{commandId}`
- `aiCommands/{autoId}`

### Example Commands (Chat)
- `Create rectangle x 100, y 200, width 150, height 100 red`
- `Create circle x 400, y 300, radius 60 blue`
- `Create text "Hello World" x 500, y 350`
- `Arrange horizontal red rectangles`
- `Arrange vertical text`
- `Arrange grid blue circles`
- `Distribute horizontal rectangles`
- `Delete red rectangles`
- `Rotate red rectangles 45 degrees`
- `Resize blue circle radius 120`
- `Resize text width 200 height 60`
- `Undo the last 3`

### OpenAI Proxy
- Vercel API route: `/api/openai-proxy` (non-streaming). Uses `OPENAI_API_KEY`.
- Client helper: `src/ai/openaiClient.ts` → `chatComplete()`; tool-calling via `src/ai/messageHandler.ts`.
- Timeout & retries: 10s request timeout with one retry on 429/5xx in `messageHandler`.
- Tool schemas: `src/ai/toolSchemas.ts` aligned with implemented tools (including `resizeCircle` and `resizeText`).
- Message handler: `src/ai/messageHandler.ts` → `handleUserMessageWithTools()` returns `{ content, commandIds, errors }`.
 - Logging: all executed tool calls are written to `aiCommands` with `status` and `errorMessage` when applicable.

### Undo & Command History
- Logger: `src/ai/history.ts`
- Each wrapper logs an entry with `objectsCreated/Modified/Deleted` and `previousStates` for undo, returning `commandId` linked into chat messages.
- Queue supports `undo last` and `undo last N`.

### Tool Schemas (function-calling)
`src/ai/toolSchemas.ts` defines schemas for: createRectangle, createCircle, createText, createEllipse, moveObject, resizeObject, resizeCircle, resizeText, rotateObject, deleteObject, arrangeHorizontal, arrangeVertical, arrangeGrid, distributeEvenly, getCanvasState, getObjectsByDescription, getViewportCenter, undoLastCommand, undoLastNCommands, getCommandHistory.

### Security Rules
See `firebase.rules` for chat/queue/aiCommands rules. Deploy with:
```
firebase deploy --only firestore:rules
```

### Local Development
1) Start emulators and app (example):
```
npm run dev
```
2) Ensure Firestore rules (`firebase.rules`) are loaded in emulator or deployed.

### Testing
Run all tests:
```
npm test
```
or
```
npx vitest
```

- Unit: `__tests__/messageHandler.unit.test.ts` — validates tool-calling flow (no-tool path, createRectangle call, clarify on >3 deletions).
- Integration: `__tests__/queueProcessor.integration.test.ts` — stubs Firestore and OpenAI proxy; verifies:
  - Queue lease/lock (single processor via lease doc with TTL/heartbeat)
  - Typing placeholder (“Working on it…”) during execution
  - `commandIds` linkage in final AI chat message
  - Processing completes without errors
 - Integration: `__tests__/aiSelectionAndUndo.integration.test.ts` — verifies selection-by-description matching and undo snapshots behavior.

### Queue Lease/Lock
- Lease doc: `commandQueue/{canvasId}/lease`
- Fields: `holderId`, `expiresAt`, `updatedAt`
- Policy: 15s TTL, 5s heartbeat. If lease expires, another client may take over.

### Selection & Bounds
- Selection-by-description: simple rules (type + normalized color + rough location).
- PR7 Structured Selectors (advanced): deterministic selection with a structured selector object. Supports:
  - Regions: quadrants (topLeft/topRight/bottomLeft/bottomRight), halves (top/bottom/left/right), thirds (leftThird/middleX/rightThird, topThird/middleY/bottomThird), and `middleThird` intersection.
  - Proximity: `near: { x?, y?, radius? }` ranks by distance (defaults to viewport center if x/y omitted); optional radius filters.
  - Rotation filters: ranges `{ gt|gte|lt|lte|between }` or `{ about: degrees, tolerance?: number }` (default ±5°).
  - Size filters: `width`/`height` ranges (same operators as rotation ranges).
  - Text filter: `textContains` substring match for text objects.
  - Count limiting: `count` number or `'all'`.
  - Direct IDs: `ids` short-circuits resolution when provided.
  - Natural-language fallback via `description`.
- Bounds: validation-first. No silent clamping; invalid positions/sizes return errors with guidance.

Examples:

```ts
// Closest object to center
{ near: {}, count: 1 }

// Top-left quadrant rectangles
{ type: 'rectangle', region: 'topLeft' }

// Middle-third area (both axes middle)
{ region: 'middleThird' }

// Objects about 90 degrees
{ rotation: { about: 90 } }

// Rectangles 140–210px wide
{ type: 'rectangle', width: { between: [140, 210] } }
```

### Deployment
Build and deploy to Vercel:
```
npm run build
npm run deploy
```
Refer to `DEPLOYMENT.md` for details.

## Phase 6 – PR3 UI and Agent Notes

- Layout updates:
  - Canvas card with pinned top-left Create/Delete toolbar (compact, bordered buttons).
  - Arrange controls rendered as a single row directly beneath the canvas card.
  - Presence list and AI command queue use toast-like cards with avatars, borders, and small timestamps.
  - Chat remains in the right column; presence and queue update in real time.
- Canvas visibility: canvas card uses a light blue background during development to make bounds obvious.
- Queue retention: completed items are removed after ~5s; failed after ~10s; UI shows queued/executing/failed.
- OpenAI model: client tool-calling and acknowledgements now use `gpt-4-turbo` through `/api/openai-proxy`.
- Indexing note: if Firestore complains about the queue query (status-in + orderBy), add a composite index or fall back to client-side filtering.

