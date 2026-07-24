// src/queues/review.queue.js

const { Queue } = require("bullmq");
const { connection } = require("../config/redis");

const reviewQueue = new Queue("reviewQueue", {
  connection,
});

async function addReviewJob(data) {
  const job = await reviewQueue.add("processReview", data, {
    attempts: 3,
    backoff: {
      type: "exponential",
      delay: 2000,
    },
    removeOnComplete: true,
  });
  return job;
}

module.exports = {
  reviewQueue,
  addReviewJob,
};