import { createContext, memo, useContext, useEffect, useMemo, useState } from 'react'
import Markdown from 'react-markdown'
import type { Components } from 'react-markdown'
import hljs from 'highlight.js/lib/common'
import { Check, ChevronDown, ChevronUp, Code2, Copy } from 'lucide-react'
import { useApp } from './store'
import { IconButton } from './ui'

hljs.registerAliases(['react', 'jsx'], { languageName: 'javascript' })
hljs.registerAliases(['tsx'], { languageName: 'typescript' })

// Language detection tries every grammar, so it waits until the answer has finished streaming.
const StreamingContext = createContext(false)

const CodeBlock = memo(function CodeBlock({ code, language }: { code: string; language: string }) {
  const [expanded, setExpanded] = useState(true)
  const [copied, setCopied] = useState(false)
  const report = useApp((state) => state.report)
  const streaming = useContext(StreamingContext)
  const highlighted = useMemo(() => {
    if (!language && !streaming && code.length <= 10_000) return hljs.highlightAuto(code)
    const grammar = hljs.getLanguage(language) ? language : 'plaintext'
    return hljs.highlight(code, { language: grammar, ignoreIllegals: true })
  }, [code, language, streaming])

  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(false), 1800)
    return () => window.clearTimeout(timer)
  }, [copied])

  async function copy() {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
    } catch {
      report(new Error('Clipboard unavailable. Select the code and copy it manually.'))
    }
  }

  return (
    <section className="code-block">
      <div className="code-bar">
        <Code2 size={15} /><span>{language || highlighted.language || 'code'}</span>
        <button className="ml-auto" onClick={copy}>
          {copied ? <Check size={14} /> : <Copy size={14} />}{copied ? 'Copied' : 'Copy code'}
        </button>
        <IconButton title={expanded ? 'Collapse code' : 'Expand code'} aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}>
          {expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </IconButton>
      </div>
      {expanded && <pre><code className="hljs" dangerouslySetInnerHTML={{ __html: highlighted.value }} /></pre>}
    </section>
  )
})

const components: Components = {
  pre({ node, children }) {
    const code = node?.children[0]
    if (code?.type !== 'element' || code.tagName !== 'code') return <pre>{children}</pre>
    const classes = code.properties.className
    const language = Array.isArray(classes)
      ? classes.map(String).find((name) => name.startsWith('language-'))?.slice(9) : ''
    const text = code.children.map((part) => part.type === 'text' ? part.value : '').join('')
    return <CodeBlock code={text.replace(/\n$/, '')} language={language?.toLowerCase() ?? ''} />
  }
}

export default memo(function Answer({ text, streaming = false }: { text: string; streaming?: boolean }) {
  return (
    <StreamingContext.Provider value={streaming}>
      <div className="markdown">
        <Markdown skipHtml disallowedElements={['img', 'a']} unwrapDisallowed components={components}>
          {text}
        </Markdown>
      </div>
    </StreamingContext.Provider>
  )
})
