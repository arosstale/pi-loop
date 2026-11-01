/**
 * pi-loop — Agent loop for Pi
 *
 * Goal-driven, fixed-pass, and pipeline loops with [D]/[N] deterministic gates.
 * Inspired by pi-stories Blueprint Engine pattern.
 *
 * [D] = deterministic gate (test, lint, type-check — pass or fail)
 * [N] = non-deterministic step (agent does work)
 *
 * Commands:
 *   /loop goal <condition>        — loop until condition met (agent calls loop_done)
 *   /loop passes <N> <prompt>     — repeat prompt N times
 *   /loop pipeline <steps...>     — multi-stage [D]/[N] pipeline
 *   /loop status                  — show active loop
 *   /loop stop                    — stop active loop
 *
 * Tools:
 *   loop_done   — signal that the loop goal is achieved
 *   loop_status — check loop state
 */

import type { ExtensionAPI } from '@earendil-works/pi-coding-agent'
import { execSync } from 'child_process'

interface LoopState {
  active: boolean
  mode: 'goal' | 'passes' | 'pipeline' | null
  condition: string
  prompt: string
  currentPass: number
  maxPasses: number
  pipelineSteps: PipelineStep[]
  pipelineIndex: number
  startedAt: number
  goalReached: boolean
}

interface PipelineStep {
  type: 'D' | 'N'
  label: string
  command: string  // for D steps: shell command to run. for N steps: prompt for agent
}

const state: LoopState = {
  active: false, mode: null, condition: '', prompt: '',
  currentPass: 0, maxPasses: 0, pipelineSteps: [], pipelineIndex: 0,
  startedAt: 0, goalReached: false,
}

function resetState() {
  state.active = false; state.mode = null; state.condition = ''; state.prompt = ''
  state.currentPass = 0; state.maxPasses = 0; state.pipelineSteps = []
  state.pipelineIndex = 0; state.goalReached = false
}

function runGate(command: string): { passed: boolean; output: string } {
  try {
    const output = execSync(command, { encoding: 'utf-8', timeout: 120000, stdio: 'pipe' })
    return { passed: true, output: output.slice(-500) }
  } catch (err: any) {
    return { passed: false, output: (err.stderr || err.stdout || err.message || '').slice(-500) }
  }
}

function formatStatus(): string {
  if (!state.active) return 'No active loop. Use `/loop goal <condition>`, `/loop passes <N> <prompt>`, or `/loop pipeline`.'
  const elapsed = Math.round((Date.now() - state.startedAt) / 1000)
  const lines = ['## Loop Status', '']

  if (state.mode === 'goal') {
    lines.push(`**Mode:** goal`)
    lines.push(`**Condition:** ${state.condition}`)
    lines.push(`**Passes:** ${state.currentPass}`)
    lines.push(`**Elapsed:** ${elapsed}s`)
  } else if (state.mode === 'passes') {
    lines.push(`**Mode:** fixed passes`)
    lines.push(`**Progress:** ${state.currentPass}/${state.maxPasses}`)
    lines.push(`**Prompt:** ${state.prompt.slice(0, 100)}`)
    lines.push(`**Elapsed:** ${elapsed}s`)
  } else if (state.mode === 'pipeline') {
    const step = state.pipelineSteps[state.pipelineIndex]
    lines.push(`**Mode:** pipeline`)
    lines.push(`**Step:** ${state.pipelineIndex + 1}/${state.pipelineSteps.length}`)
    if (step) lines.push(`**Current:** [${step.type}] ${step.label}`)
    lines.push(`**Elapsed:** ${elapsed}s`)
  }

  return lines.join('\n')
}

// Parse pipeline definition: "D:npm test | N:fix failing tests | D:npm run lint | N:fix lint errors"
function parsePipeline(def: string): PipelineStep[] {
  return def.split('|').map(s => s.trim()).filter(Boolean).map(step => {
    const match = step.match(/^([DN]):(.+)$/i)
    if (match) {
      return { type: match[1].toUpperCase() as 'D' | 'N', label: match[2].trim(), command: match[2].trim() }
    }
    // Default: treat as N step
    return { type: 'N' as const, label: step, command: step }
  })
}

