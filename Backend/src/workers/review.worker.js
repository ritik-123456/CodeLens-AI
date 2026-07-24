// src/workers/review.worker.js

const { Worker } = require("bullmq");
const { connection } = require("../config/redis");
const prisma = require("../models/db");
const githubService = require("../services/github.service");
const aiService = require("../services/ai.service");

function getMainFilename(filePath) {
  if (!filePath) return "app.js";
  const cleanPath = String(filePath).replace(/[/\\]+$/, "");
  const name = cleanPath.split("/").pop().split("\\").pop();
  return name || filePath;
}

function getLanguageFromFilename(filename) {
  if (!filename) return "javascript";
  const ext = filename.split(".").pop().toLowerCase();
  const langMap = {
    js: "javascript", jsx: "javascript", ts: "typescript", tsx: "typescript",
    py: "python", java: "java", cpp: "cpp", c: "c", cs: "csharp",
    go: "go", rs: "rust", php: "php", rb: "ruby", html: "html",
    css: "css", json: "json", md: "markdown", sql: "sql", sh: "bash"
  };
  return langMap[ext] || ext;
}

async function processReviewJob(job) {
  const startTime = Date.now();
  const {
    reviewId,
    repoOwner,
    repoName,
    owner,
    repo,
    prNumber,
    pullNumber,
    githubPRId,
    title,
    commitSha,
    author,
    headBranch,
    baseBranch,
    userId,
    accessToken,
    codeDiff,
    requestFilename,
    requestFiles,
    selectedFile
  } = job.data;

  const actualOwner = repoOwner || owner;
  const actualRepo = repoName || repo;
  const actualPRNum = parseInt(prNumber || pullNumber || 1);

  console.log(`\n======================================================`);
  console.log(`[BullMQ Worker] Starting review job ${job.id} (Review ID: ${reviewId}) for ${actualOwner}/${actualRepo} PR #${actualPRNum}`);
  console.log(`======================================================`);

  // 1. Update Review status in DB to PROCESSING
  if (reviewId) {
    try {
      await prisma.review.update({
        where: { id: reviewId },
        data: { status: "PROCESSING" }
      });
    } catch (e) {
      console.warn(`[BullMQ Worker] Could not update review status to PROCESSING:`, e.message);
    }
  }

  try {
    // 2. Fetch/Ensure Repo and PR in DB
    let dbRepo = null;
    if (actualOwner && actualRepo) {
      dbRepo = await prisma.repository.findFirst({
        where: { owner: actualOwner, name: actualRepo }
      });

      if (!dbRepo && userId) {
        dbRepo = await prisma.repository.create({
          data: {
            githubId: Math.floor(Math.random() * 1000000),
            name: actualRepo,
            owner: actualOwner,
            userId: userId
          }
        });
      }
    }

    let dbPR = null;
    if (dbRepo) {
      dbPR = await prisma.pullRequest.upsert({
        where: {
          repositoryId_number: {
            repositoryId: dbRepo.id,
            number: actualPRNum
          }
        },
        update: {
          title: title || `PR #${actualPRNum}`,
          commitSha: commitSha || '',
          status: 'IN_PROGRESS',
          headBranch: headBranch || 'patch',
          baseBranch: baseBranch || 'main',
          author: author || 'contributor'
        },
        create: {
          repositoryId: dbRepo.id,
          githubPRId: parseInt(githubPRId) || actualPRNum,
          number: actualPRNum,
          title: title || `PR #${actualPRNum}`,
          status: 'IN_PROGRESS',
          commitSha: commitSha || '',
          headBranch: headBranch || 'patch',
          baseBranch: baseBranch || 'main',
          author: author || 'contributor'
        }
      });
    }

    // 3. Determine files to review
    let filesToReview = [];

    if (Array.isArray(requestFiles) && requestFiles.length > 0) {
      filesToReview = requestFiles.map(f => {
        const mainName = getMainFilename(f.filename || requestFilename);
        return {
          filename: mainName,
          fullPath: f.filename,
          status: f.status || 'modified',
          additions: f.additions || 0,
          deletions: f.deletions || 0,
          diff: f.patch || f.diff || codeDiff || '',
          language: getLanguageFromFilename(mainName),
          content: f.patch || f.diff || codeDiff || ''
        };
      });
    } else if (actualOwner && actualRepo && actualPRNum) {
      try {
        const liveFiles = await githubService.getPullFiles(accessToken, actualOwner, actualRepo, actualPRNum);
        if (liveFiles && liveFiles.length > 0) {
          filesToReview = liveFiles.map(f => {
            const mainName = getMainFilename(f.filename);
            return {
              filename: mainName,
              fullPath: f.filename,
              status: f.status || 'modified',
              additions: f.additions || 0,
              deletions: f.deletions || 0,
              diff: f.patch || '',
              language: getLanguageFromFilename(mainName),
              content: f.patch || ''
            };
          });
        }
      } catch (fetchErr) {
        console.warn(`[BullMQ Worker] GitHub API file fetch warning: ${fetchErr.message}`);
      }
    }

    if (filesToReview.length === 0 && codeDiff) {
      const mainName = getMainFilename(requestFilename || 'app.js');
      filesToReview = [{
        filename: mainName,
        fullPath: requestFilename || 'app.js',
        status: 'modified',
        additions: (codeDiff.match(/^\+/gm) || []).length,
        deletions: (codeDiff.match(/^-/gm) || []).length,
        diff: codeDiff,
        language: getLanguageFromFilename(mainName),
        content: codeDiff
      }];
    }

    // Filter binary/ignored files
    filesToReview = filesToReview.filter(f => !githubService.isBinaryOrIgnoredFile(f.fullPath || f.filename));

    // Handle single file filter
    const targetSingleFile = selectedFile || requestFilename;
    if (targetSingleFile && targetSingleFile !== 'ALL') {
      const targetMain = getMainFilename(targetSingleFile);
      const singleMatch = filesToReview.filter(f => f.filename === targetMain || f.fullPath === targetSingleFile || (f.fullPath && f.fullPath.endsWith(targetMain)));
      if (singleMatch.length > 0) {
        filesToReview = singleMatch;
      }
    }

    // 4. Handle zero files case
    if (filesToReview.length === 0) {
      console.log(`[BullMQ Worker] No reviewable code files for ${actualOwner}/${actualRepo} PR #${actualPRNum}`);
      const summaryText = "No reviewable code files found in this PR. Binary files, lockfiles, and generated assets were skipped.";

      if (reviewId) {
        await prisma.review.update({
          where: { id: reviewId },
          data: {
            status: "COMPLETED",
            summary: summaryText,
            totalFiles: 0,
            totalIssues: 0,
            processingTimeMs: Date.now() - startTime
          }
        });
      }
      if (dbPR) {
        await prisma.pullRequest.update({
          where: { id: dbPR.id },
          data: { status: 'NO_CHANGES' }
        });
      }

      return { status: "COMPLETED", summary: summaryText, comments: [] };
    }

    // 5. Mark existing review comments as outdated for re-review support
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

    // 6. Review files one by one with Gemini AI
    const fileSummaries = [];
    const allComments = [];
    const createdPRFiles = [];

    for (const f of filesToReview) {
      const mainFilename = f.filename;
      console.log(`[BullMQ Worker] AI Reviewing file: ${mainFilename}...`);

      let fileContent = f.content || '';
      if ((!fileContent || fileContent.length < 50) && accessToken && actualOwner && actualRepo) {
        try {
          fileContent = await githubService.getPullFileContent(
            accessToken,
            actualOwner,
            actualRepo,
            f.fullPath || f.filename,
            commitSha || headBranch || 'main'
          ) || fileContent;
        } catch (cErr) {
          console.warn(`[BullMQ Worker] Content fetch fallback for ${f.filename}:`, cErr.message);
        }
      }

      const fileReview = await aiService.reviewSingleFile(
        `${actualOwner || 'local'}/${actualRepo || 'repo'}`,
        actualPRNum,
        title || `PR #${actualPRNum}`,
        {
          filename: mainFilename,
          status: f.status,
          additions: f.additions,
          deletions: f.deletions,
          diff: f.diff,
          language: f.language,
          content: fileContent
        }
      );

      fileSummaries.push({
        filename: mainFilename,
        fileSummary: fileReview.fileSummary,
        issueCount: fileReview.comments.length
      });

      if (dbPR) {
        const dbFile = await prisma.pRFile.create({
          data: {
            pullRequestId: dbPR.id,
            filename: mainFilename,
            status: f.status || 'modified',
            additions: f.additions || 0,
            deletions: f.deletions || 0,
            diff: f.diff || '',
            language: f.language || 'javascript',
            summary: fileReview.fileSummary
          }
        });
        createdPRFiles.push({ ...dbFile, comments: fileReview.comments });
      }

      fileReview.comments.forEach(c => allComments.push({ ...c, filename: getMainFilename(c.filename || mainFilename) }));
    }

    // 7. Executive Overall Summary
    const overallSummary = await aiService.generateOverallPRSummary(
      `${actualOwner || 'local'}/${actualRepo || 'repo'}`,
      actualPRNum,
      title || `PR #${actualPRNum}`,
      fileSummaries
    );

    const processingTimeMs = Date.now() - startTime;

    // 8. Persist Review and ReviewComments
    let currentReviewId = reviewId;

    if (!currentReviewId && dbPR) {
      const newReview = await prisma.review.create({
        data: {
          pullRequestId: dbPR.id,
          summary: overallSummary,
          status: 'COMPLETED',
          commitSha: commitSha || '',
          totalFiles: filesToReview.length,
          totalIssues: allComments.length,
          processingTimeMs
        }
      });
      currentReviewId = newReview.id;
    } else if (currentReviewId) {
      await prisma.review.update({
        where: { id: currentReviewId },
        data: {
          summary: overallSummary,
          status: 'COMPLETED',
          commitSha: commitSha || '',
          totalFiles: filesToReview.length,
          totalIssues: allComments.length,
          processingTimeMs
        }
      });
    }

    if (currentReviewId && createdPRFiles.length > 0) {
      for (const dbFileItem of createdPRFiles) {
        for (const comment of dbFileItem.comments) {
          await prisma.reviewComment.create({
            data: {
              reviewId: currentReviewId,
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
    }

    if (dbPR) {
      await prisma.pullRequest.update({
        where: { id: dbPR.id },
        data: { status: 'REVIEWED' }
      });
    }

    // 9. Post comment to GitHub PR if token available
    if (accessToken && actualOwner && actualRepo && actualPRNum) {
      try {
        await githubService.postPullReview(
          accessToken,
          actualOwner,
          actualRepo,
          actualPRNum,
          `## 🤖 CodeLens AI Overall PR Review\n\n${overallSummary}\n\n*Reviewed ${filesToReview.length} files in ${processingTimeMs}ms with ${allComments.length} finding(s).*`,
          allComments
        );
      } catch (postErr) {
        console.warn(`[BullMQ Worker] Post comment to GitHub skipped/failed: ${postErr.message}`);
      }
    }

    console.log(`[BullMQ Worker] Completed review job ${job.id} for Review ID: ${currentReviewId} in ${processingTimeMs}ms`);

    return {
      reviewId: currentReviewId,
      status: 'COMPLETED',
      summary: overallSummary,
      totalFiles: filesToReview.length,
      totalIssues: allComments.length,
      processingTimeMs
    };
  } catch (err) {
    console.error(`[BullMQ Worker] Failed review job ${job.id} (Review ID: ${reviewId}):`, err);

    if (reviewId) {
      try {
        await prisma.review.update({
          where: { id: reviewId },
          data: {
            status: 'FAILED',
            summary: `Review failed: ${err.message}`
          }
        });
      } catch (updateErr) {
        console.error(`[BullMQ Worker] Error setting review status FAILED:`, updateErr.message);
      }
    }

    throw err;
  }
}

const worker = new Worker("reviewQueue", processReviewJob, {
  connection,
  concurrency: 2,
});

worker.on("completed", (job, result) => {
  console.log(`[BullMQ Worker Event] Job ${job.id} completed successfully.`);
});

worker.on("failed", (job, err) => {
  console.error(`[BullMQ Worker Event] Job ${job?.id} failed with error:`, err.message);
});

module.exports = {
  worker,
  processReviewJob
};
