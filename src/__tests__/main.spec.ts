import { afterEach, describe, expect, it, vi, type Mock } from 'vitest'
import dgram from 'node:dgram'
import net from 'node:net'
import { once } from 'node:events'
import { setTimeout as sleep } from 'node:timers/promises'
import { InstanceStatus } from '@companion-module/base'
import ModuleInstance, { DEFINITIONS_DELAY_MS } from '../main.js'
import type { ModuleConfig } from '../config.js'
import { FeedbackId } from '../feedbacks.js'
import { ModuleState } from '../variables.js'
import { CONFIG } from './fixtures.js'
import { control, v31, v5, wrap } from './packets.js'
import { openSharedPorts } from './sharedUdp.js'

// Enough of InstanceBase to construct the module without a Companion host. The sockets are real, and shared UDP
// sockets come from base's own implementation, joined to a stand-in for Companion's side
vi.mock('@companion-module/base', async (importOriginal) => {
	const actual = await importOriginal<typeof import('@companion-module/base')>()
	const { vi } = await import('vitest')
	const { sharedUdpContext } = await import('./sharedUdp.js')
	// Abstract only in its types: nothing it calls here needs the methods a module adds
	type Base = InstanceType<typeof actual.InstanceBase>
	const RealBase = actual.InstanceBase as unknown as new (context: unknown) => Base
	class InstanceBase {
		readonly #real = new RealBase({ _isInstanceContext: true, id: 'test', ...sharedUdpContext() })
		constructor(_internal: unknown) {}
		// The module only asks for udp4, so one overload covers it
		createSharedUdpSocket = (type: 'udp4' | 'udp6'): ReturnType<Base['createSharedUdpSocket']> =>
			this.#real.createSharedUdpSocket(type)
		log = vi.fn()
		updateStatus = vi.fn()
		setFeedbackDefinitions = vi.fn()
		/** The values Companion holds. As its host does, a value is dropped unless its variable is already defined */
		readonly hostValues = new Map<string, unknown>()
		setVariableDefinitions = vi.fn((definitions: Record<string, unknown>) => {
			for (const id of this.hostValues.keys()) if (!(id in definitions)) this.hostValues.delete(id)
			for (const id of Object.keys(definitions)) if (!this.hostValues.has(id)) this.hostValues.set(id, '')
		})
		setVariableValues = vi.fn((values: Record<string, unknown>) => {
			for (const [id, value] of Object.entries(values)) {
				if (this.hostValues.has(id)) this.hostValues.set(id, value ?? '')
			}
		})
		setCompositeElementDefinitions = vi.fn()
		setPresetDefinitions = vi.fn()
		checkFeedbacksById = vi.fn()
		checkFeedbacks = vi.fn()
	}
	return { ...actual, InstanceBase }
})

type MockedKey =
	| 'log'
	| 'updateStatus'
	| 'setFeedbackDefinitions'
	| 'setVariableDefinitions'
	| 'setVariableValues'
	| 'setPresetDefinitions'
	| 'checkFeedbacksById'
/** The instance, with the faked InstanceBase methods typed as the mocks they are */
type Mocked = Omit<ModuleInstance, MockedKey> & { [K in MockedKey]: Mock<ModuleInstance[K]> } & {
	readonly hostValues: ReadonlyMap<string, unknown>
}

type TallyCallback = (event: { id: string; options: Record<string, unknown> }) => boolean

/** A port nothing is listening on, for TCP or UDP */
async function freePort(): Promise<number> {
	for (;;) {
		const server = net.createServer().listen(0, '127.0.0.1')
		await once(server, 'listening')
		const { port } = server.address() as net.AddressInfo
		server.close()
		await once(server, 'close')
		// The TCP port being free says nothing of the UDP one
		const udp = dgram.createSocket('udp4')
		const free = await new Promise<boolean>((resolve) => {
			udp.once('error', () => resolve(false))
			udp.bind(port, () => resolve(true))
		})
		if (free) {
			udp.close()
			await once(udp, 'close')
			return port
		}
	}
}

/** Waits until a condition holds, failing after a second */
async function until(condition: () => boolean): Promise<void> {
	for (let i = 0; i < 100 && !condition(); i++) await sleep(10)
	expect(condition()).toBe(true)
}

const instances: Mocked[] = []

async function start(config: Partial<ModuleConfig> = {}): Promise<Mocked> {
	const instance = new ModuleInstance({}) as unknown as Mocked
	instances.push(instance)
	await instance.init({ ...CONFIG, port: await freePort(), ...config })
	return instance
}

