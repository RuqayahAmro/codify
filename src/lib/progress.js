const db = require('./db');
let dispatching = false;

async function dispatchPendingEvents() {
  if (!process.env.PROGRESS_WEBHOOK_URL || dispatching) return;
  dispatching = true;
  try {
    const [events] = await db.execute(
      `SELECT id,event_type,student_id,lesson_id,quiz_id,attempt_id,percentage,payload,attempt_count
       FROM progress_events
       WHERE delivered=false AND (next_attempt_at IS NULL OR next_attempt_at<=CURRENT_TIMESTAMP)
       ORDER BY created_at LIMIT 20`
    );
    for (const event of events) {
      try {
        const headers = { 'content-type': 'application/json' };
        if (process.env.PROGRESS_WEBHOOK_TOKEN) {
          headers.authorization = ['Bearer', process.env.PROGRESS_WEBHOOK_TOKEN].join(' ');
        }
        const response = await fetch(process.env.PROGRESS_WEBHOOK_URL, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            event: event.event_type,
            student_id: event.student_id,
            lesson_id: event.lesson_id,
            quiz_id: event.quiz_id,
            attempt_id: event.attempt_id,
            percentage: event.percentage == null ? null : Number(event.percentage),
            payload: event.payload
          }),
          signal: AbortSignal.timeout(10000)
        });
        if (!response.ok) throw new Error(`Progress webhook returned HTTP ${response.status}`);
        await db.execute(
          'UPDATE progress_events SET delivered=true,next_attempt_at=NULL WHERE id=:id',
          { id: event.id }
        );
      } catch (error) {
        const attempts = Number(event.attempt_count) + 1;
        const delayMinutes = Math.min(60, 2 ** Math.min(attempts, 6));
        console.error(`Progress event ${event.id} delivery failed:`, error.message);
        await db.execute(
          `UPDATE progress_events SET attempt_count=:attempts,
             next_attempt_at=DATE_ADD(CURRENT_TIMESTAMP, INTERVAL :delay MINUTE)
           WHERE id=:id`,
          { id: event.id, attempts, delay: delayMinutes }
        );
      }
    }
  } finally {
    dispatching = false;
  }
}

async function recordEvent({ event, studentId, lessonId = null, quizId = null, attemptId = null, percentage = null, payload = null }) {
  const [result] = await db.execute(
    `INSERT INTO progress_events
     (event_type,student_id,lesson_id,quiz_id,attempt_id,percentage,payload)
     VALUES (:event,:studentId,:lessonId,:quizId,:attemptId,:percentage,:payload)`,
    {
      event,
      studentId,
      lessonId,
      quizId,
      attemptId,
      percentage,
      payload: payload ? JSON.stringify(payload) : null
    }
  );
  await dispatchPendingEvents();
  return result.insertId;
}

function startProgressDispatcher() {
  const timer = setInterval(() => {
    dispatchPendingEvents().catch(error => console.error('Progress event dispatcher failed:', error.message));
  }, 30000);
  timer.unref();
}

module.exports = { recordEvent, dispatchPendingEvents, startProgressDispatcher };
