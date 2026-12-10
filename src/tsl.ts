/**
 * Parsing of TSL UMD 3.1 and 5.0, as received over UDP or TCP.
 * Nothing here opens a socket, or knows about the module instance.
 */

/** Tallies 1 to 4 of a display */
export type Tallies = readonly [boolean, boolean, boolean, boolean]

/** A 5.0 tally's 2 bit value: 0 off, 1 red, 2 green, 3 amber */
export type TallyBits = 0 | 1 | 2 | 3

/** What 5.0 sends beyond 3.1: the three tally colours and the rest of the CONTROL field */
export type V5Control = {
	rhTally: TallyBits
	textTally: TallyBits
	lhTally: TallyBits
	brightness: TallyBits
	/** CONTROL bits 8 to 14 */
	reserved: number
	/** CONTROL bit 15. Always 0 here, as a display message with it set is not parsed */
	controlData: 0
}

/** One display's state, as one message set it */
export type DisplayMessage = {
	address: number
	/** The text with NULs removed and the ends trimmed */
	label: string
	tallies: Tallies
	v5?: V5Control
}

export type Warn = (message: string) => void

/* ---------------------------------------------------------------------------------------------------------------- */
/* 3.1                                                                                                              */
/* ---------------------------------------------------------------------------------------------------------------- */

/** Header, control byte and 16 characters */
export const V31_LENGTH = 18
const V31_HEADER = 0x80
/** Control byte bit 6: the data is a command, not display text */
const V31_COMMAND = 0x40

function cleanLabel(text: string): string {
	return text.replace(/\0/g, '').trim()
}

/**
 * One 18 byte 3.1 message. Returns undefined for a command message, which carries no display text.
 * Text is decoded as UTF-8: the spec allows only 0x20 to 0x7E, which reads the same, and senders that break that
 * rule usually send UTF-8.
 */
export function parseV31(frame: Buffer): DisplayMessage | undefined {
	const header = frame[0]
	const control = frame[1]
	if (frame.length < V31_LENGTH || header === undefined || control === undefined || header < V31_HEADER) {
		return undefined
	}
	if (control & V31_COMMAND) return undefined
	return {
		address: header - V31_HEADER,
		label: cleanLabel(frame.toString('utf8', 2, V31_LENGTH)),
		tallies: [(control & 0x01) !== 0, (control & 0x02) !== 0, (control & 0x04) !== 0, (control & 0x08) !== 0],
	}
}

/**
 * Splits a 3.1 byte stream into 18 byte messages. The header is the only byte of a message with bit 7 set, so a
 * message starts at such a byte, and anything between messages is skipped. That covers the checksum, VBC and XDATA
 * a 4.0 sender adds, and resynchronises after a partial message. After a header the next 17 bytes are taken whatever
 * they are, so text that breaks the ASCII rule doesn't split a message.
 */
export class V31Decoder {
	readonly #frame = Buffer.alloc(V31_LENGTH)
	#length = 0

