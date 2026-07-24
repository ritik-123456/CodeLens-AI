import React from 'react'

export default function FormattedSummary({ summaryText }) {
  if (!summaryText) {
    return <p className="summary-paragraph muted">No summary available.</p>
  }

  // Pre-process text to fix smashed headings like "### Title **Key:** val" or "### Title Section Content"
  let formattedText = summaryText
    // Insert newline before headers if smashed
    .replace(/([^\n])(###+)/g, '$1\n\n$2')
    // Insert newline before bold keys following heading titles or dividers
    .replace(/(###[^\n]+)(\*\*[^*]+\*\*)/g, '$1\n\n$2')
    // Insert newline before horizontal rules
    .replace(/([^\n])(---|\*\*\*|___)/g, '$1\n\n$2')

  const lines = formattedText.split('\n')
  const blocks = []
  let currentList = []

  const flushList = () => {
    if (currentList.length > 0) {
      blocks.push(
        <ul key={`ul-${blocks.length}`} className="summary-list">
          {currentList.map((item, idx) => (
            <li key={idx}>{renderInlineMarkdown(item)}</li>
          ))}
        </ul>
      )
      currentList = []
    }
  }

  const renderInlineMarkdown = (text) => {
    if (!text) return ''
    
    const parts = []
    let lastIndex = 0
    const regex = /(\*\*.*?\*\*|`.*?`)/g
    let match

    while ((match = regex.exec(text)) !== null) {
      if (match.index > lastIndex) {
        parts.push(text.substring(lastIndex, match.index))
      }

      const raw = match[0]
      if (raw.startsWith('**') && raw.endsWith('**')) {
        const content = raw.slice(2, -2).trim()
        if (['Approve', 'Approved'].includes(content)) {
          parts.push(
            <span key={match.index} className="recommendation-badge approve">
              ✓ Approve
            </span>
          )
        } else if (content.includes('Request Changes')) {
          parts.push(
            <span key={match.index} className="recommendation-badge request-changes">
              ⚠️ Request Changes
            </span>
          )
        } else if (content.includes('Approve with Suggestions')) {
          parts.push(
            <span key={match.index} className="recommendation-badge suggestions">
              💡 Approve with Suggestions
            </span>
          )
        } else {
          parts.push(<strong key={match.index}>{content}</strong>)
        }
      } else if (raw.startsWith('`') && raw.endsWith('`')) {
        parts.push(
          <code key={match.index} className="inline-code-badge">
            {raw.slice(1, -1)}
          </code>
        )
      }

      lastIndex = regex.lastIndex
    }

    if (lastIndex < text.length) {
      parts.push(text.substring(lastIndex))
    }

    return parts.length > 0 ? parts : text
  }

  lines.forEach((line, lineIdx) => {
    const trimmed = line.trim()

    if (!trimmed) {
      flushList()
      return
    }

    // Horizontal Rule
    if (trimmed === '---' || trimmed === '***' || trimmed === '___') {
      flushList()
      blocks.push(<hr key={`hr-${lineIdx}`} className="summary-hr" />)
      return
    }

    // Headings (###, ##, #)
    if (trimmed.startsWith('#')) {
      flushList()
      const level = (trimmed.match(/^#+/) || ['#'])[0].length
      const headingText = trimmed.replace(/^#+\s*/, '')
      const headingContent = renderInlineMarkdown(headingText)

      if (level <= 2) {
        blocks.push(
          <h3 key={`h-${lineIdx}`} className="summary-section-title">
            {headingContent}
          </h3>
        )
      } else {
        blocks.push(
          <h4 key={`h-${lineIdx}`} className="summary-section-subtitle">
            {headingContent}
          </h4>
        )
      }
      return
    }

    // Bullet List Items (*, -, 1.)
    if (/^[\*\-\•]\s+/.test(trimmed) || /^\d+\.\s+/.test(trimmed)) {
      const itemText = trimmed.replace(/^([\*\-\•]|\d+\.)\s+/, '')
      currentList.push(itemText)
      return
    }

    // Normal Paragraph
    flushList()
    blocks.push(
      <p key={`p-${lineIdx}`} className="summary-paragraph">
        {renderInlineMarkdown(trimmed)}
      </p>
    )
  })

  flushList()

  return <div className="formatted-summary-content">{blocks}</div>
}
