import { describe, expect, it, vi } from 'vitest'
import { parseV31, parseV31Datagram, parseV5, parseV5Datagram, V31Decoder, V5_BROADCAST, V5Decoder } from '../tsl.js'
import { control, split, v31, v40, v5, wrap } from './packets.js'

const noWarn = (): never => {
	throw new Error('unexpected warning')
}

describe('TSL 3.1', () => {
	it('reads the address, the four tallies and the label', () => {
		// Full brightness (bits 4 and 5), tallies 1 and 3
		expect(parseV31(v31(5, 0x35, 'CAM 5'))).toEqual({
			address: 5,
			label: 'CAM 5',
			tallies: [true, false, true, false],
		})
		expect(parseV31(v31(126, 0x0a, ' PADDED  '))).toEqual({
			address: 126,
			label: 'PADDED',
			tallies: [false, true, false, true],
		})
	})

	it('takes no tally from the brightness bits', () => {
		// 1.x read brightness from bits 6 and 7, which hold the command flag and a zero
		expect(parseV31(v31(1, 0x30, 'X'))?.tallies).toEqual([false, false, false, false])
	})

	it('skips a command message, which carries no display text', () => {
		expect(parseV31(v31(1, 0x40 | 0x01, 'CMD'))).toBeUndefined()
	})

	it('reads several messages packed in one datagram, and the first of a 4.0 message', () => {
		const datagram = Buffer.concat([v40(1, 0x31, 'ONE', [0x21, 0x12]), v31(2, 0x32, 'TWO')])
		expect(parseV31Datagram(datagram, noWarn)).toEqual([
			{ address: 1, label: 'ONE', tallies: [true, false, false, false] },
			{ address: 2, label: 'TWO', tallies: [false, true, false, false] },
		])
	})

	it('warns of a datagram too short to hold a message', () => {
		const warn = vi.fn()
		expect(parseV31Datagram(v31(1, 0x31, 'SHORT').subarray(0, 10), warn)).toEqual([])
		expect(warn).toHaveBeenCalledWith('Received TSL 3.1 packet is too short: 10 bytes')
	})

	it('skips bytes before the first header', () => {
		expect(parseV31Datagram(Buffer.concat([Buffer.from([0x00, 0x20]), v31(3, 0x31, 'A')]), noWarn)).toHaveLength(1)
	})

	it('reassembles a stream split anywhere, and skips 4.0 extension bytes', () => {
		const stream = Buffer.concat([v40(1, 0x31, 'ONE', [0, 0]), v31(2, 0x32, 'TWO'), v40(3, 0x34, 'THREE', [0, 0])])
		for (let cut = 1; cut < stream.length; cut++) {
			const decoder = new V31Decoder()
			const messages = split(stream, cut).flatMap((piece) => decoder.push(piece))
			expect(messages.map((m) => m.address)).toEqual([1, 2, 3])
		}
	})

	it('keeps a message whole when its text has bytes with bit 7 set', () => {
		const text = Buffer.from('CAFÉ 1', 'utf8')
		expect(new V31Decoder().push(v31(4, 0x31, text))).toEqual([
			{ address: 4, label: 'CAFÉ 1', tallies: [true, false, false, false] },
		])
	})
})