	push(chunk: Buffer): DisplayMessage[] {
		const messages: DisplayMessage[] = []
		for (const byte of chunk) {
			if (this.#length === 0) {
				if (byte & V31_HEADER) this.#frame[this.#length++] = byte
				continue
			}
			this.#frame[this.#length++] = byte
			if (this.#length === V31_LENGTH) {
				this.#length = 0
				const message = parseV31(this.#frame)
				if (message) messages.push(message)
			}
		}
		return messages
	}

	/** Whether part of a message is waiting for the rest */
	get pending(): boolean {
		return this.#length > 0
	}
}

/** The 3.1 messages in a UDP datagram. The spec puts one in each, but more are read if a sender packs them */
export function parseV31Datagram(datagram: Buffer, warn: Warn): DisplayMessage[] {
	const decoder = new V31Decoder()
	const messages = decoder.push(datagram)
	if (decoder.pending) warn(`Received TSL 3.1 packet is too short: ${datagram.length} bytes`)
	return messages
}

/* ---------------------------------------------------------------------------------------------------------------- */
/* 5.0                                                                                                              */
/* ---------------------------------------------------------------------------------------------------------------- */

/** The DLE/STX pair that opens a wrapped 5.0 packet. A DLE in the packet is sent twice */
const DLE = 0xfe
const STX = 0x02
/** The most a 5.0 packet may hold, before any DLE/STX wrapping */
export const V5_MAX_PACKET = 2048
/** PBC, VER, FLAGS and SCREEN */
const V5_HEADER_LENGTH = 6
/** INDEX and CONTROL, before the LENGTH of display data */
const V5_DMSG_HEADER_LENGTH = 4
/** FLAGS bit 0: strings are UTF-16LE, not ASCII */
const V5_FLAG_UTF16 = 0x01
/** FLAGS bit 1: the packet holds screen control data, not display messages */
const V5_FLAG_SCONTROL = 0x02
/** CONTROL bit 15: control data follows, not LENGTH and TEXT */
const V5_CONTROL_DATA = 0x8000
/** The INDEX that addresses every display */
export const V5_BROADCAST = 0xffff

/**
 * The display messages in one 5.0 packet, with any DLE/STX wrapping already removed.
 *
 * Reading stops at PBC where the packet holds that much, so padding after the packet isn't read as more messages.
 * A packet shorter than its PBC is read to its end instead.
 *
 * Text without the Unicode flag is decoded as UTF-8. The spec says ASCII, which reads the same, and tsl-umd-v5, used
 * by the TSL UMD module before 3.0, sends UTF-8 that way.
 *
 * Screen control packets, and the control data CONTROL bit 15 announces, are not defined by 5.0, so they are skipped.
 * Control data has no length, so nothing after it in the packet can be read.
 */
export function parseV5(packet: Buffer, warn: Warn): DisplayMessage[] {
	if (packet.length < V5_HEADER_LENGTH) {
		warn(`Received TSL 5.0 packet is too short: ${packet.length} bytes`)
		return []
	}
	const pbc = packet.readUInt16LE(0)
	const flags = packet.readUInt8(3)
	if (flags & V5_FLAG_SCONTROL) return []
	const encoding = flags & V5_FLAG_UTF16 ? 'utf16le' : 'utf8'
	const end = Math.min(pbc + 2, packet.length)

	const messages: DisplayMessage[] = []
	let offset = V5_HEADER_LENGTH
	while (offset + V5_DMSG_HEADER_LENGTH <= end) {
		const index = packet.readUInt16LE(offset)
		const control = packet.readUInt16LE(offset + 2)
		offset += V5_DMSG_HEADER_LENGTH
		if (control & V5_CONTROL_DATA) break
		if (offset + 2 > end) {
			warn('Received TSL 5.0 display message has no length')
			break
		}
		const length = packet.readUInt16LE(offset)
		offset += 2
		if (offset + length > end) {
			warn('Received TSL 5.0 packet length mismatch.')
			break
		}
		const label = cleanLabel(packet.toString(encoding, offset, offset + length))
		offset += length
		messages.push(v5Message(index, control, label))
	}
	if (offset < end) warn(`Ignored ${end - offset} bytes at the end of a TSL 5.0 packet`)
	return messages
}

/**
 * Text tally red is program and green preview, so tally 1 (PVW) is green or amber and tally 2 (PGM) red or amber.
 * Tallies 3 and 4 have no 5.0 equivalent and stay off.
 */
function v5Message(index: number, control: number, label: string): DisplayMessage {
	const v5: V5Control = {
		rhTally: (control & 0b11) as TallyBits,
		textTally: ((control >> 2) & 0b11) as TallyBits,
		lhTally: ((control >> 4) & 0b11) as TallyBits,
		brightness: ((control >> 6) & 0b11) as TallyBits,
		reserved: (control >> 8) & 0x7f,
		controlData: 0,
	}
	return {
		address: index,
		label,
		tallies: [(v5.textTally & 2) !== 0, (v5.textTally & 1) !== 0, false, false],
		v5,
	}
}

/** Removes DLE/STX from the start of a packet, and the stuffing from each DLE in it */
function unwrap(wrapped: Buffer): Buffer {
	const out: number[] = []
	for (let i = 2; i < wrapped.length; i++) {
		const byte = wrapped[i]
		out.push(byte)
		if (byte === DLE && wrapped[i + 1] === DLE) i++
	}
	return Buffer.from(out)
}

/** The display messages in a 5.0 UDP datagram, which the spec sends unwrapped, but which may be wrapped */
export function parseV5Datagram(datagram: Buffer, warn: Warn): DisplayMessage[] {
	const wrapped = datagram[0] === DLE && datagram[1] === STX
	return parseV5(wrapped ? unwrap(datagram) : datagram, warn)
}

/**
 * Splits a 5.0 byte stream into packets. A stream that opens with DLE/STX is read as wrapped, the way the spec has it
 * for TCP: each packet starts at DLE/STX and a doubled DLE is one byte of data. Any other stream is read as unwrapped
 * packets back to back. Either way a packet ends where its PBC says, so it is handled without waiting for the next.
 *
 * A PBC that couldn't be a packet's, or a wrapped packet cut short by the next DLE/STX, is dropped. Wrapped, reading
 * resumes at the next DLE/STX. Unwrapped there is no marker to find, so one byte is skipped and the next tried.
 */
export class V5Decoder {
	readonly #warn: Warn
	readonly #packet = Buffer.alloc(V5_MAX_PACKET)
	#length = 0
	#mode: 'start' | 'wrapped' | 'raw' = 'start'
	/** Wrapped: inside a packet, rather than looking for DLE/STX */
	#inPacket = false
	/** The last byte was a DLE, so the next decides what it meant */
	#afterDle = false
	/** Packets completed by the chunk being pushed */
	#out: Buffer[] = []

