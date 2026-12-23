import type {
	CompanionMigrationFeedback,
	CompanionStaticUpgradeProps,
	CompanionStaticUpgradeResult,
	CompanionStaticUpgradeScript,
	CompanionUpgradeContext,
} from '@companion-module/base'
import type { ModuleConfig } from './config.js'
import { FeedbackId, TallyNumber } from './feedbacks.js'
import type { TallyBits } from './tsl.js'

/** The port as a number, where 1.x saved it as a string */
function numericPort(port: unknown): unknown {
	if (typeof port !== 'string' || !/^\d+$/.test(port.trim())) return port
	return Number(port.trim())
}

/**
 * 1.x presets gave the tally state feedback its state as `option`, not `state`, so a button made from one never lit.
 * Moves it across. Returns whether anything changed.
 */
function fixPresetState(feedback: CompanionMigrationFeedback): boolean {
	if (feedback.feedbackId !== (FeedbackId.TallyState as string)) return false
	const { options } = feedback
	if (options.state !== undefined || options.option === undefined) return false
	options.state = options.option
	delete options.option
	return true
}

/**
 * The text tally colours for which each 3.1 style tally was on or off, when 5.0 was read as 3.1: green or amber set
 * tally 1, red or amber tally 2, and nothing set tallies 3 and 4.
 */
export const V5_COLOURS: Record<TallyNumber, { on: TallyBits[]; off: TallyBits[] }> = {
	tally1: { on: [2, 3], off: [0, 1] },
	tally2: { on: [1, 3], off: [0, 2] },
	tally3: { on: [], off: [0, 1, 2, 3] },
	tally4: { on: [], off: [0, 1, 2, 3] },
}

/**
 * Turns a tally state feedback of a 5.0 connection into the 5.0 one, on screen 0. Returns whether it did. One whose
 * tally or state is an expression has no fixed colours to convert to, so it is left.
 */
function toV5Feedback(feedback: CompanionMigrationFeedback): boolean {
	if (feedback.feedbackId !== (FeedbackId.TallyState as string)) return false
	const { address, number, state } = feedback.options
	if (!address || !number || !state || number.isExpression || state.isExpression) return false
	const tally = TallyNumber.find((id) => id === number.value)
	if (!tally) return false
	const colours = V5_COLOURS[tally][Number(state.value) === 1 ? 'on' : 'off']
	const numeric = !address.isExpression && typeof address.value === 'string' && /^\d+$/.test(address.value)
	feedback.feedbackId = FeedbackId.TallyStateV5
	feedback.options = {
		screen: { isExpression: false, value: 0 },
		address: numeric ? { isExpression: false, value: Number(address.value) } : address,
		tally: { isExpression: false, value: 'text_tally' },
		colours: { isExpression: false, value: [...colours] },
	}
	return true
}

export const UpgradeScripts: CompanionStaticUpgradeScript<ModuleConfig>[] = [
	/*
	 * Place your upgrade scripts here
	 * Remember that once it has been added it cannot be removed!
	 */

	// 0: a placeholder from 1.x, which can now be neither used nor removed
	function placeholder(): CompanionStaticUpgradeResult<ModuleConfig, undefined> {
		return {
			updatedConfig: null,
			updatedActions: [],
			updatedFeedbacks: [],
		}
	},

	// 1: API 2.x. The port becomes a number, the new allowedHosts field starts empty, and feedbacks placed from a 1.x preset get the state they were meant to have
	function api2(
		_context: CompanionUpgradeContext<ModuleConfig>,
		props: CompanionStaticUpgradeProps<ModuleConfig, undefined>,
	): CompanionStaticUpgradeResult<ModuleConfig, undefined> {
		let updatedConfig: ModuleConfig | null = null
		if (props.config !== null) {
			const port = numericPort(props.config.port)
			const allowedHosts = props.config.allowedHosts ?? ''
			if (port !== props.config.port || allowedHosts !== props.config.allowedHosts) {
				updatedConfig = { ...props.config, port: port as number, allowedHosts }
			}
		}
		return {
			updatedConfig,
			updatedActions: [],
			updatedFeedbacks: props.feedbacks.filter(fixPresetState),
		}
	},

	// 2: TSL 5.0 displays are kept by screen and address, with a feedback of their own
	function v5Screens(
		context: CompanionUpgradeContext<ModuleConfig>,
		props: CompanionStaticUpgradeProps<ModuleConfig, undefined>,
	): CompanionStaticUpgradeResult<ModuleConfig, undefined> {
		const { protocol } = props.config ?? context.currentConfig
		return {
			updatedConfig: null,
			updatedActions: [],
			updatedFeedbacks: protocol === 'tsl5.0' ? props.feedbacks.filter(toV5Feedback) : [],
		}
	},

	// 3: the new tallyFormat field starts as numbers, which is how the variables were given before it
	function tallyFormat(
		_context: CompanionUpgradeContext<ModuleConfig>,
		props: CompanionStaticUpgradeProps<ModuleConfig, undefined>,
	): CompanionStaticUpgradeResult<ModuleConfig, undefined> {
		return {
			updatedConfig:
				props.config && props.config.tallyFormat === undefined ? { ...props.config, tallyFormat: 'number' } : null,
			updatedActions: [],
			updatedFeedbacks: [],
		}
	},
]
