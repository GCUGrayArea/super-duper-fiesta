## PROJECT_TASKS_AI (Phase 6 - AI Agent)

Status legend: [x] complete, [ ] pending/partial (see notes)

Aligned with PRD_AI.md and decisions provided. Priority: Start with Section 11 (Canvas prerequisites), then proceed in order.

### P0 – Prerequisites: Canvas Feature Additions (Section 11.1)
- Circles
  - Add `Circle` to `CanvasObject` types; extend serialization/deserialization and Firestore sync
  - Implement `createCircle(x, y, radius, fill)` with bounds validation (0–5000)
  - Render circles in Fabric; support move/select/delete; add tests
- Text
  - Add `Text` to `CanvasObject` types; extend serialization/deserialization and Firestore sync
  - Implement `createText(text, x, y, fontSize, fill)` with bounds validation
  - Render text in Fabric; support move/select/delete; add tests
- Resize
  - Programmatic: `resizeObject(rectangle)`, `resizeCircle(circle)`, `resizeText(text)` with validation (positive sizes, min/max)
  - Ensure user-driven resize handles exist (if not, add) and sync updates to Firestore
  - Add unit tests for validation and sync
- Rotate
  - Programmatic: `rotateObject(objectId, degrees)` with normalization (0–360)
  - Add user rotation handles in Fabric; sync rotation to Firestore
  - Add unit tests for normalization and sync
- Delete
  - Ensure unified `deleteObject(objectId)` updates Fabric, Redux, and Firestore
  - Tests for deletion across all object types and edge cases
- Arrangement (agent-targeted building block)
  - Implement: `arrangeHorizontal`, `arrangeVertical`, `arrangeGrid`, `distributeEvenly`
  - These operate on a provided list of objectIds; compute positions using object dimensions
  - Batch update positions to Firestore; unit tests for calculations
- Programmatic creation at explicit coordinates
  - Add ability to create any object at specified (x,y) rather than viewport default

### P0 – AI Tool Function Implementation (Section 11.2)
- Wrapper layer with validation + error messages
  - Shape: `aiCreateRectangle`, `aiCreateCircle`, `aiCreateText`
  - Manipulation: `aiMoveObject`, `aiResizeObject`, `aiRotateObject`, `aiDeleteObject`
  - Layout: `aiArrangeHorizontal`, `aiArrangeVertical`, `aiArrangeGrid`, `aiDistributeEvenly`
  - Queries: `aiGetCanvasState`, `aiGetObjectsByDescription`, `aiGetViewportCenter`
  - History: `aiUndoLastCommand`, `aiUndoLastNCommands`, `aiGetCommandHistory`
- Object selection by description (simple rules)
  - Normalize colors using existing color categories (from colorHash) and match on type+color+rough location
  - Accept CSS names/hex/rgb; normalize to canonical category
- Undo scope
  - Revert all changes made by the command, regardless of object origin; persist pre-change snapshots per command
- Unit tests for wrappers (valid/invalid params, error handling)

### P0 – Chat Interface (Section 11.4)
- Right-side chat window in `CanvasPage` (fixed ~360px width; collapsible optional)
- Firestore `chats/main/messages` with message attribution
  - Use displayName; fallback to email if missing
- Typing indicator, auto-scroll, smooth updates

### P0 – Command Queue (Section 11.5)
- Firestore `commandQueue/main/commands`
- Queue UI below chat (or collapsible panel)
- Client-side processor
  - A single client instance processes the queue FIFO (coordinated via Firestore)
  - Status transitions: queued → executing → complete/failed; remove after delay
  - Error surfaced in queue item and chat

### P0 – OpenAI Integration (Section 11.3)
- [x] Use serverless proxy for OpenAI calls
  - [x] Proxy endpoint to protect API key
  - [x] Client calls proxy; low-latency model selected
- [x] Define tool schemas for function calling covering all tool functions
- [x] AI message handler that can issue tool calls and produce final natural-language response

