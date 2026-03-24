// Immutable Task State Machine
// Task lifecycle: PENDING → ASSIGNED → RUNNING → (DONE | FAILED | TIMED_OUT)
// All transitions are pure functions returning new state objects

const { v4: uuidv4 } = require('uuid');

// ── State definitions ─────────────────────────────────────────────────────────
const States = Object.freeze({
  PENDING:    'PENDING',
  ASSIGNED:   'ASSIGNED',
  RUNNING:    'RUNNING',
  DONE:       'DONE',
  FAILED:     'FAILED',
  TIMED_OUT:  'TIMED_OUT',
  RETRYING:   'RETRYING',
});

// Valid transitions map — pure data, no logic
const TRANSITIONS = Object.freeze({
  PENDING:   [States.ASSIGNED],
  ASSIGNED:  [States.RUNNING, States.PENDING],   // PENDING = re-queued on worker death
  RUNNING:   [States.DONE, States.FAILED, States.TIMED_OUT],
  FAILED:    [States.RETRYING],
  TIMED_OUT: [States.RETRYING],
  RETRYING:  [States.PENDING],
  DONE:      [],
});

// ── Pure task factory ─────────────────────────────────────────────────────────
const createTask = (input) => Object.freeze({
  id:          uuidv4(),
  type:        input.type,
  payload:     Object.freeze(input.payload || {}),
  priority:    input.priority || 1,
  maxRetries:  input.maxRetries || 3,
  retryCount:  0,
  timeoutMs:   input.timeoutMs || 30000,
  status:      States.PENDING,
  workerId:    null,
  history:     Object.freeze([{ status: States.PENDING, at: new Date().toISOString() }]),
  createdAt:   new Date().toISOString(),
  updatedAt:   new Date().toISOString(),
});

// ── Pure state transition function ───────────────────────────────────────────
const transition = (task, nextStatus, meta = {}) => {
  const allowed = TRANSITIONS[task.status];
  if (!allowed.includes(nextStatus)) {
    return {
      ok: false,
      error: `Invalid transition: ${task.status} → ${nextStatus}. Allowed: [${allowed.join(', ')}]`
    };
  }

  const historyEntry = Object.freeze({ status: nextStatus, at: new Date().toISOString(), ...meta });

  const updated = Object.freeze({
    ...task,
    status:     nextStatus,
    workerId:   meta.workerId !== undefined ? meta.workerId : task.workerId,
    retryCount: nextStatus === States.RETRYING ? task.retryCount + 1 : task.retryCount,
    history:    Object.freeze([...task.history, historyEntry]),
    updatedAt:  new Date().toISOString(),
  });

  return { ok: true, value: updated };
};

// ── Pure derived queries ──────────────────────────────────────────────────────
const isTerminal   = task => [States.DONE].includes(task.status);
const isRetryable  = task => task.retryCount < task.maxRetries;
const isStuck      = (task, thresholdMs) => {
  const lastUpdate = new Date(task.updatedAt).getTime();
  return (Date.now() - lastUpdate) > thresholdMs && task.status === States.RUNNING;
};

module.exports = { States, createTask, transition, isTerminal, isRetryable, isStuck };
