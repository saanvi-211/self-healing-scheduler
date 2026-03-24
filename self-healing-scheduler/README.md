# Self-Healing Distributed Task Scheduler

A distributed task scheduler with **automatic self-healing** — built entirely on functional programming principles. Workers register heartbeats; a supervisor detects failures within 2 seconds and re-routes tasks via consistent hashing with zero task loss.

## Architecture

```
API Server ──→ Task Queue (PostgreSQL/in-memory)
                    ↕
         ┌──────────────────────┐
         │      Supervisor      │  ← checks heartbeats every 1s
         └──────────────────────┘
              ↕           ↕
         Worker-1      Worker-2      Worker-3
         (heartbeat)  (heartbeat)   (heartbeat)
```

## Key Design Decisions

- **Immutable State Machine**: Task lifecycle modelled as pure state transitions — `task → Result<task, error>`. No mutation, no side effects in core logic
- **Self-Healing**: Supervisor polls every 1s. Dead worker (no heartbeat in 2s) triggers automatic task re-routing via consistent hashing
- **Consistent Hashing**: Same task always routes to the same worker when available — minimises re-assignment churn on partial failures
- **FP Core**: All state transitions are pure functions — easy to test, reason about, and compose
- **Zero Task Loss**: Tasks stuck in ASSIGNED/RUNNING when worker dies are re-queued automatically

## Quick Start

```bash
npm install
node src/index.js        # starts server + 3 workers + supervisor
```

## API Endpoints

| Method | Endpoint        | Description          |
|--------|-----------------|----------------------|
| POST   | /api/tasks      | Submit a new task    |
| GET    | /api/tasks/:id  | Get task by ID       |
| GET    | /api/tasks      | List tasks           |
| GET    | /api/workers    | List live workers    |
| GET    | /api/stats      | Dashboard stats      |
| GET    | /health         | Health check         |

## Sample Request

```json
POST /api/tasks
{
  "type": "SEND_EMAIL",
  "payload": { "to": "user@example.com", "subject": "Hello" },
  "priority": 5,
  "maxRetries": 3,
  "timeoutMs": 30000
}
```

## Tech Stack

Node.js · PostgreSQL · Redis · Docker · AWS · REST APIs
