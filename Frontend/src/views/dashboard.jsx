import React, { useState, useEffect } from 'react'
import PrReviewView from './prReviewView'
import FormattedSummary from '../components/FormattedSummary'
import { API_BASE_URL } from '../config'

export default function Dashboard({ user, onLogout }) {
  const [isConnected, setIsConnected] = useState(false)
  const [githubUser, setGithubUser] = useState(null)

  // Phase 2: Repositories
  const [repos, setRepos] = useState([])
  const [repoSearch, setRepoSearch] = useState('')
  const [repoFilter, setRepoFilter] = useState('ALL') // ALL | MONITORED | PUBLIC | PRIVATE
  const [selectedRepo, setSelectedRepo] = useState(null)

  // Phase 5 & 10: Pull Requests
  const [pulls, setPulls] = useState([])
  const [selectedPr, setSelectedPr] = useState(null)
  const [prDetails, setPrDetails] = useState(null)

  // Phase 10: Active Workspace View & Filters
  const [activeTab, setActiveTab] = useState('review') // 'review' | 'files'
  const [severityFilter, setSeverityFilter] = useState('ALL') // ALL | CRITICAL | HIGH | MEDIUM | LOW | INFO
  const [fileFilter, setFileFilter] = useState('ALL')
  const [commentSearch, setCommentSearch] = useState('')

  const [loadingRepos, setLoadingRepos] = useState(false)
  const [loadingPulls, setLoadingPulls] = useState(false)
  const [loadingDetails, setLoadingDetails] = useState(false)
  const [actionLoading, setActionLoading] = useState(false)
  const [toast, setToast] = useState('')

  const showToast = (msg) => {
    setToast(msg)
    setTimeout(() => setToast(''), 4000)
  }

  // Check backend session status on mount
  useEffect(() => {
    fetch(`${API_BASE_URL}/auth/me`, { credentials: 'include' })
      .then(res => res.json())
      .then(data => {
        if (data.authenticated && data.user) {
          setGithubUser(data.user)
          const ghConnected = !!(data.user.isGithubConnected || data.user.githubId || data.user.accessToken)
          setIsConnected(ghConnected)
          if (ghConnected) {
            fetchUserRepos()
          }
        } else if (user) {
          const ghConnected = !!(user.isGithubConnected || user.githubId || user.accessToken)
          setIsConnected(ghConnected)
          if (ghConnected) {
            fetchUserRepos()
          }
        }
      })
      .catch(() => {
        if (user) {
          const ghConnected = !!(user.isGithubConnected || user.githubId || user.accessToken)
          setIsConnected(ghConnected)
          if (ghConnected) fetchUserRepos()
        }
      })
  }, [user])

  // Phase 2: Fetch Repositories
  const fetchUserRepos = async () => {
    setLoadingRepos(true)
    try {
      const res = await fetch(`${API_BASE_URL}/api/github/repos`, { credentials: 'include' })
      if (res.ok) {
        const data = await res.json()
        if (Array.isArray(data)) {
          setRepos(data)
          if (data.length > 0 && !selectedRepo) {
            const first = data[0]
            setSelectedRepo(first)
            fetchRepoPulls(first.owner, first.name)
          }
        }
      }
    } catch (err) {
      console.warn('Failed to fetch repositories:', err.message)
    } finally {
      setLoadingRepos(false)
    }
  }

  // Phase 5: Fetch PRs for Selected Repository
  const fetchRepoPulls = async (owner, repoName, preserveSelection = false) => {
    setLoadingPulls(true)
    if (!preserveSelection) {
      setPulls([])
      setSelectedPr(null)
      setPrDetails(null)
    }
    try {
      const res = await fetch(`${API_BASE_URL}/api/github/repos/${owner}/${repoName}/pulls`, { credentials: 'include' })
      if (res.ok) {
        const data = await res.json()
        if (Array.isArray(data)) {
          setPulls(data)
        }
      }
    } catch (err) {
      console.error('Error fetching PRs:', err)
    } finally {
      setLoadingPulls(false)
    }
  }

  // Disconnect GitHub Account
  const handleDisconnectGitHub = async () => {
    try {
      await fetch(`${API_BASE_URL}/auth/disconnect-github`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ clearAll: true })
      })
      setIsConnected(false)
      setRepos([])
      setSelectedRepo(null)
      setPulls([])
      setSelectedPr(null)
      showToast('🔌 GitHub account disconnected!')
    } catch (err) {
      console.error('Error disconnecting GitHub:', err)
    }
  }

  // Phase 3 & 4: Register Repository & Configure Webhook
  const handleRegisterRepo = async (repoItem) => {
    setActionLoading(true)
    try {
      const res = await fetch(`${API_BASE_URL}/api/github/repos/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          githubId: repoItem.githubId,
          name: repoItem.name,
          owner: repoItem.owner,
          defaultBranch: repoItem.defaultBranch,
          description: repoItem.description,
          language: repoItem.language,
          isPrivate: repoItem.isPrivate
        })
      })

      const data = await res.json()
      if (res.ok && data.success) {
        showToast(`⚡ Repository ${repoItem.fullName} registered & Webhook Active!`)
        fetchUserRepos()
      } else {
        throw new Error(data.error || 'Failed to register webhook')
      }
    } catch (err) {
      showToast(`⚠️ ${err.message}`)
    } finally {
      setActionLoading(false)
    }
  }

  // Phase 9 & 10: Select PR & Load Changed Files / Review Findings
  const handleSelectPr = async (pr, customOwner, customRepoName) => {
    if (!pr) return
    setSelectedPr(pr)
    setLoadingDetails(true)

    let owner = customOwner || pr.owner || (selectedRepo ? selectedRepo.owner : '')
    let repoName = customRepoName || pr.repo || (selectedRepo ? selectedRepo.name : '')

    if ((!owner || !repoName) && pr.repository) {
      if (typeof pr.repository === 'string') {
        const parts = pr.repository.split('/')
        if (parts.length >= 2) {
          owner = owner || parts[0]
          repoName = repoName || parts[1]
        }
      } else if (pr.repository.owner && pr.repository.name) {
        owner = owner || pr.repository.owner
        repoName = repoName || pr.repository.name
      }
    }

    if (!owner || !repoName) {
      console.warn('Cannot fetch PR details: owner or repo missing', { owner, repoName, pr })
      setLoadingDetails(false)
      return
    }

    try {
      const res = await fetch(`${API_BASE_URL}/api/github/repos/${owner}/${repoName}/pulls/${pr.number}/details`, { credentials: 'include' })
      if (res.ok) {
        const data = await res.json()
        setPrDetails(prev => {
          if (prev && prev.review && (!data || !data.review)) {
            return {
              ...data,
              review: prev.review
            }
          }
          return data
        })

        if (data && data.review && data.review.status === 'PROCESSING' && data.review.reviewId) {
          startReviewPolling(data.review.reviewId)
        }
      } else {
        console.error(`Failed to fetch PR details: HTTP ${res.status}`)
      }
    } catch (err) {
      console.error('Error fetching PR details:', err)
    } finally {
      setLoadingDetails(false)
    }
  }

  // Phase 10: Toggle Resolve Comment Status
  const handleToggleResolve = async (commentId, currentStatus) => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/github/comments/${commentId}/resolve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ isResolved: !currentStatus })
      })

      if (res.ok) {
        showToast(!currentStatus ? '✅ Comment marked as resolved' : '↩️ Comment marked unresolved')
        if (selectedPr && selectedRepo) {
          handleSelectPr(selectedPr, selectedRepo.owner, selectedRepo.name)
        }
      }
    } catch (err) {
      console.error('Error toggling resolve status:', err)
    }
  }



  // Poll review status until COMPLETED or FAILED
  const startReviewPolling = (reviewId) => {
    if (!reviewId) return
    setActionLoading(true)
    let attempts = 0
    const maxAttempts = 60 // 2 minutes max
    const interval = setInterval(async () => {
      attempts++
      try {
        const statusRes = await fetch(`${API_BASE_URL}/api/github/reviews/${reviewId}`, { credentials: 'include' })
        if (statusRes.ok) {
          const pollData = await statusRes.json()
          if (pollData.status === 'COMPLETED') {
            clearInterval(interval)
            setActionLoading(false)
            showToast('✨ AI Review completed successfully!')
            setPrDetails(prev => ({
              ...prev,
              review: {
                reviewId: pollData.reviewId,
                summary: pollData.summary || 'AI Review completed.',
                comments: pollData.comments || [],
                status: 'COMPLETED',
                totalFiles: pollData.totalFiles || (prev && prev.files ? prev.files.length : 1),
                totalIssues: pollData.totalIssues || (pollData.comments || []).length,
                processingTimeMs: pollData.processingTimeMs || 0
              }
            }))
            if (selectedRepo) {
              fetchRepoPulls(selectedRepo.owner, selectedRepo.name, true)
            }
          } else if (pollData.status === 'FAILED') {
            clearInterval(interval)
            setActionLoading(false)
            showToast(`⚠️ AI Review failed: ${pollData.summary || 'Execution error'}`)
            setPrDetails(prev => ({
              ...prev,
              review: {
                ...(prev ? prev.review : {}),
                status: 'FAILED',
                summary: pollData.summary || 'Review failed'
              }
            }))
          }
        }
      } catch (err) {
        console.error('Error polling review status:', err)
      }

      if (attempts >= maxAttempts) {
        clearInterval(interval)
        setActionLoading(false)
        showToast('⚠️ Review polling timed out. Please check status later.')
      }
    }, 2000)
  }

  // Phase 7 & 8: Trigger Manual AI Review / Webhook Simulation
  const handleRunAiReview = async (selectedFileFilter = 'ALL') => {
    if (!selectedRepo || !selectedPr) return
    setActionLoading(true)
    try {
      const diffContent = (prDetails && prDetails.combinedDiff && prDetails.combinedDiff.trim()) 
        ? prDetails.combinedDiff 
        : '// Live git diff patch'
      
      const res = await fetch(`${API_BASE_URL}/api/github/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          owner: selectedRepo.owner,
          repo: selectedRepo.name,
          pullNumber: selectedPr.number,
          githubPRId: selectedPr.githubPRId || selectedPr.number,
          title: selectedPr.title,
          codeDiff: diffContent,
          files: prDetails ? prDetails.files : [],
          selectedFile: selectedFileFilter && selectedFileFilter !== 'ALL' ? selectedFileFilter : 'ALL'
        })
      })

      if (res.ok) {
        const reviewData = await res.json()
        
        if (reviewData.reviewId && reviewData.status === 'PROCESSING') {
          showToast('⏳ AI Review started! Processing in background...')
          setPrDetails(prev => ({
            ...prev,
            review: {
              reviewId: reviewData.reviewId,
              status: 'PROCESSING',
              summary: '⚡ AI Review is currently processing in the background...',
              comments: [],
              totalFiles: (prev && prev.files) ? prev.files.length : 1,
              totalIssues: 0
            }
          }))
          startReviewPolling(reviewData.reviewId)
        } else if (reviewData && (reviewData.summary || reviewData.comments)) {
          showToast('✨ AI Code Review completed successfully!')
          setPrDetails(prev => ({
            ...prev,
            review: {
              summary: reviewData.summary || 'AI Review completed.',
              comments: reviewData.comments || [],
              totalFiles: (prev && prev.files) ? prev.files.length : 1,
              totalIssues: (reviewData.comments || []).length,
              status: 'COMPLETED'
            }
          }))
          setActionLoading(false)
        } else {
          handleSelectPr(selectedPr, selectedRepo.owner, selectedRepo.name)
          setActionLoading(false)
        }
      } else {
        const errorData = await res.json().catch(() => ({}))
        showToast(`⚠️ Review error: ${errorData.error || res.statusText || 'Failed to execute review'}`)
        setActionLoading(false)
      }
    } catch (err) {
      showToast(`⚠️ Review error: ${err.message}`)
      setActionLoading(false)
    }
  }


  // Phase 12: Post Review Comment to GitHub PR
  const handlePostToGitHub = async () => {
    if (!prDetails || !prDetails.review) return
    setActionLoading(true)
    try {
      const repoOwner = typeof selectedRepo.owner === 'object' ? (selectedRepo.owner.login || selectedRepo.owner.name) : selectedRepo.owner
      const repoName = selectedRepo.name || selectedRepo.fullName?.split('/')[1]
      const pullNum = selectedPr.number || selectedPr.githubPRId

      const res = await fetch(`${API_BASE_URL}/api/github/comment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          owner: repoOwner,
          repo: repoName,
          pullNumber: pullNum,
          feedback: prDetails.review.summary,
          comments: prDetails.review.comments || []
        })
      })

      const data = await res.json().catch(() => ({}))

      if (res.ok && data.success) {
        showToast(`💬 Review posted as official GitHub PR comment!`)
      } else if (res.status === 401) {
        showToast(`⚡ GitHub token required: Please click 'Continue with GitHub OAuth' to authorize PR commenting.`)
      } else {
        console.error('GitHub comment error response:', data)
        showToast(`⚠️ Could not post to GitHub: ${data.error || 'Check repository permissions'}`)
      }
    } catch (err) {
      console.error('Network error posting GitHub comment:', err)
      showToast(`⚠️ Network error: ${err.message}`)
    } finally {
      setActionLoading(false)
    }
  }

  const handleGitHubConnect = () => {
    window.location.href = `${API_BASE_URL}/auth/github`
  }

  // Filtering Repos
  const filteredRepos = repos.filter(r => {
    const matchesSearch = (r.name || '').toLowerCase().includes(repoSearch.toLowerCase()) ||
      (r.owner || '').toLowerCase().includes(repoSearch.toLowerCase()) ||
      (r.language || '').toLowerCase().includes(repoSearch.toLowerCase())
    if (!matchesSearch) return false
    if (repoFilter === 'MONITORED') return r.isMonitored
    if (repoFilter === 'PUBLIC') return !r.isPrivate
    if (repoFilter === 'PRIVATE') return r.isPrivate
    return true
  })

  // Filtering Review Comments (Phase 10)
  const comments = prDetails && prDetails.review ? (prDetails.review.comments || []) : []
  const filteredComments = comments.filter(c => {
    if (severityFilter !== 'ALL' && c.severity !== severityFilter) return false
    if (fileFilter !== 'ALL' && c.filename !== fileFilter) return false
    if (commentSearch.trim()) {
      const q = commentSearch.toLowerCase()
      const inMsg = (c.message || '').toLowerCase().includes(q)
      const inFile = (c.filename || '').toLowerCase().includes(q)
      const inCat = (c.category || '').toLowerCase().includes(q)
      if (!inMsg && !inFile && !inCat) return false
    }
    return true
  })

  // Severity counts
  const severityCounts = {
    CRITICAL: comments.filter(c => c.severity === 'CRITICAL').length,
    HIGH: comments.filter(c => c.severity === 'HIGH').length,
    MEDIUM: comments.filter(c => c.severity === 'MEDIUM').length,
    LOW: comments.filter(c => c.severity === 'LOW').length,
    INFO: comments.filter(c => c.severity === 'INFO').length
  }

  const uniqueFiles = Array.from(new Set(comments.map(c => c.filename)))

  if (selectedPr) {
    return (
      <PrReviewView
        selectedRepo={selectedRepo}
        selectedPr={selectedPr}
        prDetails={prDetails}
        loadingDetails={loadingDetails}
        actionLoading={actionLoading}
        onClose={() => setSelectedPr(null)}
        onRunAiReview={handleRunAiReview}
        onPostToGitHub={handlePostToGitHub}
        onToggleResolve={handleToggleResolve}
        toast={toast}
      />
    )
  }

  if (!isConnected) {
    return (
      <div className="dashboard-container">
        {/* Top Navigation Header */}
        <header className="dash-header">
          <div className="dash-brand">
            <div className="dash-logo" style={{ background: 'transparent', border: 'none', boxShadow: 'none', padding: 0 }}>
              <svg xmlns="http://www.w3.org/2000/svg" width="38" height="38" viewBox="68 26 120 144">
                <defs>
                  <linearGradient id="grad_dash_hex" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#22C55E"/>
                    <stop offset="100%" stopColor="#10B981"/>
                  </linearGradient>
                </defs>
                <path d="M128 48 L178 77 L178 135 L128 164 L78 135 L78 77 Z" fill="#0F172A" stroke="url(#grad_dash_hex)" strokeWidth="5"/>
                <path d="M98 108 Q128 82 158 108 Q128 134 98 108Z" fill="none" stroke="url(#grad_dash_hex)" strokeWidth="5" strokeLinecap="round"/>
                <circle cx="128" cy="108" r="11" fill="#22C55E"/>
                <circle cx="128" cy="108" r="5" fill="#0B1220"/>
                <path d="M108 95 L96 108 L108 121" fill="none" stroke="#ECFDF5" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"/>
                <path d="M148 95 L160 108 L148 121" fill="none" stroke="#ECFDF5" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"/>
                <circle cx="128" cy="36" r="4" fill="#6EE7B7"/>
                <circle cx="104" cy="52" r="3.5" fill="#6EE7B7"/>
                <circle cx="152" cy="52" r="3.5" fill="#6EE7B7"/>
                <line x1="128" y1="40" x2="104" y2="49" stroke="#6EE7B7" strokeWidth="2"/>
                <line x1="128" y1="40" x2="152" y2="49" stroke="#6EE7B7" strokeWidth="2"/>
              </svg>
            </div>
            <span className="dash-title">CodeLens <span style={{ color: '#10b981' }}>AI</span></span>
          </div>

          <div className="user-controls">
            <div className="user-badge">
              <span className="avatar">👤</span>
              <span className="user-email">{user?.email || user?.name || 'Developer'}</span>
            </div>
            <button className="logout-btn" onClick={onLogout}>
              Logout
            </button>
          </div>
        </header>

        {/* Connect to GitHub Hero Banner */}
        <div className="dash-connect-hero">
          <div className="connect-card">
            <div className="github-logo-hero">
              <svg viewBox="0 0 16 16" width="56" height="56" fill="currentColor">
                <path d="M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.35 3.12.85 0 .64.01 1.25.01 1.42 0 .21-.15.47-.55.38A8.006 8.006 0 0 1 0 8c0-4.42 3.58-8 8-8z" />
              </svg>
            </div>
            <h3>Connect Your GitHub Account</h3>
            <p>
              Welcome, <strong>{user?.name || user?.email || 'Developer'}</strong>! Link your GitHub account to access your repositories, track pull requests, and start running automated AI code reviews.
            </p>

            <button
              className="connect-btn-primary"
              onClick={handleGitHubConnect}
              style={{
                width: '100%',
                padding: '0.9rem 1.5rem',
                fontSize: '1.05rem',
                fontWeight: '700',
                borderRadius: '0.75rem',
                background: 'linear-gradient(135deg, #10b981 0%, #059669 100%)',
                color: '#ffffff',
                border: 'none',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '0.75rem',
                marginTop: '1.5rem',
                boxShadow: '0 8px 25px rgba(16, 185, 129, 0.3)'
              }}
            >
              <svg viewBox="0 0 16 16" width="20" height="20" fill="currentColor">
                <path d="M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.35 3.12.85 0 .64.01 1.25.01 1.42 0 .21-.15.47-.55.38A8.006 8.006 0 0 1 0 8c0-4.42 3.58-8 8-8z" />
              </svg>
              <span>Connect to GitHub OAuth</span>
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="dashboard-container">
      {/* Top Navigation Header */}
      <header className="dash-header">
        <div className="dash-brand">
          <div className="dash-logo" style={{ background: 'transparent', border: 'none', boxShadow: 'none', padding: 0 }}>
            <svg xmlns="http://www.w3.org/2000/svg" width="38" height="38" viewBox="68 26 120 144">
              <defs>
                <linearGradient id="grad_dash_hex" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#22C55E"/>
                  <stop offset="100%" stopColor="#10B981"/>
                </linearGradient>
              </defs>
              <path d="M128 48 L178 77 L178 135 L128 164 L78 135 L78 77 Z" fill="#0F172A" stroke="url(#grad_dash_hex)" strokeWidth="5"/>
              <path d="M98 108 Q128 82 158 108 Q128 134 98 108Z" fill="none" stroke="url(#grad_dash_hex)" strokeWidth="5" strokeLinecap="round"/>
              <circle cx="128" cy="108" r="11" fill="#22C55E"/>
              <circle cx="128" cy="108" r="5" fill="#0B1220"/>
              <path d="M108 95 L96 108 L108 121" fill="none" stroke="#ECFDF5" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"/>
              <path d="M148 95 L160 108 L148 121" fill="none" stroke="#ECFDF5" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"/>
              <circle cx="128" cy="36" r="4" fill="#6EE7B7"/>
              <circle cx="104" cy="52" r="3.5" fill="#6EE7B7"/>
              <circle cx="152" cy="52" r="3.5" fill="#6EE7B7"/>
              <line x1="128" y1="40" x2="104" y2="49" stroke="#6EE7B7" strokeWidth="2"/>
              <line x1="128" y1="40" x2="152" y2="49" stroke="#6EE7B7" strokeWidth="2"/>
            </svg>
          </div>
          <span className="dash-title">CodeLens <span style={{ color: '#10b981' }}>AI</span></span>
        </div>

        {/* Phase 1: GitHub OAuth Connection Badge */}
        {isConnected ? (
          <div className="github-conn-badge" style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <span className="gh-icon">🐙</span>
            <span className="gh-repo">Connected: <strong>@{githubUser?.username || user?.username || 'github-user'}</strong></span>
            <span className="badge-status-active">OAuth Connected</span>
            <button
              type="button"
              className="disconnect-btn"
              onClick={handleDisconnectGitHub}
              title="Disconnect GitHub account and clear tokens"
              style={{
                background: 'rgba(239, 68, 68, 0.15)',
                border: '1px solid rgba(239, 68, 68, 0.3)',
                color: '#f87171',
                borderRadius: '0.4rem',
                padding: '0.25rem 0.6rem',
                fontSize: '0.78rem',
                cursor: 'pointer',
                fontWeight: '600',
                transition: 'all 0.2s ease',
                marginLeft: '0.5rem'
              }}
            >
              Disconnect
            </button>
          </div>
        ) : (
          <button className="connect-btn-header" onClick={handleGitHubConnect}>
            <svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" style={{ marginRight: '6px' }}>
              <path d="M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.35 3.12.85 0 .64.01 1.25.01 1.42 0 .21-.15.47-.55.38A8.006 8.006 0 0 1 0 8c0-4.42 3.58-8 8-8z" />
            </svg>
            Connect GitHub OAuth
          </button>
        )}

        {/* User Controls */}
        <div className="user-controls">
          <div className="user-badge">
            <span className="avatar">👤</span>
            <span className="user-email">{githubUser?.username || user?.email || 'reviewer@github.com'}</span>
          </div>
          <button className="logout-btn" onClick={onLogout}>
            Logout
          </button>
        </div>
      </header>

      {/* Main Workspace Layout */}
      <div className="dash-layout">

        {/* Left Sidebar: Repository Explorer (Phase 2 & 3) */}
        <aside className="dash-sidebar">
          <div className="sidebar-header">
            <h3>Repositories ({filteredRepos.length})</h3>
            <span className="sub-hint">Search & Monitored Repos</span>
          </div>

          {/* Repo Search & Filters */}
          <div className="repo-search-box">
            <input
              type="text"
              placeholder="Search repositories..."
              value={repoSearch}
              onChange={(e) => setRepoSearch(e.target.value)}
            />
          </div>

          <div className="repo-filter-tabs">
            <button className={repoFilter === 'ALL' ? 'active' : ''} onClick={() => setRepoFilter('ALL')}>All</button>
            <button className={repoFilter === 'MONITORED' ? 'active' : ''} onClick={() => setRepoFilter('MONITORED')}>Monitored</button>
            <button className={repoFilter === 'PUBLIC' ? 'active' : ''} onClick={() => setRepoFilter('PUBLIC')}>Public</button>
            <button className={repoFilter === 'PRIVATE' ? 'active' : ''} onClick={() => setRepoFilter('PRIVATE')}>Private</button>
          </div>

          {/* Repos List */}
          <div className="repos-list">
            {loadingRepos ? (
              <div className="sidebar-loading">Loading Repositories...</div>
            ) : filteredRepos.length === 0 ? (
              <div className="sidebar-empty">No repositories match filter</div>
            ) : (
              filteredRepos.map(repo => {
                const isSelected = selectedRepo && selectedRepo.fullName === (repo.fullName || `${repo.owner}/${repo.name}`)
                return (
                  <div
                    key={repo.fullName || `${repo.owner}/${repo.name}`}
                    className={`repo-card-item ${isSelected ? 'selected' : ''}`}
                    onClick={() => {
                      setSelectedRepo(repo)
                      fetchRepoPulls(repo.owner, repo.name)
                    }}
                  >
                    <div className="repo-card-top">
                      <span className="repo-name">{repo.name}</span>
                      <span className={`badge-vis ${repo.isPrivate ? 'private' : 'public'}`}>
                        {repo.isPrivate ? 'Private' : 'Public'}
                      </span>
                    </div>

                    <div className="repo-card-meta">
                      <span className="owner-tag">@{repo.owner}</span>
                      <span className="lang-tag">{repo.language || 'Code'}</span>
                      <span className="branch-tag">🌿 {repo.defaultBranch || 'main'}</span>
                    </div>

                    {repo.description && (
                      <p className="repo-desc">{repo.description}</p>
                    )}

                    <div className="repo-card-footer">
                      {repo.isMonitored ? (
                        <span className="badge-webhook-active">⚡ Webhook Active</span>
                      ) : (
                        <button
                          className="btn-register-webhook"
                          disabled={actionLoading}
                          onClick={(e) => {
                            e.stopPropagation()
                            handleRegisterRepo(repo)
                          }}
                        >
                          + Monitor Webhook
                        </button>
                      )}
                    </div>
                  </div>
                )
              })
            )}
          </div>
        </aside>

        {/* Center Main Panel: Pull Requests & AI Review Dashboard (Phase 5 - 10) */}
        <main className="dash-main-content">

          {/* Top Bar: Active Repo & PR Selector */}
          <div className="active-repo-header">
            <div className="repo-title-info">
              <h2>{selectedRepo ? selectedRepo.fullName || `${selectedRepo.owner}/${selectedRepo.name}` : 'Select a Repository'}</h2>
              {selectedRepo && (
                <div className="repo-pills">
                  <span className="pill">Branch: <code>{selectedRepo.defaultBranch || 'main'}</code></span>
                  <span className="pill">Webhook: <strong style={{ color: '#10b981' }}>{selectedRepo.isMonitored ? 'ACTIVE' : 'INACTIVE'}</strong></span>
                </div>
              )}
            </div>

            {selectedRepo && selectedPr && (
              <div className="header-actions">
                <button
                  className="btn-run-review"
                  onClick={handleRunAiReview}
                  disabled={actionLoading}
                >
                  ⚡ Run AI Review
                </button>
                {prDetails && prDetails.review && (
                  <button
                    className="btn-post-github"
                    onClick={handlePostToGitHub}
                    disabled={actionLoading}
                  >
                    💬 Post Review to GitHub
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Pull Requests Vertical Section */}
          <div className="pr-vertical-section">
            <div className="pr-section-header">
              <span className="strip-title">🔀 Pull Requests ({pulls.length})</span>
              <span className="sub-hint">Select a Pull Request from the list below to inspect changed files & review findings</span>
            </div>

            {loadingPulls ? (
              <div className="pr-list-loading">Loading Pull Requests...</div>
            ) : pulls.length === 0 ? (
              <div className="pr-list-empty">No open pull requests found for this repository</div>
            ) : (
              <div className="pr-vertical-list">
                {pulls.map(pr => {
                  const isSelected = selectedPr?.number === pr.number
                  return (
                    <div
                      key={pr.number || pr.githubPRId}
                      className={`pr-vertical-card ${isSelected ? 'active' : ''}`}
                      onClick={() => handleSelectPr(pr)}
                    >
                      <div className="pr-card-top-row">
                        <div className="pr-title-group">
                          <span className="pr-number-tag">#{pr.number}</span>
                          <span className="pr-item-title">{pr.title}</span>
                        </div>
                        <div className="pr-card-badges">
                          {pr.reviewStatus === 'REVIEWED' ? (
                            <span className="badge-reviewed">Reviewed</span>
                          ) : (
                            <span className="badge-open-review">Open for Review</span>
                          )}
                        </div>
                      </div>

                      <div className="pr-card-sub-row">
                        <span>Author: <strong>@{pr.author || 'contributor'}</strong></span>
                        <span>Branch: <code>{pr.headBranch || 'patch'}</code> → <code>{pr.baseBranch || 'main'}</code></span>
                        {pr.commitSha && <span>SHA: <code>{pr.commitSha.substring(0, 7)}</code></span>}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          {/* PR Details Workspace */}
          {selectedPr && (
            <div className="pr-workspace-panel">
              {/* Selected PR Overview Box */}
              <div className="pr-overview-card">
                <div className="overview-main">
                  <h3>#{selectedPr.number}: {selectedPr.title}</h3>
                  <div className="overview-meta">
                    <span>Author: <strong>@{selectedPr.author || 'contributor'}</strong></span>
                    <span>Head: <code>{selectedPr.headBranch || 'patch'}</code> → Base: <code>{selectedPr.baseBranch || 'main'}</code></span>
                    <span>SHA: <code>{selectedPr.commitSha ? selectedPr.commitSha.substring(0, 7) : 'head'}</code></span>
                  </div>
                </div>

                {/* Tabs: AI Review Findings | Changed Files */}
                <div className="workspace-tab-btns">
                  <button
                    className={activeTab === 'review' ? 'active' : ''}
                    onClick={() => setActiveTab('review')}
                  >
                    🤖 AI Review Findings ({comments.length})
                  </button>
                  <button
                    className={activeTab === 'files' ? 'active' : ''}
                    onClick={() => setActiveTab('files')}
                  >
                    📄 Changed Files ({prDetails?.files?.length || 0})
                  </button>
                </div>
              </div>

              {/* TAB 1: AI Review Findings (Phase 8, 9, 10) */}
              {activeTab === 'review' && (
                <div className="ai-findings-container">

                  {loadingDetails ? (
                    <div className="workspace-loading">
                      <div className="pulse-spinner"></div>
                      <h4>Fetching PR Diffs & Review Findings...</h4>
                    </div>
                  ) : !prDetails || !prDetails.review ? (
                    <div className="workspace-empty">
                      <div className="empty-icon">🔍</div>
                      <h3>No AI Review Generated Yet</h3>
                      <p>Run the review pipeline or simulate a webhook event to analyze changed files with AI.</p>
                      <button className="btn-run-review" onClick={handleRunAiReview} disabled={actionLoading}>
                        🚀 Run AI Review Pipeline
                      </button>
                    </div>
                  ) : (
                    <div>
                      {/* Processing Banner */}
                      {prDetails.review && prDetails.review.status === 'PROCESSING' && (
                        <div style={{
                          background: 'rgba(16, 185, 129, 0.08)',
                          border: '1px solid rgba(16, 185, 129, 0.3)',
                          borderRadius: '12px',
                          padding: '1.25rem 1.5rem',
                          marginBottom: '1.5rem',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '1rem'
                        }}>
                          <div className="pulse-spinner"></div>
                          <div>
                            <h4 style={{ margin: 0, color: '#10b981', fontSize: '1rem', fontWeight: 600 }}>
                              ⚡ AI Engine is Reviewing this PR
                            </h4>
                            <p style={{ margin: '0.25rem 0 0', color: '#94a3b8', fontSize: '0.875rem' }}>
                              Fetching git diffs, analyzing code with AI, and generating findings. Results will update automatically.
                            </p>
                          </div>
                        </div>
                      )}

                      {/* Executive Summary Box & Metrics */}
                      <div className="executive-summary-card">
                        <div className="summary-header-row">
                          <h4>📋 Executive Overall Review Summary</h4>
                          {prDetails.review && (
                            <div className="review-metrics-pills">
                              <span className="metric-pill">Files Reviewed: <strong>{prDetails.review.totalFiles || (prDetails.files ? prDetails.files.length : 0)}</strong></span>
                              <span className="metric-pill">Total Issues: <strong>{prDetails.review.totalIssues || comments.length}</strong></span>
                              {prDetails.review.processingTimeMs > 0 && (
                                <span className="metric-pill">Processing Time: <strong>{prDetails.review.processingTimeMs}ms</strong></span>
                              )}
                            </div>
                          )}
                        </div>
                        <FormattedSummary summaryText={prDetails.review.summary} />
                      </div>


                      {/* Phase 10: Filtering Bar (Severity, File, Search) */}
                      <div className="findings-filter-bar">
                        {/* Severity Pills */}
                        <div className="severity-filter-pills">
                          <button
                            className={severityFilter === 'ALL' ? 'active' : ''}
                            onClick={() => setSeverityFilter('ALL')}
                          >
                            All ({comments.length})
                          </button>
                          <button
                            className={`crit ${severityFilter === 'CRITICAL' ? 'active' : ''}`}
                            onClick={() => setSeverityFilter('CRITICAL')}
                          >
                            Critical ({severityCounts.CRITICAL})
                          </button>
                          <button
                            className={`high ${severityFilter === 'HIGH' ? 'active' : ''}`}
                            onClick={() => setSeverityFilter('HIGH')}
                          >
                            High ({severityCounts.HIGH})
                          </button>
                          <button
                            className={`med ${severityFilter === 'MEDIUM' ? 'active' : ''}`}
                            onClick={() => setSeverityFilter('MEDIUM')}
                          >
                            Medium ({severityCounts.MEDIUM})
                          </button>
                          <button
                            className={`low ${severityFilter === 'LOW' ? 'active' : ''}`}
                            onClick={() => setSeverityFilter('LOW')}
                          >
                            Low ({severityCounts.LOW})
                          </button>
                        </div>

                        {/* File Filter Dropdown */}
                        <div className="file-filter-select">
                          <select value={fileFilter} onChange={(e) => setFileFilter(e.target.value)}>
                            <option value="ALL">All Files ({uniqueFiles.length})</option>
                            {uniqueFiles.map(f => (
                              <option key={f} value={f}>{f}</option>
                            ))}
                          </select>
                        </div>

                        {/* Keyword Search */}
                        <div className="comment-search-input">
                          <input
                            type="text"
                            placeholder="Search reviews..."
                            value={commentSearch}
                            onChange={(e) => setCommentSearch(e.target.value)}
                          />
                        </div>
                      </div>

                      {/* Phase 10: Review Comments List */}
                      <div className="review-comments-grid">
                        {filteredComments.length === 0 ? (
                          <div className="no-comments-msg">No review findings match current filter criteria.</div>
                        ) : (
                          filteredComments.map(comment => (
                            <div
                              key={comment.id || Math.random()}
                              className={`review-comment-card ${comment.severity ? comment.severity.toLowerCase() : 'medium'} ${comment.isResolved ? 'resolved' : ''}`}
                            >
                              <div className="comment-card-header">
                                <div className="comment-file-meta">
                                  <span className="file-icon">📄</span>
                                  <span className="comment-filename">{comment.filename}</span>
                                  {comment.lineNumber && (
                                    <span className="line-tag">Line {comment.lineNumber}</span>
                                  )}
                                </div>

                                <div className="comment-badges">
                                  <span className={`sev-badge ${comment.severity ? comment.severity.toLowerCase() : 'medium'}`}>
                                    {comment.severity || 'MEDIUM'}
                                  </span>
                                  <span className="cat-badge">{comment.category || 'Quality'}</span>
                                  {comment.isOutdated && (
                                    <span className="outdated-badge">Outdated (Previous Commit)</span>
                                  )}
                                  {comment.isResolved && (
                                    <span className="resolved-badge">Resolved</span>
                                  )}
                                </div>
                              </div>

                              <div className="comment-body">
                                <p className="comment-message">{comment.message}</p>

                                {comment.suggestion && (
                                  <div className="suggestion-box">
                                    <strong>Suggested Fix:</strong> {comment.suggestion}
                                  </div>
                                )}

                                {comment.improvedCode && (
                                  <div className="improved-code-box">
                                    <span className="code-label">Recommended Code:</span>
                                    <pre><code>{comment.improvedCode}</code></pre>
                                  </div>
                                )}
                              </div>

                              <div className="comment-footer">
                                <button
                                  className={`btn-toggle-resolve ${comment.isResolved ? 'is-res' : ''}`}
                                  onClick={() => handleToggleResolve(comment.id, comment.isResolved)}
                                >
                                  {comment.isResolved ? '↩️ Mark Unresolved' : '✅ Mark as Resolved'}
                                </button>
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 2: Changed Files & Diff Viewer */}
              {activeTab === 'files' && (
                <div className="changed-files-container">
                  <div className="files-list-header">
                    <h4>Files Modified in PR #{selectedPr.number}</h4>
                    <span className="files-hint">Ignored binary, lock files, and node_modules are automatically filtered out.</span>
                  </div>

                  {prDetails && prDetails.files && (
                    <div className="files-summary-bar">
                      {prDetails.files.map(f => (
                        <div
                          key={f.filename}
                          className="file-summary-item interactive"
                          onClick={() => {
                            setFileFilter(f.filename)
                            setActiveTab('review')
                          }}
                        >
                          <div className="file-item-left">
                            <span className="status-tag">{f.status}</span>
                            <span className="file-name">{f.filename}</span>
                            <span className="add-tag">+{f.additions}</span>
                            <span className="del-tag">-{f.deletions}</span>
                          </div>

                          <div className="file-item-right">
                            {f.ignored ? (
                              <span className="ignored-badge">Skipped (Binary/Lock)</span>
                            ) : (
                              <div className="file-issue-badges">
                                {f.highCount > 0 && <span className="sev-badge critical">{f.highCount} HIGH</span>}
                                {f.medCount > 0 && <span className="sev-badge medium">{f.medCount} MED</span>}
                                {f.lowCount > 0 && <span className="sev-badge low">{f.lowCount} LOW</span>}
                                {f.issueCount === 0 && <span className="badge-reviewed">0 Issues</span>}
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="diff-viewer-box">
                    <div className="diff-header">
                      <span>📄 Combined Git Diff Patch</span>
                    </div>
                    <textarea
                      className="diff-textarea"
                      readOnly
                      value={prDetails ? prDetails.combinedDiff : '// Git diff patch loading...'}
                    />
                  </div>
                </div>
              )}
            </div>
          )}
        </main>
      </div>

      {/* Backdrop Blur Overlay while AI Review is Running */}
      {actionLoading && (
        <div className="review-loading-overlay">
          <div className="review-loading-card">
            <div className="review-loading-spinner-wrapper">
              <div className="review-loading-ring-outer"></div>
              <div className="review-loading-ring-inner"></div>
              <div className="review-loading-icon">🤖</div>
            </div>

            <h2 className="review-loading-title">Getting Review Ready...</h2>
            <p className="review-loading-subtitle">
              Analyzing code diffs, detecting potential security vulnerabilities, and compiling automated recommendations.
            </p>

            <div className="review-loading-progress-badge">
              <span className="review-loading-dot-pulse"></span>
              <span>Processing AI Code Analysis</span>
            </div>
          </div>
        </div>
      )}

      {/* Toast Notifications */}
      {toast && (
        <div className="dash-toast">
          {toast}
        </div>
      )}
    </div>
  )
}