const { States, transition, isRetryable, isStuck } = require('./taskStateMachine');
const { consistentHash } = require('../utils/consistentHash');
const logger = require('../utils/logger');

const HEARTBEAT_TIMEOUT_MS = 2000;  // worker considered dead after 2s
const STUCK_TASK_TIMEOUT   = 10000; // task considered stuck after 10s

class Supervisor {
  constructor(taskStore, workerRegistry) {
    this.taskStore      = taskStore;
    this.workerRegistry = workerRegistry;
    this.interval       = null;
  }

  start(intervalMs = 1000) {
    logger.info('Supervisor started', { checkIntervalMs: intervalMs });
    this.interval = setInterval(() => this._runHealthCheck(), intervalMs);
  }

  stop() {
    if (this.interval) clearInterval(this.interval);
    logger.info('Supervisor stopped');
  }

  async _runHealthCheck() {
    await this._detectDeadWorkers();
    await this._detectStuckTasks();
  }

  // ── Detect workers whose heartbeat has expired ──────────────────────────────
  async _detectDeadWorkers() {
    const now      = Date.now();
    const workers  = await this.workerRegistry.getAll();
    const deadOnes = workers.filter(w => (now - w.lastHeartbeat) > HEARTBEAT_TIMEOUT_MS);

    for (const dead of deadOnes) {
      logger.warn('Dead worker detected — re-routing tasks', { workerId: dead.id });
      await this.workerRegistry.remove(dead.id);
      await this._rerouteTasksFrom(dead.id);
    }
  }

  // ── Re-route all tasks assigned to a dead worker ────────────────────────────
  async _rerouteTasksFrom(deadWorkerId) {
    const tasks       = await this.taskStore.getByWorkerId(deadWorkerId);
    const liveWorkers = await this.workerRegistry.getLive();

    if (liveWorkers.length === 0) {
      logger.error('No live workers available — tasks queued as PENDING');
      for (const task of tasks) {
        const result = transition(task, States.PENDING, { reason: 'no_workers' });
        if (result.ok) await this.taskStore.save(result.value);
      }
      return;
    }

    for (const task of tasks) {
      // Consistent hash assigns same task to same worker when possible
      const targetWorker = consistentHash(task.id, liveWorkers.map(w => w.id));
      const assignResult = transition(task, States.ASSIGNED, { workerId: targetWorker, reason: 'rerouted' });

      if (assignResult.ok) {
        await this.taskStore.save(assignResult.value);
        logger.info('Task re-routed', { taskId: task.id, from: deadWorkerId, to: targetWorker });
      }
    }
  }

  // ── Detect tasks stuck in RUNNING for too long ──────────────────────────────
  async _detectStuckTasks() {
    const runningTasks = await this.taskStore.getByStatus(States.RUNNING);
    for (const task of runningTasks) {
      if (isStuck(task, STUCK_TASK_TIMEOUT)) {
        logger.warn('Stuck task detected', { taskId: task.id, workerId: task.workerId });
        const result = transition(task, States.TIMED_OUT, { reason: 'supervisor_timeout' });
        if (result.ok) {
          const retryResult = isRetryable(result.value)
            ? transition(result.value, States.RETRYING)
            : result;
          if (retryResult.ok) await this.taskStore.save(retryResult.value);
        }
      }
    }
  }
}

module.exports = { Supervisor };
