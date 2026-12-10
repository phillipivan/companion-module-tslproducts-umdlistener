import { vi, type Mock } from 'vitest'
import type { CompanionFeedbackDefinitions, CompanionPresetDefinitions } from '@companion-module/base'
import type { ModuleConfig } from '../config.js'
import type { Displays } from '../displays.js'
import { FeedbackId, UpdateFeedbacks, type FeedbackSchema } from '../feedbacks.js'
import type ModuleInstance from '../main.js'
import type { ModuleTypes } from '../main.js'
import { FeedbackSubscriptions } from '../subscriptions.js'

export const CONFIG: ModuleConfig = {
	port: 9800,
	porttype: 'udp',
	protocol: 'tsl3.1',
	allowedHosts: '',
	filter: '',
	verbose: false,
}

type Options = FeedbackSchema[FeedbackId.TallyState]['options']
type Definition = {
	callback: (event: { id: string; options: Options }) => boolean
	unsubscribe: (event: { id: string }) => void
	options: { id: string; choices?: unknown; default?: unknown }[]
}

export interface FakeInstance {
	self: {
		config: ModuleConfig
		displays: Displays
		tallyFeedbacks: FeedbackSubscriptions
		setFeedbackDefinitions: Mock<(definitions: CompanionFeedbackDefinitions<FeedbackSchema>) => void>
		setVariableDefinitions: Mock<ModuleInstance['setVariableDefinitions']>
		setVariableValues: Mock<ModuleInstance['setVariableValues']>
		setPresetDefinitions: Mock<(structure: unknown, presets: CompanionPresetDefinitions<ModuleTypes>) => void>
	}
	instance: ModuleInstance
	/** The tally state feedback as last defined */
	tallyState: () => Definition
	/** Runs the tally state callback as Companion would, for a feedback instance id */
	check: (options: Options, id?: string) => boolean
}

/** A stand-in for the instance, with real display and subscription stores, so definitions can be built and run */
export function fakeInstance(config: Partial<ModuleConfig> = {}): FakeInstance {
	const self: FakeInstance['self'] = {
		config: { ...CONFIG, ...config },
		displays: new Map(),
		tallyFeedbacks: new FeedbackSubscriptions(),
		setFeedbackDefinitions: vi.fn(),
		setVariableDefinitions: vi.fn(),
		setVariableValues: vi.fn(),
		setPresetDefinitions: vi.fn(),
	}
	const instance = self as unknown as ModuleInstance
	const tallyState = (): Definition => {
		if (self.setFeedbackDefinitions.mock.calls.length === 0) UpdateFeedbacks(instance)
		const definitions = self.setFeedbackDefinitions.mock.calls.at(-1)![0]
		return definitions[FeedbackId.TallyState] as unknown as Definition
	}
	return {
		self,
		instance,
		tallyState,
		check: (options, id = 'fb1') => tallyState().callback({ id, options }),
	}
}
