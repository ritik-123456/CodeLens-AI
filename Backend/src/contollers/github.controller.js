const githubService = require('../services/github.service');
const aiService = require('../services/ai.service');
const queueService = require('../services/queue.service');
const { addReviewJob } = require('../queues/review.queue');
const prisma = require('../models/db');

const WEBHOOK_SECRET = process.env.WEBHOOK_SECRET || 'codelens_webhook_secret_key_2026';


async function getAccessToken(req) {
  if (req.user && req.user.accessToken) {
    return req.user.accessToken;
  }
  if (req.headers['x-github-token']) {
    return req.headers['x-github-token'];
  }
  if (req.session && req.session.accessToken) {
    return req.session.accessToken;
  }
  if (process.env.GITHUB_TOKEN || process.env.GITHUB_PAT || process.env.GITHUB_ACCESS_TOKEN) {
    return process.env.GITHUB_TOKEN || process.env.GITHUB_PAT || process.env.GITHUB_ACCESS_TOKEN;
  }
  try {
    const userWithToken = await prisma.user.findFirst({
      where: {
        accessToken: { not: null }
      },
      orderBy: {
        connectedAt: 'desc'
      }
    });
    if (userWithToken && userWithToken.accessToken) {
      return userWithToken.accessToken;
    }
  } catch (err) {
    console.warn('[Auth Helper] DB access token fallback lookup failed:', err.message);
  }
  return null;
}

/**
 * GET /api/github/repos - List user's GitHub Repositories (Phase 2)
 */
async function getRepos(req, res) {
  try {
    const accessToken = await getAccessToken(req);
    
    // Fallback static repos if user not logged in via GitHub OAuth yet
    if (!accessToken) {
      return res.json([
        {
          githubId: 101,
          name: 'react',
          fullName: 'facebook/react',
          owner: 'facebook',
          isPrivate: false,
          defaultBranch: 'main',
          description: 'The library for web and native user interfaces.',
          language: 'JavaScript',
          updatedAt: new Date().toISOString(),
          isMonitored: false
        },
        {
          githubId: 102,
          name: 'express',
          fullName: 'expressjs/express',
          owner: 'expressjs',
          isPrivate: false,
          defaultBranch: 'master',
          description: 'Fast, unopinionated, minimalist web framework for node.',
          language: 'JavaScript',
          updatedAt: new Date().toISOString(),
          isMonitored: false
        },
        {
          githubId: 103,
          name: 'next.js',
          fullName: 'vercel/next.js',
          owner: 'vercel',
          isPrivate: false,
          defaultBranch: 'canary',
          description: 'The React Framework',
          language: 'TypeScript',
          updatedAt: new Date().toISOString(),
          isMonitored: false
        }
      ]);
    }

    // Fetch live repos from GitHub API
    const liveRepos = await githubService.getUserRepos(accessToken);

    // Cross-reference with DB monitored repositories
    let dbRepos = [];
    if (req.user && req.user.id) {
      dbRepos = await prisma.repository.findMany({
        where: { userId: req.user.id }
      });
    }

    const monitoredMap = new Map();
    dbRepos.forEach(r => {
      monitoredMap.set(`${r.owner}/${r.name}`, r);
    });

    const enrichedRepos = liveRepos.map(r => {
      const dbRecord = monitoredMap.get(r.fullName);
      return {
        ...r,
        isMonitored: !!dbRecord,
        webhookStatus: dbRecord ? dbRecord.webhookStatus : 'INACTIVE',
        dbRepoId: dbRecord ? dbRecord.id : null
      };
    });

    res.json(enrichedRepos);
  } catch (err) {
    console.error('Error fetching GitHub repos:', err);
    res.status(500).json({ error: err.message || 'Failed to fetch repositories' });
  }
}

/**
 * POST /api/github/repos/register - Store/Register Repo & Configure Webhook (Phase 3 & 4)
 */
