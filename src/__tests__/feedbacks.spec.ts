import { describe, expect, it } from 'vitest'
import type { TallyFormat } from '../colours.js'
import { v5Key } from '../displays.js'
import {
	addressChoices,
	FeedbackId,
	NO_ADDRESS,
	tallyIndex,
	TallyNumber,
	UpdateFeedbacks,
	type TallyStateV5Options,
	type V5Tally,
} from '../feedbacks.js'
import { UpdatePresets } from '../presets.js'
import type { TallyBits, V5Tallies } from '../tsl.js'
import { fakeInstance } from './fixtures.js'

const ON = [true, false, true, false] as const

describe('tally state feedback', () => {
	it('is true when the tally is in the chosen state', () => {
		const { self, check } = fakeInstance()
		self.displays.set(4, { label: 'CAM 4', tallies: ON })
		expect(check({ address: 4, number: 'tally1', state: 1 })).toBe(true)
		expect(check({ address: 4, number: 'tally2', state: 1 })).toBe(false)
		expect(check({ address: 4, number: 'tally2', state: 0 })).toBe(true)
		expect(check({ address: 4, number: 'tally3', state: 1 })).toBe(true)
		expect(check({ address: 4, number: 'tally4', state: 0 })).toBe(true)
	})

	it('is false for an address not received, whatever the state', () => {
		const { check } = fakeInstance()
		expect(check({ address: 9, number: 'tally1', state: 0 })).toBe(false)
	})

	it('accepts an address an expression gave as a string', () => {
		const { self, check } = fakeInstance()
		self.displays.set(4, { label: '', tallies: ON })
		expect(check({ address: '4' as unknown as number, number: 'tally1', state: 1 })).toBe(true)
	})

	it('is false for a tally number this version does not offer', () => {
		const { self, check } = fakeInstance()
		self.displays.set(4, { label: '', tallies: ON })
		expect(check({ address: 4, number: 'tally9' as TallyNumber, state: 1 })).toBe(false)
	})

	it('registers by feedback instance id against its address, and moves when edited', () => {
		const { self, check } = fakeInstance()
		check({ address: 4, number: 'tally1', state: 1 }, 'a')
		check({ address: 4, number: 'tally2', state: 1 }, 'b')
		expect(self.tallyFeedbacks.feedbacksFor(4)).toEqual(['a', 'b'])
		// Edited to an address not received yet: still leaves the old one
		check({ address: 7, number: 'tally1', state: 1 }, 'a')
		expect(self.tallyFeedbacks.feedbacksFor(4)).toEqual(['b'])
		expect(self.tallyFeedbacks.feedbacksFor(7)).toEqual(['a'])
	})

	it('leaves the registry when Companion unsubscribes it', () => {
		const { self, check, tallyState } = fakeInstance()
		check({ address: 4, number: 'tally1', state: 1 }, 'a')
		tallyState().unsubscribe({ id: 'a' })
		expect(self.tallyFeedbacks.feedbacksFor(4)).toEqual([])
	})

	it('offers each tally number once', () => {
		const { tallyState } = fakeInstance()
		const number = tallyState().options.find((o) => o.id === 'number') as { choices: { id: string }[] }
		const ids = number.choices.map((c) => c.id)
		expect(new Set(ids).size).toBe(ids.length)
		expect(ids).toEqual([...TallyNumber])
	})

	it('offers the addresses received as choices, lowest first and as the default', () => {
		const { self, tallyState, instance } = fakeInstance()
		self.displays.set(12, { label: 'TWELVE', tallies: ON })
		self.displays.set(3, { label: 'THREE', tallies: ON })
		UpdateFeedbacks(instance)
		const address = tallyState().options.find((o) => o.id === 'address')
		expect(address?.choices).toEqual([
			{ id: 3, label: '3 (THREE)' },
			{ id: 12, label: '12 (TWELVE)' },
		])
		expect(address?.default).toBe(3)
	})
})

