import { createApp } from '@zeltjs/core'
import { onTest } from '@zeltjs/testing/vitest'
import { once } from 'node:events'
import { MessageChannel } from 'node:worker_threads'
import * as v from 'valibot'
import { expect, onTestFinished, test } from 'vite-plus/test'
import { ExecutionLifecycle } from '../../application/execution/lifecycle.js'
import { ExecutionWorker } from './execution-worker.js'
import { executionMessageSchema } from './execution-schemas.js'

async function wired() {
  const { port1, port2 } = new MessageChannel()
  const scope = await onTest(createApp([]))
  const lifecycle = await scope.get(ExecutionLifecycle)
  ;(await scope.get(ExecutionWorker)).serve(port1)
  onTestFinished(() => {
    port1.close()
    port2.close()
  })
  const receive = async () => {
    const inputs: unknown[] = await once(port2, 'message')
    return v.parse(executionMessageSchema, inputs[0])
  }
  return { port: port2, lifecycle, receive }
}

test('the worker waits for a plan, preserves an early interrupt, and rejects repeated initialization', async () => {
  const { port, lifecycle, receive } = await wired()
  port.postMessage({ type: 'interrupt' })
  const ready = receive()
  const spec = { roots: [], shape: '[]' }
  port.postMessage({ type: 'initialize', spec })
  expect(await ready).toStrictEqual({ type: 'ready' })
  expect(lifecycle.reason).toBe('interrupted')
  const failure = receive()
  port.postMessage({ type: 'initialize', spec })
  const repeated = await failure
  expect.assert(repeated.type === 'error')
  expect(repeated.message).toContain('already initialized')
})

test('the worker rejects commands before initialization', async () => {
  const { port, receive } = await wired()
  const failure = receive()
  port.postMessage({ type: 'attempt', id: 0, path: [0, 0], number: 1 })
  const uninitialized = await failure
  expect.assert(uninitialized.type === 'error')
  expect(uninitialized.message).toContain('not initialized')
})

test('the worker rejects a plan that differs from collected definitions', async () => {
  const { port, receive } = await wired()
  const failure = receive()
  port.postMessage({ type: 'initialize', spec: { roots: [], shape: '[{}]' } })
  const mismatch = await failure
  expect.assert(mismatch.type === 'error')
  expect(mismatch.message).toContain('test definitions changed')
})

test('the initialized worker rejects attempts outside the plan', async () => {
  const { port, receive } = await wired()
  const ready = receive()
  port.postMessage({ type: 'initialize', spec: { roots: [], shape: '[]' } })
  expect(await ready).toStrictEqual({ type: 'ready' })
  const failure = receive()
  port.postMessage({ type: 'attempt', id: 0, path: [0, 0], number: 1 })
  const unknown = await failure
  expect.assert(unknown.type === 'error')
  expect(unknown.message).toContain('unknown path')
})