export default function init(pi: ExtensionAPI) {

  // Signal tool — agent calls this when goal is reached
  pi.registerTool({
    name: 'loop_done', label: 'loop_done',
    description: 'Signal that the loop goal has been achieved. Only call when the breakout condition is satisfied.',
    parameters: { type: 'object', properties: {
      reason: { type: 'string', description: 'Why the goal is achieved' },
    }},
    execute: async (_toolCallId, params: { reason?: string }) => {
      if (!state.active) return 'No active loop.'
      state.goalReached = true
      state.active = false
      const passes = state.currentPass
      resetState()
      return `Loop complete after ${passes} passes. ${params.reason || ''}`
    },
  })

  pi.registerTool({
    name: 'loop_status', label: 'loop_status',
    description: 'Check current loop state.',
    parameters: { type: 'object', properties: {} },
    execute: async () => formatStatus(),
  })

  // Hook into agent_end to continue loops
  pi.on('agent_end', (event: any) => {
    if (!state.active || state.goalReached) return

    if (state.mode === 'goal') {
      state.currentPass++
      pi.sendMessage({
        content: `[Loop pass ${state.currentPass}] Continue working toward: ${state.condition}\n\nWhen the condition is satisfied, call the \`loop_done\` tool.`,
        display: true,
      }, { triggerTurn: true })
      return
    }

    if (state.mode === 'passes') {
      state.currentPass++
      if (state.currentPass >= state.maxPasses) {
        const passes = state.currentPass
        resetState()
        pi.sendMessage({ content: `Loop complete after ${passes} passes.`, display: true }, { triggerTurn: false })
        return
      }
      pi.sendMessage({
        content: `[Pass ${state.currentPass + 1}/${state.maxPasses}] ${state.prompt}`,
        display: true,
      }, { triggerTurn: true })
      return
    }

    if (state.mode === 'pipeline') {
      state.pipelineIndex++
      if (state.pipelineIndex >= state.pipelineSteps.length) {
        resetState()
        pi.sendMessage({ content: 'Pipeline complete. All steps passed.', display: true }, { triggerTurn: false })
        return
      }

      const step = state.pipelineSteps[state.pipelineIndex]
      if (step.type === 'D') {
        // Deterministic gate — run command
        const result = runGate(step.command)
        if (result.passed) {
          pi.sendMessage({
            content: `[D] **${step.label}** — ✅ PASSED\n\`\`\`\n${result.output}\n\`\`\``,
            display: true,
          }, { triggerTurn: false })
          // Trigger next step immediately
          pi.on('agent_end', () => {}) // will recurse via next agent_end
        } else {
          // Gate failed — retry previous N step
          const prevN = state.pipelineSteps.slice(0, state.pipelineIndex).reverse().findIndex(s => s.type === 'N')
          if (prevN >= 0) {
            const retryIdx = state.pipelineIndex - 1 - prevN
            state.pipelineIndex = retryIdx
            const retryStep = state.pipelineSteps[retryIdx]
            pi.sendMessage({
              content: `[D] **${step.label}** — ❌ FAILED\n\`\`\`\n${result.output}\n\`\`\`\n\nRetrying [N] **${retryStep.label}**...`,
              display: true,
            }, { triggerTurn: true })
          } else {
            resetState()
            pi.sendMessage({ content: `[D] **${step.label}** — ❌ FAILED. No retry available. Pipeline stopped.`, display: true }, { triggerTurn: false })
          }
        }
      } else {
        // Non-deterministic step — agent work
        pi.sendMessage({
          content: `[N] **${step.label}** (step ${state.pipelineIndex + 1}/${state.pipelineSteps.length})`,
          display: true,
        }, { triggerTurn: true })
      }
    }
  })

  pi.registerCommand('loop', {description: 'Agent loop — goal, passes, or pipeline with [D]/[N] gates',
    handler: async (args) => {
      const parts = args.trim().split(/\s+/)
      const sub = parts[0]?.toLowerCase()

      if (!sub || sub === 'status') {
        pi.sendMessage({ content: formatStatus(), display: true }, { triggerTurn: false }); return
      }

      if (sub === 'stop') {
        const passes = state.currentPass
        resetState()
        pi.sendMessage({ content: `Loop stopped after ${passes} passes.`, display: true }, { triggerTurn: false }); return
      }

      if (sub === 'goal') {
        const condition = args.replace(/^goal\s+/, '').trim()
        if (!condition) { pi.sendMessage({ content: 'Usage: /loop goal <condition>', display: true }, { triggerTurn: false }); return }
        resetState()
        state.active = true; state.mode = 'goal'; state.condition = condition; state.startedAt = Date.now()
        pi.sendMessage({
          content: `🔄 **Goal loop started.**\n\nCondition: ${condition}\n\nWork toward this goal. When achieved, call \`loop_done\`.`,
          display: true,
        }, { triggerTurn: true }); return
      }

      if (sub === 'passes') {
        const n = parseInt(parts[1], 10)
        const prompt = parts.slice(2).join(' ')
        if (!n || !prompt) { pi.sendMessage({ content: 'Usage: /loop passes <N> <prompt>', display: true }, { triggerTurn: false }); return }
        resetState()
        state.active = true; state.mode = 'passes'; state.maxPasses = n; state.prompt = prompt; state.startedAt = Date.now()
        pi.sendMessage({
          content: `🔄 **Fixed loop started.** ${n} passes.\n\n[Pass 1/${n}] ${prompt}`,
          display: true,
        }, { triggerTurn: true }); return
      }

      if (sub === 'pipeline') {
        const def = args.replace(/^pipeline\s+/, '').trim()
        if (!def) {
          pi.sendMessage({
            content: '**Usage:** `/loop pipeline D:npm test | N:fix tests | D:npm run lint | N:fix lint`\n\n`D:` = deterministic gate (shell command, must pass)\n`N:` = agent step (prompt for the agent)',
            display: true,
          }, { triggerTurn: false }); return
        }
        const steps = parsePipeline(def)
        if (steps.length === 0) { pi.sendMessage({ content: 'No valid steps parsed.', display: true }, { triggerTurn: false }); return }
        resetState()
        state.active = true; state.mode = 'pipeline'; state.pipelineSteps = steps; state.startedAt = Date.now()

        const step = steps[0]
        if (step.type === 'D') {
          const result = runGate(step.command)
          pi.sendMessage({
            content: `🔄 **Pipeline started** (${steps.length} steps)\n\n[D] **${step.label}** — ${result.passed ? '✅ PASSED' : '❌ FAILED'}\n\`\`\`\n${result.output}\n\`\`\``,
            display: true,
          }, { triggerTurn: !result.passed })
        } else {
          pi.sendMessage({
            content: `🔄 **Pipeline started** (${steps.length} steps)\n\n[N] **${step.label}** (step 1/${steps.length})`,
            display: true,
          }, { triggerTurn: true })
        }; return
      }

      pi.sendMessage({
        content: [
          '## /loop',
          '', '- `/loop goal <condition>` — loop until condition met',
          '- `/loop passes <N> <prompt>` — repeat N times',
          '- `/loop pipeline D:test | N:fix | D:lint | N:fix` — [D]/[N] pipeline',
          '- `/loop status` — show active loop',
          '- `/loop stop` — stop',
        ].join('\n'),
        display: true,
      }, { triggerTurn: false })
    },
  })
}
