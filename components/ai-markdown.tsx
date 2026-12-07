'use client'

/**
 * Small, dependency-free renderer for Kofi AI answers.
 *
 * The assistant only emits a narrow markdown subset: bold headings/labels,
 * bullets, numbered steps, indented next-step lines and blank lines. Rendering
 * that subset keeps answers readable without pulling in a full markdown parser.
 */
function renderInline(text: string): React.ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, j) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return <strong key={j} className="text-yellow-400">{part.slice(2, -2)}</strong>
    }
    return <span key={j}>{part}</span>
  })
}

export function AiMarkdown({ content, compact = false }: { content: string; compact?: boolean }) {
  const lines = content.split('\n')
  const elements: React.ReactNode[] = []
  const body = compact ? 'text-xs' : 'text-xs sm:text-sm'

  lines.forEach((line, i) => {
    if (line.startsWith('**') && line.endsWith('**') && !line.slice(2, -2).includes('**')) {
      elements.push(
        <p key={i} className={`font-bold text-yellow-500 mt-2 mb-1 ${compact ? 'text-xs' : 'text-sm sm:text-base'}`}>
          {line.slice(2, -2)}
        </p>
      )
    } else if (line.startsWith('- ')) {
      elements.push(<p key={i} className={`${body} text-zinc-300 ml-4 mb-0.5 break-words`}>• {renderInline(line.slice(2))}</p>)
    } else if (line.startsWith('  ')) {
      elements.push(<p key={i} className="text-xs text-zinc-400 ml-8 mb-0.5 break-words">{renderInline(line.trim())}</p>)
    } else if (line.match(/^\d+\.\s/) || line.match(/^\*\*\d+\.\s/)) {
      elements.push(<p key={i} className={`${body} text-zinc-300 ml-4 mb-0.5 break-words`}>{renderInline(line)}</p>)
    } else if (line.trim() === '') {
      elements.push(<div key={i} className="h-2" />)
    } else {
      elements.push(<p key={i} className={`${body} text-zinc-200 mb-1 break-words`}>{renderInline(line)}</p>)
    }
  })

  return <>{elements}</>
}