const statusOk = (instance: Mocked) => () =>
	instance.updateStatus.mock.calls.some(([status]) => status === InstanceStatus.Ok)

async function sendUdp(port: number, data: Buffer): Promise<void> {
	const socket = dgram.createSocket('udp4')
	await new Promise<void>((resolve, reject) =>
		socket.send(data, port, '127.0.0.1', (err) => (err ? reject(err) : resolve())),
	)
	socket.close()
}

async function connectTcp(port: number): Promise<net.Socket> {
	const socket = net.connect(port, '127.0.0.1')
	await once(socket, 'connect')
	return socket
}

/** The variable values Companion would show */
function values(instance: Mocked): Record<string, unknown> {
	return Object.fromEntries(instance.hostValues)
}

function tallyCallback(instance: Mocked): TallyCallback {
	const definitions = instance.setFeedbackDefinitions.mock.calls.at(-1)![0]
	return (definitions[FeedbackId.TallyState] as unknown as { callback: TallyCallback }).callback
}

afterEach(async () => {
	for (const instance of instances.splice(0)) await instance.destroy()
	vi.useRealTimers()
})

describe('UDP', () => {
	it('sets the variables of a 3.1 message', async () => {
		const instance = await start()
		await until(statusOk(instance))
		await sendUdp(instance.config.port, v31(5, 0x31 | 0x08, 'CAM 5'))
		await until(() => values(instance)['tally_5_label'] === 'CAM 5')
		expect(values(instance)).toMatchObject({
			module_state: ModuleState.Received,
			tally_5_pvw: 'True',
			tally_5_pgm: 'False',
			tally_5_tally1: 'True',
			tally_5_tally4: 'True',
		})
	})

	it('sets the values of a new address once its variables are defined', async () => {
		// Captured from a sender on 2026-12-23. The values were sent before the definitions, so Companion dropped them,
		// and the same packet repeated changes nothing, so they stayed empty
		const instance = await start({ protocol: 'tsl5.0' })
		await until(statusOk(instance))
		await sendUdp(instance.config.port, Buffer.from('0f00000000000100d500050043414d2031', 'hex'))
		await until(() => values(instance)['screen_0_tally_1_label'] === 'CAM 1')
		expect(values(instance)).toEqual({
			module_state: ModuleState.Received,
			last_message_timestamp: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/) as string,
			last_message_host: '127.0.0.1',
			last_message_data: {
				screen: 0,
				address: 1,
				label: 'CAM 1',
				text_tally: 1,
				rh_tally: 1,
				lh_tally: 1,
				brightness: 3,
			},
			screen_0_tally_1_label: 'CAM 1',
			screen_0_tally_1_text_tally: 1,
			screen_0_tally_1_rh_tally: 1,
			screen_0_tally_1_lh_tally: 1,
			screen_0_tally_1_brightness: 3,
		})
	})

	it('updates tallies 3 and 4 of an address already received', async () => {
		// 1.x copied only tallies 1 and 2 and the label onto an address it already had
		const instance = await start()
		await until(statusOk(instance))
		await sendUdp(instance.config.port, v31(5, 0x30, 'CAM 5'))
		await until(() => values(instance)['tally_5_label'] === 'CAM 5')
		await sendUdp(instance.config.port, v31(5, 0x30 | 0x04 | 0x08, 'CAM 5'))
		await until(() => values(instance)['tally_5_tally4'] === 'True')
		expect(values(instance)['tally_5_tally3']).toBe('True')
	})

	it('sets the variables of every display in a 5.0 packet', async () => {
		const instance = await start({ protocol: 'tsl5.0' })
		await until(statusOk(instance))
		const packet = v5([
			{ index: 1, control: control({ text: 1, brightness: 3 }), text: 'ONE' },
			{ index: 2, control: control({ text: 2, rh: 3 }), text: 'TWO' },
		])
		await sendUdp(instance.config.port, packet)
		await until(() => values(instance)['screen_0_tally_2_label'] === 'TWO')
		expect(values(instance)).toMatchObject({
			screen_0_tally_1_text_tally: 1,
			screen_0_tally_1_brightness: 3,
			screen_0_tally_2_text_tally: 2,
			screen_0_tally_2_rh_tally: 3,
		})
	})

	it('keeps the same 5.0 address on two screens apart, and rechecks only the feedbacks on the one changed', async () => {
		const instance = await start({ protocol: 'tsl5.0' })
		await until(statusOk(instance))
		const definitions = instance.setFeedbackDefinitions.mock.calls.at(-1)![0]
		const { callback } = definitions[FeedbackId.TallyStateV5] as unknown as { callback: TallyCallback }
		for (const screen of [0, 1]) {
			callback({ id: `screen${screen}`, options: { screen, address: 1, tally: 'text_tally', colours: [1] } })
		}
		await sendUdp(instance.config.port, v5([{ index: 1, control: control({ text: 1 }), text: 'A' }], { screen: 0 }))
		await until(() => values(instance)['screen_0_tally_1_label'] === 'A')
		expect(instance.checkFeedbacksById.mock.calls).toEqual([['screen0']])
		await sendUdp(instance.config.port, v5([{ index: 1, control: control({ text: 2 }), text: 'B' }], { screen: 1 }))
		await until(() => values(instance)['screen_1_tally_1_label'] === 'B')
		expect(instance.checkFeedbacksById.mock.calls).toEqual([['screen0'], ['screen1']])
		expect(values(instance)).toMatchObject({ screen_0_tally_1_label: 'A', screen_0_tally_1_text_tally: 1 })
	})

	it('rechecks only the feedbacks reading a changed address, and only when it changes', async () => {
		const instance = await start()
		await until(statusOk(instance))
		const callback = tallyCallback(instance)
		// As Companion does on start, before any data
		callback({ id: 'on5', options: { address: 5, number: 'tally1', state: 1 } })
		callback({ id: 'on6', options: { address: 6, number: 'tally1', state: 1 } })

		await sendUdp(instance.config.port, v31(5, 0x31, 'CAM 5'))
		await until(() => instance.checkFeedbacksById.mock.calls.length === 1)
		expect(instance.checkFeedbacksById).toHaveBeenCalledWith('on5')

		// The same state again, then a change
		await sendUdp(instance.config.port, v31(5, 0x31, 'CAM 5'))
		await sendUdp(instance.config.port, v31(5, 0x30, 'CAM 5'))
		await until(() => instance.checkFeedbacksById.mock.calls.length === 2)
		await sleep(20)
		expect(instance.checkFeedbacksById).toHaveBeenCalledTimes(2)
		expect(instance.checkFeedbacks).not.toHaveBeenCalled()
	})

	it('updates the address definitions once for a burst of new addresses', async () => {
		const instance = await start()
		await until(statusOk(instance))
		instance.setFeedbackDefinitions.mockClear()
		instance.setVariableDefinitions.mockClear()
		instance.setPresetDefinitions.mockClear()
		for (let address = 0; address < 10; address++) {
			await sendUdp(instance.config.port, v31(address, 0x30, `CAM ${address}`))
		}
		await until(() => values(instance)['tally_9_label'] === 'CAM 9')
		await sleep(DEFINITIONS_DELAY_MS * 2)
		expect(instance.setFeedbackDefinitions).toHaveBeenCalledTimes(1)
		expect(instance.setVariableDefinitions).toHaveBeenCalledTimes(1)
		expect(instance.setPresetDefinitions).toHaveBeenCalledTimes(1)
		const variables = instance.setVariableDefinitions.mock.calls[0][0]
		expect(Object.keys(variables)).toContain('tally_9_tally4')
		const [structure, presets] = instance.setPresetDefinitions.mock.calls[0]
		expect(Object.keys(presets)).toHaveLength(10)
		expect(structure).toHaveLength(1)
	})

	it('reports a port already in use', async () => {
		const blocker = dgram.createSocket('udp4')
		blocker.bind(0)
		await once(blocker, 'listening')
		try {
			const instance = await start({ port: blocker.address().port })
			// Companion binds the shared socket, and its error arrives without the EADDRINUSE code
			await until(() =>
				instance.updateStatus.mock.calls.some(([status]) => status === InstanceStatus.ConnectionFailure),
			)
			expect(instance.updateStatus).toHaveBeenCalledWith(
				InstanceStatus.ConnectionFailure,
				`Port ${instance.config.port} is already in use.`,
			)
			expect(values(instance)['module_state']).toBe(ModuleState.Error)
		} finally {
			blocker.close()
		}
	})
})