async function registerRepo(req, res) {
  try {
    const { githubId, name, owner, defaultBranch, description, language, isPrivate } = req.body;
    const userId = req.user ? req.user.id : null;
    const accessToken = await getAccessToken(req);

    if (!userId) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const repoKeyOwner = owner;
    const repoKeyName = name;

    // Check if repo already registered for user
    let repo = await prisma.repository.findFirst({
      where: { owner: repoKeyOwner, name: repoKeyName, userId }
    });

    if (!repo) {
      repo = await prisma.repository.create({
        data: {
          githubId: githubId ? BigInt(githubId) : null,
          name: repoKeyName,
          owner: repoKeyOwner,
          defaultBranch: defaultBranch || 'main',
          description: description || '',
          language: language || 'JavaScript',
          isPrivate: isPrivate || false,
          installationStatus: 'ACTIVE',
          webhookStatus: 'PENDING',
          userId
        }
      });
    }

    // Configure Webhook via GitHub API
    let webhookResult = { status: 'CONFIGURED' };
    if (accessToken) {
      try {
        const appUrl = process.env.APP_URL || 'http://localhost:3000';
        const webhookUrl = `${appUrl}/api/github/webhook`;
        
        webhookResult = await githubService.createWebhook(
          accessToken,
          repoKeyOwner,
          repoKeyName,
          webhookUrl,
          WEBHOOK_SECRET
        );

        // Update repository status
        repo = await prisma.repository.update({
          where: { id: repo.id },
          data: {
            webhookStatus: 'ACTIVE',
            webhookId: webhookResult.webhookId || 'configured'
          }
        });
      } catch (whErr) {
        console.warn('Webhook auto-configuration warning:', whErr.message);
        webhookResult = { status: 'SIMULATED', message: whErr.message };
      }
    }

    res.json({
      success: true,
      repo: {
        ...repo,
        githubId: repo.githubId ? repo.githubId.toString() : null
      },
      webhookResult
    });
  } catch (err) {
    console.error('Error registering repo:', err);
    res.status(500).json({ error: err.message || 'Failed to register repository' });
  }
}

/**
 * POST /api/github/webhook - Receive Pull Request events from GitHub (Phase 4, 5, 7)
 */
async function handleWebhook(req, res) {
  try {
    const signature = req.headers['x-hub-signature-256'];
    const event = req.headers['x-github-event'];

    // Phase 4: Signature Verification
    if (signature && req.rawBody) {
      const isValid = githubService.verifyWebhookSignature(signature, req.rawBody, WEBHOOK_SECRET);
      if (!isValid) {
        console.warn('[Webhook Warning] Invalid signature rejected!');
        return res.status(401).json({ error: 'Invalid webhook signature' });
      }
    }

    // Phase 5: Filter non-PR events
    if (event !== 'pull_request') {
      return res.status(200).send(`Event '${event}' ignored. Only 'pull_request' events are processed.`);
    }

    const payload = req.body;
    const action = payload.action; // 'opened', 'synchronize', 'reopened', 'closed'

    // We process opened, synchronize (new commits), reopened events
    if (!['opened', 'synchronize', 'reopened'].includes(action)) {
      return res.status(200).send(`PR action '${action}' ignored.`);
    }

    const pr = payload.pull_request;
    const repo = payload.repository;

    if (!pr || !repo) {
      return res.status(400).json({ error: 'Invalid PR payload format' });
    }

    console.log(`[Webhook Received] PR #${pr.number} (${action}) for ${repo.full_name}`);

    const repoOwner = repo.owner ? repo.owner.login : repo.full_name.split('/')[0];
    const repoName = repo.name;
    const prNumber = pr.number;
    const userId = req.user ? req.user.id : null;

    // Create DB Repo & PR if not existing
    let dbRepo = await prisma.repository.findFirst({
      where: { owner: repoOwner, name: repoName }
    });
    if (!dbRepo && userId) {
      dbRepo = await prisma.repository.create({
        data: {
          githubId: repo.id ? BigInt(repo.id) : null,
          name: repoName,
          owner: repoOwner,
          userId
        }
      });
    }

    let dbPR = null;
    if (dbRepo) {
      dbPR = await prisma.pullRequest.upsert({
        where: {
          repositoryId_number: {
            repositoryId: dbRepo.id,
            number: prNumber
          }
        },
        update: {
          title: pr.title || `PR #${prNumber}`,
          commitSha: pr.head ? pr.head.sha : '',
          status: 'PROCESSING'
        },
        create: {
          repositoryId: dbRepo.id,
          githubPRId: pr.id ? BigInt(pr.id) : null,
          number: prNumber,
          title: pr.title || `PR #${prNumber}`,
          status: 'PROCESSING',
          commitSha: pr.head ? pr.head.sha : '',
          author: pr.user ? pr.user.login : 'contributor'
        }
      });
    }

    let reviewRecord = null;
    if (dbPR) {
      reviewRecord = await prisma.review.create({
        data: {
          pullRequestId: dbPR.id,
          status: 'PROCESSING',
          summary: 'Review processing started...'
        }
      });
    }

    // Push review job into BullMQ queue
    await addReviewJob({
      reviewId: reviewRecord ? reviewRecord.id : null,
      repoOwner,
      repoName,
      prNumber,
      githubPRId: pr.id,
      title: pr.title,
      commitSha: pr.head ? pr.head.sha : '',
      author: pr.user ? pr.user.login : 'contributor',
      headBranch: pr.head ? pr.head.ref : 'patch',
      baseBranch: pr.base ? pr.base.ref : 'main',
      accessToken: req.user ? req.user.accessToken : null
    });

    // Instant HTTP 200 Response
    return res.status(200).json({
      status: 'PROCESSING',
      reviewId: reviewRecord ? reviewRecord.id : null,
      message: `Review job queued for PR #${pr.number} (${action})`
    });

  } catch (err) {
    console.error('Error processing webhook:', err);
    res.status(500).json({ error: 'Webhook processing error' });
  }
}

