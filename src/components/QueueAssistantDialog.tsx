import { useState } from 'react'
import { Bot, Send, Sparkles, Info } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { queueAssistantProvider } from '@/services/assistantService'
import type { PublicBoardToken, Queue, Token } from '@/types/database'

interface MessageItem {
  id: string
  role: 'user' | 'assistant'
  text: string
  timestamp: string
}

interface QueueAssistantDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  queues: Queue[]
  boardTokens: PublicBoardToken[]
  myTokens: Token[]
  userId?: string | null
}

const SUGGESTED_QUESTIONS = [
  'Which department should I visit?',
  'How many people are ahead of me?',
  'How can I join a queue?',
  'What does my token status mean?',
]

export function QueueAssistantDialog({
  open,
  onOpenChange,
  queues,
  boardTokens,
  myTokens,
  userId,
}: QueueAssistantDialogProps) {
  const [input, setInput] = useState('')
  const [thinking, setThinking] = useState(false)
  const [messages, setMessages] = useState<MessageItem[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Hello! I am **Queue Assistant**. Ask me which campus department to visit, how to join a queue, what your token status means, or how many visitors are ahead of you.',
      timestamp: new Date().toISOString(),
    },
  ])

  const sendQuestion = async (questionText: string) => {
    const trimmed = questionText.trim()
    if (!trimmed || thinking) return

    const userMsg: MessageItem = {
      id: crypto.randomUUID(),
      role: 'user',
      text: trimmed,
      timestamp: new Date().toISOString(),
    }
    setMessages((prev) => [...prev, userMsg])
    setInput('')
    setThinking(true)

    try {
      const reply = await queueAssistantProvider.reply(trimmed, {
        queues,
        boardTokens,
        myTokens,
        userId,
      })
      setMessages((prev) => [
        ...prev,
        {
          id: reply.id,
          role: 'assistant',
          text: reply.text,
          timestamp: reply.timestamp,
        },
      ])
    } finally {
      setThinking(false)
    }
  }

  const renderFormattedText = (text: string) => {
    return text.split('\n').map((line, i) => {
      const parts = line.split(/(\*\*[^*]+\*\*)/g)
      return (
        <p key={i} className={i > 0 ? 'mt-1.5' : ''}>
          {parts.map((part, j) => {
            if (part.startsWith('**') && part.endsWith('**')) {
              return (
                <strong key={j} className="font-semibold text-slate-900">
                  {part.slice(2, -2)}
                </strong>
              )
            }
            return <span key={j}>{part}</span>
          })}
        </p>
      )
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl p-0 overflow-hidden">
        <DialogHeader className="bg-navy-950 text-white px-6 py-4">
          <div className="flex items-center justify-between pr-6">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600/20 text-blue-400 ring-1 ring-blue-400/30">
                <Bot className="h-5 w-5" />
              </div>
              <div>
                <DialogTitle className="text-white">Queue Assistant</DialogTitle>
                <DialogDescription className="text-slate-300 text-xs mt-0.5">
                  Campus queue guidance powered by live database counts
                </DialogDescription>
              </div>
            </div>
            <Badge className="border-blue-400/30 bg-blue-500/20 text-blue-200">
              <Sparkles className="h-3 w-3" />
              Mock AI Mode
            </Badge>
          </div>
        </DialogHeader>

        <div className="flex items-center gap-2 border-b border-slate-100 bg-blue-50/70 px-6 py-2 text-xs text-blue-800">
          <Info className="h-3.5 w-3.5 shrink-0 text-blue-600" />
          <span>
            Simulated assistant using structured rules + real-time queue metrics (modular provider ready for LLM API integration).
          </span>
        </div>

        {/* Message History */}
        <div className="max-h-80 overflow-y-auto px-6 py-4 space-y-3 bg-slate-50/60">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed shadow-xs ${
                  msg.role === 'user'
                    ? 'bg-blue-600 text-white rounded-br-sm'
                    : 'bg-white border border-slate-200 text-slate-700 rounded-bl-sm'
                }`}
              >
                {msg.role === 'user' ? msg.text : renderFormattedText(msg.text)}
              </div>
            </div>
          ))}
          {thinking && (
            <div className="flex justify-start">
              <div className="rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-400">
                Checking live queue status...
              </div>
            </div>
          )}
        </div>

        {/* Quick Chips */}
        <div className="border-t border-slate-100 bg-white px-6 pt-3 pb-2">
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Common Questions
          </p>
          <div className="flex flex-wrap gap-1.5">
            {SUGGESTED_QUESTIONS.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => sendQuestion(q)}
                className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-700 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 transition-colors"
              >
                {q}
              </button>
            ))}
          </div>
        </div>

        {/* Input Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault()
            sendQuestion(input)
          }}
          className="flex items-center gap-2 border-t border-slate-100 bg-white px-6 py-3"
        >
          <Input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about departments, wait times, or token status..."
            className="flex-1"
          />
          <Button type="submit" disabled={!input.trim() || thinking}>
            <Send className="h-4 w-4" />
            Ask
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}
