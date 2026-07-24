const crypto = require('crypto');

const GITHUB_API_BASE = 'https://api.github.com';

function getHeaders(accessToken) {
  const headers = {
    Accept: 'application/vnd.github.v3+json',
    'User-Agent': 'CodeLens-AI-Reviewer'
  };
  if (accessToken) {
    headers.Authorization = `token ${accessToken}`;
  }
  return headers;
}

/**
 * Filter out binary, lock, vendor, node_modules, and generated assets
 */
function isBinaryOrIgnoredFile(filename) {
  if (!filename) return true;
  const lower = filename.toLowerCase();

  // Ignored directories / paths
  const ignoredFolders = [
    'node_modules/',
    'vendor/',
    'dist/',
    'build/',
    '.git/',
    '.next/',
    'coverage/',
    'package-lock.json',
    'yarn.lock',
    'pnpm-lock.yaml',
    'composer.lock',
    'gemfile.lock'
  ];

  if (ignoredFolders.some(folder => lower.includes(folder))) {
    return true;
  }

  // Ignored file extensions (images, videos, audio, binaries, fonts, minified files)
  const ignoredExtensions = [
    '.png', '.jpg', '.jpeg', '.gif', '.svg', '.ico', '.webp', '.bmp',
    '.mp4', '.webm', '.avi', '.mov', '.mp3', '.wav',
    '.pdf', '.zip', '.tar', '.gz', '.7z', '.rar',
    '.exe', '.dll', '.so', '.dylib', '.bin',
    '.woff', '.woff2', '.ttf', '.eot', '.otf',
    '.min.js', '.min.css', '.map'
  ];

  return ignoredExtensions.some(ext => lower.endsWith(ext));
}

/**
 * Fetch authenticated user's GitHub Repositories
 */
async function getUserRepos(accessToken) {
  const response = await fetch(`${GITHUB_API_BASE}/user/repos?sort=updated&per_page=100&affiliation=owner,collaborator,organization_member`, {
    headers: getHeaders(accessToken)
  });

  if (!response.ok) {
    throw new Error(`GitHub API error (${response.status}): ${response.statusText}`);
  }

  const data = await response.json();
  return data.map(repo => ({
    githubId: repo.id,
    name: repo.name,
    fullName: repo.full_name,
    owner: repo.owner ? repo.owner.login : '',
    isPrivate: repo.private,
    defaultBranch: repo.default_branch || 'main',
    description: repo.description || '',
    language: repo.language || 'Code',
    htmlUrl: repo.html_url,
    updatedAt: repo.updated_at
  }));
}

/**
 * Fetch open/closed Pull Requests for a given repository
 */
async function getRepoPulls(accessToken, owner, repo) {
  const response = await fetch(`${GITHUB_API_BASE}/repos/${owner}/${repo}/pulls?state=all&per_page=30`, {
    headers: getHeaders(accessToken)
  });

  if (!response.ok) {
    throw new Error(`GitHub API error (${response.status}): ${response.statusText}`);
  }

  const data = await response.json();
  return data.map(pr => ({
    githubPRId: pr.id,
    number: pr.number,
    title: pr.title,
    author: pr.user ? pr.user.login : 'contributor',
    headBranch: pr.head ? pr.head.ref : 'patch',
    baseBranch: pr.base ? pr.base.ref : 'main',
    commitSha: pr.head ? pr.head.sha : '',
    htmlUrl: pr.html_url,
    createdAt: pr.created_at,
    state: pr.state
  }));
}

/**
 * Fetch files changed & patches for a specific Pull Request
 */
async function getPullFiles(accessToken, owner, repo, pullNumber) {
  const response = await fetch(`${GITHUB_API_BASE}/repos/${owner}/${repo}/pulls/${pullNumber}/files?per_page=100`, {
    headers: getHeaders(accessToken)
  });

  if (!response.ok) {
    throw new Error(`GitHub API error (${response.status}): ${response.statusText}`);
  }

  const data = await response.json();

  return data.map(file => ({
    filename: file.filename,
    status: file.status,
    additions: file.additions,
    deletions: file.deletions,
    changes: file.changes,
    patch: file.patch || '',
    rawUrl: file.raw_url,
    contentsUrl: file.contents_url,
    ignored: isBinaryOrIgnoredFile(file.filename)
  }));
}

/**
 * Fetch raw file content from GitHub repository at a specific ref/commit
 */
async function getPullFileContent(accessToken, owner, repo, path, ref) {
  try {
    const url = `${GITHUB_API_BASE}/repos/${owner}/${repo}/contents/${encodeURIComponent(path)}?ref=${encodeURIComponent(ref)}`;
    const response = await fetch(url, {
      headers: {
        ...getHeaders(accessToken),
        Accept: 'application/vnd.github.v3.raw'
      }
    });

    if (!response.ok) {
      return null;
    }

    return await response.text();
  } catch (err) {
    console.warn(`Could not fetch file content for ${path}:`, err.message);
    return null;
  }
}

/**
 * Extract combined git diff patch string for LLM analysis
 */
