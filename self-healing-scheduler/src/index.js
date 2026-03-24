require('dotenv').config();
const express = require('express');
const { Supervisor } = require('./scheduler/supervisor');
const { Worker }     = require('./worker/worker');
const { createAPIRouter } = require('./api/routes');
const { States, createTask, transition } = require('./scheduler/taskStateMachine');
const logger = require('./utils/logger');

// ── In-memory stores (replace with PostgreSQL/Redis in production) ─────────────
const taskMap    = new Map();
const workerMap  = new Map();

const taskStore = {
  save:          async (task) => { taskMap.set(task.id, task); return task; },
  getById:       async (id)   => taskMap.get(id) || null,
  getAll:        async (limit=50) => [...taskMap.values()].slice(0, limit),
  getByStatus:   async (status, limit=100) => [...taskMap.values()].filter(t => t.status === status).slice(0, limit),
  getByWorkerId: async (wid)  => [...taskMap.values()].filter(t => t.workerId === wid),
  countByStatus: async (status) => [...taskMap.values()].filter(t => t.status === status).length,
  claimNext: async (workerId) => {
    const task = [...taskMap.values()].find(t => t.status === States.ASSIGNED && t.workerId === workerId);
    if (!task) {
      // Also grab PENDING tasks
      const pending = [...taskMap.values()]
        .filter(t => t.status === States.PENDING)
        .sort((a, b) => b.priority - a.priority)[0];
      if (!pending) return null;
      const result = transition(pending, States.ASSIGNED, { workerId });
      if (result.ok) { taskMap.set(result.value.id, result.value); return result.value; }
    }
    return task || null;
  }
};

const workerRegistry = {
  register:        async (w)   => workerMap.set(w.id, w),
  remove:          async (id)  => workerMap.delete(id),
  getAll:          async ()    => [...workerMap.values()],
  getLive:         async ()    => [...workerMap.values()],
  updateHeartbeat: async (id, ts) => {
    const w = workerMap.get(id);
    if (w) workerMap.set(id, { ...w, lastHeartbeat: ts });
  }
};

// ── Sample task handlers ──────────────────────────────────────────────────────
const handlers = {
  SEND_EMAIL: async (payload) => {
    logger.info('Sending email', payload);
    await new Promise(r => setTimeout(r, 100));
    return { sent: true };
  },
  PROCESS_PAYMENT: async (payload) => {
    logger.info('Processing payment', payload);
    await new Promise(r => setTimeout(r, 200));
    return { processed: true, txId: `tx_${Date.now()}` };
  },
  GENERATE_REPORT: async (payload) => {
    logger.info('Generating report', payload);
    await new Promise(r => setTimeout(r, 500));
    return { reportUrl: `https://reports.example.com/${payload.reportId}` };
  },
};

async function main() {
  const app        = express();
  app.use(express.json());
  app.use('/api', createAPIRouter(taskStore, workerRegistry));
  app.get('/health', (_, res) => res.json({ status: 'ok', tasks: taskMap.size, workers: workerMap.size }));

  const supervisor = new Supervisor(taskStore, workerRegistry);
  const workers    = [
    new Worker(taskStore, workerRegistry, handlers),
    new Worker(taskStore, workerRegistry, handlers),
    new Worker(taskStore, workerRegistry, handlers),
  ];

  supervisor.start(1000);
  await Promise.all(workers.map(w => w.start()));

  // Seed some demo tasks
  for (let i = 0; i < 5; i++) {
    const task = createTask({ type: 'SEND_EMAIL', payload: { to: `user${i}@example.com` }, priority: i });
    await taskStore.save(task);
  }

  const PORT = process.env.PORT || 4000;
  app.listen(PORT, () => logger.info(`Scheduler running on port ${PORT}`));

  process.on('SIGTERM', async () => {
    supervisor.stop();
    await Promise.all(workers.map(w => w.stop()));
    process.exit(0);
  });
}

main().catch(err => { logger.error('Fatal', err); process.exit(1); });
