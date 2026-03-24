const { States, transition } = require('../scheduler/taskStateMachine');
const logger = require('../utils/logger');
const { v4: uuidv4 } = require('uuid');

class Worker {
  constructor(taskStore, workerRegistry, handlers = {}) {
    this.id             = uuidv4();
    this.taskStore      = taskStore;
    this.workerRegistry = workerRegistry;
    this.handlers       = handlers;  // { taskType: async (payload) => result }
    this.heartbeatTimer = null;
    this.pollTimer      = null;
    this.running        = false;
  }

  async start() {
    this.running = true;
    await this.workerRegistry.register({ id: this.id, lastHeartbeat: Date.now() });
    logger.info('Worker started', { workerId: this.id });

    // Heartbeat every 500ms
    this.heartbeatTimer = setInterval(() => this._sendHeartbeat(), 500);

    // Poll for assigned tasks every 200ms
    this.pollTimer = setInterval(() => this._poll(), 200);
  }

  async stop() {
    this.running = false;
    clearInterval(this.heartbeatTimer);
    clearInterval(this.pollTimer);
    await this.workerRegistry.remove(this.id);
    logger.info('Worker stopped', { workerId: this.id });
  }

  async _sendHeartbeat() {
    await this.workerRegistry.updateHeartbeat(this.id, Date.now());
  }

  async _poll() {
    const task = await this.taskStore.claimNext(this.id);
    if (!task) return;

    const runResult = transition(task, States.RUNNING, { workerId: this.id });
    if (!runResult.ok) return;
    await this.taskStore.save(runResult.value);

    try {
      const handler = this.handlers[task.type];
      if (!handler) throw new Error(`No handler for task type: ${task.type}`);
      const output = await handler(task.payload);

      const doneResult = transition(runResult.value, States.DONE, { output });
      if (doneResult.ok) await this.taskStore.save(doneResult.value);
      logger.info('Task completed', { taskId: task.id, type: task.type });
    } catch (err) {
      logger.error('Task failed', { taskId: task.id, error: err.message });
      const failResult = transition(runResult.value, States.FAILED, { error: err.message });
      if (failResult.ok) await this.taskStore.save(failResult.value);
    }
  }
}

module.exports = { Worker };
