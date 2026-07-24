const express = require('express');
const githubController = require('../contollers/github.controller');

const router = express.Router();

// Repositories
router.get('/repos', githubController.getRepos);
router.post('/repos/register', githubController.registerRepo);

// Webhook Receiver (Phase 4, 5, 7)
router.post('/webhook', githubController.handleWebhook);

// Pull Requests & Reviews
router.get('/repos/:owner/:repo/pulls', githubController.getPulls);
router.get('/repos/:owner/:repo/pulls/:pullNumber/details', githubController.getPRDetails);
router.get('/repos/:owner/:repo/pulls/:pullNumber/diff', githubController.getDiff);

// Review Comments Resolution (Phase 10)
router.post('/comments/:commentId/resolve', githubController.resolveComment);

// Manual Review, Status Polling & GitHub Comment Posting
router.post('/review', githubController.createReview);
router.get('/reviews/:reviewId', githubController.getReviewStatus);
router.post('/comment', githubController.postComment);

module.exports = router;

