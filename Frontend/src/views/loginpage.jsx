import { useState, useEffect } from 'react'
import { API_BASE_URL } from '../config'

function TypingTerminal() {
  const [lines, setLines] = useState([])
  const terminalMessages = [
    { text: '🔍 GitHub Authenticated. Connected as @developer', type: 'info' },
    { text: '⚡ Repository Connected & Monitored for PRs', type: 'success' },
    { text: '📩 Received PR #42 "Add Payment Gateway & Auth"', type: 'info' },
    { text: '🤖 AI Review Engine analyzing code diffs...', type: 'warning' },
    { text: '✨ Review complete: 1 Security vulnerability, 2 Optimization hints found.', type: 'success' }
  ]

  useEffect(() => {
    let isMounted = true
    let timer

    async function startAnimation() {
      if (!isMounted) return
      setLines([])

      for (let i = 0; i < terminalMessages.length; i++) {
        const msg = terminalMessages[i]
        if (!isMounted) return

        setLines(prev => [...prev, { text: '', type: msg.type }])

        let typedText = ''
        for (let j = 0; j < msg.text.length; j++) {
          if (!isMounted) return
          typedText += msg.text[j]
          setLines(prev => {
            const copy = [...prev]
            copy[i] = { text: typedText, type: msg.type }
            return copy
          })
          await new Promise(resolve => setTimeout(resolve, 30))
        }
        await new Promise(resolve => setTimeout(resolve, 800))
      }

      if (!isMounted) return
      timer = setTimeout(startAnimation, 4000)
    }

    startAnimation()

    return () => {
      isMounted = false
      clearTimeout(timer)
    }
  }, [])

  return (
    <div className="mock-terminal">
      <div className="terminal-header">
        <span className="dot red"></span>
        <span className="dot yellow"></span>
        <span className="dot green"></span>
        <span className="terminal-title">codelens-ai --code-review-engine</span>
      </div>
      <div className="terminal-body">
        {lines.map((line, idx) => (
          <div key={idx} className={`terminal-line ${line.type}`}>
            <span className="prompt">&gt;</span> {line.text}
          </div>
        ))}
        <span className="terminal-cursor"></span>
      </div>
    </div>
  )
}

function TypingHeadline() {
  const fullText = "AI Code Review Platform"
  const [displayedCount, setDisplayedCount] = useState(0)
  const [isDeleting, setIsDeleting] = useState(false)

  useEffect(() => {
    let timer
    if (!isDeleting && displayedCount < fullText.length) {
      timer = setTimeout(() => {
        setDisplayedCount(prev => prev + 1)
      }, 90)
    } else if (!isDeleting && displayedCount === fullText.length) {
      timer = setTimeout(() => {
        setIsDeleting(true)
      }, 2200)
    } else if (isDeleting && displayedCount > 0) {
      timer = setTimeout(() => {
        setDisplayedCount(prev => prev - 1)
      }, 45)
    } else if (isDeleting && displayedCount === 0) {
      timer = setTimeout(() => {
        setIsDeleting(false)
      }, 400)
    }
    return () => clearTimeout(timer)
  }, [displayedCount, isDeleting])

  const currentText = fullText.substring(0, displayedCount)

  const renderFormattedText = () => {
    if (currentText.startsWith("AI")) {
      const rest = currentText.substring(2)
      return (
        <>
          <span style={{ color: '#10b981' }}>AI</span>
          {rest}
        </>
      )
    } else if (currentText === "A") {
      return <span style={{ color: '#10b981' }}>A</span>
    }
    return currentText
  }

  return (
    <h1 className="hero-main-title typing-headline">
      {renderFormattedText()}
      <span className="typing-cursor-bar">|</span>
    </h1>
  )
}

function CodeLensLogoSvg({ width = 44, height = 44 }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={width} height={height} viewBox="68 26 120 144">
      <defs>
        <linearGradient id="grad_logo_hexagon" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#22C55E" />
          <stop offset="100%" stopColor="#10B981" />
        </linearGradient>
      </defs>

      {/* Hexagon */}
      <path
        d="M128 48 L178 77 L178 135 L128 164 L78 135 L78 77 Z"
        fill="#0F172A"
        stroke="url(#grad_logo_hexagon)"
        strokeWidth="5" />

      {/* Eye Lens */}
      <path
        d="M98 108 Q128 82 158 108 Q128 134 98 108Z"
        fill="none"
        stroke="url(#grad_logo_hexagon)"
        strokeWidth="5"
        strokeLinecap="round" />

      {/* Iris */}
      <circle cx="128" cy="108" r="11" fill="#22C55E" />
      <circle cx="128" cy="108" r="5" fill="#0B1220" />

      {/* Code Brackets */}
      <path
        d="M108 95 L96 108 L108 121"
        fill="none"
        stroke="#ECFDF5"
        strokeWidth="4"
        strokeLinecap="round"
        strokeLinejoin="round" />

      <path
        d="M148 95 L160 108 L148 121"
        fill="none"
        stroke="#ECFDF5"
        strokeWidth="4"
        strokeLinecap="round"
        strokeLinejoin="round" />

      {/* AI Circuit Nodes Above Hexagon */}
      <circle cx="128" cy="36" r="4" fill="#6EE7B7" />
      <circle cx="104" cy="52" r="3.5" fill="#6EE7B7" />
      <circle cx="152" cy="52" r="3.5" fill="#6EE7B7" />

      <line x1="128" y1="40" x2="104" y2="49" stroke="#6EE7B7" strokeWidth="2" />
      <line x1="128" y1="40" x2="152" y2="49" stroke="#6EE7B7" strokeWidth="2" />
    </svg>
  )
}

