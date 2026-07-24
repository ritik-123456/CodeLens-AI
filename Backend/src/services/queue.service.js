const prisma = require('../models/db');
const githubService = require('./github.service');
const aiService = require('./ai.service');

const reviewQueue = [];
let isProcessing = false;

function pushReviewJob(jobData) {
  reviewQueue.push({
    ...jobData,
    queuedAt: new Date()
  });
  console.log(`[Queue] Review job queued for ${jobData.repoOwner}/${jobData.repoName} PR #${jobData.prNumber}. Queue size: ${reviewQueue.length}`);
  
  setImmediate(processQueue);
}

async function processQueue() {
  if (isProcessing || reviewQueue.length === 0) {
    return;
  }

  isProcessing = true;
  const job = reviewQueue.shift();

  try {
    console.log(`[Queue Worker] Processing file-by-file AI Review for ${job.repoOwner}/${job.repoName} PR #${job.prNumber}...`);
    await executeReviewJob(job);
    console.log(`[Queue Worker] Finished file-by-file AI review for PR #${job.prNumber}`);
  } catch (err) {
    console.error(`[Queue Worker] Error executing review job for PR #${job.prNumber}:`, err);
  } finally {
    isProcessing = false;
    if (reviewQueue.length > 0) {
      setImmediate(processQueue);
    }
  }
}

async function executeReviewJob(job) {
  const startTime = Date.now();
  const {
    repoOwner,
    repoName,
    prNumber,
    githubPRId,
    title,
    commitSha,
    author,
    headBranch,
    baseBranch,
    userId,
    accessToken
  } = job;

  // 1. Repository in DB
  let dbRepo = await prisma.repository.findFirst({
    where: { owner: repoOwner, name: repoName }
  });

  if (!dbRepo && userId) {
    dbRepo = await prisma.repository.create({
      data: {
        githubId: Math.floor(Math.random() * 1000000),
        name: repoName,
        owner: repoOwner,
        userId: userId
      }
    });
  }

  // 2. Pull Request in DB
  let dbPR = null;
  if (dbRepo) {
    dbPR = await prisma.pullRequest.upsert({
      where: {
        repositoryId_number: {
          repositoryId: dbRepo.id,
          number: parseInt(prNumber)
        }
      },
      update: {
        title: title || `PR #${prNumber}`,
        commitSha: commitSha || '',
        status: 'IN_PROGRESS',
        headBranch: headBranch || 'patch',
        baseBranch: baseBranch || 'main',
        author: author || 'contributor'
      },
      create: {
        repositoryId: dbRepo.id,
        githubPRId: parseInt(githubPRId) || parseInt(prNumber),
        number: parseInt(prNumber),
        title: title || `PR #${prNumber}`,
        status: 'IN_PROGRESS',
        commitSha: commitSha || '',
        headBranch: headBranch || 'patch',
        baseBranch: baseBranch || 'main',
        author: author || 'contributor'
      }
    });
  }

  // 3. Fetch PR Files from GitHub
  const files = await githubService.getPullFiles(accessToken, repoOwner, repoName, prNumber);
  const relevantFiles = files.filter(f => !f.ignored);

  if (relevantFiles.length === 0) {
    console.log(`[Queue Worker] No non-ignored code files found in PR #${prNumber}.`);
    if (dbPR) {
      await prisma.pullRequest.update({
        where: { id: dbPR.id },
        data: { status: 'NO_CHANGES' }
      });
    }
    return;
  }

  // 4. Mark existing review comments as outdated for Re-review support (Phase 11)
  if (dbPR) {
    const existingReviews = await prisma.review.findMany({
      where: { pullRequestId: dbPR.id },
      select: { id: true }
    });
    if (existingReviews.length > 0) {
      const reviewIds = existingReviews.map(r => r.id);
      await prisma.reviewComment.updateMany({
        where: { reviewId: { in: reviewIds } },
        data: { isOutdated: true }
      });
    }
  }

  // 5. File-by-File Review Iteration
  const fileSummaries = [];
  const allComments = [];
  const createdPRFiles = [];

  for (const f of relevantFiles) {
    const mainFilename = getMainFilename(f.filename);
    console.log(`[Queue Worker] Reviewing file: ${mainFilename} (${f.filename})...`);
    let fileContent = '';
    
    // Fetch full content if diff patch is short or truncated
    if (!f.patch || f.patch.length < 50 || f.status === 'added') {
      fileContent = await githubService.getPullFileContent(
        accessToken,
        repoOwner,
        repoName,
        f.filename,
        commitSha || headBranch || 'main'
      ) || '';
    }

    const language = getLanguageFromFilename(mainFilename);

    // Call Gemini Service for this file
    const fileReview = await aiService.reviewSingleFile(
      `${repoOwner}/${repoName}`,
      prNumber,
      title,
      {
        filename: mainFilename,
        status: f.status,
        additions: f.additions,
        deletions: f.deletions,
        diff: f.patch,
        language,
        content: fileContent
      }
    );

    fileSummaries.push({
      filename: mainFilename,
      fileSummary: fileReview.fileSummary,
      issueCount: fileReview.comments.length
    });

    if (dbPR) {
      // Create PRFile record
      const dbFile = await prisma.pRFile.create({
        data: {
          pullRequestId: dbPR.id,
          filename: mainFilename,
          status: f.status,
          additions: f.additions,
          deletions: f.deletions,
          diff: f.patch,
          language: language,
          summary: fileReview.fileSummary
        }
      });
      createdPRFiles.push({ ...dbFile, comments: fileReview.comments });
    }

    fileReview.comments.forEach(c => allComments.push({ ...c, filename: getMainFilename(c.filename || mainFilename) }));
  }

  // 6. Generate Overall PR Executive Summary
  const overallSummary = await aiService.generateOverallPRSummary(
    `${repoOwner}/${repoName}`,
    prNumber,
    title,
    fileSummaries
  );

  const processingTimeMs = Date.now() - startTime;

  // 7. Save Review & ReviewComments in Database
  if (dbPR) {
    const dbReview = await prisma.review.create({
      data: {
        pullRequestId: dbPR.id,
        summary: overallSummary,
        status: 'COMPLETED',
        commitSha: commitSha || '',
        totalFiles: relevantFiles.length,
        totalIssues: allComments.length,
        processingTimeMs
      }
    });

    for (const dbFileItem of createdPRFiles) {
      for (const comment of dbFileItem.comments) {
        await prisma.reviewComment.create({
          data: {
            reviewId: dbReview.id,
            fileId: dbFileItem.id,
            filename: getMainFilename(comment.filename || dbFileItem.filename),
            lineNumber: comment.lineNumber || 1,
            severity: comment.severity || 'MEDIUM',
            category: comment.category || 'Quality',
            message: comment.message || '',
            suggestion: comment.suggestion || '',
            improvedCode: comment.improvedCode || ''
          }
        });
      }
    }

    await prisma.pullRequest.update({
      where: { id: dbPR.id },
      data: { status: 'REVIEWED' }
    });
  }

  // 8. Post Review to GitHub PR
  if (accessToken) {
    try {
      await githubService.postPullReview(
        accessToken,
        repoOwner,
        repoName,
        prNumber,
        `## 🤖 CodeLens AI Overall PR Review\n\n${overallSummary}\n\n*Reviewed ${relevantFiles.length} files in ${processingTimeMs}ms with ${allComments.length} finding(s).*`,
        allComments
      );
    } catch (postErr) {
      console.warn(`[Queue Worker] Could not post PR comment to GitHub: ${postErr.message}`);
    }
  }
}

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

module.exports = {
  pushReviewJob,
  executeReviewJob
};