describe('last message variables', () => {
	const last = (instance: Mocked, field: string) => values(instance)[`last_message_${field}`]

	it('are defined, and empty, before any message', async () => {
		const instance = await start()
		expect(['timestamp', 'host', 'data'].map((f) => last(instance, f))).toEqual(['', '', ''])
	})

	it('give the last message of a packet, with the label filter applied', async () => {
		const instance = await start({ filter: ' (FSFC)' })
		await until(statusOk(instance))
		await sendUdp(instance.config.port, Buffer.concat([v31(1, 0x31, 'ONE'), v31(2, 0x32, 'TWO (FSFC)')]))
		await until(() => last(instance, 'host') === '127.0.0.1')
		expect(last(instance, 'data')).toEqual({
			address: 2,
			label: 'TWO',
			tally1: false,
			tally2: true,
			tally3: false,
			tally4: false,
		})
	})

	it('update for a message that changes nothing, but not for data with no message in it', async () => {
		const instance = await start()
		await until(statusOk(instance))
		await sendUdp(instance.config.port, v31(1, 0x31, 'ONE'))
		await until(() => last(instance, 'timestamp') !== '')
		const first = last(instance, 'timestamp') as string
		await sleep(5)
		await sendUdp(instance.config.port, v31(1, 0x31, 'ONE'))
		await until(() => last(instance, 'timestamp') !== first)
		const second = last(instance, 'timestamp') as string
		expect(Date.parse(second)).toBeGreaterThan(Date.parse(first))
		await sleep(5)
		await sendUdp(instance.config.port, v31(1, 0x31, 'SHORT').subarray(0, 10))
		await until(() => instance.log.mock.calls.some(([, message]) => message.includes('too short')))
		expect(last(instance, 'timestamp')).toBe(second)
	})

	it('give a TCP sender as plain IPv4, though the server reports it mapped to IPv6', async () => {
		const instance = await start({ porttype: 'tcp' })
		await until(statusOk(instance))
		const socket = await connectTcp(instance.config.port)
		socket.write(v31(1, 0x31, 'ONE'))
		await until(() => last(instance, 'host') !== '')
		expect(last(instance, 'host')).toBe('127.0.0.1')
		socket.destroy()
	})

	it('follow the tally format, and stay through a config change', async () => {
		const instance = await start({ protocol: 'tsl5.0' })
		await until(statusOk(instance))
		await sendUdp(instance.config.port, v5([{ index: 1, control: control({ text: 1 }), text: 'A' }]))
		await until(() => last(instance, 'host') !== '')
		const timestamp = last(instance, 'timestamp')
		await instance.configUpdated({ ...instance.config, tallyFormat: 'name' })
		expect(last(instance, 'data')).toMatchObject({ text_tally: 'red', rh_tally: 'off' })
		expect(last(instance, 'timestamp')).toBe(timestamp)
	})

	it('are not set by a sender not in Only Accept From', async () => {
		const instance = await start({ allowedHosts: '10.9.9.9', verbose: true })
		await until(statusOk(instance))
		await sendUdp(instance.config.port, v31(1, 0x31, 'ONE'))
		await until(() => instance.log.mock.calls.some(([, message]) => message.startsWith('Ignored data')))
		expect(last(instance, 'host')).toBe('')
	})
})