	constructor(warn: Warn) {
		this.#warn = warn
	}

	push(chunk: Buffer): DisplayMessage[] {
		for (const byte of chunk) this.#byte(byte)
		const packets = this.#out
		this.#out = []
		return packets.flatMap((packet) => parseV5(packet, this.#warn))
	}

	#byte(byte: number): void {
		switch (this.#mode) {
			case 'start':
				// Decided by the first two bytes. A DLE first is held until the second shows what it was
				if (this.#afterDle) {
					this.#afterDle = false
					if (byte === STX) {
						this.#mode = 'wrapped'
						this.#inPacket = true
						return
					}
					this.#mode = 'raw'
					this.#raw(DLE)
					this.#raw(byte)
				} else if (byte === DLE) {
					this.#afterDle = true
				} else {
					this.#mode = 'raw'
					this.#raw(byte)
				}
				return
			case 'wrapped':
				this.#wrapped(byte)
				return
			case 'raw':
				this.#raw(byte)
				return
		}
	}

	#wrapped(byte: number): void {
		if (this.#afterDle) {
			this.#afterDle = false
			if (byte === STX) {
				if (this.#inPacket && this.#length > 0) this.#warn('Dropped a TSL 5.0 packet cut short by the next')
				this.#length = 0
				this.#inPacket = true
				return
			}
			if (!this.#inPacket) return
			if (byte !== DLE) {
				this.#warn('Dropped a TSL 5.0 packet with a DLE not followed by DLE or STX')
				this.#length = 0
				this.#inPacket = false
				return
			}
			// A doubled DLE: one byte of data, added below
		} else if (byte === DLE) {
			this.#afterDle = true
			return
		}
		if (!this.#inPacket) return
		this.#packet[this.#length++] = byte
		if (this.#badCount()) {
			this.#length = 0
			this.#inPacket = false
		} else if (this.#takePacket()) {
			this.#inPacket = false
		}
	}

	#raw(byte: number): void {
		this.#packet[this.#length++] = byte
		if (this.#badCount()) {
			// Skip the first byte. The count is judged at two bytes, so the second may start the next packet
			this.#packet[0] = byte
			this.#length = 1
		} else {
			this.#takePacket()
		}
	}

	/** Whether the PBC read so far is one no packet could have. Warns if so */
	#badCount(): boolean {
		if (this.#length !== 2) return false
		const pbc = this.#packet.readUInt16LE(0)
		if (pbc + 2 <= V5_MAX_PACKET && pbc + 2 >= V5_HEADER_LENGTH) return false
		this.#warn(`Dropped a TSL 5.0 packet with a byte count of ${pbc}`)
		return true
	}

	/** Moves the packet to the output once there is all of it. Returns whether it did */
	#takePacket(): boolean {
		if (this.#length < 2 || this.#length < this.#packet.readUInt16LE(0) + 2) return false
		this.#out.push(Buffer.from(this.#packet.subarray(0, this.#length)))
		this.#length = 0
		return true
	}
}
