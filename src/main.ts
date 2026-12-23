import {
	InstanceBase,
	InstanceStatus,
	type SharedUdpSocket,
	type SomeCompanionConfigField,
} from '@companion-module/base'
import net from 'node:net'
import { UpdateCompositeElements, type CompositeElementSchema } from './composites.js'
import { GetConfigFields, type ModuleConfig, type Protocol } from './config.js'
import { applyV31, applyV5, filterLabel, type Displays, type Screens } from './displays.js'
import { UpdateFeedbacks, type FeedbackSchema } from './feedbacks.js'
import { UpdatePresets } from './presets.js'
import { isAllowed, normaliseAddress, parseAllowedHosts, type AllowedHosts } from './hosts.js'
import { FeedbackSubscriptions } from './subscriptions.js'
import {
	parseV31Datagram,
	parseV5Datagram,
	V31Decoder,
	V5Decoder,
	type V31Message,
	type V5Message,
	type Warn,
} from './tsl.js'
import { UpgradeScripts } from './upgrades.js'
import { unhandledOption } from './util.js'
import {
	ModuleState,
	setLastMessageValues,
	setV31Values,
	setV5Values,
	UpdateVariableDefinitions,
	UpdateVariableValues,
	type LastMessage,
	type VariablesSchema,
} from './variables.js'

export type ModuleTypes = {
	config: ModuleConfig
	secrets: undefined
	actions: Record<string, never>
	feedbacks: FeedbackSchema
	variables: VariablesSchema
	compositeElements: CompositeElementSchema
}

export { UpgradeScripts }

/**
 * How long after a new address arrives to update the definitions that list addresses. A sender usually reports every
 * address at once on connecting, and this sets them once for the lot rather than once per address. Companion drops the
 * value of a variable not yet defined, so a new address's values are set again once its definitions are.
 */
export const DEFINITIONS_DELAY_MS = 100

/** Parses what one socket received, and applies the messages in it */
type Receive = (data: Buffer, host: string) => void

export default class ModuleInstance extends InstanceBase<ModuleTypes> {
	config!: ModuleConfig // Set in init()

	/** The last 3.1 state received, by address. Kept across config changes */
	readonly displays: Displays = new Map()
	/** The last 5.0 state received, by screen and address. Kept across config changes */
	readonly screens: Screens = new Map()
	/** The last display message received. Kept across config changes */
	lastMessage: LastMessage | undefined
	/** The 3.1 tally feedbacks in use, by the address each reads */
	readonly tallyFeedbacks = new FeedbackSubscriptions()
	/** The 5.0 tally feedbacks in use, by the v5Key of the display each reads */
	readonly tallyV5Feedbacks = new FeedbackSubscriptions()

	/** Companion's socket for the port, shared with any other connection listening on it */
	#udp: SharedUdpSocket | undefined
	#allowedHosts: AllowedHosts = new Set()
	#tcp: net.Server | undefined
	/** TCP connections still open, so teardown can close them */
	readonly #tcpSockets = new Set<net.Socket>()
	#moduleState: ModuleState | undefined
	#definitionsTimer: NodeJS.Timeout | undefined

	constructor(internal: unknown) {
		super(internal)
	}

	async init(config: ModuleConfig): Promise<void> {
		await this.configUpdated(config)
	}

	async destroy(): Promise<void> {
		this.#cancelDefinitions()
		this.#close()
	}

	async configUpdated(config: ModuleConfig): Promise<void> {
		this.config = config
		this.#close()
		this.#cancelDefinitions()
		// Before the presets, which place them. They don't depend on the displays received
		UpdateCompositeElements(this)
		this.#updateDefinitions()
		UpdateVariableValues(this)
		this.#setModuleState(ModuleState.Waiting)
		this.#listen()
	}

	getConfigFields(): SomeCompanionConfigField[] {
		return GetConfigFields()
	}