/**
 * GET /api/github/repos/:owner/:repo/pulls - List PRs for repo (Phase 2, 10)
 */
async function getPulls(req, res) {
  try {
    const { owner, repo } = req.params;
    const accessToken = await getAccessToken(req);

    // Fetch live PRs from GitHub API
    let livePulls = [];
    try {
      livePulls = await githubService.getRepoPulls(accessToken, owner, repo);
    } catch (err) {
      console.warn(`Could not fetch live PRs for ${owner}/${repo}:`, err.message);
    }

    // Fetch DB stored PRs & review status for this repo
    const dbRepo = await prisma.repository.findFirst({
      where: { owner, name: repo }
    });

    let dbPRs = [];
    if (dbRepo) {
      dbPRs = await prisma.pullRequest.findMany({
        where: { repositoryId: dbRepo.id },
        include: {
          reviews: {
            orderBy: { createdAt: 'desc' },
            take: 1
          }
        }
      });
    }

    const dbMap = new Map();
    dbPRs.forEach(p => dbMap.set(p.number, p));

    const liveNumbers = new Set(livePulls.map(p => p.number));

    const combinedPulls = livePulls.map(p => {
      const dbPr = dbMap.get(p.number);
      return {
        ...p,
        dbPRId: dbPr ? dbPr.id : null,
        reviewStatus: dbPr ? dbPr.status : 'PENDING_REVIEW',
        hasAiReview: dbPr && dbPr.reviews.length > 0
      };
    });

    // Also append DB stored PRs if not already present in live API response
    dbPRs.forEach(dbPr => {
      if (!liveNumbers.has(dbPr.number)) {
        combinedPulls.push({
          githubPRId: dbPr.githubPRId ? Number(dbPr.githubPRId) : dbPr.number,
          number: dbPr.number,
          title: dbPr.title,
          author: dbPr.author || 'contributor',
          headBranch: dbPr.headBranch || 'patch',
          baseBranch: dbPr.baseBranch || 'main',
          commitSha: dbPr.commitSha || '',
          createdAt: dbPr.createdAt,
          dbPRId: dbPr.id,
          reviewStatus: dbPr.status || 'REVIEWED',
          hasAiReview: dbPr.reviews && dbPr.reviews.length > 0
        });
      }
    });

    res.json(combinedPulls);
  } catch (err) {
    console.error('Error fetching PRs:', err);
    res.status(500).json({ error: err.message || 'Failed to fetch Pull Requests' });
  }
}

/**
 * GET /api/github/repos/:owner/:repo/pulls/:pullNumber/details - Get full PR files & review findings (Phase 9, 10)
 */