### P0 – AI Agent Core Logic (Section 11.6)
- [x] Agent that bridges chat → queue → tool executions → chat responses
- [x] Maintain in-memory context (last 20 messages); no persistence beyond chat history
- [x] Bounds validation: validate and return user-friendly errors (do not clamp silently)
- [x] Arrange targets: only operate on objects created by the same agent command unless overridden explicitly

### P0 – Testing & Acceptance
- Focus: basic create/move/resize + chat + queue first
- Unit tests: wrappers, arrangement math, undo snapshots, selection by description
- Integration: user message → queue → execution → Firestore updates → chat response
- Performance goals are soft (<2s simple; <5s complex); measure and optimize where feasible

### P1 – Additional Capabilities
- Complex commands: login form, nav bar, card layout (structured arrangements centered on viewport)
- Rotate handles polish, UX animations, keyboard affordances
- Error/empty states, retries for transient failures

### P2 – Documentation
- Update README with AI capabilities, tool function signatures, data model collections, proxy usage
- Add test instructions and scenarios from PRD

### Deliverables Checklist
- [x] Circles, Text, Resize, Rotate, Delete, Arrangement implemented and synced
- [x] Tool wrappers with validation + undo snapshots
- [x] Chat UI + Firestore sync in `main`
- [x] Queue UI + client-side processor (replaced Cloud Function)
- [x] OpenAI proxy + function-calling schemas + message handler
- [x] Tests: unit + integration for P0 (added integration for selection/undo and chat→queue→tools→Firestore→chat)
- [x] Documentation updated

### PR4 – Scope and Tasks
- [x] Use OpenAI via serverless proxy only; model: gpt-4-turbo
- [x] Define function-calling tool schemas (`src/ai/toolSchemas.ts`)
- [x] Implement AI message handler with tool-calling and follow-up response (`src/ai/messageHandler.ts`)
- [x] Wire queue processor to message handler and chat updates (`src/ai/queueProcessor.ts`)
- [x] Selection-by-description baseline (type + normalized color + rough location)
- [x] In-memory undo snapshots and commands (`src/ai/history.ts`) with `undoLast` and `undoLastN`
- [x] Log all executed tool calls to `aiCommands` (success and failures with errorMessage)
- [x] Integration tests: chat → queue → tool calls → Firestore sync → chat response
- [x] Update README with PR4 behaviors (proxy usage, logging, undo, selection)

### PR5 – Scope and Tasks
 - [x] Implement meta-driven typing indicator
  - Use `chats/{canvasId}/meta` doc with `isTyping: boolean` toggled by `startQueueProcessor` during execution
  - Update `src/components/ChatWindow.tsx` to subscribe to meta and remove the local 1.5s timer
  - Integration test: indicator persists while queue item is executing and clears after completion/failure
 - [x] Auto-remove queue items
  - Remove failed items after 10s; remove all other completed items after 5s in `src/ai/queueProcessor.ts`
  - Verify behavior with multiple rapid commands
 - [x] CommandQueue UI: show failures and ordering note
  - Include `failed` items in the query and render error state with `errorMessage`
  - Keep oldest at the top (ascending timestamp) since the list appears under chat
  - Add an inline comment explaining how to reverse order if the component position changes
 - [x] Viewport-aware defaults for tool-calling
  - Wire `aiGetViewportCenter()` to Redux viewport so created shapes default to current view center
  - Ensure `messageHandler` create defaults use the updated center
  - Unit test to assert centered placement within viewport
 - [x] Comprehensive failure logging with redaction
  - In all `aiTools` wrappers, log failures to `aiCommands` with `status: 'failed'` and `errorMessage`
  - Redact text payloads: when logging `parameters`, replace any `text` fields with `[redacted]`
  - Tests for both validation errors (bounds/sizes/not found) and runtime exceptions
 - [x] Ellipse support for the agent
  - Expose `createEllipse` in `src/ai/toolSchemas.ts` and map it in `messageHandler`
  - Ensure arrangement and selection logic treat ellipse via the existing circle bounding-box model
  - Tests: create, resize (via width/height), arrange
 - [x] Undo UX messaging
  - When undo operations return false (no history), post "No previous commands to undo." in chat
  - Test for both `undoLast` and `undoLastN`
 - [x] Complex command templates
  - Add deterministic templates for: login form, navigation bar (4 items), and card layout
  - Center on viewport, apply default sizes/colors, and arrange using existing layout helpers
  - Integration tests matching PRD scenarios (counts, arrangement, positioning)
 - [x] Cloud Function echo
  - Comment out the echo handler in `functions/src/index.ts` to avoid duplicate/noisy messages
 - [x] Documentation
  - Update README with: typing indicator (meta), auto-removal timings, failure logging + redaction, ellipse tool, complex command templates, and viewport-aware defaults