describe('shared UDP socket', () => {
	it('lets two connections listen on one port', async () => {
		const first = await start()
		const second = await start({ port: first.config.port })
		await until(statusOk(first))
		await until(statusOk(second))
		await sendUdp(first.config.port, v31(5, 0x31, 'CAM 5'))
		await until(() => values(first)['tally_5_label'] === 'CAM 5' && values(second)['tally_5_label'] === 'CAM 5')
	})

	it('accepts data only from the hosts in Only Accept From', async () => {
		const allowed = await start({ allowedHosts: '10.9.9.9, 127.0.0.1' })
		const other = await start({ port: allowed.config.port, allowedHosts: '10.9.9.9' })
		await until(statusOk(allowed))
		await until(statusOk(other))
		await sendUdp(allowed.config.port, v31(5, 0x31, 'CAM 5'))
		await until(() => values(allowed)['tally_5_label'] === 'CAM 5')
		await sleep(20)
		expect(values(other)).not.toHaveProperty('tally_5_label')
		expect(values(other)['module_state']).toBe(ModuleState.ListeningUdp)
	})

	it('leaves the port on destroy', async () => {
		const instance = await start()
		await until(statusOk(instance))
		expect(openSharedPorts()).toContain(instance.config.port)
		await instance.destroy()
		await until(() => !openSharedPorts().includes(instance.config.port))
	})

	it('leaves a port the config moved off before it had bound', async () => {
		// base refuses to close a shared socket that is still binding
		const next = await freePort()
		const instance = await start()
		const first = instance.config.port
		// Nothing awaited since init, so the bind is still pending
		await instance.configUpdated({ ...instance.config, port: next })
		await until(statusOk(instance))
		await until(() => !openSharedPorts().includes(first))
		expect(openSharedPorts()).toContain(instance.config.port)
	})
})