describe('5.0 tally feedback', () => {
	const TALLIES: V5Tallies = { textTally: 1, rhTally: 2, lhTally: 3, brightness: 0 }
	const options = (fields: Partial<TallyStateV5Options> = {}): TallyStateV5Options => ({
		screen: 1,
		address: 4,
		tally: 'text_tally',
		colours: [1],
		...fields,
	})
	const received = () => {
		const fake = fakeInstance({ protocol: 'tsl5.0' })
		fake.self.screens.set(1, new Map([[4, { label: 'CAM 4', ...TALLIES }]]))
		return fake
	}

	it.each([
		['text_tally', 1],
		['rh_tally', 2],
		['lh_tally', 3],
	] as [V5Tally, TallyBits][])('reads the colour of %s', (tally, colour) => {
		const { checkV5 } = received()
		const matching = ([0, 1, 2, 3] as const).filter((c) => checkV5(options({ tally, colours: [c] })))
		expect(matching).toEqual([colour])
	})

	it('is true for any of several colours, and never for none', () => {
		const { checkV5 } = received()
		expect(checkV5(options({ colours: [1, 3] }))).toBe(true)
		expect(checkV5(options({ colours: [0, 2] }))).toBe(false)
		expect(checkV5(options({ colours: [] }))).toBe(false)
	})

	it('is false for the same address on another screen, even for off', () => {
		const { checkV5 } = received()
		expect(checkV5(options({ screen: 0, colours: [0, 1, 2, 3] }))).toBe(false)
	})

	it('accepts strings, and a single colour, from expressions', () => {
		const { checkV5 } = received()
		expect(checkV5({ ...options(), screen: '1', address: '4', colours: '1' } as unknown as TallyStateV5Options)).toBe(
			true,
		)
	})

	it('registers against its screen and address, moves when edited, and leaves on unsubscribe', () => {
		const { self, checkV5, tallyStateV5 } = received()
		const on = (screen: number) => self.tallyV5Feedbacks.feedbacksFor(v5Key({ screen, address: 4 }))
		checkV5(options(), 'a')
		expect(on(1)).toEqual(['a'])
		checkV5(options({ screen: 2 }), 'a')
		expect([on(1), on(2)]).toEqual([[], ['a']])
		tallyStateV5().unsubscribe({ id: 'a' })
		expect(on(2)).toEqual([])
	})

	it('is offered only for 5.0, and the 3.1 feedback only for 3.1', () => {
		expect(received().tallyStateV5()).toBeDefined()
		expect(received().tallyState()).toBeUndefined()
		expect(fakeInstance().tallyStateV5()).toBeUndefined()
		expect(fakeInstance().tallyState()).toBeDefined()
	})

	it('has presets in a section per screen, green on preview and red on program', () => {
		const { self, instance } = received()
		self.screens.set(0, new Map([[4, { label: 'OTHER', ...TALLIES }]]))
		UpdatePresets(instance)
		const [structure, presets] = self.setPresetDefinitions.mock.calls[0]
		expect(structure).toEqual([
			{ id: 'screen_0', name: 'Screen 0 Tally State', definitions: ['screen_0_tally_4'] },
			{ id: 'screen_1', name: 'Screen 1 Tally State', definitions: ['screen_1_tally_4'] },
		])
		expect(presets['screen_1_tally_4']).toMatchObject({
			name: '4 (CAM 4)',
			style: { text: '$(tslumd-listener:screen_1_tally_4_label)' },
			feedbacks: [
				{ feedbackId: FeedbackId.TallyStateV5, options: options({ colours: [2, 3] }) },
				{ feedbackId: FeedbackId.TallyStateV5, options: options({ colours: [1, 3] }) },
			],
		})
	})
})

describe('tally data feedbacks', () => {
	it('gives a 3.1 address as an object, and null before it is received', () => {
		const { self, tallyData } = fakeInstance()
		const get = () => tallyData().callback({ id: 'a', options: { address: 4 } })
		expect(get()).toBeNull()
		expect(self.tallyFeedbacks.feedbacksFor(4)).toEqual(['a'])
		self.displays.set(4, { label: 'CAM 4', tallies: ON })
		expect(get()).toEqual({ address: 4, label: 'CAM 4', tally1: true, tally2: false, tally3: true, tally4: false })
		tallyData().unsubscribe({ id: 'a' })
		expect(self.tallyFeedbacks.feedbacksFor(4)).toEqual([])
	})

	it('gives a 5.0 screen and address as an object, and null before it is received', () => {
		const { self, tallyDataV5 } = fakeInstance({ protocol: 'tsl5.0' })
		const get = () => tallyDataV5().callback({ id: 'a', options: { screen: 1, address: 4, format: 'number' } })
		const key = v5Key({ screen: 1, address: 4 })
		self.screens.set(0, new Map([[4, { label: 'OTHER', textTally: 0, rhTally: 0, lhTally: 0, brightness: 0 }]]))
		expect(get()).toBeNull()
		expect(self.tallyV5Feedbacks.feedbacksFor(key)).toEqual(['a'])
		self.screens.set(1, new Map([[4, { label: 'CAM 4', textTally: 1, rhTally: 2, lhTally: 3, brightness: 2 }]]))
		expect(get()).toEqual({
			screen: 1,
			address: 4,
			label: 'CAM 4',
			text_tally: 1,
			rh_tally: 2,
			lh_tally: 3,
			brightness: 2,
		})
		tallyDataV5().unsubscribe({ id: 'a' })
		expect(self.tallyV5Feedbacks.feedbacksFor(key)).toEqual([])
	})

	it.each([
		['number', [0, 1, 2, 3]],
		['name', ['off', 'red', 'green', 'amber']],
		['colour', [0x000000, 0xff0000, 0x00ff00, 0xffbf00]],
		// As one placed before the option existed has
		[undefined, [0, 1, 2, 3]],
	] as [TallyFormat, unknown[]][])('gives 5.0 tallies as %s, and brightness always as a number', (format, expected) => {
		const { self, tallyDataV5 } = fakeInstance({ protocol: 'tsl5.0' })
		for (const colour of [0, 1, 2, 3] as const) {
			// A different colour in each, so none can be read from another
			const rhTally = ((colour + 1) % 4) as TallyBits
			const lhTally = ((colour + 2) % 4) as TallyBits
			self.screens.set(0, new Map([[1, { label: '', textTally: colour, rhTally, lhTally, brightness: 3 }]]))
			expect(tallyDataV5().callback({ id: 'a', options: { screen: 0, address: 1, format } })).toMatchObject({
				text_tally: expected[colour],
				rh_tally: expected[rhTally],
				lh_tally: expected[lhTally],
				brightness: 3,
			})
		}
	})

	it('are offered only for their own protocol', () => {
		const v31 = fakeInstance()
		const v5 = fakeInstance({ protocol: 'tsl5.0' })
		expect([v31.tallyData(), v5.tallyDataV5()]).not.toContain(undefined)
		expect([v31.tallyDataV5(), v5.tallyData()]).toEqual([undefined, undefined])
	})
})

describe('addressChoices', () => {
	it('says so when nothing has been received', () => {
		expect(addressChoices(new Map())).toEqual([{ id: NO_ADDRESS, label: 'No tally data received yet...' }])
	})
})

describe('tallyIndex', () => {
	it('maps each tally number to its index', () => {
		expect(TallyNumber.map(tallyIndex)).toEqual([0, 1, 2, 3])
	})
})