### PR6 – Scope and Tasks
 - [x] Failure logging coverage
   - [x] Add failed log entries for `aiCreateRectangle`, `aiCreateCircle`, `aiCreateEllipse` with `status: 'failed'` and `errorMessage`; redact `text` fields in `parameters`.
   - [x] Unit tests for validation errors; surface aggregated errors in chat.
 - [x] Deterministic complex templates (minimal defaults)
   - [x] Login form template (3 elements), centered, vertical arrangement.
   - [x] Card layout template (title, image rect, description), centered, vertical.
   - [x] Navigation bar variable counts; spacing extraction; horizontal arrangement.
   - [x] Integration tests for counts/arrangement.
 - [x] Viewport-centered defaults tests
   - [x] Assert create defaults use current Redux viewport.
 - [x] Error handling policy alignment
   - [x] Reject invalid/out-of-bounds with clear errors; no clamping.
 - [x] Multi-user interaction tests
   - [x] Shared chat, FIFO queue, typing indicator accuracy, auto-removal timings.
 - [x] Performance guardrails (dev-only)
   - [x] Lightweight timing logs and slow-command warnings in dev.
 - [x] Text auto-size on edit commit (QoL)
   - [x] Auto-size width/height to content on Enter/blur; sync persisted.
 - [x] Documentation
   - [x] README updated with PR6 enhancements.

### PR7 – Scope and Tasks
- Coding
  - Persist AI-relevant conversation context using `chats/main/messages` as source of truth; window last 25 messages; exclude purely conversational content across sessions.
  - Persist last selection/pronoun memory across reloads using recent `aiCommands.objectsCreated` and recent AI-relevant messages; resolve “it/they/them/those” after refresh.
  - Load persisted context/selection on startup and thread into `handleUserMessageWithTools`, normalizer, and planner; cap context window and continue redacting text fields in logs.
  - Advanced selection engine (deterministic, speed-first for ~1K objects):
    - Quantifiers and superlatives: largest/smallest N; “top 3/any 2”.
    - Spatial regions: quadrants/halves; “near/closest to center/(x,y)” with radius.
    - Property filters: width/height ranges, zIndex order, rotation ranges.
    - Text filters: match by text content (substring/case-insensitive).
    - Ordering and tie-break rules with stable, deterministic results.
  - Allow LLM-proposed structured selectors: extend normalizer to emit selector objects; validate and execute via the selection engine with safe fallbacks.
  - Documentation: update README with PR7 context persistence, structured selectors, supported advanced selection phrases, and limits.
- Testing
  - Unit: save/load of AI-relevant context window; pronoun resolution across reloads.
  - Unit: selection engine specs for quantifiers, quadrants/halves, proximity, size/zIndex/rotation ranges, text-content match; ordering/tie-break determinism.
  - Integration: “Create a red rectangle” → reload → “Make it bigger” targets the same object.
  - Integration: advanced selectors like “Select the three largest rectangles in the top-left quadrant” and “Delete all text near the center” operate on correct IDs and sync.
  - Performance: selection runs within target timings on ~1K objects; no UI regressions.
  - Regression: existing PR4–PR6 tests continue to pass (selection/undo/arrangement/chat/queue).