export default function LoginPage({ onLogin }) {
  const [authModalOpen, setAuthModalOpen] = useState(null)
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const handleGitHubOAuth = () => {
    window.location.href = `${API_BASE_URL}/auth/github`
  }

  const openAuthModal = (tab) => {
    setError('')
    setAuthModalOpen(tab)
  }

  const closeAuthModal = () => {
    setAuthModalOpen(null)
    setError('')
  }

  const handleSubmit = (e) => {
    e.preventDefault()
    setError('')

    if (!email) {
      setError('Email is required')
      return
    }

    if (authModalOpen === 'signup' && !name) {
      setError('Name is required')
      return
    }

    if (!password) {
      setError('Password is required')
      return
    }

    const endpoint = authModalOpen === 'signup'
      ? `${API_BASE_URL}/users/register`
      : `${API_BASE_URL}/users/login`

    const payload = authModalOpen === 'signup'
      ? { name, email, password }
      : { email, password }

    setLoading(true)

    fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      credentials: 'include',
      body: JSON.stringify(payload)
    })
      .then(async (res) => {
        const data = await res.json()
        if (!res.ok) {
          throw new Error(data.error || 'Something went wrong')
        }
        onLogin(data)
      })
      .catch((err) => {
        setError(err.message || 'Failed to connect to authentication server')
      })
      .finally(() => {
        setLoading(false)
      })
  }

  return (
    <div className="landing-wrapper theme-black-mint">

      {/* 2. MAIN NAVIGATION BAR */}
      <header className="front-header">
        <div className="header-brand">
          <div className="header-logo-icon">
            <CodeLensLogoSvg width={44} height={44} />
          </div>
          <span className="header-title">CodeLens <span style={{ color: '#10b981' }}>AI</span></span>
        </div>

        <nav className="header-nav">
          <a href="#product">Product ▾</a>
          <a href="#docs">Docs</a>
          <a href="#blog">Blog</a>
        </nav>

        <div className="header-actions">
          <button
            type="button"
            className="btn-demo-pill"
            onClick={() => openAuthModal('signin')}
          >
            Sign In
          </button>
          <button
            type="button"
            className="btn-login-pill"
            onClick={() => openAuthModal('signup')}
          >
            <span>Sign Up</span>
            <div className="pill-arrow-icon">→</div>
          </button>
        </div>
      </header>

      {/* 3. HERO SECTION WITH NEON MINT DOME HORIZON GLOW & STARFIELD */}
      <main className="front-page-main flex-column">
        <section id="section-hero" className="hero-section-wrapper">

          {/* Twinkling Starfield Background Layer */}
          <div className="starfield-container">
            <div className="star star-1"></div>
            <div className="star star-2"></div>
            <div className="star star-3"></div>
            <div className="star star-4"></div>
            <div className="star star-5"></div>
            <div className="star star-6"></div>
            <div className="star star-7"></div>
            <div className="star star-8"></div>
            <div className="star star-9"></div>
            <div className="star star-10"></div>
            <div className="star star-11"></div>
            <div className="star star-12"></div>
          </div>

          {/* Top Pill Badge */}
          <div className="hero-top-pill">
            <span className="pill-badge-label">Optimized for Enterprises</span>
            <button className="pill-badge-btn" onClick={handleGitHubOAuth}>Try Now</button>
          </div>

          {/* Main Giant Headline with Repeating Typing Animation */}
          <TypingHeadline />
          <p className="hero-subtitle-tag">
            Cut code review time and bugs by 50%
          </p>

          {/* Hero CTAs */}
          <div className="hero-cta-group">
            <button
              className="btn-hero-primary-green"
              onClick={handleGitHubOAuth}
            >
              <span>Get Started</span>
              <div className="arrow-circle-white">→</div>
            </button>
          </div>



          {/* Glowing Dome Arc Background Effect */}
          <div className="curved-horizon-glow"></div>

        </section>

        {/* 4. TRUSTED BY LOGOS & STATS BAR */}
        <section className="trusted-brands-section">
          <div className="trusted-label-divider">
            <span className="line left"></span>
            <span className="text">Trusted by Fortune 1000 companies to startups</span>
            <span className="line right"></span>
          </div>

          <div className="brand-logos-row">
            <div className="brand-logo-item">ZINGHR</div>
            <div className="brand-logo-item">CYIENT</div>
            <div className="brand-logo-item">bureau</div>
            <div className="brand-logo-item">Akasa Air</div>
            <div className="brand-logo-item">MOTORQ</div>
          </div>
        </section>

        {/* 5. LIVE WORKER TERMINAL DEMO & FEATURE HIGHLIGHTS */}
        <section className="features-preview-section">
          <div className="features-container">
            <div className="features-grid">

              <div className="feature-card">
                <div className="feature-icon">⚡</div>
                <h3>Instant Pull Request Analysis</h3>
                <p>Triggers automatically on every new PR or commit to deliver instant code feedback.</p>
              </div>

              <div className="feature-card">
                <div className="feature-icon">🧠</div>
                <h3>AI-Powered Security Audits</h3>
                <p>Detects critical bugs, vulnerability exploits, performance bottlenecks, and provides ready-to-merge code fixes.</p>
              </div>

              <div className="feature-card">
                <div className="feature-icon">💬</div>
                <h3>Automated Inline Comments</h3>
                <p>Posts executive summaries and line-by-line review comments directly into your GitHub PR discussions.</p>
              </div>

            </div>

            {/* Live Terminal Console */}
            <div className="hero-console-section">
              <TypingTerminal />
            </div>
          </div>
        </section>
      </main>

      {/* 6. FOOTER SECTION */}
      <footer className="front-footer">
        <div className="footer-content">
          <div className="footer-brand">
            <div className="footer-logo">
              <CodeLensLogoSvg width={32} height={32} />
              <span>CodeLens <span style={{ color: '#10b981' }}>AI</span></span>
            </div>
            <p>© 2026 CodeLens AI Inc. All rights reserved.</p>
          </div>

          <div className="footer-links">
            <a href="#product">Product</a>
            <a href="#docs">Docs</a>
            <a href="#privacy">Privacy Policy</a>
            <a href="#terms">Terms of Service</a>
          </div>
        </div>
      </footer>

      {/* 7. AUTH MODAL (SIGN IN / SIGN UP) */}
      {authModalOpen && (
        <div className="auth-modal-backdrop" onClick={closeAuthModal}>
          <div
            className="auth-modal-card"
            onClick={(e) => e.stopPropagation()}
          >
            <button className="modal-close-btn" onClick={closeAuthModal} aria-label="Close">
              ✕
            </button>

            <div className="login-header">
              <h2>{authModalOpen === 'signin' ? 'Welcome Back!' : 'Create Account'}</h2>
              <p>
                {authModalOpen === 'signin'
                  ? 'Sign in to access CodeLens AI Reviewer'
                  : 'Get started with automated AI code reviews'}
              </p>
            </div>

            <button
              type="button"
              className="btn-github-modal"
              onClick={handleGitHubOAuth}
            >
              <svg viewBox="0 0 16 16" width="20" height="20" fill="currentColor">
                <path d="M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.35 3.12.85 0 .64.01 1.25.01 1.42 0 .21-.15.47-.55.38A8.006 8.006 0 0 1 0 8c0-4.42 3.58-8 8-8z" />
              </svg>
              <span>Continue with GitHub OAuth</span>
            </button>

            <div className="auth-divider">
              <span>OR EMAIL</span>
            </div>

            <form onSubmit={handleSubmit} className="login-form">
              {error && <div className="error-message">{error}</div>}

              {authModalOpen === 'signup' && (
                <div className="input-group">
                  <label htmlFor="modal-name">Name</label>
                  <input
                    type="text"
                    id="modal-name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Enter your name"
                    autoComplete="name"
                  />
                </div>
              )}

              <div className="input-group">
                <label htmlFor="modal-email">Email Address</label>
                <input
                  type="email"
                  id="modal-email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  autoComplete="email"
                />
              </div>

              <div className="input-group">
                <label htmlFor="modal-password">Password</label>
                <input
                  type="password"
                  id="modal-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  autoComplete={authModalOpen === 'signup' ? 'new-password' : 'current-password'}
                />
              </div>

              <button type="submit" className="submit-btn" disabled={loading}>
                {loading
                  ? 'Processing...'
                  : authModalOpen === 'signin' ? 'Sign In' : 'Create Account'}
              </button>
            </form>

            <div className="auth-switch-prompt" style={{ marginTop: '1.25rem', textAlign: 'center', fontSize: '0.88rem', color: '#94a3b8' }}>
              {authModalOpen === 'signin' ? (
                <>
                  Don't have an account?{' '}
                  <button
                    type="button"
                    className="auth-switch-btn"
                    onClick={() => openAuthModal('signup')}
                    style={{ background: 'none', border: 'none', color: '#10b981', fontWeight: '700', cursor: 'pointer', padding: 0, textDecoration: 'underline' }}
                  >
                    Sign Up
                  </button>
                </>
              ) : (
                <>
                  Already have an account?{' '}
                  <button
                    type="button"
                    className="auth-switch-btn"
                    onClick={() => openAuthModal('signin')}
                    style={{ background: 'none', border: 'none', color: '#10b981', fontWeight: '700', cursor: 'pointer', padding: 0, textDecoration: 'underline' }}
                  >
                    Sign In
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