describe('TCP', () => {
	it('reads 5.0 packets split across reads and connections', async () => {
		const instance = await start({ porttype: 'tcp', protocol: 'tsl5.0' })
		await until(statusOk(instance))
		const stream = Buffer.concat([
			wrap(v5([{ index: 1, control: control({ text: 1 }), text: 'ONE' }])),
			wrap(v5([{ index: 2, control: control({ text: 2 }), text: 'TWO' }])),
		])
		const third = wrap(v5([{ index: 3, control: control({ text: 3 }), text: 'THREE' }]))
		const a = await connectTcp(instance.config.port)
		const b = await connectTcp(instance.config.port)
		// Half a packet on one connection mustn't spoil the packets on the other
		a.write(third.subarray(0, 7))
		await sleep(20)
		b.write(stream.subarray(0, 5))
		await sleep(20)
		b.write(stream.subarray(5))
		await until(() => values(instance)['screen_0_tally_2_label'] === 'TWO')
		expect(values(instance)['screen_0_tally_1_label']).toBe('ONE')
		a.write(third.subarray(7))
		await until(() => values(instance)['screen_0_tally_3_label'] === 'THREE')
		a.destroy()
		b.destroy()
	})

	it('reads 3.1 messages coalesced in one read', async () => {
		const instance = await start({ porttype: 'tcp' })
		await until(statusOk(instance))
		const socket = await connectTcp(instance.config.port)
		socket.write(Buffer.concat([v31(1, 0x31, 'ONE'), v31(2, 0x32, 'TWO'), v31(3, 0x34, 'THREE')]))
		await until(() => values(instance)['tally_3_label'] === 'THREE')
		expect(values(instance)).toMatchObject({ tally_1_label: 'ONE', tally_2_pgm: 'True' })
		socket.destroy()
	})

	it('survives a sender resetting its connection', async () => {
		const instance = await start({ porttype: 'tcp' })
		await until(statusOk(instance))
		const socket = await connectTcp(instance.config.port)
		await sleep(20)
		socket.resetAndDestroy()
		await until(() =>
			instance.log.mock.calls.some(([level, message]) => level === 'debug' && message.includes('closed')),
		)
		// Still listening
		const again = await connectTcp(instance.config.port)
		again.write(v31(1, 0x31, 'AFTER'))
		await until(() => values(instance)['tally_1_label'] === 'AFTER')
		again.destroy()
	})

	it('refuses a connection from a host not in Only Accept From', async () => {
		const instance = await start({ porttype: 'tcp', allowedHosts: '10.9.9.9' })
		await until(statusOk(instance))
		const socket = net.connect(instance.config.port, '127.0.0.1')
		// The refusal may reset it. events.once would reject on that error, so wait on close directly
		socket.on('error', () => {})
		const closed = new Promise((resolve) => socket.once('close', resolve))
		socket.write(v31(1, 0x31, 'REFUSED'))
		await closed
		await sleep(20)
		expect(values(instance)).not.toHaveProperty('tally_1_label')
	})

	it('accepts a connection from a host in Only Accept From', async () => {
		const instance = await start({ porttype: 'tcp', allowedHosts: '127.0.0.1' })
		await until(statusOk(instance))
		const socket = await connectTcp(instance.config.port)
		socket.write(v31(1, 0x31, 'ACCEPTED'))
		await until(() => values(instance)['tally_1_label'] === 'ACCEPTED')
		socket.destroy()
	})

	it('closes the server and its connections on destroy', async () => {
		const instance = await start({ porttype: 'tcp' })
		await until(statusOk(instance))
		const socket = await connectTcp(instance.config.port)
		socket.on('error', () => {}) // the server's destroy may reset it
		await until(() => instance.log.mock.calls.some(([, message]) => message.includes('connection opened')))
		const closed = new Promise((resolve) => socket.once('close', resolve))
		await instance.destroy()
		await closed
		await expect(connectTcp(instance.config.port)).rejects.toThrow(/ECONNREFUSED/)
	})
})