describe('TSL 5.0', () => {
	it('reads every display message in a packet', () => {
		const packet = v5([
			{ index: 1, control: control({ text: 1, rh: 2, lh: 3, brightness: 2 }), text: 'PGM' },
			{ index: 2, control: control({ text: 2 }), text: 'PVW' },
			{ index: 3, control: control({ text: 3 }), text: 'BOTH' },
			{ index: 4, control: control({}), text: '' },
		])
		const messages = parseV5(packet, noWarn)
		const off = { rhTally: 0, textTally: 0, lhTally: 0, brightness: 0 }
		expect(messages).toEqual([
			{ screen: 0, address: 1, label: 'PGM', rhTally: 2, textTally: 1, lhTally: 3, brightness: 2 },
			{ ...off, screen: 0, address: 2, label: 'PVW', textTally: 2 },
			{ ...off, screen: 0, address: 3, label: 'BOTH', textTally: 3 },
			{ ...off, screen: 0, address: 4, label: '' },
		])
	})

	it('gives every display message the screen in the packet header', () => {
		const messages = parseV5(
			v5(
				[
					{ index: 1, control: 0, text: 'A' },
					{ index: 2, control: 0, text: 'B' },
				],
				{ screen: 0x1234 },
			),
			noWarn,
		)
		expect(messages.map((m) => [m.screen, m.address])).toEqual([
			[0x1234, 1],
			[0x1234, 2],
		])
	})

	it('takes nothing from the reserved CONTROL bits', () => {
		expect(parseV5(v5([{ index: 0, control: 0x7f00, text: 'R' }]), noWarn)).toEqual([
			{ screen: 0, address: 0, label: 'R', rhTally: 0, textTally: 0, lhTally: 0, brightness: 0 },
		])
	})

	it('decodes UTF-16LE text when FLAGS bit 0 is set', () => {
		const packet = v5([{ index: 7, control: 0, text: 'Kamera 7 – 摄像机' }], { flags: 0x01 })
		expect(parseV5(packet, noWarn)[0]?.label).toBe('Kamera 7 – 摄像机')
	})

	it('decodes text without the flag as UTF-8, as tsl-umd-v5 sent it', () => {
		const packet = v5([{ index: 7, control: 0, text: Buffer.from('Café', 'utf8') }])
		expect(parseV5(packet, noWarn)[0]?.label).toBe('Café')
	})

	it('skips screen control packets', () => {
		expect(parseV5(v5([{ index: 1, control: 0, text: 'X' }], { flags: 0x02 }), noWarn)).toEqual([])
	})

	it('stops at control data, which has no length to skip', () => {
		const packet = v5([
			{ index: 1, control: 0, text: 'ONE' },
			{ index: 2, control: 0x8000 },
			{ index: 3, control: 0, text: 'NOT READ' },
		])
		expect(parseV5(packet, vi.fn()).map((m) => m.address)).toEqual([1])
	})

	it('reads no further than PBC, so padding is not read as displays', () => {
		const packet = Buffer.concat([v5([{ index: 1, control: 0, text: 'ONE' }]), Buffer.alloc(20)])
		expect(parseV5(packet, noWarn).map((m) => m.address)).toEqual([1])
	})

	it('reads to the end of a packet shorter than its PBC', () => {
		const packet = v5([{ index: 1, control: 0, text: 'ONE' }], { pbc: 500 })
		expect(parseV5(packet, noWarn).map((m) => m.label)).toEqual(['ONE'])
	})

	it('warns of a text length past the end of the packet', () => {
		const warn = vi.fn()
		const packet = v5([{ index: 1, control: 0, text: 'ONE' }])
		packet.writeUInt16LE(50, 10)
		expect(parseV5(packet, warn)).toEqual([])
		expect(warn).toHaveBeenCalledWith('Received TSL 5.0 packet length mismatch.')
	})

	it('warns of a packet too short for its header', () => {
		const warn = vi.fn()
		expect(parseV5(Buffer.from([1, 0, 0]), warn)).toEqual([])
		expect(warn).toHaveBeenCalledWith('Received TSL 5.0 packet is too short: 3 bytes')
	})

	it('passes the broadcast index through for the store to apply', () => {
		expect(parseV5(v5([{ index: V5_BROADCAST, control: 0, text: '' }]), noWarn)[0]?.address).toBe(V5_BROADCAST)
	})

	describe('datagrams', () => {
		it('reads an unwrapped datagram, as the spec sends over UDP', () => {
			expect(parseV5Datagram(v5([{ index: 1, control: 0, text: 'A' }]), noWarn)).toHaveLength(1)
		})

		it('unwraps a DLE/STX datagram, unstuffing each DLE', () => {
			// Index 0xFE and text with a DLE in it
			const packet = v5([{ index: 0xfe, control: 0, text: Buffer.from([0x41, 0xfe, 0x42]) }])
			const [message] = parseV5Datagram(wrap(packet), noWarn)
			expect(message?.address).toBe(0xfe)
			expect(message?.label).toBe(Buffer.from([0x41, 0xfe, 0x42]).toString('utf8'))
		})
	})

	describe('streams', () => {
		const packets = [
			v5([{ index: 0xfe, control: control({ text: 1 }), text: 'ONE' }]),
			v5([
				{ index: 2, control: control({ text: 2 }), text: 'TWO' },
				{ index: 0x1fe, control: control({ text: 3 }), text: 'THREE' },
			]),
			// PBC 0xFE, so a DLE in the count
			v5([{ index: 4, control: 0, text: 'X'.repeat(0xfe - 10) }]),
		]
		const addresses = [0xfe, 2, 0x1fe, 4]

		it('splits a wrapped stream cut anywhere', () => {
			const stream = Buffer.concat(packets.map(wrap))
			for (let cut = 1; cut < stream.length; cut++) {
				const decoder = new V5Decoder(noWarn)
				const messages = split(stream, cut).flatMap((piece) => decoder.push(piece))
				expect(messages.map((m) => m.address)).toEqual(addresses)
			}
		})

		it('splits a wrapped stream fed a byte at a time', () => {
			const decoder = new V5Decoder(noWarn)
			const stream = Buffer.concat(packets.map(wrap))
			const messages = [...stream].flatMap((byte) => decoder.push(Buffer.from([byte])))
			expect(messages.map((m) => m.address)).toEqual(addresses)
		})

		it('handles a packet as soon as PBC says it is complete', () => {
			const decoder = new V5Decoder(noWarn)
			expect(decoder.push(wrap(packets[0]))).toHaveLength(1)
		})

		it('splits an unwrapped stream cut anywhere', () => {
			const stream = Buffer.concat(packets)
			for (let cut = 1; cut < stream.length; cut++) {
				const decoder = new V5Decoder(noWarn)
				const messages = split(stream, cut).flatMap((piece) => decoder.push(piece))
				expect(messages.map((m) => m.address)).toEqual(addresses)
			}
		})

		it('reads an unwrapped stream whose first byte is a DLE', () => {
			const decoder = new V5Decoder(noWarn)
			const messages = [...packets[2]].flatMap((byte) => decoder.push(Buffer.from([byte])))
			expect(messages.map((m) => m.address)).toEqual([4])
		})

		it('drops a wrapped packet cut short by the next, and reads the next', () => {
			const warn = vi.fn()
			const decoder = new V5Decoder(warn)
			const messages = decoder.push(Buffer.concat([wrap(packets[1]).subarray(0, 9), wrap(packets[0])]))
			expect(messages.map((m) => m.address)).toEqual([0xfe])
			expect(warn).toHaveBeenCalledWith('Dropped a TSL 5.0 packet cut short by the next')
		})

		it('drops a wrapped packet with a byte count no packet could have, and reads the next', () => {
			const warn = vi.fn()
			const decoder = new V5Decoder(warn)
			const messages = decoder.push(Buffer.concat([Buffer.from([0xfe, 0x02, 0xff, 0xff, 1, 2, 3]), wrap(packets[0])]))
			expect(messages.map((m) => m.address)).toEqual([0xfe])
			expect(warn).toHaveBeenCalledWith('Dropped a TSL 5.0 packet with a byte count of 65535')
		})

		it('drops a wrapped packet with a DLE followed by anything but DLE or STX', () => {
			const warn = vi.fn()
			const decoder = new V5Decoder(warn)
			const bad = Buffer.from([0xfe, 0x02, 0x10, 0x00, 0xfe, 0x41])
			expect(decoder.push(Buffer.concat([bad, wrap(packets[0])])).map((m) => m.address)).toEqual([0xfe])
			expect(warn).toHaveBeenCalledWith('Dropped a TSL 5.0 packet with a DLE not followed by DLE or STX')
		})

		it('skips bytes of an unwrapped stream until a byte count makes sense', () => {
			const warn = vi.fn()
			const decoder = new V5Decoder(warn)
			const messages = decoder.push(Buffer.concat([Buffer.from([0xff, 0xff]), packets[0]]))
			expect(messages.map((m) => m.address)).toEqual([0xfe])
			expect(warn).toHaveBeenCalled()
		})
	})
})
