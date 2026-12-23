import { describe, expect, it } from 'vitest'
import type {
	CompanionMigrationFeedback,
	CompanionStaticUpgradeProps,
	CompanionUpgradeContext,
} from '@companion-module/base'
import type { ModuleConfig } from '../config.js'
import { TallyNumber, type TallyStateV5Options } from '../feedbacks.js'
import type { TallyBits } from '../tsl.js'
import { UpgradeScripts } from '../upgrades.js'
import { CONFIG, fakeInstance } from './fixtures.js'

const api2 = UpgradeScripts[1]
const context = {} as CompanionUpgradeContext<ModuleConfig>

function props(
	config: ModuleConfig | null,
	feedbacks: CompanionMigrationFeedback[] = [],
): CompanionStaticUpgradeProps<ModuleConfig, undefined> {
	return { config, secrets: null, actions: [], feedbacks }
}

// Companion wraps every option as { isExpression, value } before the scripts run
const value = (v: unknown) => ({ isExpression: false, value: v })

function feedback(options: Record<string, unknown>, feedbackId = 'tallyState'): CompanionMigrationFeedback {
	return { id: 'f', controlId: 'c', feedbackId, options } as unknown as CompanionMigrationFeedback
}

describe('api2 upgrade', () => {
	it('turns a port saved as a string into a number', () => {
		const result = api2(context, props({ ...CONFIG, port: '9800' as unknown as number }))
		expect(result.updatedConfig).toEqual({ ...CONFIG, port: 9800 })
	})

	it('starts Only Accept From empty on a 1.x config, which has no such field', () => {
		const { allowedHosts: _allowedHosts, ...v1 } = CONFIG
		const result = api2(context, props(v1 as ModuleConfig))
		expect(result.updatedConfig).toEqual(CONFIG)
	})

	it('leaves a numeric port, and no config, alone', () => {
		expect(api2(context, props(CONFIG)).updatedConfig).toBeNull()
		expect(api2(context, props(null)).updatedConfig).toBeNull()
	})

	it('moves the state a 1.x preset saved as option to state', () => {
		const fromPreset = feedback({ address: value(3), number: value('tally2'), option: value(1) })
		const result = api2(context, props(null, [fromPreset]))
		expect(result.updatedFeedbacks).toEqual([fromPreset])
		expect(fromPreset.options).toEqual({ address: value(3), number: value('tally2'), state: value(1) })
	})

	it('leaves feedbacks that already have a state, or are not the tally state feedback', () => {
		const placed = feedback({ address: value(3), number: value('tally2'), state: value(0), option: value(1) })
		const other = feedback({ option: value(1) }, 'other')
		expect(api2(context, props(null, [placed, other])).updatedFeedbacks).toEqual([])
	})

	it('gives a feedback that the current definition reads as intended', () => {
		const fromPreset = feedback({ address: value(3), number: value('tally2'), option: value(1) })
		api2(context, props(null, [fromPreset]))
		const { self, check } = fakeInstance()
		self.displays.set(3, { label: '', tallies: [false, true, false, false] })
		const options = Object.fromEntries(
			Object.entries(fromPreset.options).map(([k, v]) => [k, (v as { value: unknown }).value]),
		)
		expect(check(options as Parameters<typeof check>[0])).toBe(true)
	})
})

describe('5.0 screens upgrade', () => {
	const v5Screens = UpgradeScripts[2]
	const v5Context: CompanionUpgradeContext<ModuleConfig> = { currentConfig: { ...CONFIG, protocol: 'tsl5.0' } }
	const plain = (f: CompanionMigrationFeedback) =>
		Object.fromEntries(Object.entries(f.options).map(([k, v]) => [k, (v as { value: unknown }).value]))

	it('gives a feedback true for the same text tally colours as before', () => {
		// How 5.0 was read before: tally 1 from bit 1 of the text tally, tally 2 from bit 0, 3 and 4 always off
		const before = (colour: TallyBits) => [(colour & 2) !== 0, (colour & 1) !== 0, false, false]
		for (const [index, number] of TallyNumber.entries()) {
			for (const state of [0, 1]) {
				const placed = feedback({ address: value(3), number: value(number), state: value(state) })
				expect(v5Screens(v5Context, props(null, [placed])).updatedFeedbacks).toEqual([placed])
				expect(placed.feedbackId).toBe('tally_state_v5')
				for (const textTally of [0, 1, 2, 3] as const) {
					const { self, checkV5 } = fakeInstance({ protocol: 'tsl5.0' })
					self.screens.set(0, new Map([[3, { label: '', textTally, rhTally: 0, lhTally: 0, brightness: 0 }]]))
					const expected = before(textTally)[index] === (state === 1)
					expect(checkV5(plain(placed) as TallyStateV5Options), `${number} ${state} ${textTally}`).toBe(expected)
				}
			}
		}
	})

	it('keeps an address that is an expression, and makes a numeric string a number', () => {
		const expression = { isExpression: true, value: '$(a:b)' }
		const a = feedback({ address: expression, number: value('tally2'), state: value(1) })
		const b = feedback({ address: value('3'), number: value('tally2'), state: value(1) })
		v5Screens(v5Context, props(null, [a, b]))
		expect(a.options.address).toEqual(expression)
		expect(b.options.address).toEqual(value(3))
	})

	it('leaves 3.1 feedbacks, and one whose tally or state is an expression', () => {
		const placed = () => feedback({ address: value(3), number: value('tally2'), state: value(1) })
		expect(v5Screens({ currentConfig: CONFIG }, props(null, [placed()])).updatedFeedbacks).toEqual([])
		const dynamic = feedback({ address: value(3), number: value('tally2'), state: { isExpression: true, value: '1' } })
		expect(v5Screens(v5Context, props(null, [dynamic])).updatedFeedbacks).toEqual([])
	})
})

describe('tally format upgrade', () => {
	const tallyFormat = UpgradeScripts[3]

	it('starts a config without the field as numbers', () => {
		const { tallyFormat: _tallyFormat, ...before } = CONFIG
		expect(tallyFormat(context, props(before as ModuleConfig)).updatedConfig).toEqual(CONFIG)
	})

	it('leaves a config with the field, and no config, alone', () => {
		expect(tallyFormat(context, props({ ...CONFIG, tallyFormat: 'name' })).updatedConfig).toBeNull()
		expect(tallyFormat(context, props(null)).updatedConfig).toBeNull()
	})
})
