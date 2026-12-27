import { createTestTarget } from '@zeltjs/testing/vitest'
import { randomUUID } from 'node:crypto'
import { BroadcastChannel, MessageChannel, Worker } from 'node:worker_threads'
import { expect, onTestFinished, test } from 'vite-plus/test'
import * as v from 'valibot'
import type { ExecutionServices, ExecutionSpec } from '@hanamaru/runner/application/ports/executor'
import { RunningExecution } from '@hanamaru/runner/infrastructure/workers/client'
import { RunLifecycle } from '../../application/execution/lifecycle.js'

/** 別threadの起動を待ち合わせ、initializeより先にworkerが動いていることを確認する。 */
async function worker(source: string) {
  const channelName = randomUUID()
  const channel = new BroadcastChannel(channelName)
  const ports = new MessageChannel()
  const executionPorts = new MessageChannel()
  const url = new URL(
    `data:text/javascript,${encodeURIComponent(`
    import { BroadcastChannel, parentPort, workerData } from 'node:worker_threads'
    const channel = new BroadcastChannel(${JSON.stringify(channelName)})
    if (!parentPort) throw new Error('worker thread required')
    const port = workerData.port
    ${source}
  `)}`,
  )
  const remote = new Worker(url, {
    workerData: { role: 'execution', port: executionPorts.port2 },
    transferList: [executionPorts.port2],
  })
  const failed = new Promise<Error>((resolve) => remote.once('error', resolve))
  const exited = new Promise<number>((resolve) => remote.once('exit', resolve))
  let stopping: Promise<void> | undefined
  const stop = () => (stopping ??= remote.terminate().then(() => {}))
  onTestFinished(async () => {
    try {
      await stop()
    } finally {
      channel.close()
      ports.port1.close()
      ports.port2.close()
      executionPorts.port1.close()
    }
  })
  const { target: lifecycle } = await createTestTarget(RunLifecycle)
  const prepared = new RunningExecution(executionPorts.port1, stop, lifecycle)
  onTestFinished(async () => {
    await prepared.close()
  })
  return { prepared, channel, failed, exited }
}

const spec: ExecutionSpec = { roots: [], shape: '[]' }

function services(signal = new AbortController().signal): ExecutionServices {
  return { invoke: () => Promise.resolve([]), signal, onLoading: () => {} }
}

function message(channel: BroadcastChannel): Promise<unknown> {
  return new Promise((resolve) => {
    channel.onmessage = (input) => resolve(v.parse(v.object({ data: v.unknown() }), input).data)
  })
}

test('the worker boots without a plan and initializes later through the message port', async () => {
  const { prepared, channel } = await worker(`
    channel.postMessage({ role: workerData.role })
    port.on('message', message => {
      if (message.type === 'initialize') {
        const spec = message.spec
        port.once('message', reply => {
          channel.postMessage({ spec, reply })
          port.postMessage({ type: 'ready' })
        })
        port.postMessage({ type: 'compile', id: 0, name: 'getBuiltins', args: [] })
      }
    })
  `)
  expect(await message(channel)).toStrictEqual({ role: 'execution' })
  const initialized = message(channel)
  const execution = await prepared.start(spec, {
    ...services(),
    invoke: (name, args) => Promise.resolve({ name, args }),
  })
  expect(await initialized).toStrictEqual({
    spec,
    reply: { type: 'compiled', id: 0, result: { name: 'getBuiltins', args: [] } },
  })
  await expect(prepared.start(spec, services())).rejects.toThrow('already initialized')
  const closing = execution.close()
  expect(prepared.close()).toBe(closing)
  await closing
  await expect(prepared.start(spec, services())).rejects.toThrow('closed')
})

test('a boot failure before initialization is retained without an unhandled rejection', async () => {
  const { prepared, failed, exited } = await worker("throw new Error('broken bootstrap')")
  expect((await failed).message).toBe('broken bootstrap')
  expect(await exited).not.toBe(0)
  await expect(prepared.start(spec, services())).rejects.toThrow('disconnected')
})

test('closing during initialization settles the waiter and stops the worker', async () => {
  const { prepared, channel, exited } = await worker(`
    port.on('message', message => {
      if (message.type === 'initialize') channel.postMessage('initializing')
    })
  `)
  const initializing = message(channel)
  const started = prepared.start(spec, services())
  const rejected = expect(started).rejects.toThrow('closed')
  await initializing
  const closing = prepared.close()
  expect(prepared.close()).toBe(closing)
  await closing
  await rejected
  await exited
})

test('an already aborted signal reaches the worker before initialization', async () => {
  const { prepared, channel } = await worker(`
    const messages = []
    port.on('message', message => {
      messages.push(message.type)
      if (message.type === 'initialize') {
        channel.postMessage(messages)
        port.postMessage({ type: 'ready' })
      }
    })
  `)
  const received = message(channel)
  await prepared.start(spec, services(AbortSignal.abort()))
  expect(await received).toStrictEqual(['interrupt', 'initialize'])
})