describe('config changes', () => {
	it.each([
		['tcp', 'udp'],
		['udp', 'tcp'],
		['tcp', 'tcp'],
		['udp', 'udp'],
	] as const)('frees the port when going from %s to %s, so it can be bound again', async (from, to) => {
		const instance = await start({ porttype: from })
		await until(statusOk(instance))
		instance.updateStatus.mockClear()
		await instance.configUpdated({ ...instance.config, porttype: to })
		await until(statusOk(instance))
		expect(instance.updateStatus).not.toHaveBeenCalledWith(InstanceStatus.ConnectionFailure, expect.anything())
		// And the old transport has stopped listening
		if (from === 'tcp' && to === 'udp') {
			await expect(connectTcp(instance.config.port)).rejects.toThrow(/ECONNREFUSED/)
		}
	})

	it('keeps the displays received, and their variables', async () => {
		const instance = await start()
		await until(statusOk(instance))
		await sendUdp(instance.config.port, v31(5, 0x31, 'CAM 5'))
		await until(() => values(instance)['tally_5_label'] === 'CAM 5')
		await instance.configUpdated({ ...instance.config, port: await freePort() })
		expect(values(instance)['tally_5_label']).toBe('CAM 5')
		// Only the protocol selected has its variables defined, and going back brings them back
		await instance.configUpdated({ ...instance.config, protocol: 'tsl5.0' })
		expect(values(instance)).not.toHaveProperty('tally_5_label')
		await instance.configUpdated({ ...instance.config, protocol: 'tsl3.1' })
		expect(values(instance)['tally_5_label']).toBe('CAM 5')
	})

	it('gives the 5.0 tally variables in the format chosen, for displays already received and new changes', async () => {
		const instance = await start({ protocol: 'tsl5.0' })
		await until(statusOk(instance))
		const send = async (text: number) => {
			const packet = v5([{ index: 1, control: control({ text, rh: 2, lh: 3, brightness: 3 }), text: 'A' }])
			await sendUdp(instance.config.port, packet)
		}
		const tallies = () =>
			['text_tally', 'rh_tally', 'lh_tally', 'brightness'].map((f) => values(instance)[`screen_0_tally_1_${f}`])
		await send(1)
		await until(() => values(instance)['screen_0_tally_1_label'] === 'A')
		expect(tallies()).toEqual([1, 2, 3, 3])
		await instance.configUpdated({ ...instance.config, tallyFormat: 'colour' })
		expect(tallies()).toEqual([0xff0000, 0x00ff00, 0xffbf00, 3])
		instance.updateStatus.mockClear()
		await instance.configUpdated({ ...instance.config, tallyFormat: 'name' })
		expect(tallies()).toEqual(['red', 'green', 'amber', 3])
		await until(statusOk(instance))
		await send(0)
		await until(() => tallies()[0] === 'off')
	})

	it('reports bad config for an entry in Only Accept From that is not an IP address', async () => {
		const instance = await start({ allowedHosts: '127.0.0.1, switcher.local' })
		expect(instance.updateStatus).toHaveBeenCalledWith(InstanceStatus.BadConfig, 'Not an IP address: switcher.local')
		expect(openSharedPorts()).not.toContain(instance.config.port)
	})

	it('reports bad config for an unusable port', async () => {
		const instance = await start({ port: 0 })
		expect(instance.updateStatus).toHaveBeenCalledWith(InstanceStatus.BadConfig, 'Set a listening port')
	})

	it('logs packets only with verbose logging on', async () => {
		const instance = await start()
		await until(statusOk(instance))
		const logged = () => instance.log.mock.calls.filter(([, message]) => message.startsWith('Received data')).length
		await sendUdp(instance.config.port, v31(1, 0x31, 'A'))
		await until(() => values(instance)['tally_1_label'] === 'A')
		expect(logged()).toBe(0)
		await instance.configUpdated({ ...instance.config, verbose: true })
		await until(statusOk(instance))
		await sendUdp(instance.config.port, v31(1, 0x31, 'B'))
		await until(() => logged() === 1)
	})

	it('sends module_state only when it changes', async () => {
		const instance = await start()
		await until(statusOk(instance))
		for (let i = 0; i < 3; i++) await sendUdp(instance.config.port, v31(1, 0x31, `A${i}`))
		await until(() => values(instance)['tally_1_label'] === 'A2')
		const states = instance.setVariableValues.mock.calls.flatMap(([v]) => ('module_state' in v ? [v.module_state] : []))
		expect(states).toEqual([ModuleState.Waiting, ModuleState.ListeningUdp, ModuleState.Received])
	})
})