async function getPRDetails(req, res) {
  try {
    const { owner, repo, pullNumber } = req.params;
    const accessToken = await getAccessToken(req);
    const prNum = parseInt(pullNumber);

    let diffData = { files: [], relevantFiles: [], combinedDiff: '// No git diff patch available.' };

    // Fetch live diff & file list from GitHub (if available)
    try {
      diffData = await githubService.getPullDiff(accessToken, owner, repo, prNum);
    } catch (diffErr) {
      console.warn(`[getPRDetails] Live GitHub fetch fallback for ${owner}/${repo} PR #${prNum}: ${diffErr.message}`);
    }

    // Find DB record
    const dbRepo = await prisma.repository.findFirst({
      where: { owner, name: repo }
    });

    let reviewData = null;
    if (dbRepo) {
      const dbPR = await prisma.pullRequest.findFirst({
        where: { repositoryId: dbRepo.id, number: prNum },
        include: {
          files: true,
          reviews: {
            orderBy: { createdAt: 'desc' },
            include: {
              comments: {
                orderBy: { lineNumber: 'asc' }
              }
            }
          }
        }
      });

      if (dbPR) {
        // Fallback to database PRFiles if live GitHub diff is empty
        if ((!diffData.files || diffData.files.length === 0) && dbPR.files && dbPR.files.length > 0) {
          diffData.files = dbPR.files.map(f => ({
            filename: f.filename,
            status: f.status || 'modified',
            additions: f.additions || 0,
            deletions: f.deletions || 0,
            patch: f.diff || '',
            language: f.language || 'javascript',
            summary: f.summary
          }));
          diffData.combinedDiff = dbPR.files.map(f => `--- File: ${f.filename} (+${f.additions} -${f.deletions}) ---\n${f.diff || ''}`).join('\n\n');
        }

        if (dbPR.reviews.length > 0) {
          const latestReview = dbPR.reviews[0];
          reviewData = {
            reviewId: latestReview.id,
            summary: latestReview.summary,
            status: latestReview.status,
            totalFiles: latestReview.totalFiles || dbPR.files.length,
            totalIssues: latestReview.totalIssues || latestReview.comments.length,
            processingTimeMs: latestReview.processingTimeMs || 0,
            createdAt: latestReview.createdAt,
            comments: latestReview.comments
          };

          // Attach per-file issue counts & summaries
          const fileMap = new Map();
          dbPR.files.forEach(f => fileMap.set(f.filename, f));

          diffData.files = (diffData.files || []).map(f => {
            const dbFile = fileMap.get(f.filename);
            const fileComments = latestReview.comments.filter(c => c.filename === f.filename || c.filename.includes(f.filename));
            const highCount = fileComments.filter(c => c.severity === 'CRITICAL' || c.severity === 'HIGH').length;
            const medCount = fileComments.filter(c => c.severity === 'MEDIUM').length;
            const lowCount = fileComments.filter(c => c.severity === 'LOW' || c.severity === 'INFO').length;

            return {
              ...f,
              summary: dbFile ? dbFile.summary : null,
              issueCount: fileComments.length,
              highCount,
              medCount,
              lowCount
            };
          });
        }
      }
    }

    res.json({
      owner,
      repo,
      pullNumber: prNum,
      files: diffData.files || [],
      combinedDiff: diffData.combinedDiff || '// No code diff available.',
      review: reviewData
    });
  } catch (err) {
    console.error('Error fetching PR details:', err);
    res.status(500).json({ error: err.message || 'Failed to fetch PR details' });
  }
}


/**
 * POST /api/github/comments/:commentId/resolve - Mark review comment as resolved (Phase 10)
 */
async function resolveComment(req, res) {
  try {
    const { commentId } = req.params;
    const { isResolved } = req.body;

    const updated = await prisma.reviewComment.update({
      where: { id: commentId },
      data: { isResolved: isResolved !== undefined ? isResolved : true }
    });

    res.json({ success: true, comment: updated });
  } catch (err) {
    console.error('Error resolving comment:', err);
    res.status(500).json({ error: err.message || 'Failed to update comment status' });
  }
}

