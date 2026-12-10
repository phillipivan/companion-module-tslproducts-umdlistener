import dgram from 'node:dgram'
import { randomUUID } from 'node:crypto'
import type { InstanceSharedUdpSocketContext, SharedUdpSocketMessageJoin } from '@companion-module/base/host-api'

/**
 * Companion's side of the shared UDP sockets, for tests: one real socket per port, every datagram handed to each
 * connection that joined it. Follows InstanceSharedUdpManager in companion/lib/Instance/Connection/SharedUdpManager.ts
 * (Companion c01b9eb89), with what the IPC between them does:
 * - a join resolves once the socket is bound, and rejects if the bind fails
 * - an error reaches the module rebuilt from its name and message, so a Node error code such as EADDRINUSE is lost
 * - each connection looks its socket up by handle id, so a socket that has left gets nothing more
 */

type Member = { handleId: string; context: InstanceSharedUdpSocketContext }
type Port = { socket: dgram.Socket; members: Member[]; bound: Promise<void> }

const ports = new Map<number, Port>()

/** Rebuilt as the IPC rebuilds it: name and message only */
function overIpc(err: Error): Error {
	const rebuilt = new Error(err.message)
	rebuilt.name = err.name
	return rebuilt
}

function openPort(portNumber: number): Port {
	const socket = dgram.createSocket('udp4')
	const port: Port = {
		socket,
		members: [],
		bound: new Promise<void>((resolve, reject) => {
			socket.once('error', reject)
			socket.bind(portNumber, resolve)
		}),
	}
	socket.on('message', (message, source) => {
		for (const { handleId, context } of port.members) {
			// Delivered over IPC, so later than the datagram
			setImmediate(() =>
				context.sharedUdpSocketHandlers.get(handleId)?.receiveSocketMessage({
					handleId,
					portNumber,
					message,
					source,
				}),
			)
		}
	})
	port.bound.catch(() => {
		if (ports.get(portNumber) === port) ports.delete(portNumber)
	})
	return port
}

/** A connection's view of the shared sockets, to give a real InstanceBase as part of its context */
export function sharedUdpContext(): InstanceSharedUdpSocketContext {
	const context: InstanceSharedUdpSocketContext = {
		sharedUdpSocketHandlers: new Map(),
		sharedUdpSocketJoin: async ({ portNumber }: SharedUdpSocketMessageJoin) => {
			let port = ports.get(portNumber)
			if (!port) {
				port = openPort(portNumber)
				ports.set(portNumber, port)
			}
			const handleId = randomUUID()
			port.members.push({ handleId, context })
			try {
				await port.bound
			} catch (err) {
				throw overIpc(err as Error)
			}
			return handleId
		},
		sharedUdpSocketLeave: async ({ handleId }) => {
			for (const [portNumber, port] of ports) {
				port.members = port.members.filter((m) => m.handleId !== handleId)
				if (port.members.length === 0) {
					ports.delete(portNumber)
					port.socket.close()
				}
			}
		},
		sharedUdpSocketSend: async () => {
			throw new Error('not used')
		},
	}
	return context
}

/** The ports Companion holds open, for checking that nothing is left behind */
export function openSharedPorts(): number[] {
	return [...ports.keys()]
}
