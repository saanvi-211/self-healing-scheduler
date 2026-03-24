const { createTask, transition, States, isTerminal, isRetryable, isStuck } = require('../src/scheduler/taskStateMachine');

const makeTask = (overrides = {}) => createTask({
  type: 'SEND_EMAIL', payload: { to: 'test@example.com' }, maxRetries: 3, ...overrides
});

describe('createTask', () => {
  test('creates frozen task in PENDING state', () => {
    const task = makeTask();
    expect(task.status).toBe(States.PENDING);
    expect(Object.isFrozen(task)).toBe(true);
    expect(Object.isFrozen(task.payload)).toBe(true);
  });

  test('assigns unique IDs', () => {
    const a = makeTask(), b = makeTask();
    expect(a.id).not.toBe(b.id);
  });
});

describe('transition', () => {
  test('PENDING → ASSIGNED succeeds', () => {
    const task   = makeTask();
    const result = transition(task, States.ASSIGNED, { workerId: 'w-1' });
    expect(result.ok).toBe(true);
    expect(result.value.status).toBe(States.ASSIGNED);
    expect(result.value.workerId).toBe('w-1');
  });

  test('PENDING → DONE fails (invalid)', () => {
    const task   = makeTask();
    const result = transition(task, States.DONE);
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/Invalid transition/);
  });

  test('full lifecycle PENDING → ASSIGNED → RUNNING → DONE', () => {
    let result = transition(makeTask(), States.ASSIGNED, { workerId: 'w-1' });
    expect(result.ok).toBe(true);
    result = transition(result.value, States.RUNNING, { workerId: 'w-1' });
    expect(result.ok).toBe(true);
    result = transition(result.value, States.DONE, { output: { sent: true } });
    expect(result.ok).toBe(true);
    expect(result.value.status).toBe(States.DONE);
    expect(result.value.history).toHaveLength(4);
  });

  test('state is immutable — original unchanged', () => {
    const original = makeTask();
    transition(original, States.ASSIGNED, { workerId: 'w-1' });
    expect(original.status).toBe(States.PENDING); // untouched
  });

  test('retry count increments on RETRYING', () => {
    let t = makeTask();
    t = transition(t, States.ASSIGNED).value;
    t = transition(t, States.RUNNING).value;
    t = transition(t, States.FAILED).value;
    const retrying = transition(t, States.RETRYING);
    expect(retrying.ok).toBe(true);
    expect(retrying.value.retryCount).toBe(1);
  });
});

describe('derived queries', () => {
  test('isTerminal returns true for DONE', () => {
    let t = makeTask();
    t = transition(t, States.ASSIGNED).value;
    t = transition(t, States.RUNNING).value;
    t = transition(t, States.DONE).value;
    expect(isTerminal(t)).toBe(true);
  });

  test('isRetryable returns false when maxRetries exceeded', () => {
    let t = { ...makeTask(), retryCount: 3 };
    expect(isRetryable(t)).toBe(false);
  });

  test('isStuck detects long-running tasks', () => {
    const t = { ...makeTask(), status: States.RUNNING, updatedAt: new Date(Date.now() - 20000).toISOString() };
    expect(isStuck(t, 10000)).toBe(true);
    expect(isStuck(t, 30000)).toBe(false);
  });
});
