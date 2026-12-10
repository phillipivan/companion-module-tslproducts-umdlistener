import type {
	CompanionMigrationFeedback,
	CompanionStaticUpgradeProps,
	CompanionStaticUpgradeResult,
	CompanionStaticUpgradeScript,
	CompanionUpgradeContext,
} from '@companion-module/base'
import type { ModuleConfig } from './config.js'
import { FeedbackId } from './feedbacks.js'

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
]