/**
 * GET /api/github/repos/:owner/:repo/pulls/:pullNumber/diff - Extract live git diff patch
 */
async function getDiff(req, res) {
  try {
    const { owner, repo, pullNumber } = req.params;
    const accessToken = await getAccessToken(req);
    const diffData = await githubService.getPullDiff(accessToken, owner, repo, parseInt(pullNumber));
    res.json(diffData);
  } catch (err) {
    console.error('Error fetching diff:', err);
    res.status(500).json({ error: err.message || 'Failed to extract git diff' });
  }
}

/**
 * Helper to get main filename without path
 */
function getMainFilename(filePath) {
  if (!filePath) return 'app.js';
  const cleanPath = String(filePath).replace(/[/\\]+$/, '');
  const name = cleanPath.split('/').pop().split('\\').pop();
  return name || filePath;
}

function getLanguageFromFilename(filename) {
  if (!filename) return 'javascript';
  const ext = filename.split('.').pop().toLowerCase();
  const langMap = {
    js: 'javascript', jsx: 'javascript', ts: 'typescript', tsx: 'typescript',
    py: 'python', java: 'java', cpp: 'cpp', c: 'c', cs: 'csharp',
    go: 'go', rs: 'rust', php: 'php', rb: 'ruby', html: 'html',
    css: 'css', json: 'json', md: 'markdown', sql: 'sql', sh: 'bash'
  };
  return langMap[ext] || ext;
}

function parseDiffBlocks(codeDiff, fallbackName) {
  if (!codeDiff) return [];

  const files = [];
  const matches = [...codeDiff.matchAll(/--- File:\s*(\S+)/g)];
  if (matches.length > 0) {
    const parts = codeDiff.split(/--- File:\s*\S+.*?\n/);
    matches.forEach((m, idx) => {
      const fullPath = m[1];
      const mainName = getMainFilename(fullPath);
      const patch = parts[idx + 1] || '';
      files.push({
        filename: mainName,
        fullPath,
        status: 'modified',
        additions: (patch.match(/^\+/gm) || []).length,
        deletions: (patch.match(/^-/gm) || []).length,
        diff: patch.trim(),
        language: getLanguageFromFilename(mainName),
        content: patch.trim()
      });
    });
  } else {
    const gitMatches = [...codeDiff.matchAll(/diff --git a\/(\S+)/g)];
    if (gitMatches.length > 0) {
      const parts = codeDiff.split(/diff --git a\/\S+ b\/\S+.*?\n/);
      gitMatches.forEach((m, idx) => {
        const fullPath = m[1];
        const mainName = getMainFilename(fullPath);
        const patch = parts[idx + 1] || '';
        files.push({
          filename: mainName,
          fullPath,
          status: 'modified',
          additions: (patch.match(/^\+/gm) || []).length,
          deletions: (patch.match(/^-/gm) || []).length,
          diff: patch.trim(),
          language: getLanguageFromFilename(mainName),
          content: patch.trim()
        });
      });
    }
  }

  if (files.length === 0) {
    const rawName = fallbackName || 'app.js';
    const mainName = getMainFilename(rawName);
    files.push({
      filename: mainName,
      fullPath: rawName,
      status: 'modified',
      additions: (codeDiff.match(/^\+/gm) || []).length,
      deletions: (codeDiff.match(/^-/gm) || []).length,
      diff: codeDiff,
      language: getLanguageFromFilename(mainName),
      content: codeDiff
    });
  }

  return files;
}

/**
 * POST /api/github/review - Queue manual AI Review in BullMQ, Create DB record, return reviewId immediately
 */
