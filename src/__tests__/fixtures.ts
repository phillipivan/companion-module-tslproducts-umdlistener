import { vi, type Mock } from 'vitest'
import type { CompanionFeedbackDefinitions, CompanionPresetDefinitions } from '@companion-module/base'
import type { ModuleConfig } from '../config.js'
import type { TallyData, TallyDataV5 } from '../data.js'
import type { Displays, Screens } from '../displays.js'
import {
	FeedbackId,
	UpdateFeedbacks,
	type FeedbackSchema,
	type TallyDataOptions,
	type TallyDataV5Options,
	type TallyStateOptions,
	type TallyStateV5Options,
} from '../feedbacks.js'
import type ModuleInstance from '../main.js'
import type { ModuleTypes } from '../main.js'
import { FeedbackSubscriptions } from '../subscriptions.js'

export const CONFIG: ModuleConfig = {
	port: 9800,
	porttype: 'udp',
	protocol: 'tsl3.1',
	tallyFormat: 'number',
	allowedHosts: '',
	filter: '',
	verbose: false,
}

type Definition<Options, Result = boolean> = {
	callback: (event: { id: string; options: Options }) => Result
	unsubscribe: (event: { id: string }) => void
	options: { id: string; choices?: unknown; default?: unknown }[]
}

export interface FakeInstance {
	self: {
		config: ModuleConfig
		displays: Displays
		screens: Screens
		tallyFeedbacks: FeedbackSubscriptions
		tallyV5Feedbacks: FeedbackSubscriptions
		setFeedbackDefinitions: Mock<(definitions: CompanionFeedbackDefinitions<FeedbackSchema>) => void>
		setVariableDefinitions: Mock<ModuleInstance['setVariableDefinitions']>
		setVariableValues: Mock<ModuleInstance['setVariableValues']>
		setCompositeElementDefinitions: Mock<ModuleInstance['setCompositeElementDefinitions']>
		setPresetDefinitions: Mock<(structure: unknown, presets: CompanionPresetDefinitions<ModuleTypes>) => void>
	}
	instance: ModuleInstance
	/** The tally state feedback as last defined */
	tallyState: () => Definition<TallyStateOptions>
	/** Runs the tally state callback as Companion would, for a feedback instance id */
	check: (options: TallyStateOptions, id?: string) => boolean
	/** The same for the 5.0 feedback */
	tallyStateV5: () => Definition<TallyStateV5Options>
	checkV5: (options: TallyStateV5Options, id?: string) => boolean
	/** The data feedbacks as last defined */
	tallyData: () => Definition<TallyDataOptions, TallyData | null>
	tallyDataV5: () => Definition<TallyDataV5Options, TallyDataV5 | null>
}

/** A stand-in for the instance, with real display and subscription stores, so definitions can be built and run */
export function fakeInstance(config: Partial<ModuleConfig> = {}): FakeInstance {
	const self: FakeInstance['self'] = {
		config: { ...CONFIG, ...config },
		displays: new Map(),
		screens: new Map(),
		tallyFeedbacks: new FeedbackSubscriptions(),
		tallyV5Feedbacks: new FeedbackSubscriptions(),
		setFeedbackDefinitions: vi.fn(),
		setVariableDefinitions: vi.fn(),
		setVariableValues: vi.fn(),
		setCompositeElementDefinitions: vi.fn(),
		setPresetDefinitions: vi.fn(),
	}
	const instance = self as unknown as ModuleInstance
	const definition = (id: FeedbackId): unknown => {
		if (self.setFeedbackDefinitions.mock.calls.length === 0) UpdateFeedbacks(instance)
		const definitions = self.setFeedbackDefinitions.mock.calls.at(-1)![0]
		return definitions[id]
	}
	const tallyState = () => definition(FeedbackId.TallyState) as Definition<TallyStateOptions>
	const tallyStateV5 = () => definition(FeedbackId.TallyStateV5) as Definition<TallyStateV5Options>
	return {
		self,
		instance,
		tallyState,
		check: (options, id = 'fb1') => tallyState().callback({ id, options }),
		tallyStateV5,
		checkV5: (options, id = 'fb1') => tallyStateV5().callback({ id, options }),
		tallyData: () => definition(FeedbackId.TallyData) as ReturnType<FakeInstance['tallyData']>,
		tallyDataV5: () => definition(FeedbackId.TallyDataV5) as ReturnType<FakeInstance['tallyDataV5']>,
	}
}
