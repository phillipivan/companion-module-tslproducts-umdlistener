import { describe, expect, it } from 'vitest'
import { addressChoices, NO_ADDRESS, tallyIndex, TallyNumber, UpdateFeedbacks } from '../feedbacks.js'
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