async function createReview(req, res) {
  try {
    const { owner, repo, pullNumber, githubPRId, title, codeDiff, filename: requestFilename, files: requestFiles, selectedFile } = req.body;
    const userId = req.user ? req.user.id : null;
    const accessToken = await getAccessToken(req);

    if (!codeDiff && (!requestFiles || requestFiles.length === 0) && (!owner || !repo)) {
      return res.status(400).json({ error: 'Code diff, files, or GitHub repo parameters are required for review' });
    }

    const prNum = parseInt(pullNumber) || 1;
    const prTitle = title || `PR #${prNum}`;
    const actualOwner = owner || 'local';
    const actualRepo = repo || 'repository';

    // 1. Ensure Repository and PullRequest in DB
    let dbRepo = await prisma.repository.findFirst({
      where: { owner: actualOwner, name: actualRepo }
    });

    if (!dbRepo) {
      dbRepo = await prisma.repository.create({
        data: {
          githubId: Math.floor(Math.random() * 1000000),
          name: actualRepo,
          owner: actualOwner,
          userId: userId || null
        }
      });
    }

    let dbPR = await prisma.pullRequest.findFirst({
      where: { repositoryId: dbRepo.id, number: prNum }
    });

    if (!dbPR) {
      dbPR = await prisma.pullRequest.create({
        data: {
          repositoryId: dbRepo.id,
          githubPRId: parseInt(githubPRId) || prNum,
          number: prNum,
          title: prTitle,
          status: 'PROCESSING'
        }
      });
    } else {
      await prisma.pullRequest.update({
        where: { id: dbPR.id },
        data: { status: 'PROCESSING' }
      });
    }

    // 2. Create Review record in DB with status PROCESSING
    const reviewRecord = await prisma.review.create({
      data: {
        pullRequestId: dbPR.id,
        status: 'PROCESSING',
        summary: 'AI code review processing in progress...'
      }
    });

    // 3. Add job to BullMQ queue
    await addReviewJob({
      reviewId: reviewRecord.id,
      owner: actualOwner,
      repo: actualRepo,
      pullNumber: prNum,
      githubPRId: parseInt(githubPRId) || prNum,
      title: prTitle,
      codeDiff,
      requestFilename,
      requestFiles,
      selectedFile,
      userId,
      accessToken
    });

    // 4. Immediately return reviewId & status PROCESSING
    res.status(202).json({
      success: true,
      status: 'PROCESSING',
      reviewId: reviewRecord.id,
      message: 'AI code review has been queued and is processing.'
    });
  } catch (err) {
    console.error('Error queuing AI review:', err);
    res.status(500).json({ error: err.message || 'Failed to queue AI code review' });
  }
}

/**
 * GET /api/github/reviews/:reviewId - Poll status and retrieve findings for a review
 */
async function getReviewStatus(req, res) {
  try {
    const { reviewId } = req.params;

    const review = await prisma.review.findUnique({
      where: { id: reviewId },
      include: {
        comments: {
          orderBy: { lineNumber: 'asc' }
        }
      }
    });

    if (!review) {
      return res.status(404).json({ error: 'Review not found' });
    }

    res.json({
      success: true,
      reviewId: review.id,
      status: review.status, // "PROCESSING", "COMPLETED", "FAILED"
      summary: review.summary,
      totalFiles: review.totalFiles,
      totalIssues: review.totalIssues,
      processingTimeMs: review.processingTimeMs,
      createdAt: review.createdAt,
      comments: (review.comments || []).map(c => ({
        ...c,
        filename: getMainFilename(c.filename)
      }))
    });
  } catch (err) {
    console.error('Error fetching review status:', err);
    res.status(500).json({ error: err.message || 'Failed to fetch review status' });
  }
}

/**
 * POST /api/github/comment - Post review comment to GitHub PR (Phase 12)
 */
async function postComment(req, res) {
  try {
    const { owner, repo, pullNumber, feedback, comments } = req.body;
    const accessToken = await getAccessToken(req);

    if (!accessToken) {
      return res.status(401).json({ error: 'GitHub OAuth token required to post PR comment.' });
    }

    const result = await githubService.postPullReview(
      accessToken,
      owner,
      repo,
      parseInt(pullNumber),
      feedback,
      comments || []
    );

    res.json({ success: true, result });
  } catch (err) {
    console.error('Error posting GitHub comment:', err);
    res.status(500).json({ error: err.message || 'Failed to post review comment to GitHub' });
  }
}

module.exports = {
  getRepos,
  registerRepo,
  handleWebhook,
  getPulls,
  getPRDetails,
  resolveComment,
  getDiff,
  createReview,
  getReviewStatus,
  postComment
};

