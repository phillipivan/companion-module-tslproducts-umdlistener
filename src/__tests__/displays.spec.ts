import { describe, expect, it } from 'vitest'
import {
	applyV31,
	applyV5,
	filterLabel,
	sortedAddresses,
	sortedLocations,
	v5Key,
	type Displays,
	type Screens,
	type V5Location,
} from '../displays.js'
import { V5_BROADCAST, type Tallies, type V31Message, type V5Message } from '../tsl.js'

const OFF: Tallies = [false, false, false, false]
const PGM: Tallies = [false, true, false, false]

const message = (address: number, label: string, tallies = OFF): V31Message => ({ address, label, tallies })

const v5Message = (screen: number, address: number, label: string, fields: Partial<V5Message> = {}): V5Message => ({
	screen,
	address,
	label,
	rhTally: 0,
	textTally: 0,
	lhTally: 0,
	brightness: 3,
	...fields,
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

describe('applyV31', () => {
	it('reports a new address as added and changed', () => {
		const displays: Displays = new Map()
		const changes = applyV31(displays, [message(3, 'CAM 3')], '')
		expect(changes).toEqual({ added: new Set([3]), changed: new Set([3]) })
		expect(displays.get(3)).toEqual({ label: 'CAM 3', tallies: OFF })
	})

	it('reports only what changed', () => {
		const displays: Displays = new Map()
		applyV31(displays, [message(1, 'A'), message(2, 'B'), message(3, 'C')], '')
		const changes = applyV31(displays, [message(1, 'A2'), message(2, 'B', PGM), message(3, 'C')], '')
		expect(changes).toEqual({ added: new Set(), changed: new Set([1, 2]) })
	})

	it('applies the label filter before comparing', () => {
		const displays: Displays = new Map()
		applyV31(displays, [message(1, 'CAM 1 (FSFC)')], ' (FSFC)')
		expect(displays.get(1)?.label).toBe('CAM 1')
		expect(applyV31(displays, [message(1, 'CAM 1')], ' (FSFC)').changed.size).toBe(0)
	})

	it('sorts addresses numerically', () => {
		const displays: Displays = new Map()
		applyV31(displays, [message(10, ''), message(9, ''), message(100, '')], '')
		expect(sortedAddresses(displays)).toEqual([9, 10, 100])
	})
})

describe('applyV5', () => {
	const changed = (...locations: V5Location[]) => new Map(locations.map((l) => [v5Key(l), l]))
	const labels = (screens: Screens) =>
		sortedLocations(screens).map(({ screen, address }) => [screen, address, screens.get(screen)?.get(address)?.label])

	it('keeps the same address on two screens apart', () => {
		const screens: Screens = new Map()
		const changes = applyV5(screens, [v5Message(0, 1, 'A'), v5Message(1, 1, 'B')], '')
		expect(changes).toEqual({
			added: true,
			changed: changed({ screen: 0, address: 1 }, { screen: 1, address: 1 }),
		})
		expect(labels(screens)).toEqual([
			[0, 1, 'A'],
			[1, 1, 'B'],
		])
		expect(screens.get(0)?.get(1)).toEqual({ label: 'A', rhTally: 0, textTally: 0, lhTally: 0, brightness: 3 })
	})

	it.each([{ label: 'X' }, { rhTally: 1 }, { textTally: 1 }, { lhTally: 1 }, { brightness: 1 }] as const)(
		'reports a change of %o, and nothing when it is sent again',
		(fields) => {
			const screens: Screens = new Map()
			applyV5(screens, [v5Message(2, 5, 'A')], '')
			const next = v5Message(2, 5, 'A', fields)
			expect(applyV5(screens, [next], '')).toEqual({ added: false, changed: changed({ screen: 2, address: 5 }) })
			expect(applyV5(screens, [next], '')).toEqual({ added: false, changed: new Map() })
		},
	)

	it('applies the label filter', () => {
		const screens: Screens = new Map()
		applyV5(screens, [v5Message(0, 1, 'CAM 1 (FSFC)')], ' (FSFC)')
		expect(labels(screens)).toEqual([[0, 1, 'CAM 1']])
	})

	it('applies a broadcast address to every address known on its screen only, and adds none', () => {
		const screens: Screens = new Map()
		applyV5(screens, [v5Message(0, 1, 'A'), v5Message(0, 2, 'B'), v5Message(1, 1, 'C')], '')
		const changes = applyV5(screens, [v5Message(0, V5_BROADCAST, 'ALL')], '')
		expect(changes).toEqual({ added: false, changed: changed({ screen: 0, address: 1 }, { screen: 0, address: 2 }) })
		expect(labels(screens)).toEqual([
			[0, 1, 'ALL'],
			[0, 2, 'ALL'],
			[1, 1, 'C'],
		])
		expect(applyV5(new Map(), [v5Message(0, V5_BROADCAST, 'ALL')], '').added).toBe(false)
	})

	it('applies a broadcast screen to each screen with the address, and keeps it as a screen of its own', () => {
		const screens: Screens = new Map()
		applyV5(screens, [v5Message(0, 1, 'A'), v5Message(1, 1, 'B'), v5Message(1, 2, 'C')], '')
		applyV5(screens, [v5Message(V5_BROADCAST, 1, 'ALL')], '')
		expect(labels(screens)).toEqual([
			[0, 1, 'ALL'],
			[1, 1, 'ALL'],
			[1, 2, 'C'],
			[V5_BROADCAST, 1, 'ALL'],
		])
	})

	it('applies a broadcast to every screen and address to everything known', () => {
		const screens: Screens = new Map()
		applyV5(screens, [v5Message(0, 1, 'A'), v5Message(7, 3, 'B')], '')
		applyV5(screens, [v5Message(V5_BROADCAST, V5_BROADCAST, 'ALL')], '')
		expect(labels(screens)).toEqual([
			[0, 1, 'ALL'],
			[7, 3, 'ALL'],
		])
	})
})
