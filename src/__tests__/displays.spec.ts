import { describe, expect, it } from 'vitest'
import { applyMessages, filterLabel, sortedAddresses, type Displays } from '../displays.js'
import { V5_BROADCAST, type DisplayMessage, type Tallies, type V5Control } from '../tsl.js'

const OFF: Tallies = [false, false, false, false]
const PGM: Tallies = [false, true, false, false]
const V5: V5Control = { rhTally: 0, textTally: 1, lhTally: 0, brightness: 3, reserved: 0, controlData: 0 }

const message = (address: number, label: string, tallies = OFF, v5?: V5Control): DisplayMessage => ({
	address,
	label,
	tallies,
	v5,
})

describe('filterLabel', () => {
	it('removes every occurrence of the filter, and trims what is left', () => {
		expect(filterLabel('CAM 1 (FSFC)', ' (FSFC)')).toBe('CAM 1')
		expect(filterLabel('A (FSFC) B (FSFC)', ' (FSFC)')).toBe('A B')
	})

	it('leaves the label alone with no filter', () => {
		// 1.x called replace(undefined, ''), which removed the text "undefined"
		expect(filterLabel('undefined', '')).toBe('undefined')
	})
})

describe('applyMessages', () => {
	it('reports a new address as added and changed', () => {
		const displays: Displays = new Map()
		const changes = applyMessages(displays, [message(3, 'CAM 3')], '')
		expect(changes).toEqual({ added: new Set([3]), changed: new Set([3]) })
		expect(displays.get(3)).toEqual({ label: 'CAM 3', tallies: OFF, v5: undefined })
	})

	it('reports nothing when the state is the same', () => {
		const displays: Displays = new Map()
		applyMessages(displays, [message(3, 'CAM 3', PGM, V5)], '')
		expect(applyMessages(displays, [message(3, 'CAM 3', PGM, { ...V5 })], '')).toEqual({
			added: new Set(),
			changed: new Set(),
		})
	})

	it('reports a change of label, tally or 5.0 field', () => {
		const displays: Displays = new Map()
		applyMessages(displays, [message(1, 'A', OFF, V5), message(2, 'B', OFF, V5), message(3, 'C', OFF, V5)], '')
		const changes = applyMessages(
			displays,
			[message(1, 'A2', OFF, V5), message(2, 'B', PGM, V5), message(3, 'C', OFF, { ...V5, brightness: 1 })],
			'',
		)
		expect(changes.changed).toEqual(new Set([1, 2, 3]))
		expect(changes.added).toEqual(new Set())
	})

	it('applies the label filter before comparing', () => {
		const displays: Displays = new Map()
		applyMessages(displays, [message(1, 'CAM 1 (FSFC)')], ' (FSFC)')
		expect(displays.get(1)?.label).toBe('CAM 1')
		expect(applyMessages(displays, [message(1, 'CAM 1')], ' (FSFC)').changed.size).toBe(0)
	})

	it('applies a 5.0 broadcast to every known address, and adds none', () => {
		const displays: Displays = new Map()
		applyMessages(displays, [message(1, 'A'), message(2, 'B')], '')
		const changes = applyMessages(displays, [message(V5_BROADCAST, 'ALL', PGM, V5)], '')
		expect(changes).toEqual({ added: new Set(), changed: new Set([1, 2]) })
		expect(sortedAddresses(displays)).toEqual([1, 2])
		expect(displays.get(2)?.label).toBe('ALL')
	})

	it('keeps 3.1 address 127 as an address', () => {
		const displays: Displays = new Map()
		applyMessages(displays, [message(127, 'X')], '')
		expect(sortedAddresses(displays)).toEqual([127])
	})
})

describe('sortedAddresses', () => {
	it('sorts numerically', () => {
		const displays: Displays = new Map()
		applyMessages(displays, [message(10, ''), message(9, ''), message(100, '')], '')
		expect(sortedAddresses(displays)).toEqual([9, 10, 100])
	})
})
