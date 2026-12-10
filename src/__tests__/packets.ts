/**
 * Builds TSL packets for the tests, field by field as the TSL UMD protocol document lays them out, so the parser is
 * checked against the spec rather than against itself.
 */

/** A 3.1 message: header 0x80 + address, the control byte, and the text padded to 16 bytes with NULs */
export function v31(address: number, control: number, text: string | Buffer): Buffer {
	const data = Buffer.alloc(16)
	;(typeof text === 'string' ? Buffer.from(text, 'latin1') : text).copy(data, 0, 0, 16)
	return Buffer.concat([Buffer.from([0x80 + address, control]), data])
}

/** The 4.0 additions after a 3.1 message: checksum, VBC (version 0, 2 bytes) and the two XDATA bytes */
export function v40(address: number, control: number, text: string, xdata: [number, number]): Buffer {
	const data = v31(address, control, text)
	const checksum = -data.reduce((sum, byte) => sum + byte, 0) & 0x7f
	return Buffer.concat([data, Buffer.from([checksum, 0x02, ...xdata])])
}

/** A 5.0 CONTROL field */
export function control(fields: { rh?: number; text?: number; lh?: number; brightness?: number }): number {
	return (fields.rh ?? 0) | ((fields.text ?? 0) << 2) | ((fields.lh ?? 0) << 4) | ((fields.brightness ?? 0) << 6)
}

export type Dmsg = { index: number; control: number; text?: string | Buffer }

/** A 5.0 display message: INDEX, CONTROL, then LENGTH and TEXT unless CONTROL bit 15 is set */
export function dmsg({ index, control, text = '' }: Dmsg, utf16 = false): Buffer {
	const head = Buffer.alloc(4)
	head.writeUInt16LE(index, 0)
	head.writeUInt16LE(control, 2)
	if (control & 0x8000) return head
	const body = typeof text === 'string' ? Buffer.from(text, utf16 ? 'utf16le' : 'latin1') : text
	const length = Buffer.alloc(2)
	length.writeUInt16LE(body.length, 0)
	return Buffer.concat([head, length, body])
}

/** A 5.0 packet: PBC, VER 0, FLAGS, SCREEN, then the display messages. PBC counts the bytes after itself */
export function v5(messages: Dmsg[], options: { flags?: number; screen?: number; pbc?: number } = {}): Buffer {
	const flags = options.flags ?? 0
	const body = Buffer.concat(messages.map((m) => dmsg(m, (flags & 1) !== 0)))
	const head = Buffer.alloc(6)
	head.writeUInt8(0, 2)
	head.writeUInt8(flags, 3)
	head.writeUInt16LE(options.screen ?? 0, 4)
	const packet = Buffer.concat([head, body])
	packet.writeUInt16LE(options.pbc ?? packet.length - 2, 0)
	return packet
}

/** DLE/STX, then the packet with each DLE (0xFE) sent twice */
export function wrap(packet: Buffer): Buffer {
	const out = [0xfe, 0x02]
	for (const byte of packet) {
		out.push(byte)
		if (byte === 0xfe) out.push(0xfe)
	}
	return Buffer.from(out)
}

/** The buffer cut into pieces of the sizes given, the last taking the rest */
export function split(data: Buffer, ...sizes: number[]): Buffer[] {
	const pieces: Buffer[] = []
	let offset = 0
	for (const size of sizes) {
		pieces.push(data.subarray(offset, offset + size))
		offset += size
	}
	pieces.push(data.subarray(offset))
	return pieces
}