	#updateDefinitions(): void {
		UpdateFeedbacks(this)
		UpdateVariableDefinitions(this)
		UpdatePresets(this)
	}

	#scheduleDefinitions(): void {
		this.#definitionsTimer ??= setTimeout(() => {
			this.#definitionsTimer = undefined
			this.#updateDefinitions()
			UpdateVariableValues(this)
		}, DEFINITIONS_DELAY_MS)
	}

	#cancelDefinitions(): void {
		clearTimeout(this.#definitionsTimer)
		this.#definitionsTimer = undefined
	}

	#setModuleState(state: ModuleState): void {
		if (state === this.#moduleState) return
		this.#moduleState = state
		this.setVariableValues({ module_state: state })
	}

	readonly #warn: Warn = (message) => this.log('warn', message)

	#listen(): void {
		const { port, porttype } = this.config
		if (!Number.isInteger(port) || port < 1 || port > 65535) {
			this.log('error', `Invalid listening port: ${port}`)
			this.updateStatus(InstanceStatus.BadConfig, 'Set a listening port')
			this.#setModuleState(ModuleState.Error)
			return
		}
		const { hosts, invalid } = parseAllowedHosts(this.config.allowedHosts)
		if (invalid.length > 0) {
			// Listening anyway would silently drop everything from the sender meant
			this.log('error', `Only Accept From takes IP addresses, not: ${invalid.join(', ')}`)
			this.updateStatus(InstanceStatus.BadConfig, `Not an IP address: ${invalid.join(', ')}`)
			this.#setModuleState(ModuleState.Error)
			return
		}
		this.#allowedHosts = hosts
		this.updateStatus(InstanceStatus.Connecting)
		switch (porttype) {
			case 'udp':
				this.#listenUdp(port)
				break
			case 'tcp':
				this.#listenTcp(port)
				break
			default:
				unhandledOption(porttype, undefined)
				this.log('error', 'Invalid port type specified. Please choose either UDP or TCP.')
				this.updateStatus(InstanceStatus.BadConfig, 'Choose UDP or TCP')
				this.#setModuleState(ModuleState.Error)
		}
	}

	/** The receiver for a protocol, or undefined if this version has none for it */
	#receiver(protocol: Protocol, transport: 'udp' | 'tcp'): Receive | undefined {
		switch (protocol) {
			case 'tsl3.1': {
				if (transport === 'udp') return (data, host) => this.#applyV31(parseV31Datagram(data, this.#warn), host)
				const decoder = new V31Decoder()
				return (data, host) => this.#applyV31(decoder.push(data), host)
			}
			case 'tsl5.0': {
				if (transport === 'udp') return (data, host) => this.#applyV5(parseV5Datagram(data, this.#warn), host)
				const decoder = new V5Decoder(this.#warn)
				return (data, host) => this.#applyV5(decoder.push(data), host)
			}
			default:
				return unhandledOption(protocol, undefined)
		}
	}

	#listenUdp(port: number): void {
		const receive = this.#receiver(this.config.protocol, 'udp')
		this.log('info', `Creating UDP Connection on Port: ${port}`)
		const socket = this.createSharedUdpSocket('udp4')
		this.#udp = socket
		socket.on('error', (err) => {
			if (this.#udp !== socket) return
			this.#failed(err, port, 'UDP')
			this.#closeUdp()
		})
		socket.on('listening', () => {
			if (this.#udp !== socket) return
			this.log('info', `UDP Server is listening on port ${port}`)
			this.updateStatus(InstanceStatus.Ok)
			this.#setModuleState(ModuleState.ListeningUdp)
		})
		socket.on('message', (data, rinfo) => {
			if (this.#udp !== socket) return
			if (!isAllowed(this.#allowedHosts, rinfo.address)) {
				if (this.config.verbose) this.log('debug', `Ignored data from ${rinfo.address}, not in Only Accept From`)
				return
			}
			this.#received(data, receive, rinfo.address)
		})
		socket.bind(port)
	}

	#listenTcp(port: number): void {
		this.log('info', `Creating TCP Connection on Port: ${port}`)
		const server = net.createServer((socket) => this.#accept(server, socket))
		this.#tcp = server
		server.on('error', (err) => {
			if (this.#tcp !== server) return
			this.#failed(err, port, 'TCP')
			this.#closeTcp()
		})
		server.on('listening', () => {
			if (this.#tcp !== server) return
			const address = server.address() as net.AddressInfo
			this.log('info', `TCP Server is listening on ${address.address}:${address.port}`)
			this.updateStatus(InstanceStatus.Ok)
			this.#setModuleState(ModuleState.ListeningTcp)
		})
		server.listen(port)
	}

	/** A TCP connection gets a parser of its own, as a packet may be split across reads */
	#accept(server: net.Server, socket: net.Socket): void {
		if (this.#tcp !== server) {
			socket.destroy()
			return
		}
		// Read now, as it is undefined once the connection has closed
		const host = socket.remoteAddress ?? ''
		const peer = `${host}:${socket.remotePort}`
		if (!isAllowed(this.#allowedHosts, host)) {
			if (this.config.verbose) this.log('debug', `Refused a TCP connection from ${peer}, not in Only Accept From`)
			socket.destroy()
			return
		}
		const receive = this.#receiver(this.config.protocol, 'tcp')
		this.#tcpSockets.add(socket)
		this.log('debug', `TSL TCP Server connection opened from ${peer}.`)
		// No encoding is set, so data always arrives as a Buffer
		socket.on('data', (data) => this.#received(Buffer.from(data), receive, host))
		// Without a listener, a sender resetting the connection would crash the module
		socket.on('error', (err) => this.log('warn', `TSL TCP connection from ${peer} failed: ${err.message}`))
		socket.on('close', () => {
			this.#tcpSockets.delete(socket)
			this.log('debug', `TSL TCP Server connection from ${peer} closed.`)
		})
	}

	#failed(err: NodeJS.ErrnoException, port: number, transport: 'UDP' | 'TCP'): void {
		// A shared UDP socket is bound by Companion, and its error crosses IPC with the message but not the code
		const code = err.code ?? /\b(EADDRINUSE|EACCES)\b/.exec(err.message)?.[1]
		if (code === 'EADDRINUSE') {
			this.log(
				'error',
				`${transport} port ${port} is already in use. Make sure no other instance or service is using it.`,
			)
			this.updateStatus(InstanceStatus.ConnectionFailure, `Port ${port} is already in use.`)
		} else if (code === 'EACCES') {
			this.log('error', `No permission to listen on ${transport} port ${port}. On Linux, ports below 1024 need root.`)
			this.updateStatus(InstanceStatus.ConnectionFailure, `No permission to use port ${port}.`)
		} else {
			this.log('error', `${transport} server error: ${err.message}`)
			this.updateStatus(InstanceStatus.ConnectionFailure, err.message)
		}
		this.#setModuleState(ModuleState.Error)
	}

	#received(data: Buffer, receive: Receive | undefined, host: string): void {
		if (this.config.verbose) this.log('debug', `Received data: ${data.toString('hex')}`)
		this.#setModuleState(ModuleState.Received)
		receive?.(data, host)
	}

	/** Of the messages in one packet or read, the last. Set whether or not it changes a display's state */
	#setLastMessage(messages: (V31Message | V5Message)[], host: string): void {
		const message = messages.at(-1)
		if (!message) return
		this.lastMessage = {
			time: new Date(),
			host: normaliseAddress(host),
			message: { ...message, label: filterLabel(message.label, this.config.filter ?? '') },
		}
		setLastMessageValues(this)
	}

	#applyV31(messages: V31Message[], host: string): void {
		this.#setLastMessage(messages, host)
		const { added, changed } = applyV31(this.displays, messages, this.config.filter ?? '')
		if (added.size > 0) this.#scheduleDefinitions()
		if (changed.size === 0) return
		setV31Values(this, changed)
		this.#checkFeedbacksFor(this.tallyFeedbacks, changed)
	}

	#applyV5(messages: V5Message[], host: string): void {
		this.#setLastMessage(messages, host)
		const { added, changed } = applyV5(this.screens, messages, this.config.filter ?? '')
		if (added) this.#scheduleDefinitions()
		if (changed.size === 0) return
		setV5Values(this, changed.values())
		this.#checkFeedbacksFor(this.tallyV5Feedbacks, changed.keys())
	}

	#checkFeedbacksFor(subscriptions: FeedbackSubscriptions, keys: Iterable<number>): void {
		const ids = [...keys].flatMap((key) => subscriptions.feedbacksFor(key))
		if (ids.length > 0) this.checkFeedbacksById(...ids)
	}

	#close(): void {
		this.#closeUdp()
		this.#closeTcp()
	}

	#closeUdp(): void {
		const socket = this.#udp
		if (!socket) return
		this.#udp = undefined
		this.log('info', 'Closing TSL UMD UDP Port.')
		try {
			socket.close()
		} catch {
			// Not bound. If it is still binding, Companion would hold the port once it binds, so leave then. After a failed
			// bind there is nothing to leave, and this never fires
			socket.once('listening', () => socket.close())
		}
	}

	#closeTcp(): void {
		const server = this.#tcp
		if (!server) return
		this.#tcp = undefined
		this.log('info', 'Closing TSL UMD TCP Port.')
		server.close()
		for (const socket of this.#tcpSockets) socket.destroy()
		this.#tcpSockets.clear()
	}
}
