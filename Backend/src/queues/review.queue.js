// src/queues/review.queue.js

const { Queue } = require("bullmq");
const { connection } = require("../config/redis");

let reviewQueue;
try {
  reviewQueue = new Queue("reviewQueue", {
    connection,
  });
} catch (err) {
  console.warn("[Queue Config] Failed to initialize Redis reviewQueue:", err.message);
}

async function addReviewJob(data) {
  try {
    if (!reviewQueue) {
      throw new Error("Redis Queue not initialized");
    }
    const job = await reviewQueue.add("processReview", data, {
      attempts: 3,
      backoff: {
        type: "exponential",
        delay: 2000,
      },
      removeOnComplete: true,
    });
    return job;
  } catch (queueErr) {
    console.warn('[Review Queue Warning] Redis Queue unavailable, processing AI Review inline:', queueErr.message);
    const { processReviewJob } = require("../workers/review.worker");
    // Process job inline asynchronously
    processReviewJob({ data, id: `inline-${Date.now()}` }).catch(err => {
      console.error('[Inline Review Execution Error]', err.message);
    });
    return { id: `inline-${Date.now()}` };
  }
}

module.exports = {
  reviewQueue,
  addReviewJob,
};