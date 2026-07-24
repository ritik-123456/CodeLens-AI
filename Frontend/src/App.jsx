import { useState, useEffect } from 'react'
import LoginPage from './views/loginpage'
import Dashboard from './views/dashboard'
import { API_BASE_URL } from './config'
import './App.css'

function App() {
  const [user, setUser] = useState(null)
  const [checkingAuth, setCheckingAuth] = useState(true)

  useEffect(() => {
    // Check if user has an active session from GitHub OAuth or standard login
    fetch(`${API_BASE_URL}/auth/me`, { credentials: 'include' })
      .then(res => res.json())
      .then(data => {
        if (data.authenticated && data.user) {
          setUser(data.user)
        }
      })
      .catch(err => {
        console.warn('Session check warning:', err)
      })
      .finally(() => {
        setCheckingAuth(false)
      })
  }, [])

  if (checkingAuth) {
    return (
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        height: '100vh',
        background: '#08090c',
        color: '#10b981',
        fontFamily: 'Space Grotesk, sans-serif'
      }}>
        <div style={{ textAlign: 'center' }}>
          <div className="pulse-spinner" style={{ margin: '0 auto 1rem' }}></div>
          <h3>Connecting to CodeLens <span style={{ color: '#10b981' }}>AI</span>...</h3>
        </div>
      </div>
    )
  }

  if (!user) {
    return <LoginPage onLogin={setUser} />
  }

  return <Dashboard user={user} onLogout={() => setUser(null)} />
}

export default App
