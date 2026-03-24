const express = require('express');
const { createTask, States } = require('../scheduler/taskStateMachine');
const logger = require('../utils/logger');

const createAPIRouter = (taskStore, workerRegistry) => {
  const router = express.Router();

  // POST /api/tasks — submit a new task
  router.post('/tasks', async (req, res) => {
    try {
      const task  = createTask(req.body);
      await taskStore.save(task);
      logger.info('Task submitted', { taskId: task.id, type: task.type });
      return res.status(201).json({ success: true, data: task });
    } catch (err) {
      return res.status(400).json({ success: false, error: err.message });
    }
  });

  // GET /api/tasks/:id
  router.get('/tasks/:id', async (req, res) => {
    const task = await taskStore.getById(req.params.id);
    if (!task) return res.status(404).json({ success: false, error: 'Task not found' });
    return res.json({ success: true, data: task });
  });

  // GET /api/tasks — list with optional status filter
  router.get('/tasks', async (req, res) => {
    const { status, limit = 50 } = req.query;
    const tasks = status
      ? await taskStore.getByStatus(status, parseInt(limit))
      : await taskStore.getAll(parseInt(limit));
    return res.json({ success: true, count: tasks.length, data: tasks });
  });

  // GET /api/workers — list live workers
  router.get('/workers', async (req, res) => {
    const workers = await workerRegistry.getLive();
    return res.json({ success: true, count: workers.length, data: workers });
  });

  // GET /api/stats — dashboard stats
  router.get('/stats', async (req, res) => {
    const [pending, running, done, failed] = await Promise.all([
      taskStore.countByStatus(States.PENDING),
      taskStore.countByStatus(States.RUNNING),
      taskStore.countByStatus(States.DONE),
      taskStore.countByStatus(States.FAILED),
    ]);
    const workers = await workerRegistry.getLive();
    return res.json({
      success: true,
      stats: { pending, running, done, failed, liveWorkers: workers.length }
    });
  });

  return router;
};

module.exports = { createAPIRouter };
