import React, { useState } from 'react'
import FormattedSummary from '../components/FormattedSummary'

export default function PrReviewView({
  selectedRepo,
  selectedPr,
  prDetails,
  loadingDetails,
  actionLoading,
  onClose,
  onRunAiReview,
  onPostToGitHub,
  onToggleResolve,
  toast
}) {
  const [fileFilter, setFileFilter] = useState('ALL')
  const [severityFilter, setSeverityFilter] = useState('ALL')
  const [commentSearch, setCommentSearch] = useState('')

  const comments = prDetails && prDetails.review ? (prDetails.review.comments || []) : []
  
  const filteredComments = comments.filter(c => {
    if (!c) return false
    if (severityFilter !== 'ALL' && c.severity !== severityFilter) return false
    if (fileFilter && fileFilter !== 'ALL') {
      const safeFilter = String(fileFilter || '')
      const safeFilename = String(c.filename || '')
      const filterMain = safeFilter.split('/').pop().split('\\').pop()
      const commentMain = safeFilename.split('/').pop().split('\\').pop()
      if (c.filename !== fileFilter && commentMain !== filterMain && !safeFilename.endsWith(safeFilter) && !safeFilter.endsWith(safeFilename)) return false
    }
    if (commentSearch && commentSearch.trim()) {
      const q = commentSearch.toLowerCase()
      const inMsg = (c.message || '').toLowerCase().includes(q)
      const inFile = (c.filename || '').toLowerCase().includes(q)
      const inCat = (c.category || '').toLowerCase().includes(q)
      if (!inMsg && !inFile && !inCat) return false
    }
    return true
  })

  const severityCounts = {
    CRITICAL: comments.filter(c => c.severity === 'CRITICAL').length,
    HIGH: comments.filter(c => c.severity === 'HIGH').length,
    MEDIUM: comments.filter(c => c.severity === 'MEDIUM').length,
    LOW: comments.filter(c => c.severity === 'LOW').length,
    INFO: comments.filter(c => c.severity === 'INFO').length
  }

  // Extract diff patch for current selection
  const currentDiff = prDetails 
    ? (fileFilter === 'ALL' 
        ? (prDetails.combinedDiff || '// No combined diff available.')
        : (prDetails.files?.find(f => f.filename === fileFilter)?.patch || '// No diff patch available for this file.'))
    : '// Git diff patch loading...'

  return (
    <div className="dashboard-container pr-full-page">
      {/* Sleek Top Navigation Header */}
      <header className="dash-header pr-view-header">
        <div className="pr-header-title" style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <button
            type="button"
            className="btn-back-prs"
            onClick={onClose}
            title="Return to Pull Requests List"
            style={{
              background: 'rgba(255, 255, 255, 0.08)',
              border: '1px solid rgba(255, 255, 255, 0.18)',
              color: '#e2e8f0',
              borderRadius: '0.5rem',
              padding: '0.35rem 0.75rem',
              fontSize: '0.85rem',
              fontWeight: '600',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '0.4rem',
              transition: 'all 0.2s ease'
            }}
          >
            ← Back to PR List
          </button>
          <span className="pr-repo-badge">
            {selectedRepo ? (selectedRepo.fullName || `${selectedRepo.owner || ''}/${selectedRepo.name || ''}`) : ''}
          </span>
          <h3 style={{ margin: 0 }}>#{selectedPr?.number || ''}: {selectedPr?.title || 'Pull Request'}</h3>
        </div>

        <div className="header-actions">
          <button 
            className="btn-run-review" 
            onClick={() => onRunAiReview(fileFilter)}
            disabled={actionLoading}
          >
            ⚡ Run AI Review
          </button>
          {prDetails && prDetails.review && (
            <button 
              className="btn-post-github"
              onClick={onPostToGitHub}
              disabled={actionLoading}
            >
              💬 Post to GitHub
            </button>
          )}
        </div>
      </header>

      {/* Main Split Workspace */}
      <div className="pr-full-workspace">
        <div className="pr-workspace-panel split-layout">
          
          {/* Left Column: File Selector Sidebar */}
          <div className="pr-workspace-left-col">
            <div className="files-sidebar-card">
              <div className="files-sidebar-header">
                <h4>📁 Changed Files ({prDetails?.files ? prDetails.files.length : 0})</h4>
                <span className="files-sidebar-hint">Select a file to inspect code & review</span>
              </div>

              <div className="files-sidebar-list">
                {/* All Files (Combined) Option */}
                <button 
                  className={`file-select-btn ${fileFilter === 'ALL' ? 'active' : ''}`}
                  onClick={() => setFileFilter('ALL')}
                >
                  <div className="file-btn-info">
                    <span className="file-btn-icon">📦</span>
                    <span className="file-btn-name">All Files (Combined)</span>
                  </div>
                  <span className="file-btn-badge">Combined</span>
                </button>

                {/* Individual File Buttons */}
                {prDetails?.files?.map(f => (
                  <button 
                    key={f.filename} 
                    className={`file-select-btn ${fileFilter === f.filename ? 'active' : ''}`}
                    onClick={() => setFileFilter(f.filename)}
                  >
                    <div className="file-btn-info">
                      <span className="file-status-tag">{f.status || 'mod'}</span>
                      <span className="file-btn-name" title={f.filename}>{f.filename}</span>
                    </div>

                    <div className="file-btn-stats">
                      <span className="add-count">+{f.additions}</span>
                      <span className="del-count">-{f.deletions}</span>
                      {f.highCount > 0 && (
                        <span className="file-badge crit">{f.highCount} HIGH</span>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Right Column: Main Inspection Panel (Code Diff + Summary + Review Findings) */}
          <div className="pr-workspace-right-col">
            <div className="main-review-feed">

              {/* 1. TOP: Selected File Code Diff Section */}
              <div className="section-card code-diff-card">
                <div className="section-card-header">
                  <div className="diff-title-meta">
                    <span className="diff-icon">📄</span>
                    <h4>
                      {fileFilter === 'ALL' ? 'Combined Git Diff Patch' : `Git Diff: ${fileFilter}`}
                    </h4>
                  </div>
                  <span className="read-only-tag">ReadOnly Patch</span>
                </div>
                <div className="diff-code-wrapper">
                  <pre className="diff-pre-code"><code>{currentDiff}</code></pre>
                </div>
              </div>

              {/* 2. MIDDLE & BOTTOM: AI Review Summary & Findings */}
              {loadingDetails ? (
                <div className="workspace-loading">
                  <div className="pulse-spinner"></div>
                  <h4>Fetching PR Diffs & Review Findings...</h4>
                </div>
              ) : !prDetails || !prDetails.review ? (
                <div className="section-card workspace-empty">
                  <div className="empty-icon">🤖</div>
                  <h3>No AI Review Generated Yet</h3>
                  <p>Run the review pipeline to analyze changed files with AI.</p>
                  <button className="btn-run-review" onClick={() => onRunAiReview(fileFilter)} disabled={actionLoading}>
                    ⚡ Run AI Review Pipeline
                  </button>
                </div>
              ) : (
                <>
                  {/* Executive Overall Review Summary */}
                  <div className="section-card executive-summary-card">
                    <div className="summary-header-row">
                      <h4>📋 Executive Review Summary</h4>
                      <div className="review-metrics-pills">
                        <span className="metric-pill">Files: <strong>{prDetails.review.totalFiles || (prDetails.files ? prDetails.files.length : 0)}</strong></span>
                        <span className="metric-pill">Issues: <strong>{prDetails.review.totalIssues || comments.length}</strong></span>
                      </div>
                    </div>
                    <FormattedSummary summaryText={prDetails.review.summary} />
                  </div>

                  {/* Review Findings Section */}
                  <div className="section-card review-findings-card">
                    <div className="findings-filter-bar">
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
                          Med ({severityCounts.MEDIUM})
                        </button>
                        <button 
                          className={`low ${severityFilter === 'LOW' ? 'active' : ''}`}
                          onClick={() => setSeverityFilter('LOW')}
                        >
                          Low ({severityCounts.LOW})
                        </button>
                      </div>

                      <div className="comment-search-input">
                        <input 
                          type="text" 
                          placeholder="Search review findings..." 
                          value={commentSearch}
                          onChange={(e) => setCommentSearch(e.target.value)}
                        />
                      </div>
                    </div>

                    {/* Review Comments Feed */}
                    <div className="review-comments-feed">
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
                                onClick={() => onToggleResolve(comment.id, comment.isResolved)}
                              >
                                {comment.isResolved ? '↩️ Mark Unresolved' : '✅ Mark as Resolved'}
                              </button>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </>
              )}

            </div>
          </div>

        </div>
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

      {/* Toast Notification */}
      {toast && (
        <div className="dash-toast">
          {toast}
        </div>
      )}
    </div>
  )
}