async function getPullDiff(accessToken, owner, repo, pullNumber) {
  const files = await getPullFiles(accessToken, owner, repo, pullNumber);
  const relevantFiles = files.filter(f => !f.ignored);
  
  const combinedDiff = relevantFiles.map(f => {
    return `--- File: ${f.filename} (+${f.additions} -${f.deletions}) ---\n${f.patch || '[No patch content available]'}`;
  }).join('\n\n');

  return { 
    files, 
    relevantFiles,
    combinedDiff: combinedDiff || '// No relevant text code changes found in this PR.' 
  };
}

/**
 * Automatically create a webhook on the selected repository
 */
async function createWebhook(accessToken, owner, repo, webhookUrl, secret) {
  if (!accessToken) {
    throw new Error('GitHub access token required to configure repository webhook.');
  }

  const response = await fetch(`${GITHUB_API_BASE}/repos/${owner}/${repo}/hooks`, {
    method: 'POST',
    headers: {
      ...getHeaders(accessToken),
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      name: 'web',
      active: true,
      events: ['pull_request'],
      config: {
        url: webhookUrl,
        content_type: 'json',
        secret: secret || 'codelens_webhook_secret_key_2026',
        insecure_ssl: '0'
      }
    })
  });

  const data = await response.json();

  if (!response.ok) {
    // Check if webhook already exists
    if (data.errors && data.errors.some(e => e.message && e.message.includes('already exists'))) {
      return { status: 'EXISTS', message: 'Webhook already configured on repository' };
    }
    throw new Error(data.message || `Failed to create webhook (${response.status})`);
  }

  return { status: 'CREATED', webhookId: data.id ? data.id.toString() : null };
}

/**
 * Verify GitHub Webhook Signature (X-Hub-Signature-256)
 */
function verifyWebhookSignature(signature, rawBody, secret) {
  if (!signature || !secret) return false;

  try {
    const hmac = crypto.createHmac('sha256', secret);
    const digest = 'sha256=' + hmac.update(rawBody).digest('hex');

    const signatureBuffer = Buffer.from(signature);
    const digestBuffer = Buffer.from(digest);

    if (signatureBuffer.length !== digestBuffer.length) {
      return false;
    }

    return crypto.timingSafeEqual(signatureBuffer, digestBuffer);
  } catch (err) {
    console.error('Error verifying webhook signature:', err);
    return false;
  }
}

/**
 * Post an automated AI review comment / review to a GitHub PR
 */
async function postPullReview(accessToken, owner, repo, pullNumber, summary, comments = []) {
  if (!accessToken) {
    throw new Error('Authentication token required to post GitHub review comment.');
  }

  const cleanOwner = typeof owner === 'object' ? (owner.login || owner.name) : owner;
  const cleanRepo = typeof repo === 'object' ? repo.name : repo;

  // 1. Prepare full PR review payload
  const payload = {
    body: summary,
    event: 'COMMENT'
  };

  if (Array.isArray(comments) && comments.length > 0) {
    const validComments = comments
      .filter(c => c.filename && c.lineNumber)
      .map(c => ({
        path: c.filename,
        line: parseInt(c.lineNumber) || 1,
        body: `**[${c.severity || 'MEDIUM'}] ${c.category || 'Review'}**: ${c.message}\n\n${c.suggestion ? `*Suggestion*: ${c.suggestion}` : ''}`
      }));
    if (validComments.length > 0) {
      payload.comments = validComments;
    }
  }

  // Attempt 1: Full PR Review with inline comments
  try {
    const response = await fetch(`${GITHUB_API_BASE}/repos/${cleanOwner}/${cleanRepo}/pulls/${pullNumber}/reviews`, {
      method: 'POST',
      headers: {
        ...getHeaders(accessToken),
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload)
    });

    if (response.ok) {
      return await response.json();
    }
  } catch (err) {
    console.warn(`[GitHub API] PR Review with inline comments failed:`, err.message);
  }

  // Attempt 2: PR Review summary without inline comments (if inline line numbers didn't match diff)
  try {
    const summaryResponse = await fetch(`${GITHUB_API_BASE}/repos/${cleanOwner}/${cleanRepo}/pulls/${pullNumber}/reviews`, {
      method: 'POST',
      headers: {
        ...getHeaders(accessToken),
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ body: summary, event: 'COMMENT' })
    });

    if (summaryResponse.ok) {
      return await summaryResponse.json();
    }
  } catch (err) {
    console.warn(`[GitHub API] PR Review summary failed:`, err.message);
  }

  // Attempt 3: Issue comment fallback (posts directly into the PR discussion thread)
  const issueResponse = await fetch(`${GITHUB_API_BASE}/repos/${cleanOwner}/${cleanRepo}/issues/${pullNumber}/comments`, {
    method: 'POST',
    headers: {
      ...getHeaders(accessToken),
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ body: summary })
  });

  if (!issueResponse.ok) {
    const errData = await issueResponse.json().catch(() => ({}));
    throw new Error(errData.message || `GitHub API error posting comment (${issueResponse.status})`);
  }

  return await issueResponse.json();
}

module.exports = {
  isBinaryOrIgnoredFile,
  getUserRepos,
  getRepoPulls,
  getPullFiles,
  getPullFileContent,
  getPullDiff,
  createWebhook,
  verifyWebhookSignature,
  postPullReview
};
