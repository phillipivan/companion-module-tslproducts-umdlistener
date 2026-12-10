import { describe, expect, it } from 'vitest'
import type {
	CompanionMigrationFeedback,
	CompanionStaticUpgradeProps,
	CompanionUpgradeContext,
} from '@companion-module/base'
import type { ModuleConfig } from '../config.js'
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
